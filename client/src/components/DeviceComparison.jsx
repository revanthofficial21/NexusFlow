import { useEffect, useState } from "react";
import { RefreshCw, GitCompareArrows, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDevices } from "../hooks/useDevices";
import {
  getLatestReadingTimestamp,
  getNumericMetric,
  mergeSeries,
  normalizeHistoryRecords,
  withinHours,
} from "../services/comparisonUtils";
import { deviceLabel } from "../services/deviceNames";
import "./DeviceComparison.css";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

const metrics = [
  { key: "temperature", label: "Temperature", unit: "°C" },
  { key: "humidity", label: "Humidity", unit: "%" },
  { key: "pressure", label: "Pressure", unit: "kPa" },
];

export default function DeviceComparison() {
  const { byId: registry } = useDevices();
  const [devices, setDevices] = useState([]);
  const [firstId, setFirstId] = useState("");
  const [secondId, setSecondId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState(null);
  const [chartMetric, setChartMetric] = useState("temperature");
  const [chartRange, setChartRange] = useState(1);
  const [history, setHistory] = useState({ firstId: null, secondId: null, series: [] });

  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/telemetry/device-status`);

        if (!response.ok) throw new Error("Unable to fetch device status");

        const data = await response.json();

        if (cancelled) return;

        if (!data.success) throw new Error(data.message || "Request failed");

        const list = data.devices || [];

        setDevices(list);
        // Keep the user's picks if they still exist, otherwise default to the first two.
        setFirstId((current) =>
          list.some((device) => device._id === current) ? current : list[0]?._id || ""
        );
        setSecondId((current) =>
          list.some((device) => device._id === current) ? current : list[1]?._id || ""
        );
        setError("");
      } catch (cause) {
        if (!cancelled) setError(cause.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();

    const timer = setInterval(load, 10000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [reloadToken]);

  useEffect(() => {
    if (!firstId || !secondId || firstId === secondId) {
      return undefined;
    }

    let cancelled = false;

    const load = async () => {
      try {
        const response = await fetch(
          `${API_BASE}/api/telemetry/compare?deviceIds=${encodeURIComponent(firstId)},${encodeURIComponent(secondId)}`
        );

        if (!response.ok) {
          if (!cancelled) setSummary(null);
          return;
        }

        const body = await response.json();

        if (cancelled) return;

        setSummary(
          Object.fromEntries((body.data || []).map((entry) => [entry._id, entry]))
        );
      } catch {
        if (!cancelled) setSummary(null);
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [firstId, secondId]);

  useEffect(() => {
    if (!firstId || !secondId || firstId === secondId) return undefined;

    let cancelled = false;

    const load = async () => {
      try {
        const [firstRes, secondRes] = await Promise.all([
          fetch(`${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(firstId)}&limit=500`),
          fetch(`${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(secondId)}&limit=500`),
        ]);

        if (!firstRes.ok || !secondRes.ok) {
          if (!cancelled) setHistory({ firstId, secondId, series: [] });
          return;
        }

        const [firstBody, secondBody] = await Promise.all([firstRes.json(), secondRes.json()]);

        if (cancelled) return;

        const left = normalizeHistoryRecords(firstBody.records);
        const right = normalizeHistoryRecords(secondBody.records);

        setHistory({
          firstId,
          secondId,
          series: {
            left: withinHours(left, chartRange),
            right: withinHours(right, chartRange),
          },
        });
      } catch {
        if (!cancelled) setHistory({ firstId, secondId, series: [] });
      }
    };

    load();

    const timer = setInterval(load, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [firstId, secondId, chartRange]);

  const first = devices.find((d) => d._id === firstId);
  const second = devices.find((d) => d._id === secondId);

  // Only chart data that belongs to the two devices currently selected.
  const chartData =
    history.firstId === firstId && history.secondId === secondId && history.series.left
      ? mergeSeries(history.series.left, history.series.right, chartMetric)
      : [];

  // The same rule lives in comparisonUtils and is tested there; two copies would drift.
  const getValue = getNumericMetric;

  return (
    <section className="comparison-page">
      <header className="comparison-heading">
        <div>
          <span className="comparison-eyebrow">NEXUSFLOW ANALYTICS</span>
          <h1>Device Comparison</h1>
          <p>Compare live sensor readings across your IoT devices.</p>
        </div>
        <button className="comparison-refresh" onClick={() => setReloadToken((value) => value + 1)}>
          <RefreshCw size={16} /> Refresh
        </button>
      </header>

      {error && <p className="comparison-error">{error}</p>}
      {loading && <p className="comparison-message">Loading devices...</p>}

      <div className="comparison-selectors">
        <label>
          First Device
          <select value={firstId} onChange={(e) => setFirstId(e.target.value)}>
            {devices.map((device) => (
              <option key={device._id} value={device._id}>
                {deviceLabel(registry, device._id)}
              </option>
            ))}
          </select>
        </label>
        <div className="comparison-vs"><GitCompareArrows size={22} /> VS</div>
        <label>
          Second Device
          <select value={secondId} onChange={(e) => setSecondId(e.target.value)}>
            {devices.map((device) => (
              <option key={device._id} value={device._id}>
                {deviceLabel(registry, device._id)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {devices.length < 2 ? (
        <p className="comparison-message">At least two devices with telemetry records are required for comparison.</p>
      ) : firstId === secondId ? (
        <p className="comparison-message">Please select two different devices to compare.</p>
      ) : first && second && (
        <>
          <div className="comparison-device-grid">
            {[first, second].map((device, index) => (
              <article className="comparison-device-card" key={device._id}>
                <span className="comparison-device-label">DEVICE {index + 1}</span>
                <h2>{deviceLabel(registry, device._id)}</h2>
                <p>{device.deviceType || "IoT Device"} · {device.location || "Location unavailable"}</p>
                <small>
                  Last reading:{" "}
                  {getLatestReadingTimestamp(device)?.toLocaleString() ?? "Unavailable"}
                </small>
              </article>
            ))}
          </div>

          <div className="comparison-metrics">
            {metrics.map((metric) => {
              const a = getValue(first, metric.key);
              const b = getValue(second, metric.key);
              const max = Math.max(a ?? 0, b ?? 0, 1);
              const winner = a === null || b === null ? null : a === b ? "Equal readings" : a > b ? first._id : second._id;
              const difference = a === null || b === null ? null : Math.abs(a - b);

              return (
                <article className="comparison-metric-card" key={metric.key}>
                  <div className="comparison-metric-title">
                    <h3>{metric.label}</h3>
                    <span>
                    <TrendingUp size={15} /> Difference:{" "}
                    {difference === null ? "--" : `${difference.toFixed(1)} ${metric.unit}`}
                  </span>
                  </div>
                  <div className="comparison-value-row">
                    <div>
                      <strong>{a ?? "--"} <small>{metric.unit}</small></strong>
                      <span>{deviceLabel(registry, first._id)}</span>
                    </div>
                    <div className="comparison-value-right">
                      <strong>{b ?? "--"} <small>{metric.unit}</small></strong>
                      <span>{deviceLabel(registry, second._id)}</span>
                    </div>
                  </div>
                  <div className="comparison-bars">
                    <div className="comparison-bar-track"><div className="comparison-bar first" style={{ width: `${a === null ? 0 : (a / max) * 100}%` }} /></div>
                    <div className="comparison-bar-track"><div className="comparison-bar second" style={{ width: `${b === null ? 0 : (b / max) * 100}%` }} /></div>
                  </div>
                  <p className="comparison-winner">
                    {winner === null
                      ? "Reading unavailable"
                      : winner === "Equal readings"
                      ? winner
                      : `Higher reading: ${deviceLabel(registry, winner)}`}
                  </p>
                </article>
              );
            })}
          </div>
        </>
      )}
      {summary && first && second && (
        <section className="comparison-metrics">
          <article className="comparison-metric-card">
            <div className="comparison-metric-title">
              <h3>Stored range</h3>
              <span>Everything kept for these two devices</span>
            </div>

            <table className="device-table">
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>{deviceLabel(registry, first._id)}</th>
                  <th>{deviceLabel(registry, second._id)}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Readings</td>
                  <td>{summary[first._id]?.totalReadings ?? 0}</td>
                  <td>{summary[second._id]?.totalReadings ?? 0}</td>
                </tr>
                {metrics.map((metric) => {
                  const a = summary[first._id] || {};
                  const b = summary[second._id] || {};
                  const avg = (entry) => {
                    const value = entry[`avg${metric.key[0].toUpperCase()}${metric.key.slice(1)}`];
                    return value === null || value === undefined
                      ? "--"
                      : `${Number(value).toFixed(1)} ${metric.unit}`;
                  };
                  const range = (entry) => {
                    const min = entry[`min${metric.key[0].toUpperCase()}${metric.key.slice(1)}`];
                    const max = entry[`max${metric.key[0].toUpperCase()}${metric.key.slice(1)}`];

                    if (min === null || min === undefined || max === null || max === undefined) {
                      return "";
                    }

                    return `${Number(min).toFixed(1)} – ${Number(max).toFixed(1)}`;
                  };

                  return (
                    <tr key={metric.key}>
                      <td>
                        {metric.label} <span className="muted">{range(a) && `(${range(a)})`}</span>
                      </td>
                      <td>{avg(a)}</td>
                      <td>{avg(b)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </article>
        </section>
      )}

      {first && second && firstId !== secondId && (
        <section className="comparison-metrics">
          <article className="comparison-metric-card">
            <div className="comparison-metric-title">
              <h3>Over time</h3>
              <span>Both devices on one axis</span>
            </div>

            <div className="alert-filters">
              {metrics.map((metric) => (
                <button
                  key={metric.key}
                  className={chartMetric === metric.key ? "active" : ""}
                  onClick={() => setChartMetric(metric.key)}
                >
                  {metric.label}
                </button>
              ))}

              <select
                className="rule-filter"
                value={chartRange}
                onChange={(event) => setChartRange(Number(event.target.value))}
                aria-label="chart window"
              >
                <option value={1}>Last hour</option>
                <option value={6}>Last 6 hours</option>
                <option value={24}>Last 24 hours</option>
                <option value={0}>Everything kept</option>
              </select>
            </div>

            {chartData.length === 0 ? (
              <p className="muted">
                No readings for these two devices in this window yet.
              </p>
            ) : (
              <div style={{ height: 260 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid stroke="rgba(148,163,184,0.15)" />
                    <XAxis dataKey="time" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={40} />
                    <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={44} domain={["auto", "auto"]} />
                    <Tooltip
                      contentStyle={{
                        background: "#0f172a",
                        border: "1px solid #27334c",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="first"
                      name={deviceLabel(registry, first._id)}
                      stroke="#38bdf8"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="second"
                      name={deviceLabel(registry, second._id)}
                      stroke="#f97316"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </article>
        </section>
      )}

      <p className="comparison-updated">Data refreshes automatically every 10 seconds.</p>
    </section>
  );
}


