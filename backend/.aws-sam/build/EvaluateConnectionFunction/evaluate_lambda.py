import json
import os
import datetime
import boto3
from risk_engine import calculate_risk

region = os.environ.get('AWS_DEFAULT_REGION', 'us-east-1')
dynamodb = boto3.resource('dynamodb', region_name=region)
sns = boto3.client('sns', region_name=region)

table_name = os.environ.get('TABLE_NAME', 'FogModeTrips')
sns_topic_arn = os.environ.get('SNS_TOPIC_ARN', '')
table = dynamodb.Table(table_name)

def handler(event, context):
    print("EvaluateConnectionLambda triggered by EventBridge:", json.dumps(event))

    try:
        response = table.scan()
        items = response.get("Items", [])

        while "LastEvaluatedKey" in response:
            response = table.scan(ExclusiveStartKey=response["LastEvaluatedKey"])
            items.extend(response.get("Items", []))

        now_dt = datetime.datetime.now(datetime.timezone.utc)
        evaluated_count = 0
        alert_count = 0

        state_hierarchy = {"SAFE": 0, "WATCH": 1, "AT_RISK": 2, "MISSED": 3}

        for item in items:
            trip_id = item.get("tripId")
            if not trip_id:
                continue

            old_risk_state = item.get("riskState", "SAFE")
            last_alert_state = item.get("lastAlertState", old_risk_state)

            risk_result = calculate_risk(item, now_dt)
            new_risk_state = risk_result["riskState"]

            item.update(risk_result)
            evaluated_count += 1

            old_level = state_hierarchy.get(last_alert_state, 0)
            new_level = state_hierarchy.get(new_risk_state, 0)

            should_alert = False
            if new_level > old_level:
                should_alert = True

            if should_alert and sns_topic_arn:
                message = (
                    f"🚨 FOG MODE SCHEDULED ALERT: Trip {trip_id} Risk Escalated to {new_risk_state}!\n"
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
                    alert_count += 1
                except Exception as sns_err:
                    print(f"Failed to publish SNS alert for trip {trip_id}:", str(sns_err))

            table.put_item(Item=item)

        print(f"Successfully evaluated {evaluated_count} trips. Sent {alert_count} alerts.")
        return {
            "statusCode": 200,
            "body": json.dumps({
                "message": "Evaluation complete",
                "evaluatedCount": evaluated_count,
                "alertCount": alert_count
            })
        }

    except Exception as e:
        print("Error in EvaluateConnectionLambda:", str(e))
        raise e
