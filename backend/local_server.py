import sys
import os
import json
import urllib.parse
from http.server import HTTPServer, BaseHTTPRequestHandler
from unittest.mock import MagicMock

# Add backend/src to sys.path so we can import lambda handlers and risk engine
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'src'))

# In-memory mock storage: table_name -> { tripId -> item_dict }
IN_MEMORY_DB = {}

class MockTable:
    def __init__(self, table_name):
        self.table_name = table_name
        if table_name not in IN_MEMORY_DB:
            IN_MEMORY_DB[table_name] = {}

    def put_item(self, Item):
        trip_id = Item.get("tripId")
        if trip_id:
            IN_MEMORY_DB[self.table_name][trip_id] = Item
        return {"ResponseMetadata": {"HTTPStatusCode": 200}}

    def get_item(self, Key):
        trip_id = Key.get("tripId")
        item = IN_MEMORY_DB[self.table_name].get(trip_id)
        if item:
            return {"Item": item}
        return {}

    def scan(self, **kwargs):
        items = list(IN_MEMORY_DB[self.table_name].values())
        return {"Items": items}

class MockDynamoDBResource:
    def Table(self, table_name):
        return MockTable(table_name)

class MockSNSClient:
    def publish(self, TopicArn, Subject, Message):
        print("\n" + "=" * 70)
        print("🔔 [SNS ALERT TRIGGERED & PRINTED TO TERMINAL]")
        print(f"Topic ARN: {TopicArn}")
        print(f"Subject: {Subject}")
        print("-" * 70)
        print(Message)
        print("=" * 70 + "\n")
        return {"MessageId": "mock-sns-msg-id-999", "ResponseMetadata": {"HTTPStatusCode": 200}}

# Mock boto3 before importing the lambda handlers
import boto3
boto3.resource = lambda service, region_name=None, **kwargs: MockDynamoDBResource() if service == 'dynamodb' else MagicMock()
boto3.client = lambda service, region_name=None, **kwargs: MockSNSClient() if service == 'sns' else MagicMock()

# Import exact Lambda handler functions
import trips_lambda
import simulate_lambda
import evaluate_lambda

ALLOWED_ORIGIN = os.environ.get("ALLOWED_ORIGIN", "http://localhost:3000")

class FogModeLocalHandler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
        self.send_header("Access-Control-Allow-Headers", "Content-Type,Authorization")
        self.send_header("Access-Control-Allow-Methods", "OPTIONS, GET, POST")
        self.end_headers()

    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path)
        path = parsed_path.path
        query_params = urllib.parse.parse_qs(parsed_path.query)

        if path.startswith("/trips/"):
            parts = path.strip("/").split("/")
            trip_id = parts[1] if len(parts) > 1 else None

            event = {
                "httpMethod": "GET",
                "path": path,
                "rawPath": path,
                "pathParameters": {"tripId": trip_id} if trip_id else {},
                "queryStringParameters": {k: v[0] for k, v in query_params.items()},
                "headers": {h[0].lower(): h[1] for h in self.headers.items()}
            }

            response = trips_lambda.handler(event, None)
            self._send_lambda_response(response)
        else:
            self.send_error_response(404, {"error": f"Not Found: GET {path}"})

    def do_POST(self):
        parsed_path = urllib.parse.urlparse(self.path)
        path = parsed_path.path

        content_length = int(self.headers.get('Content-Length', 0))
        body_str = self.rfile.read(content_length).decode('utf-8') if content_length > 0 else "{}"

        if path == "/trips" or path == "/trips/":
            event = {
                "httpMethod": "POST",
                "path": path,
                "rawPath": path,
                "body": body_str,
                "headers": {h[0].lower(): h[1] for h in self.headers.items()}
            }
            response = trips_lambda.handler(event, None)
            self._send_lambda_response(response)

        elif "/simulate" in path:
            parts = path.strip("/").split("/")
            trip_id = parts[1] if len(parts) > 1 else None

            event = {
                "httpMethod": "POST",
                "path": path,
                "rawPath": path,
                "pathParameters": {"tripId": trip_id} if trip_id else {},
                "body": body_str,
                "headers": {h[0].lower(): h[1] for h in self.headers.items()}
            }
            response = simulate_lambda.handler(event, None)
            self._send_lambda_response(response)
        else:
            self.send_error_response(404, {"error": f"Not Found: POST {path}"})

    def _send_lambda_response(self, lambda_resp):
        status_code = lambda_resp.get("statusCode", 200)
        headers = lambda_resp.get("headers", {})
        body = lambda_resp.get("body", "")

        self.send_response(status_code)
        for k, v in headers.items():
            self.send_header(k, v)
        if "Access-Control-Allow-Origin" not in headers:
            self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
        self.end_headers()

        if isinstance(body, str):
            self.wfile.write(body.encode("utf-8"))
        else:
            self.wfile.write(json.dumps(body).encode("utf-8"))

    def send_error_response(self, status_code, err_dict):
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
        self.end_headers()
        self.wfile.write(json.dumps(err_dict).encode("utf-8"))

    def log_message(self, format, *args):
        # Clean request logging
        status = args[1] if len(args) > 1 else "?"
        print(f"[FogMode Server] {self.command} {self.path} -> Status {status}")

def run(server_class=HTTPServer, handler_class=FogModeLocalHandler, port=8000):
    server_address = ('', port)
    httpd = server_class(server_address, handler_class)
    print("=" * 70)
    print(f"🚂 Fog Mode Local Backend Server running on http://localhost:{port}")
    print(f"📦 Using In-Memory Mock DynamoDB & SNS (State persists while running)")
    print(f"📡 Endpoints active:")
    print(f"   - POST /trips")
    print(f"   - GET  /trips/{{tripId}}")
    print(f"   - POST /trips/{{tripId}}/simulate")
    print("=" * 70)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Fog Mode Local Server...")
        httpd.server_close()

if __name__ == '__main__':
    run()
