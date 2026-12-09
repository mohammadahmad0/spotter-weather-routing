"""External-service layer: Nominatim (geocoding), OSRM (routing),
Open-Meteo (weather). All keyless and free. Nothing is faked: any
upstream failure raises UpstreamError with a clear message, and the
API layer turns it into an honest 502 for the user."""

import math
import re
from datetime import datetime, timedelta, timezone

import requests

OSRM_URL = "https://router.project-osrm.org/route/v1/driving/{coords}"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
USER_AGENT = "spotter-assessment/1.0 (weather-aware truck routing take-home)"
TIMEOUT = 20

EARTH_RADIUS_MILES = 3958.8


class UpstreamError(Exception):
    """An external API failed or returned something unusable."""


def _get(url, **kwargs):
    kwargs.setdefault("timeout", TIMEOUT)
    headers = kwargs.setdefault("headers", {})
    headers.setdefault("User-Agent", USER_AGENT)
    try:
        resp = requests.get(url, **kwargs)
    except requests.RequestException as exc:
        raise UpstreamError(f"Could not reach {url}: {exc}") from exc
    if resp.status_code != 200:
        raise UpstreamError(
            f"{url} returned HTTP {resp.status_code}: {resp.text[:200]}"
        )
    try:
        return resp.json()
    except ValueError as exc:
        raise UpstreamError(f"{url} returned non-JSON data") from exc


def haversine_miles(lat1, lon1, lat2, lon2):
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (math.sin(dphi / 2) ** 2
         + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2)
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(a))


_LATLON_RE = re.compile(r"^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$")


def _matches_query(place: str, display_name: str) -> bool:
    """Does the Nominatim hit actually match what the user typed?

    Nominatim fuzzy-matches short codes: 'HH' returns Hamburg (its
    vehicle code) and 'XX' returns a street in Finland — and the app
    would then happily show a forecast for a place the user never
    meant. Only accept a hit whose display name contains the city
    part of the query (before any ', ST'), or at least one long token
    of it — so 'St. Louis' still matches a 'Saint Louis' hit.
    """
    def norm(s):
        return re.sub(r"[^a-z0-9 ]+", " ", s.lower())

    query = norm(place)
    name = norm(display_name)
    main = query.split(",")[0].strip()
    if not main:
        return False
    if main in name:
        return True
    return any(len(tok) >= 3 and tok in name for tok in main.split())


def geocode(place: str) -> dict:
    """Resolve a place name (or a 'lat,lon' pair) to coordinates."""
    match = _LATLON_RE.match(place or "")
    if match:
        return {"label": place.strip(), "lat": float(match.group(1)),
                "lon": float(match.group(2))}
    data = _get(NOMINATIM_URL, params={
        "q": place, "format": "json", "limit": 1, "addressdetails": 1,
    })
    if not data:
        raise UpstreamError(f"Could not find a place called '{place}'. "
                            "Try 'City, ST' (e.g. Dallas, TX).")
    hit = data[0]
    display = hit.get("display_name", place)
    if not _matches_query(place, display):
        raise UpstreamError(
            f"Could not find a place called '{place}'. "
            "Try 'City, ST' (e.g. Dallas, TX).")
    return {"label": display,
            "lat": float(hit["lat"]), "lon": float(hit["lon"])}


def get_routes(origin: dict, destination: dict) -> list[dict]:
    """Ask OSRM for up to 3 alternative routes (driving profile).

    OSRM's `alternatives=true` often returns just one route on corridors
    with a single obvious road, so when it returns fewer than 3 we
    generate extra options by routing via points offset perpendicular to
    the direct line (~20 and ~35 miles each side). Those are real,
    drivable corridors — not invented geometry — and each is de-duplicated
    against the routes already found.
    """
    coords = (f"{origin['lon']},{origin['lat']};"
              f"{destination['lon']},{destination['lat']}")
    data = _get(OSRM_URL.format(coords=coords), params={
        "alternatives": "true",
        "overview": "full",
        "geometries": "geojson",
        "steps": "false",
        "continue_straight": "true",
    })
    if data.get("code") != "Ok" or not data.get("routes"):
        raise UpstreamError(
            "No driving route found between these places. "
            "Check the origin and destination are reachable by road.")
    routes = [_route_dict(route) for route in data["routes"]]

    if len(routes) < 3:
        bearing = _bearing(origin, destination)
        midpoint = ((origin["lat"] + destination["lat"]) / 2,
                    (origin["lon"] + destination["lon"]) / 2)
        for offset_miles in (20, -20, 35, -35):
            if len(routes) >= 3:
                break
            via_lat, via_lon = _offset_point(
                midpoint[0], midpoint[1], bearing + 90, offset_miles)
            via_coords = (f"{origin['lon']},{origin['lat']};"
                          f"{via_lon},{via_lat};"
                          f"{destination['lon']},{destination['lat']}")
            try:
                via_data = _get(OSRM_URL.format(coords=via_coords), params={
                    "overview": "full", "geometries": "geojson",
                    "steps": "false", "continue_straight": "true",
                })
            except UpstreamError:
                continue
            if via_data.get("code") != "Ok" or not via_data.get("routes"):
                continue
            candidate = _route_dict(via_data["routes"][0])
            if _is_duplicate(candidate, routes):
                continue
            routes.append(candidate)
    # OSRM sometimes returns code Ok with a route that stops at the edge
    # of the reachable road network — Hamburg -> Houston "ends" in
    # Portugal, 1,664 mi, although the straight-line distance is ~5,300
    # mi. A real route must start at the origin, end at the destination,
    # and never be shorter than the straight-line distance.
    routes = [r for r in routes if _reaches(r, origin, destination)]
    if not routes:
        raise UpstreamError(
            "No driving route found between these places. "
            "Check the origin and destination are reachable by road.")
    return routes[:3]


def _reaches(route: dict, origin: dict, destination: dict) -> bool:
    """True if this route genuinely connects origin to destination."""
    geom = route["geometry"]
    if not geom:
        return False
    start_gap = haversine_miles(geom[0][0], geom[0][1],
                                 origin["lat"], origin["lon"])
    end_gap = haversine_miles(geom[-1][0], geom[-1][1],
                               destination["lat"], destination["lon"])
    if start_gap > 5 or end_gap > 5:
        return False
    straight = haversine_miles(origin["lat"], origin["lon"],
                                destination["lat"], destination["lon"])
    return route["distance_miles"] >= max(straight - 2.0, 0.5 * straight)


def _route_dict(route: dict) -> dict:
    geometry = route["geometry"]["coordinates"]  # [lon, lat] pairs
    return {
        "geometry": [[lat, lon] for lon, lat in geometry],
        "distance_miles": route["distance"] / 1609.344,
        "duration_seconds": route["duration"],
    }


def _is_duplicate(candidate: dict, routes: list[dict]) -> bool:
    """A via-point route that is basically the same road as one we
    already have (near-identical distance and duration)."""
    for existing in routes:
        if (abs(candidate["distance_miles"] - existing["distance_miles"]) < 3
                and abs(candidate["duration_seconds"]
                        - existing["duration_seconds"]) < 120):
            return True
    return False


def _bearing(origin: dict, destination: dict) -> float:
    """Initial bearing in degrees from origin to destination."""
    lat1, lat2 = math.radians(origin["lat"]), math.radians(destination["lat"])
    dlon = math.radians(destination["lon"] - origin["lon"])
    x = math.sin(dlon) * math.cos(lat2)
    y = (math.cos(lat1) * math.sin(lat2)
         - math.sin(lat1) * math.cos(lat2) * math.cos(dlon))
    return math.degrees(math.atan2(x, y))


def _offset_point(lat: float, lon: float, bearing_deg: float,
                  miles: float) -> tuple[float, float]:
    """Point `miles` away from (lat, lon) along `bearing_deg`.
    Negative miles go the opposite way."""
    lat1, lon1 = math.radians(lat), math.radians(lon)
    angular = miles / EARTH_RADIUS_MILES
    br = math.radians(bearing_deg)
    lat2 = math.asin(math.sin(lat1) * math.cos(angular)
                     + math.cos(lat1) * math.sin(angular) * math.cos(br))
    lon2 = lon1 + math.atan2(
        math.sin(br) * math.sin(angular) * math.cos(lat1),
        math.cos(angular) - math.sin(lat1) * math.sin(lat2))
    return math.degrees(lat2), math.degrees(lon2)


def sample_checkpoints(geometry: list[list[float]], total_miles: float,
                       duration_seconds: float, departure: datetime,
                       interval_miles: float) -> list[dict]:
    """Walk a route polyline and drop a checkpoint every `interval_miles`,
    plus the origin and destination. Each checkpoint gets the truck's
    estimated arrival time, assuming the average speed implied by the
    route's total distance / duration (documented simplification)."""
    points = []
    cumulative = 0.0
    prev = geometry[0]
    # Mile markers we need: interval, 2*interval, ... plus the end.
    targets = []
    mile = interval_miles
    while mile < total_miles:
        targets.append(mile)
        mile += interval_miles
    targets.append(total_miles)

    checkpoints = [{
        "mile": 0.0, "lat": geometry[0][0], "lon": geometry[0][1],
        "eta": departure,
    }]
    target_idx = 0
    for lat, lon in geometry[1:]:
        segment = haversine_miles(prev[0], prev[1], lat, lon)
        while (target_idx < len(targets)
               and cumulative + segment >= targets[target_idx]):
            target = targets[target_idx]
            frac = (target - cumulative) / segment if segment else 0
            cp_lat = prev[0] + (lat - prev[0]) * frac
            cp_lon = prev[1] + (lon - prev[1]) * frac
            eta = departure + timedelta(
                seconds=duration_seconds * (target / total_miles))
            checkpoints.append({
                "mile": round(target, 1), "lat": round(cp_lat, 5),
                "lon": round(cp_lon, 5), "eta": eta,
            })
            target_idx += 1
        cumulative += segment
        prev = (lat, lon)
    # Guarantee the destination is the last checkpoint.
    if checkpoints[-1]["mile"] != round(total_miles, 1):
        checkpoints.append({
            "mile": round(total_miles, 1), "lat": geometry[-1][0],
            "lon": geometry[-1][1],
            "eta": departure + timedelta(seconds=duration_seconds),
        })
    return checkpoints


def _nearest_hour_index(times: list[str], when: datetime) -> int:
    """Index of the hourly forecast slot nearest to `when` (UTC)."""
    best, best_delta = 0, None
    for i, stamp in enumerate(times):
        slot = datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc)
        delta = abs((slot - when).total_seconds())
        if best_delta is None or delta < best_delta:
            best, best_delta = i, delta
    return best


def fetch_weather(checkpoints: list[dict]) -> None:
    """Attach weather to every checkpoint, in place.

    One Open-Meteo multi-location call fetches the hourly forecast for
    all checkpoints at once (wind mph, precipitation in/hr, snowfall
    in/hr, temperature F, weather code). Each checkpoint's weather is
    the hourly slot nearest its ETA. The full 48-hour series from the
    departure is kept on each checkpoint so the frontend heatmap slider
    (0-48h) can re-evaluate risk client-side without another request.
    """
    lats = ",".join(str(cp["lat"]) for cp in checkpoints)
    lons = ",".join(str(cp["lon"]) for cp in checkpoints)
    data = _get(OPEN_METEO_URL, params={
        "latitude": lats, "longitude": lons,
        "hourly": ("temperature_2m,wind_speed_10m,precipitation,snowfall,"
                   "weather_code"),
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "temperature_unit": "fahrenheit",
        "timezone": "UTC",
        "forecast_days": 4,
    })
    results = data if isinstance(data, list) else [data]
    if len(results) != len(checkpoints):
        raise UpstreamError("Weather service returned an unexpected "
                            "number of locations.")

    departure = checkpoints[0]["eta"]
    for cp, loc in zip(checkpoints, results):
        hourly = loc.get("hourly") or {}
        times = hourly.get("time") or []
        if not times:
            raise UpstreamError("Weather service returned no hourly data.")
        idx = _nearest_hour_index(times, cp["eta"])
        wind = hourly.get("wind_speed_10m") or []
        rain = hourly.get("precipitation") or []
        snow = hourly.get("snowfall") or []
        temp = hourly.get("temperature_2m") or []
        codes = hourly.get("weather_code") or []

        def at(series, i):
            return None if i >= len(series) or series[i] is None else series[i]

        cp["weather"] = {
            "wind_mph": at(wind, idx),
            "rain_in_hr": at(rain, idx),
            "snow_in_hr": at(snow, idx),
            "temperature_f": at(temp, idx),
            "weather_code": at(codes, idx),
            "forecast_time": times[idx],
        }
        # 48-hour series starting at the departure hour, for the slider.
        start = _nearest_hour_index(times, departure)
        series = times[start:start + 49]
        cp["forecast"] = {
            "times": series,
            "wind_mph": [at(wind, i) for i in range(start, start + len(series))],
            "rain_in_hr": [at(rain, i) for i in range(start, start + len(series))],
            "snow_in_hr": [at(snow, i) for i in range(start, start + len(series))],
        }
