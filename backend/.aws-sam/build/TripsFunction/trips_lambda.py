import json
import os
import uuid
import datetime
from decimal import Decimal
import boto3
from risk_engine import calculate_risk, float_to_decimal, decimal_to_float

region = os.environ.get('AWS_DEFAULT_REGION', 'us-east-1')
dynamodb = boto3.resource('dynamodb', region_name=region)

def cors_headers():
    allowed_origin = os.environ.get("ALLOWED_ORIGIN", "http://localhost:3000")
    return {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": allowed_origin,
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
        "Access-Control-Allow-Methods": "OPTIONS,GET,POST",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
    }

def json_dumps(obj):
    def default(o):
        if isinstance(o, Decimal):
            return float(o) if '.' in str(o) else int(o)
        raise TypeError(f"Object of type {type(o).__name__} is not JSON serializable")
    return json.dumps(decimal_to_float(obj), default=default)

def handler(event, context):
    table_name = os.environ.get('TABLE_NAME', 'FogModeTrips')
    table = dynamodb.Table(table_name)

    http_method = event.get("requestContext", {}).get("http", {}).get("method") or event.get("httpMethod")
    path = event.get("rawPath") or event.get("path") or ""
    print(f"Trips handler invoked: {http_method} {path}")

    if http_method == "OPTIONS":
        return {
            "statusCode": 200,
            "headers": cors_headers(),
            "body": json_dumps({"message": "OK"})
        }

    try:
        if http_method == "POST" and ("/trips" in path):
            body_str = event.get("body", "{}")
            body = json.loads(body_str) if body_str else {}

            trip_id = str(uuid.uuid4())
            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

            trip_data = {
                "tripId": trip_id,
                "userEmail": body.get("userEmail", ""),
                "userPhone": body.get("userPhone", ""),
                "station": body.get("station", "Kanpur Central"),
                "stationSize": body.get("stationSize", "medium"),
                "luggageLevel": body.get("luggageLevel", "light"),
                "leg1": body.get("leg1", {}),
                "leg2": body.get("leg2", {}),
                "lastUpdateTimestamp": now_iso,
                "createdAt": now_iso,
                "lastAlertState": "SAFE"
            }

            risk_result = calculate_risk(trip_data)
            trip_data.update(risk_result)

            item_to_store = float_to_decimal(trip_data)
            table.put_item(Item=item_to_store)

            return {
                "statusCode": 201,
                "headers": cors_headers(),
                "body": json_dumps(trip_data)
            }

        elif http_method == "GET" and ("/trips/" in path):
            path_params = event.get("pathParameters") or {}
            trip_id = path_params.get("tripId")
            if not trip_id:
                parts = path.strip("/").split("/")
                if len(parts) >= 2:
                    trip_id = parts[1]

            if not trip_id:
                return {
                    "statusCode": 400,
                    "headers": cors_headers(),
                    "body": json_dumps({"error": "Missing tripId in path"})
                }

            response = table.get_item(Key={"tripId": trip_id})
            item = response.get("Item")

            if not item:
                return {
                    "statusCode": 404,
                    "headers": cors_headers(),
                    "body": json_dumps({"error": f"Trip {trip_id} not found"})
                }

            item = decimal_to_float(item)
            current_risk = calculate_risk(item)
            item.update(current_risk)

            return {
                "statusCode": 200,
                "headers": cors_headers(),
                "body": json_dumps(item)
            }

        else:
            return {
                "statusCode": 404,
                "headers": cors_headers(),
                "body": json_dumps({"error": f"Not Found: {http_method} {path}"})
            }

    except Exception as e:
        print("Error processing request:", repr(e))
        return {
            "statusCode": 500,
            "headers": cors_headers(),
            "body": json_dumps({"error": "Internal server error"})
        }
