# 🌫️ Fog Mode

**A serverless two-leg train connection monitor that alerts you before a winter fog delay breaks your connection—and immediately suggests the next viable train.**

🔗 **Live App:** `[Insert AWS Amplify / CloudFront URL]`  
🎥 **Demo Video:** `[Insert YouTube / Loom Link]`  
🏆 **Built for:** AWS Winter Hackathon 2026

---

## 🚨 The Problem & "The Hard Part"
When taking two trains home in winter fog, a simple delay check isn't enough. **Fog Mode** solves two real-world edge cases:
1. **Patchy Train Updates:** Train GPS/status feeds often go silent in dense fog. Instead of firing false alarms or staying silent, Fog Mode tracks signal freshness and widens the uncertainty buffer when data goes stale.
2. **Variable Platform Transfers:** Changing platforms at a small junction takes 5 minutes; crossing a major hub with winter luggage can take 20+. Fog Mode dynamically calculates your personal transfer window.

---

## 🏗️ AWS Architecture

```mermaid
flowchart LR
    UI[Next.js Frontend + Fog Simulator] -->|REST API| APIGW[API Gateway]
    APIGW --> API_L[Trip & Simulator Lambda]
    API_L <--> DDB[(Amazon DynamoDB)]
    EB[Amazon EventBridge<br/>2-min Schedule] --> EVAL_L[Connection Risk Engine<br/>AWS Lambda]
    EVAL_L <--> DDB
    EVAL_L -->|State Escalation Only| SNS[Amazon SNS<br/>SMS / Email Alerts]
```

* **Amazon EventBridge:** Polls active trips every 2 minutes and handles simulated fog events.
* **AWS Lambda:** Runs the Connection Risk Engine (staleness decay, dynamic transfer buffer, and backup train matcher).
* **Amazon DynamoDB:** Stores trip legs, risk scores, data freshness timestamps, and `lastAlertState` for deduplication.
* **Amazon SNS:** Dispatches SMS/Email alerts with the next viable backup train **only** when risk escalates (no spam).

---

## 🧠 How the Risk Engine Works
Every evaluation computes a **0–100 Risk Score** and maps it to a state (`SAFE` → `WATCH` → `AT_RISK` → `MISSED`):
* **Dynamic Transfer Buffer:** `Base Station Time (5–15m)` + `Platform Change Penalty (+6m)` + `Luggage/Mobility (+0–10m)`.
* **Staleness Penalty:** If the last train update is `>15 minutes` old, the feed is flagged as `STALE` and adds `+0.5m` of uncertainty per extra minute.
* **Smart Deduplication:** SNS only fires when `riskState` escalates or when a better backup train becomes available.

---

## 🧪 Try It Live (Judge's Fog Simulator)
Because live trains may be running on time during judging, use the built-in **Fog Simulator** drawer on the dashboard:
1. Click **"Load Demo Winter Trip"** (Delhi → Kanpur → Varanasi).
2. Open the **Fog Simulator** panel and trigger:
   * `Add 20m Fog Delay`
   * `Drop GPS Signal (30m Stale)`
   * `Platform Change (PF 2 → PF 11)`
3. Watch the Risk Gauge update in real time and trigger the live **EventBridge → Lambda → SNS** alert pipeline.

---

## 🚀 Deployment & Local Setup

### Option A: Full-Stack on Vercel (Vercel Services + Upstash Redis + Vercel Schedules)
The root [vercel.json](vercel.json) configures two Vercel Services plus a periodic Python schedule:
- **`frontend`**: Next.js App Router (`frontend/`)
- **`backend`**: FastAPI (`backend/main.py`) backed by Upstash Redis (`KV_REST_API_URL` / `KV_REST_API_TOKEN`)
- **`schedules.evaluator`**: Python module schedule (`backend/jobs.py` via `vercel-schedules`) evaluating active trips periodically (`*/15 * * * *` on Hobby; up to `*/2 * * * *` on Pro/Enterprise)

```bash
vercel link
vercel integration add upstash/upstash-kv
vercel env pull .env.local --yes
vercel build
vercel --prod
```

### Option B: Deploy AWS Backend (AWS SAM)
```bash
cd backend
sam build
sam deploy --guided
```
Copy the output `ApiUrl` from the SAM deployment.

### Run Frontend Standalone
```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=<YOUR_API_URL>" > .env.local
npm run dev
```

---

## 🛠️ Tech Stack & AI Tools Used
* **Cloud & Backend:** AWS SAM, AWS Lambda (Python 3.12), Amazon DynamoDB, Amazon EventBridge, Amazon SNS, API Gateway.
* **Frontend:** Next.js (App Router), Tailwind CSS.
* **AI Development Tools:** Built collaboratively using **Claude Code** (backend & AWS SAM infrastructure) and **Google Antigravity** (frontend UI & browser testing).
*
