"""
Weather risk classification for the Spotter Labs assessment.

Rules come straight from the brief (fs-assessment-spotter.pdf):

    Condition   Low       Moderate    High        Severe      No Travel
    Wind        <25 mph   25-34       35-44       45-54       >=55 mph
    Rain        <0.10     0.10-0.25   0.25-0.50   0.50-1.00   >1.00 in/hr
    Snow        <0.5      0.5-1.0     1.0-2.0     2.0-3.0     >3.0 in/hr

Load rules (only ever escalate a level, never de-escalate):
    - >=55 mph wind            -> No Travel for any load
    - 45-54 mph wind + load > 30,000 lb -> No Travel
    - 35-44 mph wind + load > 40,000 lb -> Severe

Route recommendation priority:
    1. fewest Severe miles (No Travel miles count as Severe miles here,
       and are also reported separately)
    2. fewest High miles
    3. lowest average risk (mileage-weighted)
    4. shortest travel time
"""

RISK_LEVELS = ["Low", "Moderate", "High", "Severe", "No Travel"]
RISK_SCORES = {name: i for i, name in enumerate(RISK_LEVELS)}


def classify_wind(mph: float) -> str:
    if mph >= 55:
        return "No Travel"
    if mph >= 45:
        return "Severe"
    if mph >= 35:
        return "High"
    if mph >= 25:
        return "Moderate"
    return "Low"


def classify_rain(in_per_hr: float) -> str:
    if in_per_hr > 1.00:
        return "No Travel"
    if in_per_hr >= 0.50:
        return "Severe"
    if in_per_hr >= 0.25:
        return "High"
    if in_per_hr >= 0.10:
        return "Moderate"
    return "Low"


def classify_snow(in_per_hr: float) -> str:
    if in_per_hr > 3.0:
        return "No Travel"
    if in_per_hr >= 2.0:
        return "Severe"
    if in_per_hr >= 1.0:
        return "High"
    if in_per_hr >= 0.5:
        return "Moderate"
    return "Low"


def classify_checkpoint(wind_mph: float, rain_in_hr: float, snow_in_hr: float,
                        load_weight_lb: float) -> dict:
    """Classify one weather checkpoint. Returns level, score and the
    conditions that drove the level."""
    levels = {
        "wind": classify_wind(wind_mph),
        "rain": classify_rain(rain_in_hr),
        "snow": classify_snow(snow_in_hr),
    }
    # Worst condition wins.
    level = max(levels.values(), key=lambda name: RISK_SCORES[name])
    factors = [k for k, v in levels.items() if v == level]

    # Load rules — escalation only.
    if wind_mph >= 55:
        level = "No Travel"
        if "wind" not in factors:
            factors.append("wind")
    elif 45 <= wind_mph < 55 and load_weight_lb > 30_000:
        level = "No Travel"
        if "wind" not in factors:
            factors.append("wind")
    elif 35 <= wind_mph < 45 and load_weight_lb > 40_000:
        if RISK_SCORES[level] < RISK_SCORES["Severe"]:
            level = "Severe"
            if "wind" not in factors:
                factors.append("wind")

    return {
        "level": level,
        "score": RISK_SCORES[level],
        "factors": factors,
        "by_condition": levels,
    }


def summarize_route(checkpoints: list[dict]) -> dict:
    """Aggregate checkpoint risks into route-level metrics.

    Each checkpoint 'owns' the segment of road since the previous
    checkpoint, so miles are attributed by the risk at the checkpoint
    that ends the segment. No Travel miles are also counted inside
    severe_miles for recommendation purposes (No Travel is worse than
    Severe) and reported separately as no_travel_miles.
    """
    severe_miles = 0.0
    high_miles = 0.0
    no_travel_miles = 0.0
    weighted_score = 0.0
    total_miles = 0.0

    prev_mile = 0.0
    for cp in checkpoints:
        segment = max(cp["mile"] - prev_mile, 0.0)
        prev_mile = cp["mile"]
        total_miles += segment
        level = cp["risk"]["level"]
        weighted_score += cp["risk"]["score"] * segment
        if level == "No Travel":
            no_travel_miles += segment
            severe_miles += segment
        elif level == "Severe":
            severe_miles += segment
        elif level == "High":
            high_miles += segment

    avg_risk = weighted_score / total_miles if total_miles else 0.0
    return {
        "severe_miles": round(severe_miles, 1),
        "high_miles": round(high_miles, 1),
        "no_travel_miles": round(no_travel_miles, 1),
        "avg_risk": round(avg_risk, 2),
        "avg_risk_level": RISK_LEVELS[min(4, int(round(avg_risk)))],
        "has_no_travel": no_travel_miles > 0,
    }


def recommendation_key(route: dict) -> tuple:
    """Sort key implementing the brief's recommendation priority."""
    summary = route["summary"]
    return (
        summary["severe_miles"],
        summary["high_miles"],
        summary["avg_risk"],
        route["duration_seconds"],
    )
