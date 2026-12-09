import { Component, useCallback, useEffect, useRef, useState } from "react";
import PlanForm, { defaultDeparture } from "./components/PlanForm.jsx";
import RouteCards from "./components/RouteCards.jsx";
import MapView from "./components/MapView.jsx";
import CheckpointTable from "./components/CheckpointTable.jsx";
import CheckpointDetail from "./components/CheckpointDetail.jsx";
import { fetchPlan, formatEta } from "./lib/api.js";

const LOADING_STAGES = [
  "Geocoding origin and destination…",
  "Asking OSRM for 3 route options…",
  "Sampling weather at each checkpoint…",
  "Classifying risk and ranking routes…",
];

/**
 * If the Leaflet map ever throws (bad tile layer, bad geometry, a
 * plugin hiccup), show a message in the map's place instead of
 * unmounting the whole page — the route cards and checkpoint table
 * below stay usable. Keyed by plan so a fresh search resets it.
 */
class MapErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="error-banner" role="alert">
          <strong>Map couldn’t load:</strong> the route list and checkpoint
          table below are still correct — only the map view failed.
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Page-level boundary: no render error anywhere in the results may ever
 * blank the whole page again (a 0-lb load once did exactly that).
 * Shows a message with a reload button instead.
 */
class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="error-banner" role="alert">
          <strong>Something went wrong showing these results.</strong> Your
          search itself is fine — please reload the page and try again.{" "}
          <button
            type="button"
            className="primary-btn"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [values, setValues] = useState({
    origin: "Dallas, TX",
    destination: "Houston, TX",
    departure: defaultDeparture(),
    loadWeight: "35000",
    interval: "25",
  });
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState(0);
  const [error, setError] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  const [selectedCheckpoint, setSelectedCheckpoint] = useState(null);
  const [heatHour, setHeatHour] = useState(0);
  const [showHeat, setShowHeat] = useState(true);
  const stageTimer = useRef(null);

  useEffect(() => {
    if (!loading) return;
    setLoadingStage(0);
    stageTimer.current = setInterval(() => {
      setLoadingStage((s) => Math.min(s + 1, LOADING_STAGES.length - 1));
    }, 4000);
    return () => clearInterval(stageTimer.current);
  }, [loading]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await fetchPlan({
        origin: values.origin,
        destination: values.destination,
        departure: new Date(values.departure).toISOString(),
        load_weight_lb: Number(values.loadWeight),
        sample_interval_miles: Number(values.interval),
      });
      setPlan(result);
      setSelectedRouteId(result.recommended_route_id);
      setSelectedCheckpoint(null);
      setHeatHour(0);
    } catch (err) {
      setError(err.message);
      setPlan(null);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectCheckpoint = useCallback((cp, routeId) => {
    if (routeId !== undefined && routeId !== null) {
      setSelectedRouteId(routeId);
    }
    setSelectedCheckpoint(cp || null);
  }, []);

  const selectedRoute =
    plan?.routes.find((r) => r.id === selectedRouteId) || plan?.routes[0];
  const recommended =
    plan?.routes.find((r) => r.recommended) || null;
  const heatTime = plan
    ? new Date(new Date(plan.departure).getTime() + heatHour * 3600 * 1000)
    : null;

  return (
    <div className="app">
      <header className="app-header">
        <h1>🚛 Weather-Aware Truck Routing</h1>
        <p>
          Compare 3 routes by weather risk, load weight and travel time — and
          pick the safest way there.
        </p>
      </header>

      <section className="panel">
        <PlanForm
          values={values}
          onChange={setValues}
          onSubmit={handleSubmit}
          loading={loading}
        />
      </section>

      {loading && (
        <div className="loading-banner" role="status">
          <span className="spinner" />
          {LOADING_STAGES[loadingStage]}
        </div>
      )}

      {error && (
        <div className="error-banner" role="alert">
          <strong>Couldn’t build a plan:</strong> {error}
          <br />
          <span>
            Routing uses OSRM, geocoding uses Nominatim and weather uses
            Open-Meteo — all free and keyless. If one is down, try again in a
            minute.
          </span>
        </div>
      )}

      {plan && (
        <PageErrorBoundary key={plan.generated_at}>
          <section className="panel recommendation-panel">
            <h2>
              Recommended: {recommended?.label} —{" "}
              {recommended?.distance_miles} mi,{" "}
              {Math.round(recommended?.duration_seconds / 60)} min
            </h2>
            <p>
              {plan.origin.label.split(",")[0]} →{" "}
              {plan.destination.label.split(",")[0]} · departing{" "}
              {formatEta(plan.departure)} · load{" "}
              {Number(plan.load_weight_lb).toLocaleString()} lb · weather
              sampled every {plan.sample_interval_miles} miles. Ranking:
              fewest Severe miles → fewest High miles → lowest average risk →
              shortest time.
            </p>
          </section>

          <RouteCards
            routes={plan.routes}
            selectedId={selectedRoute?.id}
            onSelect={(id) => {
              setSelectedRouteId(id);
              setSelectedCheckpoint(null);
            }}
          />

          <MapErrorBoundary key={plan.generated_at}>
            <section className="panel map-panel">
            <div className="heatmap-controls">
              <label className="heat-toggle">
                <input
                  type="checkbox"
                  checked={showHeat}
                  onChange={(e) => setShowHeat(e.target.checked)}
                />
                Weather heatmap along the corridor
              </label>
              <label className="heat-slider-label">
                Forecast:{" "}
                <strong>
                  +{heatHour}h
                  {heatTime ? ` (${formatEta(heatTime.toISOString())})` : ""}
                </strong>
                <input
                  type="range"
                  min="0"
                  max="48"
                  step="1"
                  value={heatHour}
                  disabled={!showHeat}
                  onChange={(e) => setHeatHour(Number(e.target.value))}
                />
                <span className="slider-range">0h — 48h from departure</span>
              </label>
            </div>
            <MapView
              plan={plan}
              selectedRouteId={selectedRoute?.id}
              heatHour={heatHour}
              showHeat={showHeat}
              onSelectCheckpoint={handleSelectCheckpoint}
            />
            </section>
          </MapErrorBoundary>

          {selectedCheckpoint && (
            <CheckpointDetail
              checkpoint={selectedCheckpoint}
              routeLabel={selectedRoute?.label}
              onClose={() => setSelectedCheckpoint(null)}
            />
          )}

          <section className="panel">
            <CheckpointTable
              route={selectedRoute}
              selectedCheckpoint={selectedCheckpoint}
              onSelect={(cp) => setSelectedCheckpoint(cp)}
            />
          </section>

          <footer className="app-footer">
            <p>
              Data: routes © OpenStreetMap contributors / OSRM · geocoding ©
              Nominatim · weather © Open-Meteo. Risk rules and recommendation
              order follow the assessment brief exactly — see README.md.
            </p>
          </footer>
        </PageErrorBoundary>
      )}
    </div>
  );
}
