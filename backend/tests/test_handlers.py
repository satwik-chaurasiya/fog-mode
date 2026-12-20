import json
import pytest
from unittest.mock import patch, MagicMock
import sys
import os

sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), '../src')))
import trips_lambda
import simulate_lambda

@patch('trips_lambda.dynamodb')
def test_create_and_get_trip_mock(mock_dynamodb):
    mock_table = MagicMock()
    mock_dynamodb.Table.return_value = mock_table
    mock_table.put_item.return_value = {}

    create_event = {
        "requestContext": {"http": {"method": "POST"}},
        "rawPath": "/trips",
        "body": json.dumps({
            "userEmail": "test@example.com",
            "userPhone": "+919876543210",
            "station": "Kanpur Central",
            "stationSize": "major",
            "luggageLevel": "heavy",
            "leg1": {
                "trainNo": "12301",
                "scheduledArrival": "2026-12-19T10:00:00Z",
                "platform": "1"
            },
            "leg2": {
                "trainNo": "12393",
                "scheduledDeparture": "2026-12-19T10:45:00Z",
                "platform": "1"
            }
        })
    }

    res = trips_lambda.handler(create_event, None)
    assert res["statusCode"] == 201
    body = json.loads(res["body"])
    trip_id = body["tripId"]
    assert trip_id is not None
    assert body["riskState"] == "SAFE"

    mock_table.get_item.return_value = {
        "Item": {
            "tripId": trip_id,
            "userEmail": "test@example.com",
            "station": "Kanpur Central",
            "stationSize": "major",
            "luggageLevel": "heavy",
            "leg1": {"scheduledArrival": "2026-12-19T10:00:00Z", "platform": "1"},
            "leg2": {"scheduledDeparture": "2026-12-19T10:45:00Z", "platform": "1"},
            "lastUpdateTimestamp": "2026-12-19T09:00:00Z",
            "riskState": "SAFE"
        }
    }

    get_event = {
        "requestContext": {"http": {"method": "GET"}},
        "rawPath": f"/trips/{trip_id}",
        "pathParameters": {"tripId": trip_id}
    }

    res_get = trips_lambda.handler(get_event, None)
    assert res_get["statusCode"] == 200
    get_body = json.loads(res_get["body"])
    assert get_body["tripId"] == trip_id
    assert get_body["userEmail"] == "test@example.com"

@patch('simulate_lambda.sns')
@patch('simulate_lambda.dynamodb')
def test_simulate_and_sns_deduplication_mock(mock_dynamodb, mock_sns):
    mock_table = MagicMock()
    mock_dynamodb.Table.return_value = mock_table

    trip_id = "test-trip-123"
    initial_item = {
        "tripId": trip_id,
        "userEmail": "test@example.com",
        "station": "Kanpur Central",
        "stationSize": "medium",
        "luggageLevel": "light",
        "leg1": {"scheduledArrival": "2026-12-19T10:00:00Z", "platform": "1"},
        "leg2": {"scheduledDeparture": "2026-12-19T10:30:00Z", "platform": "1"},
        "lastUpdateTimestamp": "2026-12-19T09:50:00Z",
        "riskState": "SAFE",
        "lastAlertState": "SAFE"
    }
    mock_table.get_item.return_value = {"Item": initial_item}
    mock_table.put_item.return_value = {}
    mock_sns.publish.return_value = {"MessageId": "msg-123"}

    sim_event = {
        "requestContext": {"http": {"method": "POST"}},
        "rawPath": f"/trips/{trip_id}/simulate",
        "pathParameters": {"tripId": trip_id},
        "body": json.dumps({
            "delayMins": 40.0,
            "platformChange": {"leg1": "10", "leg2": "2"}
        })
    }

    res_sim = simulate_lambda.handler(sim_event, None)
    assert res_sim["statusCode"] == 200
    sim_body = json.loads(res_sim["body"])
    assert sim_body["riskState"] == "MISSED"
    assert mock_sns.publish.call_count == 1

    updated_item = sim_body.copy()
    mock_table.get_item.return_value = {"Item": updated_item}

    res_sim_2 = simulate_lambda.handler(sim_event, None)
    assert res_sim_2["statusCode"] == 200
    assert mock_sns.publish.call_count == 1
