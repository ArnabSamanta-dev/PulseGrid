from dataclasses import dataclass
from datetime import datetime, timezone
import math
from typing import Any

from supabase import Client

GEAR_TO_COLUMN = {
    "CT Scan": "has_ct_scan",
    "Neuro ICU": "has_neuro_icu",
    "O-Negative Blood": "blood_bank_oneg",
}

GEAR_SHORT_LABELS = {
    "CT Scan": "CT Scan",
    "Neuro ICU": "Neuro ICU",
    "O-Negative Blood": "O-Neg Blood",
}


@dataclass(frozen=True)
class HospitalMatchResult:
    """Selected trauma hospital and any closer clinics bypassed."""

    matched_hospital_name: str
    matched_distance_km: float | None
    bypassed_hospitals: list[str]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance between two coordinates in kilometers."""
    earth_radius_km = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return earth_radius_km * c


def calculate_ambulances_dispatched(victim_count: int) -> int:
    """Scale ambulance dispatch count for multi-victim incidents."""
    return max(1, victim_count)


def _format_missing_list(items: list[str]) -> str:
    if len(items) <= 1:
        return items[0] if items else ""
    return ", ".join(items[:-1]) + f" & {items[-1]}"


def match_hospital(
    supabase: Client,
    crash_lat: float,
    crash_lng: float,
    required_gear: list[str],
) -> HospitalMatchResult:
    """Select the nearest hospital with all required capabilities and ambulances."""
    res = supabase.table("hospitals").select("*").execute()
    hospitals: list[dict[str, Any]] = res.data or []

    if not hospitals:
        return HospitalMatchResult(
            matched_hospital_name="Unassigned",
            matched_distance_km=None,
            bypassed_hospitals=[],
        )

    ranked = sorted(
        hospitals,
        key=lambda h: haversine_km(crash_lat, crash_lng, h["lat"], h["lng"]),
    )

    bypassed: list[str] = []
    for hospital in ranked:
        dist_km = round(
            haversine_km(crash_lat, crash_lng, hospital["lat"], hospital["lng"]), 2
        )
        missing_gear = [
            GEAR_SHORT_LABELS.get(gear, gear)
            for gear in required_gear
            if not hospital.get(GEAR_TO_COLUMN.get(gear, ""), False)
        ]
        has_ambulance = (hospital.get("available_ambulances") or 0) > 0

        if not missing_gear and has_ambulance:
            return HospitalMatchResult(
                matched_hospital_name=hospital["name"],
                matched_distance_km=dist_km,
                bypassed_hospitals=bypassed,
            )

        reasons: list[str] = []
        if missing_gear:
            reasons.append(f"Missing {_format_missing_list(missing_gear)}")
        if not has_ambulance:
            reasons.append("No Available Ambulances")

        bypassed.append(
            f"{hospital['name']} ({dist_km:.1f} km) — Bypassed: {', '.join(reasons)}"
        )

    # Fallback to nearest hospital with an ambulance if none satisfy full gear list
    for hospital in ranked:
        if (hospital.get("available_ambulances") or 0) > 0:
            dist_km = round(
                haversine_km(crash_lat, crash_lng, hospital["lat"], hospital["lng"]),
                2,
            )
            return HospitalMatchResult(
                matched_hospital_name=hospital["name"],
                matched_distance_km=dist_km,
                bypassed_hospitals=bypassed,
            )

    nearest = ranked[0]
    nearest_dist = round(
        haversine_km(crash_lat, crash_lng, nearest["lat"], nearest["lng"]), 2
    )
    return HospitalMatchResult(
        matched_hospital_name=nearest["name"],
        matched_distance_km=nearest_dist,
        bypassed_hospitals=bypassed,
    )


def alert_nearby_helpers(
    supabase: Client,
    incident_id: str,
    crash_lat: float,
    crash_lng: float,
    radius_km: float = 2.0,
) -> int:
    """Alert all active_helpers within radius_km of the crash coordinates."""
    res = supabase.table("active_helpers").select("*").execute()
    helpers: list[dict[str, Any]] = res.data or []
    now_iso = datetime.now(timezone.utc).isoformat()
    alerted_count = 0

    for helper in helpers:
        dist = haversine_km(crash_lat, crash_lng, helper["lat"], helper["lng"])
        if dist <= radius_km:
            supabase.table("active_helpers").update(
                {
                    "status": "ALERTED",
                    "assigned_incident_id": incident_id,
                    "updated_at": now_iso,
                }
            ).eq("id", helper["id"]).execute()
            alerted_count += 1

    return alerted_count
