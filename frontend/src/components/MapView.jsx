import { useEffect, useRef } from "react";
import L from "leaflet";
import { HeatLayer } from "leaflet.heat";
import "leaflet/dist/leaflet.css";
import { RISK_COLORS, classifyForecast, riskScore } from "../lib/weather.js";
import { formatClock, formatEta } from "../lib/api.js";

const HEAT_GRADIENT = {
  0.05: "#22c55e",
  0.3: "#eab308",
  0.55: "#f97316",
  0.8: "#dc2626",
  1.0: "#7f1d1d",
};

/** Haversine distance in miles (same formula as the backend). */
function haversineMiles(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(a));
}

/**
 * Densify a route polyline into heat points. Each point takes the risk of
 * the nearest checkpoint at the selected forecast hour.
 *
 * Points are sampled at EVEN 5-mile spacing along the corridor — never one
 * per OSRM vertex. A vertex-per-point heatmap colours by vertex density
 * (dense urban interchanges render dark red even when every checkpoint is
 * Low), because the heat layer sums all points falling in each grid cell.
 * Even spacing makes the colour reflect risk only.
 */
function buildHeatPoints(route, heatHour, loadLb) {
  const checkpoints = route.checkpoints;
  if (!checkpoints.length) return [];
  const geometry = route.geometry;
  const STEP_MILES = 5;
  const points = [];
  let cpIndex = 0;
  const intensityAt = (mile) => {
    while (
      cpIndex < checkpoints.length - 1 &&
      Math.abs(checkpoints[cpIndex + 1].mile - mile) <
        Math.abs(checkpoints[cpIndex].mile - mile)
    ) {
      cpIndex += 1;
    }
    const cp = checkpoints[cpIndex];
    const fc = cp.forecast;
    const idx = Math.min(heatHour, fc.times.length - 1);
    const level = classifyForecast(
      fc.wind_mph[idx] ?? 0,
      fc.rain_in_hr[idx] ?? 0,
      fc.snow_in_hr[idx] ?? 0,
      loadLb,
    );
    // Floor of 0.06 keeps low-risk corridor faintly visible.
    return Math.max(0.06, riskScore(level) / 4);
  };
  let cumulative = 0;
  let nextSample = 0;
  for (let i = 0; i < geometry.length; i++) {
    const [lat, lon] = geometry[i];
    if (i === 0) {
      points.push([lat, lon, intensityAt(0)]);
      nextSample = STEP_MILES;
      continue;
    }
    const [prevLat, prevLon] = geometry[i - 1];
    const seg = haversineMiles(prevLat, prevLon, lat, lon);
    if (seg <= 0) continue;
    const segStart = cumulative;
    cumulative += seg;
    while (nextSample <= cumulative) {
      const frac = (nextSample - segStart) / seg;
      points.push([
        prevLat + (lat - prevLat) * frac,
        prevLon + (lon - prevLon) * frac,
        intensityAt(nextSample),
      ]);
      nextSample += STEP_MILES;
    }
  }
  const last = geometry[geometry.length - 1];
  points.push([last[0], last[1], intensityAt(route.distance_miles)]);
  return points;
}

export default function MapView({
  plan,
  selectedRouteId,
  heatHour,
  showHeat,
  onSelectCheckpoint,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef(null);
  const fittedPlanRef = useRef(null);

  // Create the map once.
  useEffect(() => {
    if (mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView([39.5, -98.35], 4);
    // Esri World Street Map tiles: OSM's own tile server
    // (tile.openstreetmap.org) blocks requests from hosted apps (403, tile
    // usage policy), and CARTO's free basemaps now serve an "API KEY
    // REQUIRED" watermark, so use Esri's free no-key street map instead.
    L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution:
          "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      },
    ).addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Redraw routes / checkpoints / heat whenever inputs change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !plan) return;
    if (layersRef.current) {
      layersRef.current.remove();
      layersRef.current = null;
    }
    const group = L.layerGroup().addTo(map);
    layersRef.current = group;

    const selected =
      plan.routes.find((r) => r.id === selectedRouteId) || plan.routes[0];

    // Route polylines — recommended in blue, selected in dark blue,
    // others in grey.
    for (const route of plan.routes) {
      const isSelected = route.id === selected.id;
      const line = L.polyline(route.geometry, {
        color: route.recommended
          ? "#2563eb"
          : isSelected
            ? "#0f172a"
            : "#9ca3af",
        weight: route.recommended || isSelected ? 6 : 4,
        opacity: route.recommended || isSelected ? 0.95 : 0.55,
      }).addTo(group);
      line.bindTooltip(
        `${route.label}${route.recommended ? " (Recommended)" : ""} — ${
          route.distance_miles
        } mi`,
        { sticky: true },
      );
      line.on("click", () => onSelectCheckpoint(null, route.id));
    }

    // Heatmap along the selected route's corridor.
    if (showHeat && selected) {
      const heatPoints = buildHeatPoints(selected, heatHour, plan.load_weight_lb);
      if (heatPoints.length) {
        // max: 1 pins the gradient to absolute risk: Low points (0.06)
        // stay green instead of normalising up to dark red when every
        // checkpoint on the corridor is Low.
        new HeatLayer(heatPoints, {
          radius: 28,
          blur: 20,
          maxZoom: 11,
          max: 1,
          gradient: HEAT_GRADIENT,
        }).addTo(group);
      }
    }

    // Checkpoint markers on the selected route.
    for (const cp of selected.checkpoints) {
      const color = RISK_COLORS[cp.risk.level] || "#6b7280";
      const marker = L.circleMarker([cp.lat, cp.lon], {
        radius: cp.mile === 0 || cp.mile === selected.distance_miles ? 9 : 7,
        color: "#ffffff",
        weight: 2,
        fillColor: color,
        fillOpacity: 0.95,
      }).addTo(group);
      const w = cp.weather;
      marker.bindPopup(
        `<b>Mile ${cp.mile}</b> — ETA ${formatClock(cp.eta)}<br>` +
          `Risk: <b>${cp.risk.level}</b> (${cp.risk.factors.join(", ")})<br>` +
          `Wind ${w.wind_mph ?? "—"} mph · Rain ${w.rain_in_hr ?? "—"} in/hr · ` +
          `Snow ${w.snow_in_hr ?? "—"} in/hr · ${w.temperature_f ?? "—"}°F`,
      );
      marker.on("click", () => onSelectCheckpoint(cp, selected.id));
    }

    // Origin / destination pins.
    const pin = (place, label, color) =>
      L.marker([place.lat, place.lon], {
        icon: L.divIcon({
          className: "place-pin",
          html: `<span style="background:${color}">${label}</span>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        }),
      })
        .addTo(group)
        .bindPopup(`<b>${label}</b><br>${place.label}`);
    pin(plan.origin, "A", "#16a34a");
    pin(plan.destination, "B", "#dc2626");

    // Fit the whole corridor — only when a NEW plan arrives, so the map
    // never fights the user's own zooming/panning on slider or selection
    // changes.
    if (plan.generated_at !== fittedPlanRef.current) {
      fittedPlanRef.current = plan.generated_at;
      const allPoints = plan.routes.flatMap((r) => r.geometry);
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(allPoints), { padding: [30, 30] });
    }
  }, [plan, selectedRouteId, heatHour, showHeat, onSelectCheckpoint]);

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="leaflet-map" />
      <div className="map-legend">
        <span className="legend-title">Checkpoint risk</span>
        {Object.entries(RISK_COLORS).map(([level, color]) => (
          <span key={level} className="legend-item">
            <i style={{ background: color }} />
            {level}
          </span>
        ))}
        <span className="legend-item">
          <i className="legend-line recommended" />
          Recommended route
        </span>
        <span className="legend-item">
          <i className="legend-line other" />
          Other routes
        </span>
      </div>
      <p className="map-hint">
        Click a checkpoint dot for its weather, or a route line to select that
        route. {formatEta(plan?.departure)}
      </p>
    </div>
  );
}
