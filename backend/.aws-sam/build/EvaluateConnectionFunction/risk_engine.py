import datetime
import math
from decimal import Decimal

BACKUP_TRAINS_DATASET = {
    "Kanpur Central": [
        {"trainNo": "12452", "trainName": "Shram Sadhan Express", "destination": "New Delhi", "departureOffsetHours": 1.5, "estimatedWaitMins": 45, "platform": "3"},
        {"trainNo": "12394", "trainName": "Sampoorna Kranti Exp", "destination": "Patna", "departureOffsetHours": 2.0, "estimatedWaitMins": 60, "platform": "2"},
        {"trainNo": "12556", "trainName": "Gorakhdham Express", "destination": "Gorakhpur", "departureOffsetHours": 2.5, "estimatedWaitMins": 75, "platform": "5"},
        {"trainNo": "12417", "trainName": "Prayagraj Express", "destination": "New Delhi", "departureOffsetHours": 3.0, "estimatedWaitMins": 90, "platform": "1"},
        {"trainNo": "12034", "trainName": "Kanpur Shatabdi", "destination": "New Delhi", "departureOffsetHours": 3.5, "estimatedWaitMins": 105, "platform": "4"}
    ],
    "New Delhi": [
        {"trainNo": "12302", "trainName": "Howrah Rajdhani", "destination": "Kolkata", "departureOffsetHours": 1.0, "estimatedWaitMins": 30, "platform": "1"},
        {"trainNo": "12556", "trainName": "Gorakhdham Express", "destination": "Gorakhpur", "departureOffsetHours": 2.0, "estimatedWaitMins": 60, "platform": "12"},
        {"trainNo": "12952", "trainName": "Mumbai Rajdhani", "destination": "Mumbai", "departureOffsetHours": 2.5, "estimatedWaitMins": 75, "platform": "2"}
    ],
    "Varanasi": [
        {"trainNo": "12393", "trainName": "Sampoorna Kranti Exp", "destination": "New Delhi", "departureOffsetHours": 1.5, "estimatedWaitMins": 45, "platform": "1"},
        {"trainNo": "12435", "trainName": "Rajdhani Express", "destination": "New Delhi", "departureOffsetHours": 2.5, "estimatedWaitMins": 75, "platform": "3"}
    ]
}

def float_to_decimal(val):
    if isinstance(val, float):
        return Decimal(str(val))
    if isinstance(val, dict):
        return {k: float_to_decimal(v) for k, v in val.items()}
    if isinstance(val, list):
        return [float_to_decimal(v) for v in val]
    return val

def decimal_to_float(val):
    if isinstance(val, Decimal):
        return float(val) if '.' in str(val) else int(val)
    if isinstance(val, dict):
        return {k: decimal_to_float(v) for k, v in val.items()}
    if isinstance(val, list):
        return [decimal_to_float(v) for v in val]
    return val

def get_backup_trains(station, reference_time=None):
    if not station:
        station = "Kanpur Central"

    trains = BACKUP_TRAINS_DATASET.get(station, BACKUP_TRAINS_DATASET["Kanpur Central"])
    if not reference_time:
        reference_time = datetime.datetime.now(datetime.timezone.utc)

    results = []
    for t in trains:
        dep_time = reference_time + datetime.timedelta(hours=t["departureOffsetHours"])
        results.append({
            "trainNo": t["trainNo"],
            "trainName": t["trainName"],
            "destination": t["destination"],
            "scheduledDeparture": dep_time.isoformat(),
            "departureTime": dep_time.isoformat(),
            "estimatedWaitMins": t["estimatedWaitMins"],
            "headwayMins": t["estimatedWaitMins"],
            "platform": t["platform"],
            "reliabilityTag": "High Fog Punctuality",
            "seatsStatus": "Available",
            "viable": True,
        })
    return results[:2]

def calculate_risk(trip_data, current_time=None):
    # Convert incoming dynamo decimals if any
    trip_data = decimal_to_float(trip_data)

    if not current_time:
        current_time = datetime.datetime.now(datetime.timezone.utc)

    station_size = trip_data.get("stationSize", "medium").lower()
    luggage_level = trip_data.get("luggageLevel", "light").lower()

    leg1 = trip_data.get("leg1", {})
    leg2 = trip_data.get("leg2", {})

    base_transfer_map = {"small": 5, "medium": 10, "major": 15}
    base_transfer = base_transfer_map.get(station_size, 10)

    leg1_platform = str(leg1.get("platform", "1"))
    leg2_platform = str(leg2.get("platform", "1"))
    platform_penalty = 6 if leg1_platform != leg2_platform else 0

    luggage_penalty_map = {"light": 0, "heavy": 5, "assisted": 10}
    luggage_penalty = luggage_penalty_map.get(luggage_level, 0)

    required_transfer_mins = base_transfer + platform_penalty + luggage_penalty

    last_update_str = trip_data.get("lastUpdateTimestamp")
    last_update_age_mins = 0
    if last_update_str:
        try:
            if isinstance(last_update_str, str):
                last_update_dt = datetime.datetime.fromisoformat(last_update_str.replace("Z", "+00:00"))
            else:
                last_update_dt = last_update_str
            age_delta = current_time - last_update_dt
            last_update_age_mins = max(0, age_delta.total_seconds() / 60.0)
        except Exception:
            last_update_age_mins = 0

    if last_update_age_mins > 15:
        data_freshness = "STALE"
        staleness_penalty = (last_update_age_mins - 15) * 0.5
    else:
        data_freshness = "LIVE"
        staleness_penalty = 0.0

    try:
        leg1_sched_arr_str = leg1.get("scheduledArrival")
        leg1_sched_dt = datetime.datetime.fromisoformat(leg1_sched_arr_str.replace("Z", "+00:00")) if leg1_sched_arr_str else current_time
    except Exception:
        leg1_sched_dt = current_time

    leg1_delay_mins = float(leg1.get("delayMins", 0.0))
    leg1_actual_arr_dt = leg1_sched_dt + datetime.timedelta(minutes=leg1_delay_mins)

    try:
        leg2_sched_dep_str = leg2.get("scheduledDeparture")
        leg2_sched_dep_dt = datetime.datetime.fromisoformat(leg2_sched_dep_str.replace("Z", "+00:00")) if leg2_sched_dep_str else (current_time + datetime.timedelta(hours=1))
    except Exception:
        leg2_sched_dep_dt = current_time + datetime.timedelta(hours=1)

    available_buffer_delta = leg2_sched_dep_dt - leg1_actual_arr_dt
    available_buffer_mins = available_buffer_delta.total_seconds() / 60.0

    effective_buffer_mins = available_buffer_mins - staleness_penalty
    buffer_diff = effective_buffer_mins - required_transfer_mins

    if available_buffer_mins <= 0 or effective_buffer_mins <= 0:
        risk_score = 95
        risk_state = "MISSED"
    elif buffer_diff < 0:
        deficit_ratio = min(1.0, abs(buffer_diff) / max(1.0, required_transfer_mins))
        risk_score = int(41 + deficit_ratio * 39)
        risk_state = "AT_RISK"
    elif buffer_diff < 15:
        margin_ratio = buffer_diff / 15.0
        risk_score = int(40 - margin_ratio * 24)
        risk_state = "WATCH"
    else:
        risk_score = max(0, int(15 - min(15, (buffer_diff - 15) / 10.0)))
        risk_state = "SAFE"

    if data_freshness == "STALE" and risk_state == "SAFE":
        risk_state = "WATCH"
        risk_score = max(risk_score, 25)
    elif data_freshness == "STALE" and risk_state == "WATCH":
        risk_score = min(79, risk_score + 10)

    recommended_next_trains = []
    if risk_state in ["AT_RISK", "MISSED"]:
        station_name = trip_data.get("station", "Kanpur Central")
        recommended_next_trains = get_backup_trains(station_name, current_time)

    return {
        "riskScore": int(risk_score),
        "riskState": risk_state,
        "dataFreshness": data_freshness,
        "requiredTransferMins": int(required_transfer_mins),
        "availableBufferMins": round(available_buffer_mins, 1),
        "effectiveBufferMins": round(effective_buffer_mins, 1),
        "lastUpdateAgeMins": round(last_update_age_mins, 1),
        "recommendedNextTrains": recommended_next_trains
    }
