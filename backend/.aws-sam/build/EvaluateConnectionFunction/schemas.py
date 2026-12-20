"""Strict Pydantic input validation and SSRF guards for Fog Mode."""

from __future__ import annotations

import ipaddress
import math
import re
import socket
import urllib.parse
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EMAIL_RE = re.compile(r"^[^@\s<>()\[\],;:\"]+@[^@\s<>()\[\],;:\"]+\.[^@\s<>()\[\],;:\"]+$")
PHONE_RE = re.compile(r"^\+?[1-9]\d{6,14}$")
PLATFORM_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 -]{0,11}$")
TRAIN_NO_RE = re.compile(r"^[A-Za-z0-9-]{1,20}$")
TRIP_ID_PATTERN = r"^FOG-[A-Za-z0-9_-]{4,32}$"


def _strip_clean(value: str, field_name: str, max_len: int) -> str:
    cleaned = re.sub(r"[\x00-\x1f\x7f]", "", value).strip()
    if len(cleaned) > max_len:
        raise ValueError(f"{field_name} exceeds {max_len} characters")
    return cleaned


class Leg1Create(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trainNo: str = Field(min_length=1, max_length=20)
    scheduledArrival: datetime
    platform: str = Field(default="1", min_length=1, max_length=12)
    originalPlatform: str | None = Field(default=None, min_length=1, max_length=12)
    delayMins: float = Field(default=0.0, ge=0.0, le=1440.0)

    @field_validator("trainNo")
    @classmethod
    def validate_train_no(cls, v: str) -> str:
        cleaned = _strip_clean(v, "trainNo", 20)
        if not TRAIN_NO_RE.fullmatch(cleaned):
            raise ValueError("trainNo may only contain letters, digits, and hyphens")
        return cleaned

    @field_validator("platform", "originalPlatform")
    @classmethod
    def validate_platform(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = _strip_clean(v, "platform", 12)
        if not PLATFORM_RE.fullmatch(cleaned):
            raise ValueError("Invalid platform identifier")
        return cleaned

    @field_validator("delayMins")
    @classmethod
    def validate_finite_delay(cls, v: float) -> float:
        if not math.isfinite(v):
            raise ValueError("delayMins must be finite")
        return v


class Leg2Create(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trainNo: str = Field(min_length=1, max_length=20)
    scheduledDeparture: datetime
    platform: str = Field(default="1", min_length=1, max_length=12)

    @field_validator("trainNo")
    @classmethod
    def validate_train_no(cls, v: str) -> str:
        cleaned = _strip_clean(v, "trainNo", 20)
        if not TRAIN_NO_RE.fullmatch(cleaned):
            raise ValueError("trainNo may only contain letters, digits, and hyphens")
        return cleaned

    @field_validator("platform")
    @classmethod
    def validate_platform(cls, v: str) -> str:
        cleaned = _strip_clean(v, "platform", 12)
        if not PLATFORM_RE.fullmatch(cleaned):
            raise ValueError("Invalid platform identifier")
        return cleaned


class CreateTripRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    userEmail: str = Field(default="", max_length=254)
    userPhone: str = Field(default="", max_length=24)
    originStation: str = Field(default="Origin Station", max_length=80)
    transferStation: str = Field(default="Kanpur Central", max_length=80)
    destinationStation: str = Field(default="Destination", max_length=80)
    station: str | None = Field(default=None, max_length=80)
    leg1Name: str | None = Field(default=None, max_length=80)
    leg2Name: str | None = Field(default=None, max_length=80)
    stationSize: Literal["small", "medium", "major"] = "medium"
    luggageLevel: Literal["light", "heavy", "assisted"] = "light"
    leg1: Leg1Create
    leg2: Leg2Create

    @field_validator("userEmail")
    @classmethod
    def validate_email(cls, v: str) -> str:
        cleaned = _strip_clean(v, "userEmail", 254)
        if cleaned and not EMAIL_RE.fullmatch(cleaned):
            raise ValueError("Invalid userEmail format")
        return cleaned

    @field_validator("userPhone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        cleaned = re.sub(r"[\s()-]", "", _strip_clean(v, "userPhone", 24))
        if cleaned and not PHONE_RE.fullmatch(cleaned):
            raise ValueError("Invalid userPhone format (expected E.164 digits)")
        return cleaned

    @field_validator("originStation", "transferStation", "destinationStation", "station", "leg1Name", "leg2Name")
    @classmethod
    def sanitize_text_fields(cls, v: str | None, info: Any) -> str | None:
        if v is None:
            return None
        return _strip_clean(v, str(info.field_name), 80)

    @model_validator(mode="after")
    def validate_schedule_and_contact(self) -> CreateTripRequest:
        if not self.userEmail and not self.userPhone:
            raise ValueError("Provide at least userEmail or userPhone")
        if self.leg2.scheduledDeparture <= self.leg1.scheduledArrival:
            raise ValueError("leg2.scheduledDeparture must be after leg1.scheduledArrival")
        return self


class SimulateTripRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    delayMins: float | None = Field(default=None, ge=0.0, le=1440.0)
    forceStaleMinutes: float | None = Field(default=None, ge=0.0, le=1440.0)
    platformChange: str | dict[Literal["leg1", "leg2"], str] | None = None
    reset: bool = False
    actionLabel: str | None = Field(default=None, max_length=120)

    @field_validator("delayMins", "forceStaleMinutes")
    @classmethod
    def validate_finite_number(cls, v: float | None) -> float | None:
        if v is not None and not math.isfinite(v):
            raise ValueError("Numeric simulation parameter must be finite")
        return v

    @field_validator("platformChange")
    @classmethod
    def validate_platform_change(
        cls, v: str | dict[Literal["leg1", "leg2"], str] | None
    ) -> str | dict[Literal["leg1", "leg2"], str] | None:
        if v is None:
            return None
        if isinstance(v, str):
            cleaned = _strip_clean(v, "platformChange", 12)
            if not cleaned:
                return None
            if not PLATFORM_RE.fullmatch(cleaned):
                raise ValueError("Invalid platformChange value")
            return cleaned
        sanitized: dict[Literal["leg1", "leg2"], str] = {}
        for key, raw_pf in v.items():
            cleaned = _strip_clean(raw_pf, f"platformChange.{key}", 12)
            if not PLATFORM_RE.fullmatch(cleaned):
                raise ValueError(f"Invalid platformChange.{key} value")
            sanitized[key] = cleaned
        return sanitized

    @field_validator("actionLabel")
    @classmethod
    def sanitize_action_label(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return _strip_clean(v, "actionLabel", 120)


def is_safe_webhook_url(raw_url: str) -> bool:
    """Reject non-HTTPS, localhost, and private/link-local webhook targets to prevent SSRF."""
    try:
        parsed = urllib.parse.urlparse(raw_url.strip())
    except Exception:
        return False

    if parsed.scheme.lower() != "https" or not parsed.hostname:
        return False

    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "localhost.localdomain"} or hostname.endswith(".local"):
        return False

    try:
        infos = socket.getaddrinfo(hostname, parsed.port or 443, type=socket.SOCK_STREAM)
    except OSError:
        return False

    for info in infos:
        addr_str = info[4][0]
        try:
            ip = ipaddress.ip_address(addr_str)
        except ValueError:
            return False
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            return False
    return True
