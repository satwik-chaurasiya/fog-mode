# Project: Fog Mode (AWS Winter Hackathon)

A serverless two-leg train connection monitor that handles patchy winter fog updates and variable platform transfer times.

## Repo Structure

- `/backend`: AWS SAM (`template.yaml`) + Python/Node.js Lambda functions. (Owned by Claude Code)
- `/frontend`: Next.js + Tailwind CSS app. (Owned by Antigravity)

## Core API Contract (API Gateway)

1. `POST /trips` -> Creates a 2-leg trip in DynamoDB.
   Body: `{ userEmail, userPhone, leg1: { trainNo, scheduledArrival, platform }, leg2: { trainNo, scheduledDeparture, platform }, stationSize: "small"|"medium"|"major", luggageLevel: "light"|"heavy"|"assisted" }`
2. `GET /trips/{tripId}` -> Returns trip details, live riskScore (0-100), riskState ("SAFE"|"WATCH"|"AT_RISK"|"MISSED"), dataFreshness ("LIVE"|"STALE"), requiredTransferMins, availableBufferMins, and recommendedNextTrains[].
3. `POST /trips/{tripId}/simulate` -> Injects a mock train update (delayMins, platformChange, forceStaleMinutes) to test EventBridge -> Lambda -> SNS live.

## Risk Engine Rules ("The Hard Part")

- Base transfer time: small=5m, medium=10m, major=15m.
- Platform penalty: +6m if platforms differ; +0m if same.
- Luggage/mobility penalty: light=0m, heavy=5m, assisted=10m.
- Staleness penalty: If `lastUpdateAge > 15m`, add `(lastUpdateAge - 15) * 0.5` uncertainty minutes and flag `dataFreshness = "STALE"`.
- Alert deduplication: Only publish to SNS when `riskState` escalates (e.g., SAFE -> AT_RISK) or `recommendedNextTrains` changes.
-
