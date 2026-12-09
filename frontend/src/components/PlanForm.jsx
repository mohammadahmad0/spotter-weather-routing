function defaultDeparture() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

export default function PlanForm({ values, onChange, onSubmit, loading }) {
  const set = (key) => (e) => onChange({ ...values, [key]: e.target.value });

  const fillExample = (origin, destination) => {
    onChange({
      ...values,
      origin,
      destination,
      departure: defaultDeparture(),
    });
  };

  return (
    <form className="plan-form" onSubmit={onSubmit}>
      <div className="form-grid">
        <label>
          Origin
          <input
            type="text"
            value={values.origin}
            onChange={set("origin")}
            placeholder="City, ST — e.g. Dallas, TX"
            required
          />
        </label>
        <label>
          Destination
          <input
            type="text"
            value={values.destination}
            onChange={set("destination")}
            placeholder="City, ST — e.g. Houston, TX"
            required
          />
        </label>
        <label>
          Departure date &amp; time
          <input
            type="datetime-local"
            value={values.departure}
            onChange={set("departure")}
            required
          />
        </label>
        <label>
          Load weight (lb)
          <input
            type="number"
            min="1"
            max="100000"
            step="500"
            value={values.loadWeight}
            onChange={set("loadWeight")}
            required
          />
        </label>
      </div>

      <fieldset className="interval-fieldset">
        <legend>Weather sample interval</legend>
        {[10, 25, 50].map((miles) => (
          <label key={miles} className="radio-label">
            <input
              type="radio"
              name="interval"
              value={miles}
              checked={Number(values.interval) === miles}
              onChange={set("interval")}
            />
            Every {miles} miles
          </label>
        ))}
        <span className="fieldset-hint">
          Closer spacing catches short storms; wider spacing is faster.
        </span>
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="primary-btn" disabled={loading}>
          {loading ? "Planning routes…" : "Find the safest route"}
        </button>
        <span className="examples">
          Try:{" "}
          <button
            type="button"
            className="link-btn"
            onClick={() => fillExample("Dallas, TX", "Houston, TX")}
          >
            Dallas → Houston
          </button>{" "}
          ·{" "}
          <button
            type="button"
            className="link-btn"
            onClick={() => fillExample("Chicago, IL", "St. Louis, MO")}
          >
            Chicago → St. Louis
          </button>
        </span>
      </div>
    </form>
  );
}

export { defaultDeparture };
