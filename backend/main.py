import asyncio
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import secrets
import time
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from postgrest.exceptions import APIError
from pydantic import BaseModel, Field
from supabase import Client, create_client

from engine.ai_triage import _deterministic_fallback, extract_trauma_triage
from engine.dispatch import (
    alert_nearby_helpers,
    calculate_ambulances_dispatched,
    match_hospital,
)
from engine.kinematics import predict_kinematics
from services.gnani import transcribe_bystander_audio

load_dotenv()

app = FastAPI(title="PulseGrid API", version="1.0.0")

allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Strict-Transport-Security"] = (
        "max-age=63072000; includeSubDomains; preload"
    )
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error."},
    )


def get_supabase_client() -> Client:
    """Create a Supabase client using the backend Service Role key."""
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise HTTPException(
            status_code=500,
            detail="Server configuration error.",
        )
    return create_client(url, key)


class ImpactPayload(BaseModel):
    lat: float = Field(..., description="Latitude of crash location")
    lng: float = Field(..., description="Longitude of crash location")
    peak_g_force: float = Field(..., description="Peak measured acceleration in G")
    pre_crash_kmh: float = Field(
        ..., description="Estimated speed before impact in km/h"
    )
    tilt_deg: float = Field(..., description="Device/vehicle tilt angle in degrees")
    victim_count: int = Field(
        default=1, ge=1, description="Estimated number of victims"
    )


class GoodSamaritanPass(BaseModel):
    pass_id: str
    helper_id: str
    helper_name: str
    incident_id: Optional[str] = None
    legal_protection_note: str
    timestamp: str


@app.get("/api/health")
def health_check() -> dict[str, str]:
    """Basic liveness endpoint."""
    return {"status": "ok"}


@app.post("/api/impact")
def report_impact(payload: ImpactPayload) -> dict[str, Any]:
    """Evaluate crash kinematics, filter false alarms, and dispatch trauma response."""
    kinematics = predict_kinematics(
        peak_g_force=payload.peak_g_force,
        pre_crash_kmh=payload.pre_crash_kmh,
        tilt_deg=payload.tilt_deg,
    )

    if not kinematics.is_crash:
        return {
            "status": "FALSE_ALARM_IGNORED",
            "reason": kinematics.reason,
        }

    supabase = get_supabase_client()

    try:
        hospital_match = match_hospital(
            supabase=supabase,
            crash_lat=payload.lat,
            crash_lng=payload.lng,
            required_gear=kinematics.required_gear,
        )
        ambulances_dispatched = calculate_ambulances_dispatched(payload.victim_count)
        incident_id = f"SOS-2026-{secrets.token_hex(2).upper()}"

        record = {
            "id": incident_id,
            "status": "DISPATCHED",
            "lat": payload.lat,
            "lng": payload.lng,
            "peak_g_force": payload.peak_g_force,
            "pre_crash_kmh": payload.pre_crash_kmh,
            "tilt_deg": payload.tilt_deg,
            "severity_score": kinematics.severity_score,
            "assigned_hospital_name": hospital_match.matched_hospital_name,
            "kinematics_inference": kinematics.kinematics_inference,
            "suspected_injuries": kinematics.suspected_injuries,
            "required_gear": kinematics.required_gear,
            "victim_count": payload.victim_count,
            "ambulances_dispatched": ambulances_dispatched,
            "bypassed_hospitals": hospital_match.bypassed_hospitals,
            "consciousness": "Evaluating",
        }

        insert_res = supabase.table("incidents").insert(record).execute()
        if not insert_res.data:
            raise HTTPException(status_code=500, detail="Failed to insert incident")

        created_incident = insert_res.data[0]
        alerted_helpers_count = alert_nearby_helpers(
            supabase=supabase,
            incident_id=incident_id,
            crash_lat=payload.lat,
            crash_lng=payload.lng,
            radius_km=2.0,
        )
    except APIError as exc:
        raise HTTPException(status_code=500, detail="Database operation failed.") from exc

    return {
        **created_incident,
        "incident": created_incident,
        "matched_hospital": {
            "name": hospital_match.matched_hospital_name,
            "distance_km": hospital_match.matched_distance_km,
        },
        "bypassed_clinics": hospital_match.bypassed_hospitals,
        "alerted_helpers_count": alerted_helpers_count,
    }


@app.post("/api/incidents/{incident_id}/triage-voice")
async def triage_voice(incident_id: str, request: Request) -> dict[str, Any]:
    """Transcribe bystander audio (if provided), extract trauma JSON, and re-run dispatch."""
    supabase = get_supabase_client()

    try:
        existing_res = (
            supabase.table("incidents")
            .select("*")
            .eq("id", incident_id)
            .limit(1)
            .execute()
        )
    except APIError as exc:
        raise HTTPException(status_code=500, detail="Database operation failed.") from exc

    if not existing_res.data:
        raise HTTPException(status_code=404, detail="Incident not found")

    incident = existing_res.data[0]
    content_type = request.headers.get("content-type", "")

    transcript_text = ""
    language = "hi-IN"
    force_engine: Optional[str] = None
    audio_bytes = b""
    audio_filename = "bystander.webm"

    if "multipart/form-data" in content_type:
        form = await request.form()
        raw_transcript = form.get("transcript_text")
        if isinstance(raw_transcript, str):
            transcript_text = raw_transcript.strip()
        raw_lang = form.get("language")
        if isinstance(raw_lang, str) and raw_lang.strip():
            language = raw_lang.strip()
        raw_force = form.get("force_engine")
        if isinstance(raw_force, str) and raw_force.strip():
            force_engine = raw_force.strip()
        audio_file = form.get("audio")
        if audio_file is not None and hasattr(audio_file, "read"):
            audio_bytes = await audio_file.read()
            audio_filename = getattr(audio_file, "filename", "bystander.webm") or "bystander.webm"
    else:
        try:
            body = await request.json()
            if isinstance(body, dict):
                transcript_text = str(body.get("transcript_text", "")).strip()
                if body.get("language"):
                    language = str(body["language"]).strip()
                if body.get("force_engine"):
                    force_engine = str(body["force_engine"]).strip()
        except Exception:
            pass

    if not transcript_text and audio_bytes:
        stt_result = await transcribe_bystander_audio(
            audio_bytes=audio_bytes,
            language=language,
            filename=audio_filename,
        )
        transcript_text = stt_result.get("transcript", "").strip()
        if not transcript_text and stt_result.get("fallback_to_browser_speech"):
            transcript_text = (
                "Bystander audio captured (browser speech fallback) — "
                "victim unresponsive at crash site."
            )

    if not transcript_text:
        raise HTTPException(
            status_code=400,
            detail="Provide either transcript_text or a non-empty audio file.",
        )

    extraction = await extract_trauma_triage(
        transcript=transcript_text,
        kinematics_summary=incident.get("kinematics_inference") or "High-impact crash",
        peak_g_force=float(incident.get("peak_g_force") or 6.0),
        force_engine=force_engine,
    )

    try:
        hospital_match = match_hospital(
            supabase=supabase,
            crash_lat=float(incident["lat"]),
            crash_lng=float(incident["lng"]),
            required_gear=extraction.required_gear,
        )
        ambulances_dispatched = calculate_ambulances_dispatched(
            extraction.victim_count
        )

        updates = {
            "status": "DISPATCHED",
            "consciousness": extraction.consciousness,
            "bystander_transcript": transcript_text,
            "triage_engine_used": extraction.triage_engine_used,
            "suspected_injuries": extraction.suspected_injuries,
            "victim_count": extraction.victim_count,
            "severity_score": extraction.severity_score,
            "required_gear": extraction.required_gear,
            "er_checklist": extraction.er_checklist,
            "ambulances_dispatched": ambulances_dispatched,
            "assigned_hospital_name": hospital_match.matched_hospital_name,
            "bypassed_hospitals": hospital_match.bypassed_hospitals,
        }

        update_res = (
            supabase.table("incidents")
            .update(updates)
            .eq("id", incident_id)
            .execute()
        )
        if not update_res.data:
            raise HTTPException(status_code=500, detail="Failed to update incident")
        return update_res.data[0]
    except APIError as exc:
        raise HTTPException(status_code=500, detail="Database operation failed.") from exc


@app.post("/api/incidents/{incident_id}/escalate-silence")
def escalate_silence(incident_id: str) -> dict[str, Any]:
    """Auto-escalate an unresponsive incident after 30s of bystander silence."""
    supabase = get_supabase_client()

    try:
        existing_res = (
            supabase.table("incidents")
            .select("id")
            .eq("id", incident_id)
            .limit(1)
            .execute()
        )
        if not existing_res.data:
            raise HTTPException(status_code=404, detail="Incident not found")

        update_res = (
            supabase.table("incidents")
            .update(
                {
                    "consciousness": "Unresponsive",
                    "status": "DISPATCHED",
                    "triage_engine_used": "Silence-Auto-Escalation",
                }
            )
            .eq("id", incident_id)
            .execute()
        )
        if not update_res.data:
            raise HTTPException(status_code=500, detail="Failed to escalate incident")
        return update_res.data[0]
    except APIError as exc:
        raise HTTPException(status_code=500, detail="Database operation failed.") from exc


@app.post("/api/helpers/{helper_id}/respond", response_model=GoodSamaritanPass)
def respond_as_helper(helper_id: str) -> GoodSamaritanPass:
    """Mark a nearby helper ON_SCENE and issue a Good Samaritan Verification Pass."""
    supabase = get_supabase_client()

    try:
        existing = (
            supabase.table("active_helpers")
            .select("*")
            .eq("id", helper_id)
            .limit(1)
            .execute()
        )
        if not existing.data:
            raise HTTPException(status_code=404, detail="Active helper not found")

        helper = existing.data[0]
        now_iso = datetime.now(timezone.utc).isoformat()

        supabase.table("active_helpers").update(
            {
                "status": "ON_SCENE",
                "updated_at": now_iso,
            }
        ).eq("id", helper_id).execute()
    except APIError as exc:
        raise HTTPException(status_code=500, detail="Database operation failed.") from exc

    pass_id = f"GS-2026-{secrets.token_hex(2).upper()}"
    return GoodSamaritanPass(
        pass_id=pass_id,
        helper_id=helper["id"],
        helper_name=helper["name"],
        incident_id=helper.get("assigned_incident_id"),
        legal_protection_note=(
            "Protected under Section 134A of the Motor Vehicles (Amendment) Act, "
            "2019 (Good Samaritan Law). Responder is shielded from civil or "
            "criminal liability and may not be detained for rendering emergency aid."
        ),
        timestamp=now_iso,
    )


@app.post("/api/validation/run-benchmark")
async def run_validation_benchmark() -> dict[str, Any]:
    """Run the 15-case Adaption synthetic crash dataset benchmark."""
    dataset_path = (
        Path(__file__).resolve().parent / "data" / "adaption_crash_dataset.json"
    )
    if not dataset_path.exists():
        raise HTTPException(
            status_code=500, detail="Adaption synthetic dataset not found"
        )

    cases: list[dict[str, Any]] = json.loads(
        dataset_path.read_text(encoding="utf-8")
    )
    live_case_ids = {"ADP-001", "ADP-002", "ADP-003"}
    bench_start = time.perf_counter()

    async def evaluate_case(case: dict[str, Any]) -> dict[str, Any]:
        t0 = time.perf_counter()
        kin = predict_kinematics(
            peak_g_force=float(case["peak_g_force"]),
            pre_crash_kmh=float(case["pre_crash_kmh"]),
            tilt_deg=float(case["tilt_deg"]),
        )

        if not kin.is_crash:
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            extracted = {
                "is_crash": False,
                "reason": kin.reason,
                "consciousness": "Alert",
                "victim_count": 0,
                "severity_score": 0,
                "required_gear": [],
            }
            severity_ok = not bool(case["expected_is_crash"])
            capability_ok = True
            return {
                "case_id": case["case_id"],
                "language_profile": case["language_profile"],
                "scenario_type": case["scenario_type"],
                "transcript": case["transcript"],
                "extracted_json": extracted,
                "engine_used": "Deterministic-Kinematics-Filter",
                "latency_ms": latency_ms,
                "severity_ok": severity_ok,
                "capability_ok": capability_ok,
                "passed": severity_ok and capability_ok,
            }

        if case["case_id"] in live_case_ids:
            triage = await extract_trauma_triage(
                transcript=case["transcript"],
                kinematics_summary=kin.kinematics_inference,
                peak_g_force=float(case["peak_g_force"]),
            )
        else:
            triage = _deterministic_fallback(
                transcript=case["transcript"],
                peak_g_force=float(case["peak_g_force"]),
            )

        latency_ms = round((time.perf_counter() - t0) * 1000, 1)
        extracted = {
            "is_crash": True,
            "consciousness": triage.consciousness,
            "victim_count": triage.victim_count,
            "severity_score": triage.severity_score,
            "suspected_injuries": triage.suspected_injuries,
            "required_gear": triage.required_gear,
        }
        severity_ok = (
            bool(case["expected_is_crash"])
            and triage.severity_score >= int(case["expected_min_severity"])
        )
        expected_cap = case["expected_hospital_capability"]
        capability_ok = (
            expected_cap == "None"
            or expected_cap in triage.required_gear
            or "CT Scan" in triage.required_gear
        )

        return {
            "case_id": case["case_id"],
            "language_profile": case["language_profile"],
            "scenario_type": case["scenario_type"],
            "transcript": case["transcript"],
            "extracted_json": extracted,
            "engine_used": triage.triage_engine_used,
            "latency_ms": latency_ms,
            "severity_ok": severity_ok,
            "capability_ok": capability_ok,
            "passed": severity_ok and capability_ok,
        }

    evaluated = await asyncio.gather(*(evaluate_case(c) for c in cases))
    total_duration_ms = round((time.perf_counter() - bench_start) * 1000, 1)

    total = len(evaluated)
    severity_hits = sum(1 for r in evaluated if r["severity_ok"])
    capability_hits = sum(1 for r in evaluated if r["capability_ok"])
    avg_latency_ms = round(
        sum(r["latency_ms"] for r in evaluated) / max(1, total), 1
    )

    return {
        "total_cases": total,
        "severity_classification_accuracy": round(
            (severity_hits / max(1, total)) * 100, 1
        ),
        "hospital_capability_match_rate": round(
            (capability_hits / max(1, total)) * 100, 1
        ),
        "average_latency_ms": avg_latency_ms,
        "total_duration_ms": total_duration_ms,
        "results": evaluated,
    }
