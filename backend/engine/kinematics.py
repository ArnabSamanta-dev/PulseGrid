from dataclasses import dataclass, field


@dataclass(frozen=True)
class KinematicsResult:
    """Deterministic ATLS crash physics-to-injury inference output."""

    is_crash: bool
    reason: str = ""
    kinematics_inference: str = ""
    severity_score: int = 0
    suspected_injuries: list[str] = field(default_factory=list)
    required_gear: list[str] = field(default_factory=list)


def predict_kinematics(
    peak_g_force: float,
    pre_crash_kmh: float,
    tilt_deg: float,
) -> KinematicsResult:
    """Classify impact telemetry into a false alarm or ATLS trauma profile."""
    if peak_g_force >= 4.0 and pre_crash_kmh < 15.0:
        return KinematicsResult(
            is_crash=False,
            reason="FALSE_ALARM_PHONE_DROP",
        )

    if peak_g_force > 6.0 and pre_crash_kmh > 55.0 and tilt_deg > 70.0:
        return KinematicsResult(
            is_crash=True,
            kinematics_inference=(
                "High-Velocity Rider Ejection — Suspected Head/Cervical Spine "
                "Trauma & Internal Hemorrhage"
            ),
            severity_score=9,
            suspected_injuries=[
                "Head Trauma",
                "Cervical Spine Risk",
                "Internal Bleeding",
            ],
            required_gear=["CT Scan", "Neuro ICU", "O-Negative Blood"],
        )

    return KinematicsResult(
        is_crash=True,
        kinematics_inference=(
            "Low-Side Skid / Blunt Extremity Impact — Suspected Fractures "
            "& Lacerations"
        ),
        severity_score=6,
        suspected_injuries=["Extremity Fracture", "Lacerations"],
        required_gear=["CT Scan"],
    )
