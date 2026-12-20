import datetime
import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = BACKEND_DIR / "src"
for path in (BACKEND_DIR, SRC_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import jobs  # noqa: E402
import main  # noqa: E402
from service import evaluate_all_trips  # noqa: E402
from storage import InMemoryTripStore, set_store  # noqa: E402
from vercel.schedules import ScheduleMetadata  # noqa: E402


@pytest.fixture
def client():
    store = InMemoryTripStore()
    set_store(store)
    yield TestClient(main.app), store
    set_store(None)


def test_health_and_trip_lifecycle(client):
    test_client, _store = client

    health = test_client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["storage"] == "memory"

    create_resp = test_client.post(
        "/api/trips",
        json={
            "userEmail": "traveler@fogmode.in",
            "userPhone": "+919876543210",
            "originStation": "New Delhi (NDLS)",
            "transferStation": "Kanpur Central (CNB)",
            "destinationStation": "Varanasi Jn (BSB)",
            "leg1Name": "Howrah Rajdhani Exp",
            "leg2Name": "Shiv Ganga Express",
            "stationSize": "major",
            "luggageLevel": "heavy",
            "leg1": {
                "trainNo": "12302",
                "scheduledArrival": "2026-12-21T06:15:00Z",
                "platform": "2",
            },
            "leg2": {
                "trainNo": "12560",
                "scheduledDeparture": "2026-12-21T07:02:00Z",
                "platform": "2",
            },
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    trip_id = created["tripId"]
    assert trip_id.startswith("FOG-")
    assert created["riskState"] == "SAFE"
    assert created["leg1"]["originalPlatform"] == "2"
    assert created["transferStation"] == "Kanpur Central (CNB)"
    assert len(created["alertLogs"]) == 1

    get_resp = test_client.get(f"/api/trips/{trip_id}")
    assert get_resp.status_code == 200
    fetched = get_resp.json()
    assert fetched["tripId"] == trip_id
    assert fetched["originStation"] == "New Delhi (NDLS)"

    missing_resp = test_client.get("/api/trips/FOG-DOESNOTEXIST")
    assert missing_resp.status_code == 404


def test_simulate_string_platform_stale_dedup_and_reset(client):
    test_client, _store = client

    create_resp = test_client.post(
        "/api/trips",
        json={
            "userEmail": "traveler@fogmode.in",
            "userPhone": "+919876543210",
            "stationSize": "major",
            "luggageLevel": "heavy",
            "leg1": {
                "trainNo": "12302",
                "scheduledArrival": "2026-12-21T06:15:00Z",
                "platform": "2",
            },
            "leg2": {
                "trainNo": "12560",
                "scheduledDeparture": "2026-12-21T07:02:00Z",
                "platform": "2",
            },
        },
    )
    trip_id = create_resp.json()["tripId"]

    # Frontend sends platformChange as a string, e.g. "11"
    pf_resp = test_client.post(
        f"/api/trips/{trip_id}/simulate",
        json={"platformChange": "11", "actionLabel": "Platform Shift"},
    )
    assert pf_resp.status_code == 200
    pf_data = pf_resp.json()
    assert pf_data["leg1"]["platform"] == "11"
    assert pf_data["leg1"]["originalPlatform"] == "2"

    # Inject heavy delay + stale GPS to trigger AT_RISK or MISSED and alert
    delay_resp = test_client.post(
        f"/api/trips/{trip_id}/simulate",
        json={"delayMins": 35, "forceStaleMinutes": 30},
    )
    assert delay_resp.status_code == 200
    delayed = delay_resp.json()
    assert delayed["riskState"] in ("AT_RISK", "MISSED")
    assert delayed["dataFreshness"] == "STALE"
    assert delayed["alertSent"] is True
    assert len(delayed["recommendedNextTrains"]) > 0

    # Repeated poll at same state must deduplicate alert
    poll_resp = test_client.post(f"/api/trips/{trip_id}/simulate", json={})
    assert poll_resp.status_code == 200
    assert poll_resp.json()["alertSent"] is False
    assert poll_resp.json()["deduplicated"] is True

    # Reset restores baseline delay and original platform
    reset_resp = test_client.post(
        f"/api/trips/{trip_id}/simulate",
        json={"reset": True},
    )
    assert reset_resp.status_code == 200
    reset_data = reset_resp.json()
    assert reset_data["leg1"]["delayMins"] == 0.0
    assert reset_data["leg1"]["platform"] == "2"


def test_scheduled_evaluation_idempotency(client):
    test_client, store = client

    create_resp = test_client.post(
        "/api/trips",
        json={
            "userEmail": "traveler@fogmode.in",
            "userPhone": "+919876543210",
            "stationSize": "medium",
            "luggageLevel": "light",
            "leg1": {
                "trainNo": "12302",
                "scheduledArrival": "2026-12-21T06:15:00Z",
                "platform": "2",
            },
            "leg2": {
                "trainNo": "12560",
                "scheduledDeparture": "2026-12-21T06:40:00Z",
                "platform": "2",
            },
        },
    )
    trip_id = create_resp.json()["tripId"]

    # Force an un-alerted delay directly in stored state and evaluate via schedule job
    stored = store.get_trip(trip_id)
    assert stored is not None
    stored["leg1"]["delayMins"] = 30.0
    stored["lastAlertState"] = "SAFE"
    store.save_trip(stored)

    now = datetime.datetime(2026, 12, 21, 6, 0, tzinfo=datetime.timezone.utc)
    first_run = evaluate_all_trips(store=store, now=now, execution_id="exec-001", scheduled_at=now)
    assert first_run["skipped"] is False
    assert first_run["evaluatedCount"] == 1
    assert first_run["alertCount"] == 1

    # Duplicate delivery of the same execution_id must be skipped idempotently
    second_run = evaluate_all_trips(store=store, now=now, execution_id="exec-001", scheduled_at=now)
    assert second_run["skipped"] is True
    assert second_run["reason"] == "duplicate_execution"

    # Also verify jobs.evaluate_connections calls through cleanly
    meta = ScheduleMetadata(
        schedule_id="sched-1",
        execution_id="exec-002",
        name="evaluator.evaluate-connections",
        namespace="default",
        scheduled_at=now,
        source="static",
        expression="*/15 * * * *",
    )
    jobs.evaluate_connections(meta)
    updated = store.get_trip(trip_id)
    assert updated is not None
    assert updated["riskState"] == "MISSED"
