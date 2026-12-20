"""FastAPI entrypoint for the Fog Mode backend service on Vercel."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Body, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware

SRC_DIR = Path(__file__).resolve().parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from service import create_trip, get_trip, simulate_trip  # noqa: E402
from storage import get_store  # noqa: E402

app = FastAPI(
    title="Fog Mode Risk Engine API",
    version="1.0.0",
    description="Two-leg winter rail connection monitor, staleness risk engine, and alert deduplicator.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

router = APIRouter()


@router.get("/health")
def health_check() -> dict[str, Any]:
    store = get_store()
    redis_ok = store.ping()
    return {
        "status": "ok" if redis_ok else "degraded",
        "storage": store.backend_name,
        "environment": os.environ.get("VERCEL_ENV", "local"),
    }


@router.post("/trips", status_code=status.HTTP_201_CREATED)
def create_trip_endpoint(payload: dict[str, Any] = Body(...)) -> dict[str, Any]:
    store = get_store()
    return create_trip(payload, store)


@router.get("/trips/{trip_id}")
def get_trip_endpoint(trip_id: str) -> dict[str, Any]:
    store = get_store()
    trip = get_trip(trip_id, store)
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return trip


@router.post("/trips/{trip_id}/simulate")
def simulate_trip_endpoint(
    trip_id: str,
    payload: dict[str, Any] = Body(default_factory=dict),
) -> dict[str, Any]:
    store = get_store()
    updated = simulate_trip(trip_id, payload, store)
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return updated


@router.get("/trips/{trip_id}/logs")
def get_trip_logs_endpoint(trip_id: str) -> dict[str, Any]:
    store = get_store()
    trip = store.get_trip(trip_id)
    if not trip:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Trip {trip_id} not found",
        )
    return {"tripId": trip_id, "logs": store.get_logs(trip_id)}


# Serve both /api/* (through Vercel Services top-level rewrite) and /* (direct local runs).
app.include_router(router, prefix="/api")
app.include_router(router)
