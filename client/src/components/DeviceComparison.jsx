import { useCallback, useEffect, useState } from "react";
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
import "./DeviceComparison.css";
import {
  decodeHtmlEntities,
  getLatestReadingTimestamp,
  getNumericMetric,
  normalizeHistoryRecords,
} from "../services/comparisonUtils";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const metrics = [
  { key: "temperature", label: "Temperature", unit: "°C" },
  { key: "humidity", label: "Humidity", unit: "%" },
  { key: "pressure", label: "Pressure", unit: "kPa" },
];

export default function DeviceComparison() {
  const [devices, setDevices] = useState([]);
  const [firstId, setFirstId] = useState("");
  const [secondId, setSecondId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [firstHistory, setFirstHistory] = useState([]);
  const [secondHistory, setSecondHistory] = useState([]);
  const [historyMetric, setHistoryMetric] = useState("temperature");

  const fetchDevices = useCallback(async () => {
    try {
      const response = await fetch(`${BASE_URL}/api/telemetry/device-status`);
      if (!response.ok) throw new Error("Unable to fetch device summary");
      const data = await response.json();
      if (!data.success) throw new Error(data.message || "Request failed");

      const list = data.devices || [];
      setDevices(list);
      setFirstId((current) => list.some((d) => d._id === current) ? current : list[0]?._id || "");
      setSecondId((current) => list.some((d) => d._id === current) ? current : list[1]?._id || "");
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialFetch = setTimeout(fetchDevices, 0);
    const timer = setInterval(fetchDevices, 10000);
    return () => {
      clearTimeout(initialFetch);
      clearInterval(timer);
    };
  }, [fetchDevices]);

  useEffect(() => {
    let cancelled = false;

    if (!firstId || !secondId || firstId === secondId) {
      return undefined;
    }

    const loadHistory = async () => {
      setHistoryLoading(true);
      setHistoryError("");

      try {
        const [firstResponse, secondResponse] = await Promise.all([
          fetch(`${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(firstId)}&limit=500`),
          fetch(`${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(secondId)}&limit=500`),
        ]);

        if (!firstResponse.ok || !secondResponse.ok) {
          throw new Error(
            `Unable to fetch comparison history (${firstResponse.status}/${secondResponse.status})`
          );
        }

        const [firstBody, secondBody] = await Promise.all([
          firstResponse.json(),
          secondResponse.json(),
        ]);

        if (!firstBody.success || !secondBody.success) {
          throw new Error(firstBody.message || secondBody.message || "Comparison history request failed");
        }

        if (!cancelled) {
          setFirstHistory(normalizeHistoryRecords(firstBody.records));
          setSecondHistory(normalizeHistoryRecords(secondBody.records));
        }
      } catch (cause) {
        if (!cancelled) {
          setFirstHistory([]);
          setSecondHistory([]);
          setHistoryError(cause.message || "Unable to fetch comparison history");
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };

    loadHistory();

    const timer = setInterval(loadHistory, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [firstId, secondId]);

  const first = devices.find((d) => d._id === firstId);
  const second = devices.find((d) => d._id === secondId);
  const selectedHistoryMetric =
    metrics.find((metric) => metric.key === historyMetric) || metrics[0];

  const historyData = (() => {
    const byTimestamp = new Map();

    for (const record of firstHistory) {
      byTimestamp.set(record.timestamp, {
        timestamp: record.timestamp,
        time: record.time,
        [`first_${historyMetric}`]: record[historyMetric],
      });
    }

    for (const record of secondHistory) {
      const existing = byTimestamp.get(record.timestamp) || {
        timestamp: record.timestamp,
        time: record.time,
      };
      byTimestamp.set(record.timestamp, {
        ...existing,
        [`second_${historyMetric}`]: record[historyMetric],
      });
    }

    return [...byTimestamp.values()].sort(
      (left, right) => left.timestamp - right.timestamp
    );
  })();

  const getValue = (device, key) => {
    return getNumericMetric(device, key);
  };

  return (
    <section className="comparison-page">
      <header className="comparison-heading">
        <div>
          <span className="comparison-eyebrow">NEXUSFLOW ANALYTICS</span>
          <h1>Device Comparison</h1>
          <p>Compare live sensor readings across your IoT devices.</p>
        </div>
        <button className="comparison-refresh" onClick={fetchDevices}>
          <RefreshCw size={16} /> Refresh
        </button>
      </header>

      {error && <p className="comparison-error">{error}</p>}
      {loading && <p className="comparison-message">Loading devices...</p>}

      <div className="comparison-selectors">
        <label>
          First Device
          <select value={firstId} onChange={(e) => setFirstId(e.target.value)}>
            {devices.map((d) => (
              <option key={d._id} value={d._id}>
                {decodeHtmlEntities(d._id)}
              </option>
            ))}
          </select>
        </label>
        <div className="comparison-vs"><GitCompareArrows size={22} /> VS</div>
        <label>
          Second Device
          <select value={secondId} onChange={(e) => setSecondId(e.target.value)}>
            {devices.map((d) => (
              <option key={d._id} value={d._id}>
                {decodeHtmlEntities(d._id)}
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
                <h2>{decodeHtmlEntities(device._id)}</h2>
                <p>{decodeHtmlEntities(device.deviceType || "IoT Device")} · {decodeHtmlEntities(device.location || "Location unavailable")}</p>
                <small>
                  Last reading: {
                    (() => {
                      const timestamp = getLatestReadingTimestamp(device);
                      return timestamp ? timestamp.toLocaleString() : "Unavailable";
                    })()
                  }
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
                    <span><TrendingUp size={15} /> Difference: {difference === null ? "--" : `${difference} ${metric.unit}`}</span>
                  </div>
                  <div className="comparison-value-row">
                    <div>
                      <strong>{a ?? "--"} <small>{metric.unit}</small></strong>
                      <span>{decodeHtmlEntities(first._id)}</span>
                    </div>
                    <div className="comparison-value-right">
                      <strong>{b ?? "--"} <small>{metric.unit}</small></strong>
                      <span>{decodeHtmlEntities(second._id)}</span>
                    </div>
                  </div>
                  <div className="comparison-bars">
                    <div className="comparison-bar-track"><div className="comparison-bar first" style={{ width: `${a === null ? 0 : (a / max) * 100}%` }} /></div>
                    <div className="comparison-bar-track"><div className="comparison-bar second" style={{ width: `${b === null ? 0 : (b / max) * 100}%` }} /></div>
                  </div>
                  <p className="comparison-winner">{winner ? (winner === "Equal readings" ? winner : `Higher reading: ${decodeHtmlEntities(winner)}`) : "Reading unavailable"}</p>
                </article>
              );
            })}
          </div>
        </>
      )}
      {first && second && firstId !== secondId && (
        <section className="comparison-history">
          <div className="comparison-history-heading">
            <div>
              <h2>Historical Comparison</h2>
              <p>Latest stored readings for the selected devices</p>
            </div>
            <select
              value={historyMetric}
              onChange={(event) => setHistoryMetric(event.target.value)}
              aria-label="Historical metric"
            >
              {metrics.map((metric) => (
                <option key={metric.key} value={metric.key}>
                  {metric.label}
                </option>
              ))}
            </select>
          </div>

          {historyLoading && <p className="comparison-message">Loading historical readings...</p>}
          {historyError && <p className="comparison-error">{historyError}</p>}
          {!historyLoading && !historyError && historyData.length === 0 && (
            <p className="comparison-message">No historical readings are available for these devices.</p>
          )}
          {!historyLoading && !historyError && historyData.length > 0 && (
            <div className="comparison-history-chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={historyData}>
                  <CartesianGrid stroke="rgba(148,163,184,0.15)" />
                  <XAxis dataKey="time" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={40} />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#94a3b8" }}
                    width={48}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#111827",
                      border: "1px solid #334155",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                  <Legend />
                  <Line
                    type="monotone"
                    dataKey={`first_${historyMetric}`}
                    name={`${decodeHtmlEntities(firstId)} (${selectedHistoryMetric.unit})`}
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey={`second_${historyMetric}`}
                    name={`${decodeHtmlEntities(secondId)} (${selectedHistoryMetric.unit})`}
                    stroke="#a78bfa"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      )}
      <p className="comparison-updated">Data refreshes automatically every 10 seconds.</p>
    </section>
  );
}
