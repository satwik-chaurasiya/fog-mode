"""FastAPI entrypoint for the Fog Mode backend service on Vercel."""

from __future__ import annotations

import hmac
import os
import sys
from pathlib import Path as FilePath
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Request, status
from fastapi.middleware.cors import CORSMiddleware

SRC_DIR = FilePath(__file__).resolve().parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from auth import AuthContext, require_admin, require_auth  # noqa: E402
from schemas import CreateTripRequest, SimulateTripRequest, TRIP_ID_PATTERN  # noqa: E402
from service import (  # noqa: E402
    create_trip,
    get_admin_overview,
    get_trip,
    get_trip_logs,
    simulate_trip,
)
from storage import get_store  # noqa: E402

IS_PROD = os.environ.get("VERCEL_ENV") == "production"

app = FastAPI(
    title="Fog Mode Risk Engine API",
    version="1.0.0",
    description="Two-leg winter rail connection monitor, staleness risk engine, and alert deduplicator.",
    docs_url=None if IS_PROD else "/api/docs",
    redoc_url=None if IS_PROD else "/api/redoc",
    openapi_url=None if IS_PROD else "/api/openapi.json",
)


def _allowed_origins() -> list[str]:
    configured = [
        o.strip()
        for o in (os.environ.get("ALLOWED_ORIGINS") or "").split(",")
        if o.strip()
    ]
    if configured:
        return configured

    origins = ["https://fog-mode-six.vercel.app"]
    for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
        host = (os.environ.get(env_key) or "").strip()
        if host:
            origins.append(host if host.startswith("https://") else f"https://{host}")
    if not IS_PROD:
        origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])
    return list(dict.fromkeys(origins))


app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Admin-Key"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next: Any) -> Any:
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    return response


def rate_limit(bucket: str, limit: int, window_seconds: int = 60):
    def _check(request: Request) -> None:
        store = get_store()
        if store.backend_name != "upstash-redis":
            return
        forwarded = request.headers.get("x-forwarded-for", "")
        client_host = request.client.host if request.client else "unknown"
        client_ip = (forwarded.split(",")[0].strip() if forwarded else client_host) or "unknown"
        count = store.increment_rate_limit(f"{bucket}:{client_ip}", window_seconds)
        if count > limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please retry shortly.",
            )

    return _check


def verify_optional_admin_key(request: Request) -> None:
    """Enforce X-Admin-Key if ADMIN_API_KEY is configured."""
    admin_key = (os.environ.get("ADMIN_API_KEY") or "").strip()
    if not admin_key:
        return
    provided = (request.headers.get("x-admin-key") or "").strip()
    if not provided or not hmac.compare_digest(provided, admin_key):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: invalid admin credentials.",
        )


TRIP_ID_PATH = Path(..., min_length=6, max_length=40, pattern=TRIP_ID_PATTERN)

router = APIRouter()


@router.get("/health")
def health_check() -> dict[str, str]:
    store = get_store()
    redis_ok = store.ping()
    return {
        "status": "ok" if redis_ok else "degraded",
    }


@router.post("/trips", status_code=status.HTTP_201_CREATED)
def create_trip_endpoint(
    payload: CreateTripRequest,
    user: AuthContext = Depends(require_auth),
    _: None = Depends(rate_limit("create", limit=20, window_seconds=60)),
) -> dict[str, Any]:
    store = get_store()
    return create_trip(payload.model_dump(), store, owner_id=user.user_id)


@router.get("/trips/{trip_id}")
def get_trip_endpoint(
    trip_id: str = TRIP_ID_PATH,
    user: AuthContext = Depends(require_auth),
    _: None = Depends(rate_limit("read", limit=60, window_seconds=60)),
) -> dict[str, Any]:
    store = get_store()
    trip = get_trip(trip_id, store, owner_id=user.user_id, is_admin=user.is_admin)
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return trip


@router.post("/trips/{trip_id}/simulate")
def simulate_trip_endpoint(
    payload: SimulateTripRequest,
    trip_id: str = TRIP_ID_PATH,
    user: AuthContext = Depends(require_auth),
    _rl: None = Depends(rate_limit("simulate", limit=30, window_seconds=60)),
    _adm: None = Depends(verify_optional_admin_key),
) -> dict[str, Any]:
    store = get_store()
    updated = simulate_trip(
        trip_id,
        payload.model_dump(exclude_none=True),
        store,
        owner_id=user.user_id,
        is_admin=user.is_admin,
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return updated


@router.get("/trips/{trip_id}/logs")
def get_trip_logs_endpoint(
    trip_id: str = TRIP_ID_PATH,
    user: AuthContext = Depends(require_auth),
    _: None = Depends(rate_limit("read", limit=60, window_seconds=60)),
) -> dict[str, Any]:
    store = get_store()
    logs = get_trip_logs(trip_id, store, owner_id=user.user_id, is_admin=user.is_admin)
    if logs is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return {"tripId": trip_id, "logs": logs}


@router.get("/admin/overview")
def admin_overview_endpoint(
    _admin: AuthContext = Depends(require_admin),
    _: None = Depends(rate_limit("admin", limit=30, window_seconds=60)),
) -> dict[str, Any]:
    store = get_store()
    return get_admin_overview(store)


# Serve both /api/* (through Vercel Services top-level rewrite) and /* (direct local runs).
app.include_router(router, prefix="/api")
app.include_router(router)
