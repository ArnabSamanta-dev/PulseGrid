# PulseGrid

**Autonomous Crash Telemetry, Multilingual Voice Triage & Capability-Matched Trauma Dispatch**

PulseGrid is an end-to-end emergency crash response platform that eliminates the "Golden Hour" coordination gap between highway/two-wheeler crash sites, bystanders, ambulances, and trauma-capable hospitals.

---

## 1. Problem Statement & Road Crash Severity Context

- India records over **480,000 road crashes** and **172,000+ fatalities annually** (MoRTH 2024 crash severity trends), with **two-wheelers and highway corridors** accounting for the highest share of fatal head and cervical-spine trauma.
- **Three critical failure modes** delay survival during the first 15 minutes:
  1. **Unconscious / lone-rider silence:** Victims ejected in nighttime or highway crashes cannot unlock a phone or dial 108/112.
  2. **Wrong-hospital routing ("clinic hopping"):** Ambulances frequently transport severe trauma victims to the geographically closest clinic lacking a **CT Scan**, **Neuro ICU**, or **O-Negative blood**, forcing fatal secondary transfers.
  3. **Language & noise barriers:** Panicked bystanders speak regional or code-mixed languages (Hindi, Hinglish, Bengali, Odia-accented English) that traditional IVR dispatchers fail to structure quickly.

---

## 2. System Architecture & Data Flow

```text
[Victim Device (/sentinel)]
  ├── GPS + DeviceMotionEvent (>= 4.0G) + Kinematics False-Alarm Filter (< 15 km/h ignored)
  ├── 15-Second Night Strobe Beacon + Web Audio Siren (Cancelable if conscious)
  └── Speakerphone Bystander Mode (30s Silence Auto-Escalation / Multilingual Voice)
          │
          ▼  POST /api/impact  &  POST /api/incidents/{id}/triage-voice
[FastAPI Backend (/backend)]
  ├── 1. Gnani.ai Multilingual STT/TTS (services/gnani.py)
  ├── 2. Primary LLM Triage: Prune SDK Gateway (gemini-3.5-flash-lite, 8s timeout)
  ├── 3. Open-Weight Fallback: Featherless AI (Qwen/Qwen2.5-72B-Instruct)
  ├── 4. Offline Fail-Safe: Deterministic ATLS Kinematics Engine (engine/kinematics.py)
  └── 5. Capability Hospital Matcher + 2-km Good Samaritan Radar (engine/dispatch.py)
          │
          ▼  Supabase PostgreSQL + Realtime (incidents, hospitals, active_helpers)
[Live Dashboards (/frontend — Next.js 15 + Tailwind + Leaflet)]
  ├── /command : Live SOS Cards, Trauma Corridor Map, Bypassed Clinics, ER Checklist, EMT Audio
  ├── /radar   : 2.0-km Geo-Fence Map, Alerted Responders & Section 134A Good Samaritan Pass
  └── /validation : 15-Case Adaption Synthetic Multilingual Crash Benchmark
```

---

## 3. Why Open-Weight Inference (Featherless AI) Alongside Guardrailed Routing (Prune)

Emergency trauma triage handles **graphic, high-stakes medical descriptions** (e.g., severe head bleeding, unconsciousness, multi-victim ejections) under strict latency budgets:

- **Prune Gateway (`gemini-3.5-flash-lite`)** serves as the low-latency primary extractor with structured JSON output and gateway telemetry.
- **Featherless AI (`Qwen/Qwen2.5-72B-Instruct`)** provides **uncensored, open-weight clinical resilience**: if a commercial model times out (> 8.0s), hits rate limits, or triggers a false-positive safety refusal on graphic injury descriptions, PulseGrid transparently routes the exact same trauma prompt to `Qwen2.5-72B-Instruct` via Featherless AI's OpenAI-compatible API.
- **Deterministic ATLS Fail-Safe**: If all external networks are unreachable, `engine/ai_triage.py` + `engine/kinematics.py` guarantee zero-downtime trauma scoring and hospital matching.

---

## 4. Local Setup & Environment Configuration

### Prerequisites
- **Node.js** 20+ & **npm**
- **Python** 3.11+
- A **Supabase** project with PostgreSQL & Realtime enabled

### Step 1: Database Migrations
Run the SQL migrations in order inside your **Supabase SQL Editor**:
1. `supabase/schema.sql`
2. `supabase/phase2_migration.sql`
3. `supabase/phase3_migration.sql`

### Step 2: Backend Environment (`/backend`)
Copy `backend/.env.example` to `backend/.env` and fill in your keys:
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (kept strictly server-side)
- `PRUNE_API_KEY`
- `FEATHERLESS_API_KEY`
- `GNANI_API_KEY`
- `ALLOWED_ORIGINS` (e.g. `http://localhost:3000`)

Install dependencies and start FastAPI:
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
.\.venv\Scripts\uvicorn main:app --reload --port 8000
```

### Step 3: Frontend Environment (`/frontend`)
Copy `frontend/.env.example` to `frontend/.env.local` and fill in:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_API_URL` (defaults to `http://localhost:8000`)

Install dependencies and start Next.js:
```powershell
cd frontend
npm install
npm run dev
```

Open:
- `http://localhost:3000/sentinel` — Victim Beacon, Strobe Countdown & Speakerphone Triage
- `http://localhost:3000/command` — Hospital & Ambulance Command Dashboard + Corridor Map
- `http://localhost:3000/radar` — 2-km Good Samaritan Radar & Legal Verification Pass
- `http://localhost:3000/validation` — 15-Case Adaption Synthetic Validation Benchmark
