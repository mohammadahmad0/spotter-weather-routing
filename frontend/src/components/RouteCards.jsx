import { formatDuration, formatEta } from "../lib/api.js";

function RiskBadge({ level }) {
  return <span className={`risk-badge risk-${level.replace(" ", "-")}`}>{level}</span>;
}

export default function RouteCards({ routes, selectedId, onSelect }) {
  return (
    <div className="route-cards">
      {routes.map((route) => {
        const s = route.summary;
        const selected = route.id === selectedId;
        return (
          <article
            key={route.id}
            className={`route-card${route.recommended ? " recommended" : ""}${
              selected ? " selected" : ""
            }`}
            onClick={() => onSelect(route.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === "Enter" && onSelect(route.id)}
          >
            <header>
              <h3>
                {route.label}
                {route.recommended && (
                  <span className="recommended-badge">★ Recommended</span>
                )}
              </h3>
              {s.has_no_travel && (
                <span className="no-travel-flag">⚠ No-Travel weather on route</span>
              )}
            </header>
            <dl className="route-stats">
              <div>
                <dt>Distance</dt>
                <dd>{route.distance_miles} mi</dd>
              </div>
              <div>
                <dt>Drive time</dt>
                <dd>{formatDuration(route.duration_seconds)}</dd>
              </div>
              <div>
                <dt>Arrival (ETA)</dt>
                <dd>{formatEta(route.arrival_eta)}</dd>
              </div>
              <div>
                <dt>Severe miles</dt>
                <dd className={s.severe_miles > 0 ? "stat-bad" : "stat-good"}>
                  {s.severe_miles}
                </dd>
              </div>
              <div>
                <dt>High miles</dt>
                <dd className={s.high_miles > 0 ? "stat-warn" : "stat-good"}>
                  {s.high_miles}
                </dd>
              </div>
              <div>
                <dt>Avg. risk</dt>
                <dd>
                  <RiskBadge level={s.avg_risk_level} /> {s.avg_risk}
                </dd>
              </div>
            </dl>
            <p className="route-why">
              {route.recommended
                ? `Best balance: fewest Severe miles (${s.severe_miles}), then High miles (${s.high_miles}), then lowest average risk.`
                : `Ranked #${route.rank} — more Severe/High miles or a higher average risk than the recommended route.`}
            </p>
          </article>
        );
      })}
    </div>
  );
}
