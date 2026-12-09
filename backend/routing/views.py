"""API views.

POST /api/plan/  — build the full route plan.
GET  /api/health/ — liveness check.
GET  /            — serve the React app.
"""

import json
from datetime import datetime, timezone

from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.generic import TemplateView

from . import risk, services

ALLOWED_INTERVALS = (10, 25, 50)


def _parse_departure(raw):
    if not raw:
        return datetime.now(timezone.utc)
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(
            "Departure must be an ISO date/time, e.g. 2026-12-09T08:00") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


@csrf_exempt
def plan(request):
    if request.method != "POST":
        return JsonResponse({"error": "POST only"}, status=405)
    try:
        body = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Request body must be valid JSON."},
                            status=400)

    origin_text = (body.get("origin") or "").strip()
    destination_text = (body.get("destination") or "").strip()
    if not origin_text or not destination_text:
        return JsonResponse(
            {"error": "Both origin and destination are required."},
            status=400)
    try:
        load_weight_lb = float(body.get("load_weight_lb") or 0)
    except (TypeError, ValueError):
        return JsonResponse(
            {"error": "Load weight must be a number (lb)."}, status=400)
    if load_weight_lb <= 0 or load_weight_lb > 100_000:
        return JsonResponse(
            {"error": "Load weight must be between 1 and 100,000 lb."},
            status=400)
    try:
        interval = int(body.get("sample_interval_miles") or 25)
    except (TypeError, ValueError):
        return JsonResponse(
            {"error": "Sample interval must be 10, 25 or 50 miles."},
            status=400)
    if interval not in ALLOWED_INTERVALS:
        return JsonResponse(
            {"error": "Sample interval must be 10, 25 or 50 miles."},
            status=400)
    try:
        departure = _parse_departure(body.get("departure"))
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    try:
        origin = services.geocode(origin_text)
        destination = services.geocode(destination_text)
        raw_routes = services.get_routes(origin, destination)
    except services.UpstreamError as exc:
        return JsonResponse({"error": str(exc)}, status=502)

    routes = []
    for i, raw in enumerate(raw_routes):
        checkpoints = services.sample_checkpoints(
            raw["geometry"], raw["distance_miles"],
            raw["duration_seconds"], departure, interval)
        try:
            services.fetch_weather(checkpoints)
        except services.UpstreamError as exc:
            return JsonResponse({"error": str(exc)}, status=502)

        for cp in checkpoints:
            weather = cp["weather"]
            cp["risk"] = risk.classify_checkpoint(
                weather["wind_mph"] or 0.0,
                weather["rain_in_hr"] or 0.0,
                weather["snow_in_hr"] or 0.0,
                load_weight_lb,
            )
            cp["eta"] = cp["eta"].isoformat()
        summary = risk.summarize_route(checkpoints)
        arrival = departure.timestamp() + raw["duration_seconds"]
        routes.append({
            "id": i,
            "label": f"Route {chr(65 + i)}",
            "distance_miles": round(raw["distance_miles"], 1),
            "duration_seconds": int(raw["duration_seconds"]),
            "arrival_eta": datetime.fromtimestamp(
                arrival, tz=timezone.utc).isoformat(),
            "geometry": raw["geometry"],
            "checkpoints": checkpoints,
            "summary": summary,
        })

    routes.sort(key=risk.recommendation_key)
    for rank, route in enumerate(routes):
        route["recommended"] = rank == 0
        route["rank"] = rank + 1
        # Relabel in rank order so the recommended route is always Route A.
        route["label"] = f"Route {chr(65 + rank)}"

    return JsonResponse({
        "origin": origin,
        "destination": destination,
        "departure": departure.isoformat(),
        "load_weight_lb": load_weight_lb,
        "sample_interval_miles": interval,
        "routes": routes,
        "recommended_route_id": routes[0]["id"] if routes else None,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    })


def health(request):
    return JsonResponse({"status": "ok"})


class IndexView(TemplateView):
    template_name = "index.html"
