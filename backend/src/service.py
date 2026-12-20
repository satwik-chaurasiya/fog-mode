"""Domain service layer for Fog Mode trip lifecycle, simulation, and scheduled evaluation."""

from __future__ import annotations

import datetime
import json
import os
import secrets
import urllib.request
import uuid
from typing import Any

from risk_engine import calculate_risk
from schemas import is_safe_webhook_url
from storage import TripStore

STATE_HIERARCHY: dict[str, int] = {
    "SAFE": 0,
    "WATCH": 1,
    "AT_RISK": 2,
    "MISSED": 3,
}


def _utc_now(now: datetime.datetime | None = None) -> datetime.datetime:
    if now is None:
        return datetime.datetime.now(datetime.timezone.utc)
    if now.tzinfo is None:
        return now.replace(tzinfo=datetime.timezone.utc)
    return now.astimezone(datetime.timezone.utc)


def _normalize_platform(value: Any) -> str:
    text = str(value or "1").strip().upper()
    if text.startswith("PLATFORM"):
        text = text.removeprefix("PLATFORMS").removeprefix("PLATFORM").strip()
    if text.startswith("PF"):
        text = text.removeprefix("PF").strip()
    return text.lstrip("0") or text or "1"


def _mask_email(email: str) -> str:
    if not email or "@" not in email:
        return ""
    local, domain = email.split("@", 1)
    prefix = local[0] if local else "*"
    return f"{prefix}***@{domain}"


def _mask_phone(phone: str) -> str:
    if not phone:
        return ""
    if len(phone) <= 4:
        return "****"
    return f"{phone[:3]}{'*' * max(2, len(phone) - 7)}{phone[-4:]}"


def _recipient_summary(item: dict[str, Any]) -> str:
    parts = [p for p in (_mask_email(str(item.get("userEmail", ""))), _mask_phone(str(item.get("userPhone", "")))) if p]
    return " / ".join(parts)


def _recommended_signature(trains: list[dict[str, Any]] | None) -> list[str]:
    if not trains:
        return []
    return [str(t.get("trainNo", "")) for t in trains]


def _evaluate_alert_decision(
    *,
    last_alert_state: str,
    next_risk_state: str,
    prev_recs: list[dict[str, Any]],
    next_recs: list[dict[str, Any]],
) -> tuple[bool, str]:
    last_level = STATE_HIERARCHY.get(last_alert_state, 0)
    next_level = STATE_HIERARCHY.get(next_risk_state, 0)

    if next_level > last_level:
        return (
            True,
            f"Risk escalated ({last_alert_state} -> {next_risk_state}); alert dispatched with {len(next_recs)} backup options.",
        )

    if next_risk_state != "SAFE" and _recommended_signature(prev_recs) != _recommended_signature(next_recs):
        return (
            True,
            f"Backup train recommendations updated ({len(next_recs)} viable); alert dispatched.",
        )

    return (
        False,
        f"Deduplicated: state remained {next_risk_state} with unchanged backup options — duplicate alert suppressed.",
    )


def _dispatch_optional_webhook_alert(trip: dict[str, Any], reason: str) -> None:
    """Optionally notify an external HTTPS webhook (or Resend email API if configured)."""
    webhook_url = (os.environ.get("ALERT_WEBHOOK_URL") or "").strip()
    if webhook_url:
        if not is_safe_webhook_url(webhook_url):
            print("[FogMode Alert] Refused unsafe ALERT_WEBHOOK_URL target.")
        else:
            payload = json.dumps(
                {
                    "tripId": trip.get("tripId"),
                    "riskState": trip.get("riskState"),
                    "riskScore": trip.get("riskScore"),
                    "reason": reason,
                    "recommendedNextTrains": trip.get("recommendedNextTrains", []),
                }
            ).encode("utf-8")
            req = urllib.request.Request(
                webhook_url,
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=5):
                    pass
            except Exception as exc:
                print(f"[FogMode Alert] Webhook delivery failed for {trip.get('tripId')}: {exc}")

    resend_key = (os.environ.get("RESEND_API_KEY") or "").strip()
    from_email = (os.environ.get("ALERT_FROM_EMAIL") or "").strip()
    to_email = str(trip.get("userEmail") or "").strip()
    if resend_key and from_email and to_email:
        email_body = (
            f"Trip {trip.get('tripId')} escalated to {trip.get('riskState')} "
            f"(Score: {trip.get('riskScore')}/100, Freshness: {trip.get('dataFreshness')}).\n"
            f"Available buffer: {trip.get('availableBufferMins')}m | "
            f"Required window: {trip.get('requiredTransferMins')}m.\n"
        )
        recs = trip.get("recommendedNextTrains") or []
        if recs:
            email_body += "\nRecommended backup trains:\n" + "\n".join(
                f"- {t.get('trainNo')} {t.get('trainName')} (PF {t.get('platform')})"
                for t in recs
            )
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=json.dumps(
                {
                    "from": from_email,
                    "to": [to_email],
                    "subject": f"Fog Mode Alert: {trip.get('riskState')} for Trip {trip.get('tripId')}",
                    "text": email_body,
                }
            ).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {resend_key}",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=5):
                pass
        except Exception as exc:
            print(f"[FogMode Alert] Resend email delivery failed for {trip.get('tripId')}: {exc}")


def _authorize_item(
    item: dict[str, Any] | None,
    owner_id: str | None,
    *,
    is_admin: bool = False,
) -> dict[str, Any] | None:
    if not item:
        return None
    if is_admin:
        return item
    if owner_id is not None and item.get("ownerId") != owner_id:
        return None
    return item


def create_trip(
    payload: dict[str, Any],
    store: TripStore,
    now: datetime.datetime | None = None,
    owner_id: str | None = None,
) -> dict[str, Any]:
    now_dt = _utc_now(now)
    now_iso = now_dt.isoformat()
    trip_id = f"FOG-{secrets.token_urlsafe(12)}"

    leg1_in = dict(payload.get("leg1") or {})
    leg2_in = dict(payload.get("leg2") or {})
    leg1_pf = _normalize_platform(leg1_in.get("platform", "1"))
    leg2_pf = _normalize_platform(leg2_in.get("platform", "1"))

    transfer_station = (
        payload.get("transferStation")
        or payload.get("station")
        or "Kanpur Central"
    )

    trip_data: dict[str, Any] = {
        "tripId": trip_id,
        "ownerId": owner_id,
        "userEmail": payload.get("userEmail", ""),
        "userPhone": payload.get("userPhone", ""),
        "station": transfer_station,
        "originStation": payload.get("originStation") or "Origin Station",
        "transferStation": transfer_station,
        "destinationStation": payload.get("destinationStation") or "Destination",
        "leg1Name": payload.get("leg1Name") or f"Train {leg1_in.get('trainNo', '')}".strip(),
        "leg2Name": payload.get("leg2Name") or f"Train {leg2_in.get('trainNo', '')}".strip(),
        "stationSize": payload.get("stationSize", "medium"),
        "luggageLevel": payload.get("luggageLevel", "light"),
        "leg1": {
            "trainNo": str(leg1_in.get("trainNo", "")),
            "scheduledArrival": (
                leg1_in["scheduledArrival"].isoformat()
                if isinstance(leg1_in.get("scheduledArrival"), datetime.datetime)
                else leg1_in.get("scheduledArrival", now_iso)
            ),
            "delayMins": float(leg1_in.get("delayMins", 0.0)),
            "platform": leg1_pf,
            "originalPlatform": _normalize_platform(leg1_in.get("originalPlatform") or leg1_pf),
        },
        "leg2": {
            "trainNo": str(leg2_in.get("trainNo", "")),
            "scheduledDeparture": (
                leg2_in["scheduledDeparture"].isoformat()
                if isinstance(leg2_in.get("scheduledDeparture"), datetime.datetime)
                else leg2_in.get("scheduledDeparture", now_iso)
            ),
            "platform": leg2_pf,
        },
        "lastUpdateTimestamp": now_iso,
        "lastUpdatedAt": now_iso,
        "createdAt": now_iso,
        "lastAlertState": "SAFE",
    }

    risk_result = calculate_risk(trip_data, now_dt)
    trip_data.update(risk_result)
    store.save_trip(trip_data)

    initial_log = {
        "id": f"init-{int(now_dt.timestamp() * 1000)}",
        "timestamp": now_iso,
        "actionLabel": f"Trip Registered ({store.backend_name})",
        "payloadSummary": f"{trip_data['leg1']['trainNo']} -> {trip_data['leg2']['trainNo']}",
        "prevRiskState": trip_data["riskState"],
        "nextRiskState": trip_data["riskState"],
        "prevRiskScore": trip_data["riskScore"],
        "nextRiskScore": trip_data["riskScore"],
        "snsStatus": "INFO",
        "snsReason": f"Persisted in {store.backend_name} ({trip_id}). Vercel Schedule monitor active.",
        "recipientSummary": _recipient_summary(trip_data),
        "mode": "LIVE_API",
    }
    logs = store.append_log(trip_id, initial_log)
    return {**trip_data, "alertLogs": logs}


def get_trip(
    trip_id: str,
    store: TripStore,
    now: datetime.datetime | None = None,
    owner_id: str | None = None,
    *,
    is_admin: bool = False,
) -> dict[str, Any] | None:
    item = _authorize_item(store.get_trip(trip_id), owner_id, is_admin=is_admin)
    if not item:
        return None

    now_dt = _utc_now(now)
    current_risk = calculate_risk(item, now_dt)
    item.update(current_risk)
    item.setdefault("lastUpdatedAt", item.get("lastUpdateTimestamp", now_dt.isoformat()))
    logs = store.get_logs(trip_id)
    return {**item, "alertLogs": logs}


def simulate_trip(
    trip_id: str,
    payload: dict[str, Any],
    store: TripStore,
    now: datetime.datetime | None = None,
    owner_id: str | None = None,
    *,
    is_admin: bool = False,
) -> dict[str, Any] | None:
    item = _authorize_item(store.get_trip(trip_id), owner_id, is_admin=is_admin)
    if not item:
        return None

    now_dt = _utc_now(now)
    now_iso = now_dt.isoformat()

    prev_risk_state = str(item.get("riskState", "SAFE"))
    prev_risk_score = int(item.get("riskScore", 0))
    prev_recs = list(item.get("recommendedNextTrains") or [])
    last_alert_state = str(item.get("lastAlertState", "SAFE"))

    leg1 = dict(item.get("leg1") or {})
    leg2 = dict(item.get("leg2") or {})
    original_pf = _normalize_platform(leg1.get("originalPlatform", leg1.get("platform", "1")))
    leg1.setdefault("originalPlatform", original_pf)

    is_reset = bool(payload.get("reset"))
    if is_reset:
        leg1["delayMins"] = 0.0
        leg1["platform"] = original_pf
        item["lastUpdateTimestamp"] = now_iso
        item["lastUpdatedAt"] = now_iso
    else:
        delay_mins = payload.get("delayMins")
        if delay_mins is not None:
            leg1["delayMins"] = float(delay_mins)

        platform_change = payload.get("platformChange")
        if isinstance(platform_change, dict):
            if "leg1" in platform_change:
                leg1["platform"] = _normalize_platform(platform_change["leg1"])
            if "leg2" in platform_change:
                leg2["platform"] = _normalize_platform(platform_change["leg2"])
        elif isinstance(platform_change, str) and platform_change.strip():
            leg1["platform"] = _normalize_platform(platform_change)

        force_stale_mins = payload.get("forceStaleMinutes")
        if force_stale_mins is not None:
            stale_dt = now_dt - datetime.timedelta(minutes=float(force_stale_mins))
            ts = stale_dt.isoformat()
            item["lastUpdateTimestamp"] = ts
            item["lastUpdatedAt"] = ts
        elif delay_mins is not None or platform_change is not None:
            item["lastUpdateTimestamp"] = now_iso
            item["lastUpdatedAt"] = now_iso

    item["leg1"] = leg1
    item["leg2"] = leg2

    risk_result = calculate_risk(item, now_dt)
    item.update(risk_result)
    new_risk_state = str(item["riskState"])

    if is_reset:
        should_alert = False
        reason = "Simulation reset to scheduled baseline; alert deduplication state cleared."
        item["lastAlertState"] = new_risk_state
        sns_status = "INFO"
    else:
        should_alert, reason = _evaluate_alert_decision(
            last_alert_state=last_alert_state,
            next_risk_state=new_risk_state,
            prev_recs=prev_recs,
            next_recs=item.get("recommendedNextTrains") or [],
        )
        if should_alert:
            _dispatch_optional_webhook_alert(item, reason)
            item["lastAlertState"] = new_risk_state
            sns_status = "TRIGGERED"
        else:
            sns_status = "SUPPRESSED"

    store.save_trip(item)

    parts: list[str] = []
    if is_reset:
        parts.append("reset=true")
    if payload.get("delayMins") is not None:
        parts.append(f"delayMins={payload['delayMins']}")
    if payload.get("forceStaleMinutes") is not None:
        parts.append(f"forceStaleMinutes={payload['forceStaleMinutes']}")
    if payload.get("platformChange") is not None:
        parts.append(f"platformChange={payload['platformChange']}")
    if not parts:
        parts.append("heartbeat=evaluate")

    action_label = str(payload.get("actionLabel") or (
        "Reset Simulation to Baseline" if is_reset else "Fog Simulator Event"
    ))
    log_entry = {
        "id": f"sim-{int(now_dt.timestamp() * 1000)}-{uuid.uuid4().hex[:4]}",
        "timestamp": now_iso,
        "actionLabel": action_label,
        "payloadSummary": ", ".join(parts),
        "prevRiskState": prev_risk_state,
        "nextRiskState": new_risk_state,
        "prevRiskScore": prev_risk_score,
        "nextRiskScore": int(item["riskScore"]),
        "snsStatus": sns_status,
        "snsReason": reason,
        "recipientSummary": _recipient_summary(item),
        "mode": "LIVE_API",
    }
    logs = store.append_log(trip_id, log_entry)

    return {
        **item,
        "alertSent": should_alert,
        "alertReason": reason,
        "deduplicated": not should_alert,
        "alertLogs": logs,
    }


def get_trip_logs(
    trip_id: str,
    store: TripStore,
    owner_id: str | None = None,
    *,
    is_admin: bool = False,
) -> list[dict[str, Any]] | None:
    item = _authorize_item(store.get_trip(trip_id), owner_id, is_admin=is_admin)
    if not item:
        return None
    return store.get_logs(trip_id)


def get_admin_overview(store: TripStore) -> dict[str, Any]:
    """Return masked operational trip summaries for authenticated administrators."""
    trips = store.list_trips()
    summaries = [
        {
            "tripId": t.get("tripId"),
            "transferStation": t.get("transferStation"),
            "riskState": t.get("riskState"),
            "riskScore": t.get("riskScore"),
            "dataFreshness": t.get("dataFreshness"),
            "lastUpdatedAt": t.get("lastUpdatedAt"),
            "recipient": _recipient_summary(t),
        }
        for t in trips[:100]
    ]
    return {
        "storage": store.backend_name,
        "activeTripCount": len(trips),
        "trips": summaries,
    }


def evaluate_all_trips(
    store: TripStore,
    now: datetime.datetime | None = None,
    execution_id: str | None = None,
    scheduled_at: datetime.datetime | None = None,
) -> dict[str, Any]:
    if execution_id and not store.claim_execution(execution_id):
        return {
            "skipped": True,
            "reason": "duplicate_execution",
            "executionId": execution_id,
            "evaluatedCount": 0,
            "alertCount": 0,
        }

    now_dt = _utc_now(now)
    now_iso = now_dt.isoformat()
    trips = store.list_trips()

    evaluated_count = 0
    alert_count = 0

    for item in trips:
        trip_id = item.get("tripId")
        if not trip_id:
            continue

        prev_risk_state = str(item.get("riskState", "SAFE"))
        prev_risk_score = int(item.get("riskScore", 0))
        prev_recs = list(item.get("recommendedNextTrains") or [])
        last_alert_state = str(item.get("lastAlertState", prev_risk_state))

        risk_result = calculate_risk(item, now_dt)
        item.update(risk_result)
        new_risk_state = str(item["riskState"])
        evaluated_count += 1

        should_alert, reason = _evaluate_alert_decision(
            last_alert_state=last_alert_state,
            next_risk_state=new_risk_state,
            prev_recs=prev_recs,
            next_recs=item.get("recommendedNextTrains") or [],
        )

        if should_alert:
            _dispatch_optional_webhook_alert(item, reason)
            item["lastAlertState"] = new_risk_state
            alert_count += 1

        if should_alert or new_risk_state != prev_risk_state:
            sched_note = (
                f"scheduledAt={scheduled_at.isoformat()}"
                if scheduled_at
                else "scheduled=poll"
            )
            store.append_log(
                str(trip_id),
                {
                    "id": f"sched-{int(now_dt.timestamp() * 1000)}-{uuid.uuid4().hex[:4]}",
                    "timestamp": now_iso,
                    "actionLabel": "Vercel Schedule Risk Evaluation",
                    "payloadSummary": sched_note,
                    "prevRiskState": prev_risk_state,
                    "nextRiskState": new_risk_state,
                    "prevRiskScore": prev_risk_score,
                    "nextRiskScore": int(item["riskScore"]),
                    "snsStatus": "TRIGGERED" if should_alert else "SUPPRESSED",
                    "snsReason": reason,
                    "recipientSummary": _recipient_summary(item),
                    "mode": "LIVE_API",
                },
            )

        store.save_trip(item)

    return {
        "skipped": False,
        "executionId": execution_id,
        "evaluatedCount": evaluated_count,
        "alertCount": alert_count,
    }
