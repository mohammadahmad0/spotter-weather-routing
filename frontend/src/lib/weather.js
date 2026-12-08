// Risk colours (shared by map, badges and legend).
export const RISK_COLORS = {
  Low: "#22c55e",
  Moderate: "#eab308",
  High: "#f97316",
  Severe: "#dc2626",
  "No Travel": "#7f1d1d",
};

export const RISK_ORDER = ["Low", "Moderate", "High", "Severe", "No Travel"];

// WMO weather codes (Open-Meteo) -> plain-English labels.
const WMO_LABELS = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Dense drizzle",
  56: "Light freezing drizzle",
  57: "Dense freezing drizzle",
  61: "Slight rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Light freezing rain",
  67: "Heavy freezing rain",
  71: "Slight snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Slight rain showers",
  81: "Rain showers",
  82: "Violent rain showers",
  85: "Slight snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

export function weatherLabel(code) {
  if (code === null || code === undefined) return "—";
  return WMO_LABELS[code] ?? `Code ${code}`;
}

/** Risk level for a forecast slot, using the same thresholds as the backend. */
export function classifyForecast(windMph, rainInHr, snowInHr, loadLb) {
  const wind =
    windMph >= 55
      ? "No Travel"
      : windMph >= 45
        ? "Severe"
        : windMph >= 35
          ? "High"
          : windMph >= 25
            ? "Moderate"
            : "Low";
  const rain =
    rainInHr > 1.0
      ? "No Travel"
      : rainInHr >= 0.5
        ? "Severe"
        : rainInHr >= 0.25
          ? "High"
          : rainInHr >= 0.1
            ? "Moderate"
            : "Low";
  const snow =
    snowInHr > 3.0
      ? "No Travel"
      : snowInHr >= 2.0
        ? "Severe"
        : snowInHr >= 1.0
          ? "High"
          : snowInHr >= 0.5
            ? "Moderate"
            : "Low";
  let level = [wind, rain, snow].sort(
    (a, b) => RISK_ORDER.indexOf(b) - RISK_ORDER.indexOf(a),
  )[0];
  if (windMph >= 55) level = "No Travel";
  else if (windMph >= 45 && loadLb > 30000) level = "No Travel";
  else if (
    windMph >= 35 &&
    loadLb > 40000 &&
    RISK_ORDER.indexOf(level) < RISK_ORDER.indexOf("Severe")
  )
    level = "Severe";
  return level;
}

export function riskScore(level) {
  return RISK_ORDER.indexOf(level);
}
