import { useEffect, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDevices } from "../hooks/useDevices";
import { deviceLabel } from "../services/deviceNames";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const when = (timestamp) =>
  timestamp ? new Date(timestamp).toLocaleString() : "-";

const round = (value, places = 1) =>
  typeof value === "number" && Number.isFinite(value)
    ? Number(value.toFixed(places))
    : null;

/**
 * Insights: what the stored data says about itself.
 *
 * Three questions, in order of how often they are asked - is the data complete, is
 * anything behaving oddly, and what does the trend look like. All of it comes from
 * the analysis endpoints; nothing here recomputes on the client.
 */
export default function InsightsView() {
  const { byId: registry } = useDevices();

  const [quality, setQuality] = useState(null);
  const [anomalies, setAnomalies] = useState(null);
  const [threshold, setThreshold] = useState(2);
  const [gapInterval, setGapInterval] = useState(5);
  const [gaps, setGaps] = useState(null);
  const [gapsError, setGapsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [trendDevice, setTrendDevice] = useState("");
  const [bucket, setBucket] = useState("hour");
  const [trends, setTrends] = useState([]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [qualityRes, anomalyRes, gapRes] = await Promise.all([
          fetch(`${BASE_URL}/api/telemetry/quality`),
          fetch(`${BASE_URL}/api/telemetry/anomalies?threshold=${threshold}&limit=2000`),
          fetch(`${BASE_URL}/api/telemetry/gaps?expectedIntervalMinutes=${gapInterval}`),
        ]);

        if (!qualityRes.ok || !anomalyRes.ok) {
          throw new Error(`the API answered ${qualityRes.status}/${anomalyRes.status}`);
        }

        const [qualityBody, anomalyBody, gapBody] = await Promise.all([
          qualityRes.json(),
          anomalyRes.json(),
          gapRes.ok ? gapRes.json() : null,
        ]);

        // A failed gap scan used to leave the section saying "Scanning..." for ever.
        setGapsError(gapRes.ok ? "" : `the API answered ${gapRes.status}`);

        if (cancelled) return;

        setQuality(qualityBody);
        setAnomalies(anomalyBody);
        setGaps(gapBody);
        setError("");
      } catch (cause) {
        if (!cancelled) setError(cause.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    const timer = setInterval(load, 30000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [threshold, gapInterval]);

  // Derived, not stored: whichever device the trend should show.
  const activeTrendDevice =
    trendDevice || quality?.devices?.[0]?.deviceId || "";

  useEffect(() => {
    if (!activeTrendDevice) return undefined;

    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch(
          `${BASE_URL}/api/telemetry/device/${encodeURIComponent(activeTrendDevice)}/trends?interval=${bucket}`
        );

        if (!response.ok) {
          if (!cancelled) setTrends([]);
          return;
        }

        const body = await response.json();

        if (cancelled) return;

        setTrends(
          (body.data || []).map((point) => ({
            ...point,
            temperature: round(point.avgTemperature),
            humidity: round(point.avgHumidity),
            pressure: round(point.avgPressure, 2),
          }))
        );
      } catch {
        if (!cancelled) setTrends([]);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [activeTrendDevice, bucket]);

  const summary = quality?.summary;
  const devices = quality?.devices || [];

  return (
    <div className="dashboard-page">
      {error && <p className="muted">Insights unavailable: {error}</p>}
      {loading && <p className="muted">Analysing stored readings…</p>}

      {summary && (
        <div className="dashboard-cards">
          {[
            { title: "Devices", value: summary.devices, detail: "in the stored data" },
            { title: "Readings", value: summary.readings, detail: "in total" },
            {
              title: "Missing fields",
              value: summary.missingReadings,
              detail: "temperature, humidity or pressure absent",
            },
            {
              title: "Duplicate timestamps",
              value: summary.duplicateReadings,
              detail: "readings hiding behind another",
            },
            {
              title: "Completeness",
              value: `${summary.completeness}%`,
              detail: "of every field on every reading",
            },
            {
              title: "Anomalies",
              value: anomalies?.count ?? 0,
              detail: `beyond ${threshold}σ of the device's own baseline`,
            },
            {
              title: "Gaps",
              value: gaps?.totalGaps ?? 0,
              detail: `silences longer than ${gapInterval} min`,
            },
          ].map((card) => (
            <div className="dashboard-card" key={card.title}>
              <p className="dashboard-card-title">{card.title}</p>
              <h2>{card.value}</h2>
              <p className="dashboard-card-description">{card.detail}</p>
            </div>
          ))}
        </div>
      )}

      {devices.length > 0 && (
        <section className="dashboard-section">
          <div className="dashboard-section-heading">
            <h2>Data quality</h2>
            <span className="muted">{devices.length} devices</span>
          </div>

          <table className="device-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Readings</th>
                <th>No temp</th>
                <th>No humidity</th>
                <th>No pressure</th>
                <th>Duplicates</th>
                <th>Complete</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device) => (
                <tr key={device.deviceId}>
                  <td>{deviceLabel(registry, device.deviceId)}</td>
                  <td>{device.totalReadings}</td>
                  <td>{device.missing.temperature}</td>
                  <td>{device.missing.humidity}</td>
                  <td>{device.missing.pressure}</td>
                  <td>{device.duplicateReadings}</td>
                  <td title={`fields reported: ${(device.fields || []).join(", ") || "none"}`}>
                    {device.completeness}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Anomalies</h2>
          <span className="muted">
            {anomalies?.readingsScanned ?? 0} readings scanned
          </span>
        </div>

        <div className="alert-filters">
          {[2, 2.5, 3].map((value) => (
            <button
              key={value}
              className={threshold === value ? "active" : ""}
              onClick={() => setThreshold(value)}
            >
              {value}σ
            </button>
          ))}
        </div>

        {anomalies === null ? (
          <p className="muted">Scanning…</p>
        ) : anomalies.count === 0 ? (
          <p className="muted">
            Nothing stands out at this threshold. A device needs at least five
            readings before its baseline means anything.
          </p>
        ) : (
          <table className="device-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Device</th>
                <th>Field</th>
                <th>Value</th>
                <th>Baseline</th>
                <th>σ away</th>
              </tr>
            </thead>
            <tbody>
              {anomalies.anomalies.slice(0, 50).map((anomaly) => (
                <tr key={`${anomaly.deviceId}-${anomaly.field}-${anomaly.timestamp}`}>
                  <td>{when(anomaly.timestamp)}</td>
                  <td>{deviceLabel(registry, anomaly.deviceId)}</td>
                  <td>{anomaly.field}</td>
                  <td>{anomaly.value}</td>
                  <td>
                    {anomaly.baseline.mean} ± {anomaly.baseline.standardDeviation}
                  </td>
                  <td>{anomaly.zScore}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Missing data</h2>
          <span className="muted">
            {gaps?.totalMissingReadings ?? 0} readings never arrived
            {gaps?.truncated ? " (first 1000 gaps)" : ""}
          </span>
        </div>

        <div className="alert-filters">
          <span className="muted">Expected every</span>
          {[1, 5, 15].map((minutes) => (
            <button
              key={minutes}
              className={gapInterval === minutes ? "active" : ""}
              onClick={() => setGapInterval(minutes)}
            >
              {minutes} min
            </button>
          ))}
        </div>

        {gapsError ? (
          <p className="muted">Gap detection unavailable: {gapsError}</p>
        ) : gaps === null ? (
          <p className="muted">Scanning…</p>
        ) : gaps.totalGaps === 0 ? (
          <p className="muted">
            Every device is reporting at least once every {gapInterval} minutes.
          </p>
        ) : (
          <table className="device-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Silent from</th>
                <th>Until</th>
                <th>Minutes</th>
                <th>Missing readings</th>
              </tr>
            </thead>
            <tbody>
              {gaps.gaps.slice(0, 25).map((gap) => (
                <tr key={`${gap.deviceId}-${gap.previousTimestamp}`}>
                  <td>{deviceLabel(registry, gap.deviceId)}</td>
                  <td>{when(gap.previousTimestamp)}</td>
                  <td>{when(gap.nextTimestamp)}</td>
                  <td>{Math.round(gap.gapMinutes)}</td>
                  <td>{gap.missingReadings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Trends</h2>

          <div className="alert-filters">
            <select
              className="rule-filter"
              value={activeTrendDevice}
              onChange={(event) => setTrendDevice(event.target.value)}
              aria-label="device to trend"
            >
              {devices.map((device) => (
                <option key={device.deviceId} value={device.deviceId}>
                  {deviceLabel(registry, device.deviceId)}
                </option>
              ))}
            </select>

            {["hour", "day"].map((value) => (
              <button
                key={value}
                className={bucket === value ? "active" : ""}
                onClick={() => setBucket(value)}
              >
                {value === "hour" ? "Hourly" : "Daily"}
              </button>
            ))}
          </div>
        </div>

        {trends.length === 0 ? (
          <p className="muted">
            No buckets for this device yet. Ingest readings, then pick a device above.
          </p>
        ) : (
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trends}>
                <CartesianGrid stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="period" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={40} />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={44} domain={["auto", "auto"]} />
                <Tooltip
                  contentStyle={{
                    background: "#0f172a",
                    border: "1px solid #27334c",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Line type="monotone" dataKey="temperature" stroke="#38bdf8" dot={false} name="°C" />
                <Line type="monotone" dataKey="humidity" stroke="#34d399" dot={false} name="%RH" />
                <Line type="monotone" dataKey="pressure" stroke="#f59e0b" dot={false} name="kPa" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
