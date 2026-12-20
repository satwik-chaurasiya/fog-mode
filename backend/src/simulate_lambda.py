import json
import os
import datetime
from decimal import Decimal
import boto3
from risk_engine import calculate_risk, float_to_decimal, decimal_to_float

region = os.environ.get('AWS_DEFAULT_REGION', 'us-east-1')
dynamodb = boto3.resource('dynamodb', region_name=region)
sns = boto3.client('sns', region_name=region)

def cors_headers():
    allowed_origin = os.environ.get("ALLOWED_ORIGIN", "http://localhost:3000")
    return {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": allowed_origin,
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
        "Access-Control-Allow-Methods": "OPTIONS,POST",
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
    sns_topic_arn = os.environ.get('SNS_TOPIC_ARN', '')
    table = dynamodb.Table(table_name)

    http_method = event.get("requestContext", {}).get("http", {}).get("method") or event.get("httpMethod")
    print(f"Simulate handler invoked: {http_method}")
    if http_method == "OPTIONS":
        return {
            "statusCode": 200,
            "headers": cors_headers(),
            "body": json_dumps({"message": "OK"})
        }

    try:
        path_params = event.get("pathParameters") or {}
        trip_id = path_params.get("tripId")
        if not trip_id:
            path = event.get("rawPath") or event.get("path") or ""
            parts = path.strip("/").split("/")
            if len(parts) >= 2:
                trip_id = parts[1]

        if not trip_id:
            return {
                "statusCode": 400,
                "headers": cors_headers(),
                "body": json_dumps({"error": "Missing tripId in path"})
            }

        body_str = event.get("body", "{}")
        body = json.loads(body_str) if body_str else {}

        response = table.get_item(Key={"tripId": trip_id})
        item = response.get("Item")
        if not item:
            return {
                "statusCode": 404,
                "headers": cors_headers(),
                "body": json_dumps({"error": f"Trip {trip_id} not found"})
            }

        item = decimal_to_float(item)

        delay_mins = body.get("delayMins")
        if delay_mins is not None:
            if "leg1" not in item:
                item["leg1"] = {}
            item["leg1"]["delayMins"] = float(delay_mins)

        platform_change = body.get("platformChange")
        if platform_change and isinstance(platform_change, dict):
            if "leg1" not in item:
                item["leg1"] = {}
            if "leg2" not in item:
                item["leg2"] = {}
            if "leg1" in platform_change:
                item["leg1"]["platform"] = str(platform_change["leg1"])
            if "leg2" in platform_change:
                item["leg2"]["platform"] = str(platform_change["leg2"])

        force_stale_mins = body.get("forceStaleMinutes")
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        if force_stale_mins is not None:
            stale_dt = now_dt - datetime.timedelta(minutes=float(force_stale_mins))
            item["lastUpdateTimestamp"] = stale_dt.isoformat()
        else:
            item["lastUpdateTimestamp"] = now_dt.isoformat()

        old_risk_state = item.get("riskState", "SAFE")
        risk_result = calculate_risk(item, now_dt)
        item.update(risk_result)
        new_risk_state = item["riskState"]

        state_hierarchy = {"SAFE": 0, "WATCH": 1, "AT_RISK": 2, "MISSED": 3}
        old_level = state_hierarchy.get(old_risk_state, 0)
        new_level = state_hierarchy.get(new_risk_state, 0)

        last_alert_state = item.get("lastAlertState", "SAFE")
        last_alert_level = state_hierarchy.get(last_alert_state, 0)

        should_alert = False
        if new_level > last_alert_level:
            should_alert = True

        if should_alert and sns_topic_arn:
            message = (
                f"🚨 FOG MODE ALERT: Trip {trip_id} Risk Escalated to {new_risk_state}!\n"
                f"Risk Score: {item['riskScore']}/100\n"
                f"Data Freshness: {item['dataFreshness']}\n"
                f"Available Buffer: {item['availableBufferMins']} mins (Required: {item['requiredTransferMins']} mins)\n"
            )
            if item.get("recommendedNextTrains"):
                message += f"Recommended Backup Trains:\n"
                for train in item["recommendedNextTrains"]:
                    message += f"- Train {train['trainNo']} ({train['trainName']}) dep {train['scheduledDeparture']} from PF {train['platform']}\n"

            try:
                sns.publish(
                    TopicArn=sns_topic_arn,
                    Subject=f"Fog Mode Alert: {new_risk_state} for Trip {trip_id}",
                    Message=message
                )
                item["lastAlertState"] = new_risk_state
            except Exception as sns_err:
                print("Failed to publish SNS alert:", str(sns_err))

        table.put_item(Item=float_to_decimal(item))

        return {
            "statusCode": 200,
            "headers": cors_headers(),
            "body": json_dumps(item)
        }

    except Exception as e:
        print("Error in simulation handler:", repr(e))
        return {
            "statusCode": 500,
            "headers": cors_headers(),
            "body": json_dumps({"error": "Internal server error"})
        }
