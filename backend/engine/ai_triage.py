import asyncio
from dataclasses import dataclass
import json
import os
import re
from typing import Any

from openai import AsyncOpenAI
from prune import Gemini

from engine.kinematics import predict_kinematics

SYSTEM_PROMPT = (
    "You are a trauma triage JSON extractor for an emergency medical dispatch "
    "system. Given a bystander voice transcript (often in Hindi, Hinglish, "
    "Bengali, or English) and crash kinematics telemetry, output ONLY valid JSON "
    "with no markdown or commentary matching this exact schema:\n"
    "{\n"
    '  "consciousness": "Unresponsive" | "Drowsy" | "Alert",\n'
    '  "suspected_injuries": ["string"],\n'
    '  "victim_count": integer >= 1,\n'
    '  "severity_score": integer 1-10,\n'
    '  "required_gear": ["CT Scan", "Neuro ICU", "O-Negative Blood"],\n'
    '  "er_checklist": ["short actionable ER preparation item"]\n'
    "}"
)

REFUSAL_MARKERS = (
    "i cannot",
    "i'm sorry",
    "cannot assist",
    "against my",
    "safety policy",
    "unable to process",
)


@dataclass(frozen=True)
class TriageExtractionResult:
    consciousness: str
    suspected_injuries: list[str]
    victim_count: int
    severity_score: int
    required_gear: list[str]
    er_checklist: list[str]
    triage_engine_used: str


def _extract_text_from_prune_response(data: Any) -> str:
    if isinstance(data, str):
        return data
    if not isinstance(data, dict):
        return str(data)

    if isinstance(data.get("text"), str):
        return data["text"]
    if isinstance(data.get("content"), str):
        return data["content"]

    choices = data.get("choices")
    if isinstance(choices, list) and choices:
        msg = choices[0].get("message", {})
        if isinstance(msg.get("content"), str):
            return msg["content"]

    candidates = data.get("candidates")
    if isinstance(candidates, list) and candidates:
        parts = candidates[0].get("content", {}).get("parts", [])
        if parts and isinstance(parts[0].get("text"), str):
            return parts[0]["text"]

    return json.dumps(data)


def _parse_triage_json(raw_text: str) -> dict[str, Any]:
    lowered = raw_text.lower()
    if any(marker in lowered for marker in REFUSAL_MARKERS) and "{" not in raw_text:
        raise ValueError("Model returned safety refusal")

    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    brace_match = re.search(r"\{[\s\S]*\}", cleaned)
    if brace_match:
        cleaned = brace_match.group(0)

    parsed = json.loads(cleaned)
    if not isinstance(parsed, dict):
        raise ValueError("Triage output is not a JSON object")
    return parsed


def _normalize_result(
    parsed: dict[str, Any], engine_name: str
) -> TriageExtractionResult:
    consciousness_raw = str(parsed.get("consciousness", "Unresponsive")).strip()
    if consciousness_raw not in {"Unresponsive", "Drowsy", "Alert"}:
        consciousness_raw = "Unresponsive"

    injuries = parsed.get("suspected_injuries")
    if not isinstance(injuries, list) or not injuries:
        injuries = ["Head Trauma", "Internal Bleeding"]

    victim_count = parsed.get("victim_count", 1)
    try:
        victim_count = max(1, int(victim_count))
    except (TypeError, ValueError):
        victim_count = 1

    severity = parsed.get("severity_score", 8)
    try:
        severity = min(10, max(1, int(severity)))
    except (TypeError, ValueError):
        severity = 8

    gear = parsed.get("required_gear")
    if not isinstance(gear, list) or not gear:
        gear = ["CT Scan", "Neuro ICU", "O-Negative Blood"]

    checklist = parsed.get("er_checklist")
    if not isinstance(checklist, list) or not checklist:
        checklist = [f"Prepare {item} readiness" for item in gear]

    return TriageExtractionResult(
        consciousness=consciousness_raw,
        suspected_injuries=[str(x) for x in injuries],
        victim_count=victim_count,
        severity_score=severity,
        required_gear=[str(x) for x in gear],
        er_checklist=[str(x) for x in checklist],
        triage_engine_used=engine_name,
    )


def _deterministic_fallback(
    transcript: str, peak_g_force: float
) -> TriageExtractionResult:
    lowered = transcript.lower()
    kinematics = predict_kinematics(
        peak_g_force=peak_g_force,
        pre_crash_kmh=65.0 if peak_g_force > 6.0 else 45.0,
        tilt_deg=80.0 if peak_g_force > 6.0 else 65.0,
    )

    victim_count = 2 if any(w in lowered for w in ("do log", "two", "2 ", "both")) else 1
    unresponsive = any(
        w in lowered
        for w in ("hosh nahi", "unconscious", "unresponsive", "not waking", "behosh")
    )
    consciousness = "Unresponsive" if unresponsive else "Drowsy"

    injuries = list(kinematics.suspected_injuries)
    if ("sar" in lowered or "head" in lowered) and "Head Trauma" not in injuries:
        injuries.insert(0, "Head Trauma")

    gear = list(kinematics.required_gear)
    checklist = [
        "Clear CT Scan Bay & alert radiology technician",
        "Reserve Neuro ICU bed & notify on-call neurosurgeon",
        "Stage O-Negative packed RBC units in Trauma Bay",
    ]
    if "CT Scan" not in gear:
        gear.append("CT Scan")

    return TriageExtractionResult(
        consciousness=consciousness,
        suspected_injuries=injuries or ["Blunt Trauma"],
        victim_count=victim_count,
        severity_score=max(8, kinematics.severity_score),
        required_gear=gear,
        er_checklist=checklist,
        triage_engine_used="Deterministic-ATLS-Fallback",
    )


async def extract_trauma_triage(
    transcript: str,
    kinematics_summary: str,
    peak_g_force: float,
    force_engine: str | None = None,
) -> TriageExtractionResult:
    """Run Prune SDK primary extraction with Featherless Qwen-72B and offline fallbacks."""
    user_prompt = (
        f"Crash Kinematics: {kinematics_summary}\n"
        f"Peak G-Force: {peak_g_force}G\n"
        f"Bystander Transcript: {transcript}\n"
        "Extract the structured trauma JSON."
    )
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]

    prune_key = os.getenv("PRUNE_API_KEY")
    if prune_key and force_engine != "featherless":
        try:
            prune_client = Gemini(
                api_key=None,
                prune_api_key=prune_key,
                prune_base_url="https://api.withprune.com",
            )
            raw_data = await asyncio.wait_for(
                asyncio.to_thread(
                    prune_client.generate_content,
                    messages=messages,
                    model="gemini-3.5-flash-lite",
                    temperature=0.1,
                    max_tokens=512,
                ),
                timeout=8.0,
            )
            raw_text = _extract_text_from_prune_response(raw_data)
            parsed = _parse_triage_json(raw_text)
            return _normalize_result(
                parsed, "Prune-Gateway (gemini-3.5-flash-lite)"
            )
        except Exception:
            pass

    featherless_key = os.getenv("FEATHERLESS_API_KEY")
    if featherless_key:
        try:
            featherless_client = AsyncOpenAI(
                base_url="https://api.featherless.ai/v1",
                api_key=featherless_key,
                timeout=15.0,
            )
            completion = await featherless_client.chat.completions.create(
                model="Qwen/Qwen2.5-72B-Instruct",
                messages=messages,
                temperature=0.1,
                max_tokens=512,
            )
            raw_text = completion.choices[0].message.content or ""
            parsed = _parse_triage_json(raw_text)
            return _normalize_result(parsed, "Featherless-Qwen-72B (Open-Weight)")
        except Exception:
            pass

    return _deterministic_fallback(transcript, peak_g_force)
