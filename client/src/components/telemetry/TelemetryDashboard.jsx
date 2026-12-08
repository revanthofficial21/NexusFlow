
import { useEffect, useState } from "react";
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
import "./TelemetryDashboard.css";
import { DEFAULT_DEVICE_ID } from "../../services/deviceNames";
import {
  filterTelemetryRecords,
  getLatestTelemetryRecord,
  normalizeTelemetryRecords,
} from "../../services/telemetryUtils";

const API_BASE =
  import.meta.env.VITE_API_URL || "http://localhost:5000";
function TelemetryDashboard({ deviceId = DEFAULT_DEVICE_ID }) {
  const [range, setRange] = useState("all");
  const [enabledMetrics, setEnabledMetrics] = useState({
    temperature: true,
    humidity: true,
    pressure: true,
  });
  const [snapshot, setSnapshot] = useState({
    deviceId: null,
    records: [],
    status: null,
    lastUpdated: null,
  });
  const [requestState, setRequestState] = useState({
    deviceId: null,
    loading: true,
    error: "",
  });

  useEffect(() => {
    let active = true;

    const fetchTelemetry = async () => {
      try {
        const [telemetryResponse, statusResponse] = await Promise.all([
          fetch(
            `${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(deviceId)}&limit=500`
          ),
          fetch(`${API_BASE}/api/telemetry/device-status`),
        ]);

        if (!telemetryResponse.ok) {
          throw new Error(`Unable to fetch telemetry (${telemetryResponse.status})`);
        }

        const data = await telemetryResponse.json();

        if (!data.success) {
          throw new Error(data.message || "Telemetry request failed");
        }

        if (!active) return;

        const records = normalizeTelemetryRecords(data.records);
        let status = null;

        if (statusResponse.ok) {
          const statusData = await statusResponse.json();
          status = (statusData.devices || []).find(
            (device) => device._id === deviceId
          ) || null;
        }

        setSnapshot({
          deviceId,
          records,
          status,
          lastUpdated: new Date(),
        });
        setRequestState({ deviceId, loading: false, error: "" });
      } catch (err) {
        if (active) {
          setRequestState({
            deviceId,
            loading: false,
            error: err.message || "Unable to fetch telemetry",
          });
        }
      }
    };

    fetchTelemetry();

    const interval = setInterval(fetchTelemetry, 3000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [deviceId]);

  const currentSnapshot = snapshot.deviceId === deviceId ? snapshot : null;
  const records = currentSnapshot?.records || [];
  const filteredRecords = filterTelemetryRecords(records, range);
  const record = getLatestTelemetryRecord(filteredRecords);
  const history = filteredRecords
    .map((item) => ({
      timestamp: item.timestamp,
      time: new Date(item.timestamp).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
      temperature: Number.isFinite(item.readings?.temperature) ? item.readings.temperature : null,
      humidity: Number.isFinite(item.readings?.humidity) ? item.readings.humidity : null,
      pressure: Number.isFinite(item.readings?.pressure) ? item.readings.pressure : null,
    }));
  const lastUpdated = currentSnapshot?.lastUpdated || null;
  const loading =
    requestState.deviceId !== deviceId ? true : requestState.loading;
  const error = requestState.deviceId === deviceId ? requestState.error : "";
  const temperature = Number.isFinite(record?.readings?.temperature)
    ? record.readings.temperature
    : null;
  const humidity = Number.isFinite(record?.readings?.humidity)
    ? record.readings.humidity
    : null;
  const pressure = Number.isFinite(record?.readings?.pressure)
    ? record.readings.pressure
    : null;
  const deviceOnline = currentSnapshot?.status?.status === "online";
  const statusLastSeen = currentSnapshot?.status?.lastSeen || null;

  const readings = [
    {
      name: "Temperature",
      value: temperature ?? "--",
      unit: "°C",
      icon: "🌡️",
      color: "#f97316",
      key: "temperature",
    },
    {
      name: "Humidity",
      value: humidity ?? "--",
      unit: "%",
      icon: "💧",
      color: "#38bdf8",
      key: "humidity",
    },
    {
      name: "Pressure",
      value: pressure ?? "--",
      unit: "kPa",
      icon: "⚙️",
      color: "#a78bfa",
      key: "pressure",
    },
  ];

  const enabledCount = Object.values(enabledMetrics).filter(Boolean).length;
  const toggleMetric = (key) => {
    setEnabledMetrics((previous) => {
      if (previous[key] && enabledCount === 1) return previous;
      return { ...previous, [key]: !previous[key] };
    });
  };
  return (
    <div className="telemetry-dashboard">
      <div className="telemetry-heading">
        <div>
          <h1>Live Telemetry</h1>
          <p>Monitor your IoT sensor readings in real time.</p>
        </div>
        <div className="telemetry-heading-actions">
          <div className="telemetry-range" aria-label="Telemetry time range">
            {[["all", "All"], ["1h", "1 hour"], ["6h", "6 hours"], ["24h", "24 hours"], ["7d", "7 days"]].map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={range === value ? "active" : ""}
                onClick={() => setRange(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className={deviceOnline ? "live-indicator" : "live-indicator offline"}>{deviceOnline ? "● LIVE" : "● OFFLINE"}</span>
        </div>
      </div>

      {loading && <p>Loading sensor readings...</p>}
      {error && <p className="telemetry-error">{error}</p>}
      {!loading && !error && !record && (
        <p className="telemetry-empty" role="status">
          No telemetry is available for {deviceId} in the selected range.
        </p>
      )}

      <div className="telemetry-cards">
        {readings.map((item) => (
          <button
            type="button"
            className={`telemetry-card ${enabledMetrics[item.key] ? "enabled" : ""}`}
            key={item.name}
            onClick={() => toggleMetric(item.key)}
            aria-pressed={enabledMetrics[item.key]}
            title={`Toggle ${item.name} chart`}
          >
            <span className="telemetry-icon">{item.icon}</span>
            <p>{item.name}</p>
            <h2 style={{ color: item.color }}>
              {item.value} <small>{item.unit}</small>
            </h2>
            <span className="telemetry-subtitle">
              {item.value === "--"
                ? "No sensor data available"
                : "MongoDB sensor reading"}
            </span>
          </button>
        ))}
      </div>

      <div className="telemetry-chart-card">
        <div className="telemetry-chart-heading">
          <div>
            <h2>Sensor Activity</h2>
            <p>Temperature, humidity and pressure trends</p>
          </div>
          <span>
            Last updated:{" "}
            {lastUpdated ? lastUpdated.toLocaleTimeString() : "--"}
          </span>
        </div>

        {history.length > 0 ? (
          <div className="telemetry-chart">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={history}>
                <CartesianGrid stroke="rgba(148,163,184,0.15)" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={35} />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={46} />
                <Tooltip
                  contentStyle={{
                    background: "#111a2b",
                    border: "1px solid rgba(148,163,184,0.3)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Legend />
                {enabledMetrics.temperature && (
                  <Line type="monotone" dataKey="temperature" name="Temperature (°C)" stroke="#f97316" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                )}
                {enabledMetrics.humidity && (
                  <Line type="monotone" dataKey="humidity" name="Humidity (%)" stroke="#38bdf8" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                )}
                {enabledMetrics.pressure && (
                  <Line type="monotone" dataKey="pressure" name="Pressure (kPa)" stroke="#a78bfa" strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <p className="telemetry-empty">No telemetry history is available for this range.</p>
        )}
      </div>

      <div className="telemetry-device-card">
        <h2>Device Status</h2>
        <div className="telemetry-device-row">
          <div>
            <strong>{deviceId}</strong>
            <p>Selected device</p>
            <p>
              {currentSnapshot?.status?.location ||
                record?.metadata?.location ||
                "Waiting for sensor data"}
            </p>
            {statusLastSeen && (
              <p>Last seen: {new Date(statusLastSeen).toLocaleString()}</p>
            )}
          </div>
          <span className={deviceOnline ? "device-online" : "device-offline"}>
  {deviceOnline ? "● Online" : "● Offline"}
</span>
        </div>
      </div>
    </div>
  );
}

export default TelemetryDashboard;
