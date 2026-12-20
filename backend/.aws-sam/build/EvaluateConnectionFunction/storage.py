"""Persistence layer for Fog Mode trips, logs, and rate limits using Upstash Redis."""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Protocol

from upstash_redis import Redis

TRIPS_INDEX_KEY = "fogmode:trips"
TRIP_KEY_PREFIX = "fogmode:trip:"
LOGS_KEY_PREFIX = "fogmode:logs:"
EXEC_KEY_PREFIX = "fogmode:exec:"
RATE_LIMIT_KEY_PREFIX = "fogmode:rl:"
MAX_LOGS_PER_TRIP = 30
TRIP_TTL_SECONDS = 7 * 24 * 60 * 60  # 7 days retention for active trip PII


class TripStore(Protocol):
    """Abstract persistence contract for trip state, alert logs, schedule idempotency, and rate limits."""

    backend_name: str

    def get_trip(self, trip_id: str) -> dict[str, Any] | None: ...

    def save_trip(self, trip: dict[str, Any]) -> None: ...

    def list_trips(self) -> list[dict[str, Any]]: ...

    def append_log(self, trip_id: str, entry: dict[str, Any]) -> list[dict[str, Any]]: ...

    def get_logs(self, trip_id: str, limit: int = MAX_LOGS_PER_TRIP) -> list[dict[str, Any]]: ...

    def claim_execution(self, execution_id: str, ttl_seconds: int = 86400) -> bool: ...

    def increment_rate_limit(self, key: str, window_seconds: int) -> int: ...

    def ping(self) -> bool: ...


class RedisTripStore:
    """Upstash Redis REST persistence backend for Vercel Functions and Schedules."""

    backend_name = "upstash-redis"

    def __init__(self, url: str, token: str) -> None:
        self._redis = Redis(url=url, token=token)

    def get_trip(self, trip_id: str) -> dict[str, Any] | None:
        raw = self._redis.get(f"{TRIP_KEY_PREFIX}{trip_id}")
        if not raw:
            return None
        if isinstance(raw, dict):
            return raw
        return json.loads(raw)

    def save_trip(self, trip: dict[str, Any]) -> None:
        trip_id = str(trip["tripId"])
        self._redis.set(f"{TRIP_KEY_PREFIX}{trip_id}", json.dumps(trip), ex=TRIP_TTL_SECONDS)
        self._redis.sadd(TRIPS_INDEX_KEY, trip_id)

    def list_trips(self) -> list[dict[str, Any]]:
        trip_ids = list(self._redis.smembers(TRIPS_INDEX_KEY) or [])
        if not trip_ids:
            return []

        keys = [f"{TRIP_KEY_PREFIX}{tid}" for tid in trip_ids]
        values = self._redis.mget(*keys)
        trips: list[dict[str, Any]] = []
        expired_ids: list[str] = []
        for tid, raw in zip(trip_ids, values):
            if not raw:
                expired_ids.append(str(tid))
                continue
            trips.append(raw if isinstance(raw, dict) else json.loads(raw))
        if expired_ids:
            self._redis.srem(TRIPS_INDEX_KEY, *expired_ids)
        return trips

    def append_log(self, trip_id: str, entry: dict[str, Any]) -> list[dict[str, Any]]:
        log_key = f"{LOGS_KEY_PREFIX}{trip_id}"
        self._redis.lpush(log_key, json.dumps(entry))
        self._redis.ltrim(log_key, 0, MAX_LOGS_PER_TRIP - 1)
        self._redis.expire(log_key, TRIP_TTL_SECONDS)
        return self.get_logs(trip_id)

    def get_logs(self, trip_id: str, limit: int = MAX_LOGS_PER_TRIP) -> list[dict[str, Any]]:
        log_key = f"{LOGS_KEY_PREFIX}{trip_id}"
        items = self._redis.lrange(log_key, 0, max(0, limit - 1)) or []
        logs: list[dict[str, Any]] = []
        for raw in items:
            if isinstance(raw, dict):
                logs.append(raw)
            elif isinstance(raw, str):
                try:
                    logs.append(json.loads(raw))
                except json.JSONDecodeError:
                    continue
        return logs

    def claim_execution(self, execution_id: str, ttl_seconds: int = 86400) -> bool:
        if not execution_id:
            return True
        result = self._redis.set(
            f"{EXEC_KEY_PREFIX}{execution_id}",
            "1",
            nx=True,
            ex=ttl_seconds,
        )
        return bool(result)

    def increment_rate_limit(self, key: str, window_seconds: int) -> int:
        rl_key = f"{RATE_LIMIT_KEY_PREFIX}{key}"
        count = int(self._redis.incr(rl_key))
        if count == 1:
            self._redis.expire(rl_key, window_seconds)
        return count

    def ping(self) -> bool:
        return bool(self._redis.ping())


class InMemoryTripStore:
    """In-memory store used for unit tests and local fallback when Redis env vars are unset."""

    backend_name = "memory"

    def __init__(self) -> None:
        self._trips: dict[str, dict[str, Any]] = {}
        self._logs: dict[str, list[dict[str, Any]]] = {}
        self._executions: set[str] = set()
        self._rate_limits: dict[str, tuple[int, float]] = {}

    def get_trip(self, trip_id: str) -> dict[str, Any] | None:
        item = self._trips.get(trip_id)
        return json.loads(json.dumps(item)) if item is not None else None

    def save_trip(self, trip: dict[str, Any]) -> None:
        trip_id = str(trip["tripId"])
        self._trips[trip_id] = json.loads(json.dumps(trip))

    def list_trips(self) -> list[dict[str, Any]]:
        return [json.loads(json.dumps(item)) for item in self._trips.values()]

    def append_log(self, trip_id: str, entry: dict[str, Any]) -> list[dict[str, Any]]:
        logs = self._logs.setdefault(trip_id, [])
        logs.insert(0, json.loads(json.dumps(entry)))
        del logs[MAX_LOGS_PER_TRIP:]
        return self.get_logs(trip_id)

    def get_logs(self, trip_id: str, limit: int = MAX_LOGS_PER_TRIP) -> list[dict[str, Any]]:
        return [json.loads(json.dumps(item)) for item in self._logs.get(trip_id, [])[:limit]]

    def claim_execution(self, execution_id: str, ttl_seconds: int = 86400) -> bool:
        if not execution_id:
            return True
        if execution_id in self._executions:
            return False
        self._executions.add(execution_id)
        return True

    def increment_rate_limit(self, key: str, window_seconds: int) -> int:
        now = time.monotonic()
        count, reset_at = self._rate_limits.get(key, (0, now + window_seconds))
        if now >= reset_at:
            count = 0
            reset_at = now + window_seconds
        count += 1
        self._rate_limits[key] = (count, reset_at)
        return count

    def ping(self) -> bool:
        return True


def _load_local_env_fallback() -> None:
    """Load root .env.local during local dev runs when env vars were not pre-injected."""
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        return

    candidates = [
        Path(__file__).resolve().parents[2] / ".env.local",
        Path(__file__).resolve().parents[1] / ".env.local",
    ]
    for env_path in candidates:
        if not env_path.is_file():
            continue
        for line in env_path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            key, raw_val = stripped.split("=", 1)
            key = key.strip()
            if key and key not in os.environ:
                os.environ[key] = raw_val.strip().strip('"').strip("'")


_store_instance: TripStore | None = None


def set_store(store: TripStore | None) -> None:
    """Override the singleton store (primarily for unit tests)."""
    global _store_instance
    _store_instance = store


def get_store() -> TripStore:
    """Return a lazily initialized TripStore configured for Vercel Redis or local fallback."""
    global _store_instance
    if _store_instance is not None:
        return _store_instance

    _load_local_env_fallback()
    redis_url = (
        os.environ.get("KV_REST_API_URL")
        or os.environ.get("UPSTASH_REDIS_REST_URL")
        or ""
    ).strip()
    redis_token = (
        os.environ.get("KV_REST_API_TOKEN")
        or os.environ.get("UPSTASH_REDIS_REST_TOKEN")
        or ""
    ).strip()

    if redis_url and redis_token:
        _store_instance = RedisTripStore(url=redis_url, token=redis_token)
        return _store_instance

    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        raise RuntimeError(
            "Missing KV_REST_API_URL / KV_REST_API_TOKEN environment variables for Upstash Redis."
        )

    _store_instance = InMemoryTripStore()
    return _store_instance
