import os
import pytest
import boto3
from moto import mock_aws

@pytest.fixture(autouse=True)
def aws_credentials():
    os.environ["AWS_ACCESS_KEY_ID"] = "testing"
    os.environ["AWS_SECRET_ACCESS_KEY"] = "testing"
    os.environ["AWS_DEFAULT_REGION"] = "us-east-1"
    os.environ["TABLE_NAME"] = "FogModeTrips"
    os.environ["SNS_TOPIC_ARN"] = "arn:aws:sns:us-east-1:123456789012:FogModeAlerts"

@pytest.fixture
def mock_aws_services():
    with mock_aws():
        dynamodb = boto3.resource('dynamodb', region_name='us-east-1')
        dynamodb.create_table(
            TableName='FogModeTrips',
            KeySchema=[{'AttributeName': 'tripId', 'KeyType': 'HASH'}],
            AttributeDefinitions=[{'AttributeName': 'tripId', 'AttributeType': 'S'}],
            BillingMode='PAY_PER_REQUEST'
        )

        sns = boto3.client('sns', region_name='us-east-1')
        sns.create_topic(Name='FogModeAlerts')

        yield
