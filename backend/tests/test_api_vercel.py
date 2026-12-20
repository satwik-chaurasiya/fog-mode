import datetime
import sys
from pathlib import Path

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
SRC_DIR = BACKEND_DIR / "src"
for path in (BACKEND_DIR, SRC_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

import auth  # noqa: E402
import jobs  # noqa: E402
import main  # noqa: E402
from auth import AuthContext, set_auth_verifier, verify_clerk_token  # noqa: E402
from schemas import is_safe_webhook_url  # noqa: E402
from service import evaluate_all_trips  # noqa: E402
from storage import InMemoryTripStore, set_store  # noqa: E402
from vercel.schedules import ScheduleMetadata  # noqa: E402


@pytest.fixture
def client():
    store = InMemoryTripStore()
    set_store(store)
    current_user = {"ctx": AuthContext(user_id="user_alpha", role="user", is_admin=False)}
    set_auth_verifier(lambda _req: current_user["ctx"])
    yield TestClient(main.app), store, current_user
    set_auth_verifier(None)
    set_store(None)


def test_health_and_trip_lifecycle(client):
    test_client, _store, _user = client

    health = test_client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}
    assert health.headers["X-Content-Type-Options"] == "nosniff"
    assert health.headers["Cache-Control"] == "no-store"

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
    assert len(trip_id) >= 16
    assert created["ownerId"] == "user_alpha"
    assert created["riskState"] == "SAFE"
    assert created["leg1"]["originalPlatform"] == "2"
    assert created["transferStation"] == "Kanpur Central (CNB)"
    assert len(created["alertLogs"]) == 1
    assert "traveler@fogmode.in" not in created["alertLogs"][0]["recipientSummary"]
    assert "+919876543210" not in created["alertLogs"][0]["recipientSummary"]

    get_resp = test_client.get(f"/api/trips/{trip_id}")
    assert get_resp.status_code == 200
    fetched = get_resp.json()
    assert fetched["tripId"] == trip_id
    assert fetched["originStation"] == "New Delhi (NDLS)"

    missing_resp = test_client.get("/api/trips/FOG-DOESNOTEXIST")
    assert missing_resp.status_code == 404


def test_ownership_idor_and_admin_authorization(client):
    test_client, _store, current_user = client

    create_resp = test_client.post(
        "/api/trips",
        json={
            "userEmail": "alpha@fogmode.in",
            "userPhone": "+919876543210",
            "leg1": {"trainNo": "12302", "scheduledArrival": "2026-12-21T06:15:00Z", "platform": "2"},
            "leg2": {"trainNo": "12560", "scheduledDeparture": "2026-12-21T07:02:00Z", "platform": "2"},
        },
    )
    assert create_resp.status_code == 201
    trip_id = create_resp.json()["tripId"]

    # Regular non-admin user cannot access admin overview
    assert test_client.get("/api/admin/overview").status_code == 403

    # Different user (IDOR attempt) cannot read, view logs, or mutate another user's trip
    current_user["ctx"] = AuthContext(user_id="user_beta", role="user", is_admin=False)
    assert test_client.get(f"/api/trips/{trip_id}").status_code == 404
    assert test_client.get(f"/api/trips/{trip_id}/logs").status_code == 404
    assert test_client.post(f"/api/trips/{trip_id}/simulate", json={"delayMins": 25}).status_code == 404

    # Admin user can access admin overview with masked PII
    current_user["ctx"] = AuthContext(user_id="user_admin", role="admin", is_admin=True)
    admin_resp = test_client.get("/api/admin/overview")
    assert admin_resp.status_code == 200
    body = admin_resp.json()
    assert body["activeTripCount"] == 1
    assert "alpha@fogmode.in" not in str(body)


def test_unauthenticated_requests_and_jwt_verification(monkeypatch):
    store = InMemoryTripStore()
    set_store(store)
    set_auth_verifier(None)
    try:
        anon_client = TestClient(main.app)
        assert anon_client.post("/api/trips", json={}).status_code == 401
        assert anon_client.get("/api/trips/FOG-ABCDEF123456").status_code == 401
        assert anon_client.post("/api/trips/FOG-ABCDEF123456/simulate", json={}).status_code == 401
        assert anon_client.get("/api/admin/overview").status_code == 401

        # Verify RS256 Clerk JWT parsing and signature verification
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
        public_jwk["kid"] = "test-kid-1"
        jwk_set = jwt.PyJWKSet.from_dict({"keys": [public_jwk]})

        monkeypatch.setenv("CLERK_ISSUER", "https://clerk.example.test")
        monkeypatch.setattr(auth, "_fetch_jwks", lambda: jwk_set)

        now_ts = int(datetime.datetime.now(datetime.timezone.utc).timestamp())
        token = jwt.encode(
            {
                "sub": "user_jwt_123",
                "iss": "https://clerk.example.test",
                "exp": now_ts + 300,
                "metadata": {"role": "admin"},
            },
            private_key,
            algorithm="RS256",
            headers={"kid": "test-kid-1"},
        )
        ctx = verify_clerk_token(token)
        assert ctx.user_id == "user_jwt_123"
        assert ctx.is_admin is True
    finally:
        set_auth_verifier(None)
        set_store(None)


def test_simulate_string_platform_stale_dedup_and_reset(client):
    test_client, _store, _user = client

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

    pf_resp = test_client.post(
        f"/api/trips/{trip_id}/simulate",
        json={"platformChange": "11", "actionLabel": "Platform Shift"},
    )
    assert pf_resp.status_code == 200
    pf_data = pf_resp.json()
    assert pf_data["leg1"]["platform"] == "11"
    assert pf_data["leg1"]["originalPlatform"] == "2"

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

    poll_resp = test_client.post(f"/api/trips/{trip_id}/simulate", json={})
    assert poll_resp.status_code == 200
    assert poll_resp.json()["alertSent"] is False
    assert poll_resp.json()["deduplicated"] is True

    reset_resp = test_client.post(
        f"/api/trips/{trip_id}/simulate",
        json={"reset": True},
    )
    assert reset_resp.status_code == 200
    reset_data = reset_resp.json()
    assert reset_data["leg1"]["delayMins"] == 0.0
    assert reset_data["leg1"]["platform"] == "2"


def test_scheduled_evaluation_idempotency(client):
    test_client, store, _user = client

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

    second_run = evaluate_all_trips(store=store, now=now, execution_id="exec-001", scheduled_at=now)
    assert second_run["skipped"] is True
    assert second_run["reason"] == "duplicate_execution"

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


def test_input_validation_cors_and_ssrf_guards(client, monkeypatch):
    test_client, store, _user = client

    bad_extra = test_client.post(
        "/api/trips",
        json={
            "userEmail": "a@example.com",
            "userPhone": "+919876543210",
            "evilField": "injected",
            "leg1": {"trainNo": "12302", "scheduledArrival": "2026-12-21T06:15:00Z", "platform": "2"},
            "leg2": {"trainNo": "12560", "scheduledDeparture": "2026-12-21T07:02:00Z", "platform": "2"},
        },
    )
    assert bad_extra.status_code == 422

    bad_trip = test_client.post("/api/trips/bad-id-format/simulate", json={"delayMins": -5})
    assert bad_trip.status_code == 422

    cors_resp = test_client.options(
        "/api/trips",
        headers={"Origin": "https://untrusted.example.com", "Access-Control-Request-Method": "POST"},
    )
    assert cors_resp.headers.get("access-control-allow-origin") != "*"
    assert cors_resp.headers.get("access-control-allow-origin") != "https://untrusted.example.com"

    store.backend_name = "upstash-redis"
    for _ in range(20):
        assert store.increment_rate_limit("create:testclient", 60) <= 20
    rl_resp = test_client.post(
        "/api/trips",
        json={
            "userEmail": "a@example.com",
            "userPhone": "+919876543210",
            "leg1": {"trainNo": "12302", "scheduledArrival": "2026-12-21T06:15:00Z", "platform": "2"},
            "leg2": {"trainNo": "12560", "scheduledDeparture": "2026-12-21T07:02:00Z", "platform": "2"},
        },
    )
    assert rl_resp.status_code == 429

    monkeypatch.setenv("ADMIN_API_KEY", "super-secret-admin-key")
    forbidden = test_client.post("/api/trips/FOG-ABCDEF123456/simulate", json={})
    assert forbidden.status_code == 403

    assert is_safe_webhook_url("http://hooks.example.com/alert") is False
    assert is_safe_webhook_url("https://localhost/alert") is False
    assert is_safe_webhook_url("https://169.254.169.254/latest/meta-data/") is False
    assert is_safe_webhook_url("https://127.0.0.1/alert") is False


def test_fetch_jwks_sends_custom_user_agent_and_falls_back(monkeypatch):
    import json as _json

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    public_jwk["kid"] = "ua-kid-1"
    jwks_payload = _json.dumps({"keys": [public_jwk]}).encode("utf-8")

    seen_requests: list[tuple[str, str]] = []

    class _FakeResponse:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return jwks_payload

    def _fake_urlopen(req, timeout=5):
        ua = req.get_header("User-agent") or ""
        seen_requests.append((req.full_url, ua))
        if "api.clerk.com" in req.full_url:
            raise urllib.error.HTTPError(req.full_url, 403, "Forbidden", {}, None)
        return _FakeResponse()

    import urllib.error

    monkeypatch.delenv("CLERK_JWKS_URL", raising=False)
    monkeypatch.setenv("CLERK_SECRET_KEY", "sk_test_dummy")
    monkeypatch.setenv("CLERK_ISSUER", "https://clerk.example.test")
    monkeypatch.setattr(auth, "_jwks_cache", None)
    monkeypatch.setattr(auth.urllib.request, "urlopen", _fake_urlopen)

    jwk_set = auth._fetch_jwks()
    assert jwk_set["ua-kid-1"].key_id == "ua-kid-1"
    assert len(seen_requests) == 2
    assert seen_requests[0][0] == "https://api.clerk.com/v1/jwks"
    assert seen_requests[1][0] == "https://clerk.example.test/.well-known/jwks.json"
    assert all("FogModeBackend" in ua for _, ua in seen_requests)
    monkeypatch.setattr(auth, "_jwks_cache", None)
