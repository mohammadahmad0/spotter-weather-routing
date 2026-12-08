import { formatClock } from "../lib/api.js";
import { weatherLabel } from "../lib/weather.js";

export default function CheckpointTable({ route, selectedCheckpoint, onSelect }) {
  if (!route) return null;
  return (
    <div className="checkpoint-table-wrap">
      <h3>
        Checkpoints — {route.label}
        <span className="table-note">
          {" "}
          (weather sampled every {route.checkpoints.length > 1
            ? Math.round(
                route.checkpoints[1].mile - route.checkpoints[0].mile,
              )
            : "—"}{" "}
          miles at estimated arrival time)
        </span>
      </h3>
      <table className="checkpoint-table">
        <thead>
          <tr>
            <th>Mile</th>
            <th>ETA</th>
            <th>Wind</th>
            <th>Rain</th>
            <th>Snow</th>
            <th>Temp</th>
            <th>Conditions</th>
            <th>Risk</th>
          </tr>
        </thead>
        <tbody>
          {route.checkpoints.map((cp) => {
            const w = cp.weather;
            const isSelected =
              selectedCheckpoint &&
              selectedCheckpoint.mile === cp.mile &&
              selectedCheckpoint.lat === cp.lat;
            return (
              <tr
                key={`${cp.mile}-${cp.lat}`}
                className={isSelected ? "selected-row" : ""}
                onClick={() => onSelect(cp)}
              >
                <td>{cp.mile}</td>
                <td>{formatClock(cp.eta)}</td>
                <td>{w.wind_mph ?? "—"} mph</td>
                <td>{w.rain_in_hr ?? "—"} in/hr</td>
                <td>{w.snow_in_hr ?? "—"} in/hr</td>
                <td>{w.temperature_f ?? "—"}°F</td>
                <td>{weatherLabel(w.weather_code)}</td>
                <td>
                  <span
                    className={`risk-badge risk-${cp.risk.level.replace(" ", "-")}`}
                  >
                    {cp.risk.level}
                  </span>
                  {cp.risk.factors.length > 0 && (
                    <span className="risk-factors">
                      {" "}
                      ({cp.risk.factors.join(", ")})
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
