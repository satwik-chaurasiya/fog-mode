import datetime
import pytest
import sys
import os

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '../src')))
from risk_engine import calculate_risk, get_backup_trains

def test_normal_delay_safe():
    now = datetime.datetime(2026, 12, 19, 10, 0, 0, tzinfo=datetime.timezone.utc)
    trip_data = {
        "stationSize": "medium", # 10m base
        "luggageLevel": "light", # 0m
        "leg1": {
            "scheduledArrival": "2026-12-19T10:30:00Z",
            "delayMins": 5.0,
            "platform": "1"
        },
        "leg2": {
            "scheduledDeparture": "2026-12-19T11:30:00Z",
            "platform": "1" # same platform -> 0m penalty
        },
        "lastUpdateTimestamp": "2026-12-19T10:00:00Z" # 0m stale age
    }

    result = calculate_risk(trip_data, current_time=now)
    assert result["riskState"] == "SAFE"
    assert result["dataFreshness"] == "LIVE"
    assert result["requiredTransferMins"] == 10
    assert result["availableBufferMins"] == 55.0

def test_platform_change_penalty():
    now = datetime.datetime(2026, 12, 19, 10, 0, 0, tzinfo=datetime.timezone.utc)
    trip_data = {
        "stationSize": "major", # 15m base
        "luggageLevel": "heavy", # 5m
        "leg1": {
            "scheduledArrival": "2026-12-19T10:30:00Z",
            "delayMins": 0.0,
            "platform": "1"
        },
        "leg2": {
            "scheduledDeparture": "2026-12-19T11:00:00Z", # 30 min buffer
            "platform": "12" # different platform -> +6m penalty
        },
        "lastUpdateTimestamp": "2026-12-19T10:00:00Z"
    }

    result = calculate_risk(trip_data, current_time=now)
    assert result["requiredTransferMins"] == 26
    assert result["riskState"] == "WATCH"

def test_stale_gps_signal():
    now = datetime.datetime(2026, 12, 19, 10, 30, 0, tzinfo=datetime.timezone.utc)
    trip_data = {
        "stationSize": "small", # 5m base
        "luggageLevel": "light", # 0m
        "leg1": {
            "scheduledArrival": "2026-12-19T10:40:00Z",
            "delayMins": 10.0,
            "platform": "2"
        },
        "leg2": {
            "scheduledDeparture": "2026-12-19T11:00:00Z",
            "platform": "2"
        },
        "lastUpdateTimestamp": "2026-12-19T09:50:00Z" # 40 mins ago -> 40m age > 15m -> STALE
    }

    result = calculate_risk(trip_data, current_time=now)
    assert result["dataFreshness"] == "STALE"
    assert result["lastUpdateAgeMins"] == 40.0

def test_at_risk_and_backup_trains():
    now = datetime.datetime(2026, 12, 19, 10, 0, 0, tzinfo=datetime.timezone.utc)
    trip_data = {
        "station": "Kanpur Central",
        "stationSize": "major", # 15m
        "luggageLevel": "assisted", # 10m -> 25m required
        "leg1": {
            "scheduledArrival": "2026-12-19T10:30:00Z",
            "delayMins": 25.0,
            "platform": "1"
        },
        "leg2": {
            "scheduledDeparture": "2026-12-19T11:10:00Z",
            "platform": "6"
        },
        "lastUpdateTimestamp": "2026-12-19T10:00:00Z"
    }

    result = calculate_risk(trip_data, current_time=now)
    assert result["riskState"] in ["AT_RISK", "MISSED"]
    assert len(result["recommendedNextTrains"]) == 2
    assert "trainNo" in result["recommendedNextTrains"][0]
