import { useEffect, useState } from "react";
import { RefreshCw, GitCompareArrows, TrendingUp } from "lucide-react";
import { useDevices } from "../hooks/useDevices";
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

  const first = devices.find((d) => d._id === firstId);
  const second = devices.find((d) => d._id === secondId);

  const getValue = (device, key) => {
    const value = device?.latestReadings?.[key];
    return Number.isFinite(Number(value)) && value !== null ? Number(value) : null;
  };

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
            {devices.map((d) => <option key={d._id} value={d._id}>{d._id}</option>)}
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
                  {device.lastSeen ? new Date(device.lastSeen).toLocaleString() : "Unavailable"}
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
      <p className="comparison-updated">Data refreshes automatically every 10 seconds.</p>
    </section>
  );
}


