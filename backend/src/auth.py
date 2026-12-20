"""Clerk JWT authentication and role-based access control for FastAPI."""

from __future__ import annotations

import base64
import hmac
import json
import logging
import os
import threading
import time
import urllib.request
from dataclasses import dataclass
from typing import Any, Callable

import jwt
from fastapi import HTTPException, Request, status

logger = logging.getLogger(__name__)
_JWKS_CACHE_TTL_SECONDS = 3600
_JWKS_HEADERS = {
    "Accept": "application/json",
    "User-Agent": "FogModeBackend/1.0",
}
_jwks_lock = threading.Lock()
_jwks_cache: tuple[float, jwt.PyJWKSet] | None = None


@dataclass(frozen=True)
class AuthContext:
    user_id: str
    role: str = "user"
    is_admin: bool = False


AuthVerifier = Callable[[Request], AuthContext]
_verifier_override: AuthVerifier | None = None


def set_auth_verifier(verifier: AuthVerifier | None) -> None:
    """Override request authentication in unit tests."""
    global _verifier_override
    _verifier_override = verifier


def _derive_clerk_issuer_from_pk() -> str | None:
    pk = (os.environ.get("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY") or "").strip()
    if "_" not in pk:
        return None
    encoded = pk.split("_")[-1]
    padded = encoded + ("=" * (-len(encoded) % 4))
    try:
        host = base64.b64decode(padded).decode("utf-8").rstrip("$").strip()
    except Exception:
        return None
    if not host or "." not in host:
        return None
    return f"https://{host}"


def _fetch_jwks() -> jwt.PyJWKSet:
    global _jwks_cache
    now = time.monotonic()
    with _jwks_lock:
        if _jwks_cache is not None and (now - _jwks_cache[0]) < _JWKS_CACHE_TTL_SECONDS:
            return _jwks_cache[1]

        jwks_url = (os.environ.get("CLERK_JWKS_URL") or "").strip()
        secret_key = (os.environ.get("CLERK_SECRET_KEY") or "").strip()
        issuer = (os.environ.get("CLERK_ISSUER") or "").strip() or _derive_clerk_issuer_from_pk()

        candidates: list[tuple[str, dict[str, str]]] = []
        if jwks_url:
            candidates.append((jwks_url, dict(_JWKS_HEADERS)))
        else:
            if secret_key:
                candidates.append(
                    (
                        "https://api.clerk.com/v1/jwks",
                        {**_JWKS_HEADERS, "Authorization": f"Bearer {secret_key}"},
                    )
                )
            if issuer:
                candidates.append((f"{issuer}/.well-known/jwks.json", dict(_JWKS_HEADERS)))

        if not candidates:
            raise RuntimeError("Clerk JWKS source is not configured")

        last_exc: Exception | None = None
        for url, hdrs in candidates:
            try:
                req = urllib.request.Request(url, headers=hdrs)
                with urllib.request.urlopen(req, timeout=5) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                jwk_set = jwt.PyJWKSet.from_dict(data)
                _jwks_cache = (now, jwk_set)
                return jwk_set
            except Exception as exc:
                last_exc = exc
                logger.warning("Clerk JWKS fetch failed from %s: %s", url.split("?")[0], type(exc).__name__)

        raise RuntimeError(f"All Clerk JWKS sources failed: {type(last_exc).__name__}")


def _extract_token(request: Request) -> str | None:
    auth_header = (request.headers.get("authorization") or "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    session_cookie = (request.cookies.get("__session") or "").strip()
    return session_cookie or None


def _is_admin_claim(user_id: str, claims: dict[str, Any]) -> tuple[str, bool]:
    admin_ids = {
        uid.strip()
        for uid in (os.environ.get("ADMIN_USER_IDS") or "").split(",")
        if uid.strip()
    }
    if user_id in admin_ids:
        return ("admin", True)

    for candidate in (
        claims.get("role"),
        (claims.get("metadata") or {}).get("role") if isinstance(claims.get("metadata"), dict) else None,
        (claims.get("public_metadata") or {}).get("role") if isinstance(claims.get("public_metadata"), dict) else None,
        claims.get("org_role"),
    ):
        if isinstance(candidate, str) and candidate.strip().lower() in {"admin", "org:admin"}:
            return (candidate.strip(), True)
    return ("user", False)


def verify_clerk_token(token: str) -> AuthContext:
    """Verify a Clerk JWT signature, expiry, and issuer against Clerk JWKS."""
    global _jwks_cache
    try:
        header = jwt.get_unverified_header(token)
        kid = header.get("kid")
        jwk_set = _fetch_jwks()
        if kid and kid not in {k.key_id for k in jwk_set.keys}:
            with _jwks_lock:
                _jwks_cache = None
            jwk_set = _fetch_jwks()
        signing_key = jwk_set[kid] if kid else jwk_set.keys[0]

        issuer = (os.environ.get("CLERK_ISSUER") or "").strip() or _derive_clerk_issuer_from_pk()
        decode_kwargs: dict[str, Any] = {
            "algorithms": ["RS256"],
            "options": {"require": ["exp", "sub"]},
            "leeway": 60,
        }
        if issuer:
            decode_kwargs["issuer"] = issuer

        claims = jwt.decode(token, signing_key.key, **decode_kwargs)
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Clerk JWT verification failed: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
        ) from exc

    user_id = str(claims.get("sub") or "").strip()
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token missing subject claim",
        )

    role, is_admin = _is_admin_claim(user_id, claims)
    return AuthContext(user_id=user_id, role=role, is_admin=is_admin)


def require_auth(request: Request) -> AuthContext:
    """FastAPI dependency enforcing an authenticated user on protected routes."""
    if _verifier_override is not None:
        return _verifier_override(request)

    token = _extract_token(request)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return verify_clerk_token(token)


def require_admin(request: Request) -> AuthContext:
    """FastAPI dependency enforcing admin role or valid X-Admin-Key on admin routes."""
    admin_key = (os.environ.get("ADMIN_API_KEY") or "").strip()
    provided_key = (request.headers.get("x-admin-key") or "").strip()
    if admin_key and provided_key and hmac.compare_digest(provided_key, admin_key):
        return AuthContext(user_id="system-admin", role="admin", is_admin=True)

    user = require_auth(request)
    if not user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: admin role required",
        )
    return user
