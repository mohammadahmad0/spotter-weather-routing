import { formatEta } from "../lib/api.js";
import { weatherLabel } from "../lib/weather.js";

export default function CheckpointDetail({ checkpoint, routeLabel, onClose }) {
  if (!checkpoint) return null;
  const w = checkpoint.weather;
  return (
    <aside className="checkpoint-detail">
      <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h3>
        Mile {checkpoint.mile} · {routeLabel}
      </h3>
      <p className="detail-eta">Estimated arrival: {formatEta(checkpoint.eta)}</p>
      <dl className="detail-grid">
        <div>
          <dt>Risk</dt>
          <dd>
            <span
              className={`risk-badge risk-${checkpoint.risk.level.replace(" ", "-")}`}
            >
              {checkpoint.risk.level}
            </span>{" "}
            <span className="risk-factors">
              driven by {checkpoint.risk.factors.join(", ") || "—"}
            </span>
          </dd>
        </div>
        <div>
          <dt>Wind</dt>
          <dd>{w.wind_mph ?? "—"} mph</dd>
        </div>
        <div>
          <dt>Rain</dt>
          <dd>{w.rain_in_hr ?? "—"} in/hr</dd>
        </div>
        <div>
          <dt>Snow</dt>
          <dd>{w.snow_in_hr ?? "—"} in/hr</dd>
        </div>
        <div>
          <dt>Temperature</dt>
          <dd>{w.temperature_f ?? "—"}°F</dd>
        </div>
        <div>
          <dt>Conditions</dt>
          <dd>{weatherLabel(w.weather_code)}</dd>
        </div>
      </dl>
      <p className="detail-note">
        Thresholds: wind Low &lt;25 · Moderate 25–34 · High 35–44 · Severe 45–54 ·
        No Travel ≥55 mph; rain No Travel &gt;1.00 in/hr; snow No Travel &gt;3.0
        in/hr. Load rules applied for {checkpoint.risk.factors.includes("wind")
          ? "this checkpoint"
          : "the trip load"}.
      </p>
    </aside>
  );
}
