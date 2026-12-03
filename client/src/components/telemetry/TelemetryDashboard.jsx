
import { useEffect, useState } from "react";
import "./TelemetryDashboard.css";
import { DEFAULT_DEVICE_ID } from "../../services/deviceNames";

const API_BASE =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

function TelemetryDashboard({ deviceId = DEFAULT_DEVICE_ID }) {
  const [snapshot, setSnapshot] = useState({
    deviceId: null,
    record: null,
    history: [],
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
        const response = await fetch(
          `${API_BASE}/api/telemetry/latest?deviceId=${encodeURIComponent(deviceId)}&limit=100`
        );

        if (!response.ok) {
          throw new Error(`Unable to fetch telemetry (${response.status})`);
        }

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.message || "Telemetry request failed");
        }

        if (!active) return;

        const records = (Array.isArray(data.records) ? data.records : [])
          .slice()
          .reverse();
        const latest = records[records.length - 1] || null;

        const online = Boolean(
          latest?.timestamp &&
            Date.now() - new Date(latest.timestamp).getTime() <= 60000
        );

        setSnapshot({
          deviceId,
          record: latest ? { ...latest, online } : null,
          history: records
            .map((item) => item.readings?.temperature)
            .filter((value) => Number.isFinite(value)),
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
    // Re-fetch when the selected device changes, not just on mount.
  }, [deviceId]);

  const currentSnapshot = snapshot.deviceId === deviceId ? snapshot : null;
  const record = currentSnapshot?.record || null;
  const history = currentSnapshot?.history || [];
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
  // Computed when the data arrives, not during render: Date.now() in render makes
  // the component impure and the linter rejects it.
  const deviceOnline = Boolean(record?.online);

  const readings = [
    {
      name: "Temperature",
      value: temperature ?? "--",
      unit: "°C",
      icon: "🌡️",
      color: "#f97316",
    },
    {
      name: "Humidity",
      value: humidity ?? "--",
      unit: "%",
      icon: "💧",
      color: "#38bdf8",
    },
    {
      name: "Pressure",
      value: pressure ?? "--",
      unit: "kPa",
      icon: "⚙️",
      color: "#a78bfa",
    },
  ];

  return (
    <div className="telemetry-dashboard">
      <div className="telemetry-heading">
        <div>
          <h1>Live Telemetry</h1>
          <p>Monitor your IoT sensor readings in real time.</p>
        </div>
        <span className="live-indicator">● LIVE</span>
      </div>

      {loading && <p>Loading sensor readings...</p>}
      {error && <p className="telemetry-error">{error}</p>}
      {!loading && !error && !record && (
        <p className="telemetry-empty" role="status">
          No telemetry is available for {deviceId} yet.
        </p>
      )}

      <div className="telemetry-cards">
        {readings.map((item) => (
          <div className="telemetry-card" key={item.name}>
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
          </div>
        ))}
      </div>

      <div className="telemetry-chart-card">
        <div className="telemetry-chart-heading">
          <div>
            <h2>Sensor Activity</h2>
            <p>Recent temperature readings</p>
          </div>
          <span>
            Last updated:{" "}
            {lastUpdated ? lastUpdated.toLocaleTimeString() : "--"}
          </span>
        </div>

        <div className="telemetry-bars">
          {history.length > 0 ? (
            history.map((value, index) => (
              <div className="telemetry-bar-column" key={index}>
                <span>{value}</span>
                <div
                  className="telemetry-bar"
                  style={{
                    height: `${Math.max(5, Math.min(value, 100))}%`,
                  }}
                />
                <small>{index + 1}</small>
              </div>
            ))
          ) : (
            <p>No temperature history available.</p>
          )}
        </div>
      </div>

      <div className="telemetry-device-card">
        <h2>Device Status</h2>
        <div className="telemetry-device-row">
          <div>
            <strong>{deviceId}</strong>
            <p>Selected device</p>
            <p>
              {record?.metadata?.location || "Waiting for sensor data"}
            </p>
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
