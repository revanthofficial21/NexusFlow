import { useEffect, useState } from "react";
import { Activity, Wifi, WifiOff, RefreshCw, Cpu } from "lucide-react";
import "./DeviceHealth.css";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

export default function DeviceHealth() {
  const [devices, setDevices] = useState([]);
  const [totalReadings, setTotalReadings] = useState(0);
  const [uptimeById, setUptimeById] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const [statusRes, uptimeRes] = await Promise.all([
          fetch(`${API_BASE}/api/telemetry/device-status`),
          fetch(`${API_BASE}/api/telemetry/uptime`),
        ]);

        if (!statusRes.ok) throw new Error("Unable to fetch device status");

        const data = await statusRes.json();

        if (cancelled) return;

        if (!data.success) throw new Error(data.message || "Request failed");

        setDevices(data.devices || []);
        setTotalReadings(data.totalReadings || 0);

        // Uptime is a second call, and a failure there must not blank the cards.
        if (uptimeRes.ok) {
          const uptimeBody = await uptimeRes.json();
          setUptimeById(
            Object.fromEntries(
              (uptimeBody.devices || []).map((entry) => [entry.deviceId, entry])
            )
          );
        }

        setLastUpdated(new Date());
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

  const getStatus = (device) => device?.status === "online";

  const onlineCount = devices.filter((device) =>
    getStatus(device)
  ).length;

  const offlineCount = devices.length - onlineCount;

  const filteredDevices = devices.filter((device) => {
    const matchesSearch = [device._id, device.deviceType, device.location].some((value) => String(value || "").toLowerCase().includes(search.toLowerCase()));
    const online = getStatus(device);
    const matchesStatus = statusFilter === "all" || (statusFilter === "online" && online) || (statusFilter === "offline" && !online);
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="health-page">
      <div className="health-heading">
        <div>
          <span className="health-eyebrow">NEXUSFLOW MONITORING</span>
          <h1>Device Health Monitor</h1>
          <p>Monitor real-time health and connectivity of your IoT devices.</p>
        </div>
        <button className="health-refresh" onClick={() => setReloadToken((value) => value + 1)}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      <div className="health-stats">
        <div className="health-stat">
          <Cpu />
          <span>Total Devices</span>
          <strong>{devices.length}</strong>
        </div>
        <div className="health-stat">
          <Wifi />
          <span>Online Devices</span>
          <strong>{onlineCount}</strong>
        </div>
        <div className="health-stat">
          <WifiOff />
          <span>Offline Devices</span>
          <strong>{offlineCount}</strong>
        </div>
        <div className="health-stat">
          <Activity />
          <span>Total Readings</span>
          <strong>{totalReadings}</strong>
        </div>
      </div>

      {loading && <p className="health-message">Loading device data...</p>}
      {error && <p className="health-error">{error}</p>}

      <div className="health-list-heading">
        <h2>Connected Devices</h2>
        <span>{filteredDevices.length} of {devices.length} devices</span>
      </div>

      <div className="health-filters">
        <input type="text" placeholder="Search by device, type or location..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Devices</option>
          <option value="online">Online</option>
          <option value="offline">Offline</option>
        </select>
      </div>

      <div className="health-device-list">
        {filteredDevices.map((device) => {
          const online = getStatus(device);
          const readings = device.latestReadings || {};

          return (
            <div className="health-device-card" key={device._id}>
              <div className="health-device-top">
                <div className="health-device-icon"><Cpu size={22} /></div>
                <span className={`health-status ${online ? "online" : "offline"}`}>
                  {online ? <Wifi size={14} /> : <WifiOff size={14} />}
                  {online ? "Online" : "Offline"}
                </span>
              </div>

              <h3>{device._id || "Unknown Device"}</h3>
              <p>{device.deviceType || "Device type unavailable"}</p>
              <p>{device.location || "Location unavailable"}</p>

              <div className="health-readings">
                <div>
                  <span>Temperature</span>
                  <strong>{readings.temperature ?? "--"} deg C</strong>
                </div>
                <div>
                  <span>Humidity</span>
                  <strong>{readings.humidity ?? "--"} %</strong>
                </div>
                <div>
                  <span>Pressure</span>
                  <strong>{readings.pressure ?? "--"} kPa</strong>
                </div>
              </div>

              <div className="health-readings">
                <div>
                  <span>Uptime</span>
                  <strong>
                    {uptimeById[device._id]?.uptimePercentage === null ||
                    uptimeById[device._id]?.uptimePercentage === undefined
                      ? "--"
                      : `${uptimeById[device._id].uptimePercentage}%`}
                  </strong>
                </div>
                <div>
                  <span>Readings</span>
                  <strong>{device.totalReadings ?? 0}</strong>
                </div>
              </div>

              <small>
                Last seen: {device.lastSeen
                  ? new Date(device.lastSeen).toLocaleString()
                  : "No data"}
              </small>
            </div>
          );
        })}
      </div>

      {!loading && !error && devices.length === 0 && (
        <p className="health-message">No devices found in telemetry records.</p>
      )}

      <p className="health-updated">
        Last updated: {lastUpdated ? lastUpdated.toLocaleTimeString() : "--"} - Auto refresh every 10 seconds
      </p>
    </div>
  );
}



