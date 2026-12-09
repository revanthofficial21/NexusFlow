import { useCallback, useEffect, useState } from "react";
import DevicesPanel from "./DevicesPanel";
import { deviceLabel } from "../services/deviceNames";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

const timeAgo = (timestamp) => {
  if (!timestamp) return "never";

  const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);

  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
};

/**
 * Devices view: who is reporting, and what they are called.
 *
 * The telemetry only carries a device id, so names come from the registry
 * (GET /api/devices) and are editable here. Renaming writes to the registry, never
 * to history.
 */
export default function DevicesView({ onSelect, selectedDeviceId }) {
  const [devices, setDevices] = useState([]);
  const [registry, setRegistry] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [uptimeById, setUptimeById] = useState({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("lastSeen");
  const [detailsId, setDetailsId] = useState(selectedDeviceId || "");

  const load = useCallback(async () => {
    try {
      const [statusRes, registryRes, uptimeRes] = await Promise.all([
        fetch(`${BASE_URL}/api/telemetry/device-status`),
        fetch(`${BASE_URL}/api/devices`),
        fetch(`${BASE_URL}/api/telemetry/uptime`),
      ]);

      if (!statusRes.ok) {
        throw new Error(`the API answered ${statusRes.status}`);
      }

      const statusBody = await statusRes.json();
      const registryBody = registryRes.ok ? await registryRes.json() : { devices: [] };
      const uptimeBody = uptimeRes.ok ? await uptimeRes.json() : { devices: [] };

      setDevices(statusBody.devices || []);
      setUptimeById(
        Object.fromEntries(
          (uptimeBody.devices || []).map((entry) => [entry.deviceId, entry])
        )
      );
      setRegistry(
        Object.fromEntries(
          (registryBody.devices || []).map((entry) => [entry.deviceId, entry])
        )
      );
      setError("");
    } catch (cause) {
      setError(cause.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (!cancelled) await load();
    };

    run();

    const timer = setInterval(run, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [load]);

  const startEditing = (deviceId) => {
    setEditing(deviceId);
    setDraft(registry[deviceId]?.name || "");
  };

  const saveName = async (deviceId) => {
    setSaving(true);

    try {
      const response = await fetch(
        `${BASE_URL}/api/devices/${encodeURIComponent(deviceId)}`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: draft }),
        }
      );

      const body = await response.json();

      if (!response.ok) {
        throw new Error(body?.message || `the API answered ${response.status}`);
      }

      setRegistry((previous) => ({ ...previous, [deviceId]: body.device }));
      setEditing(null);
      setError("");
    } catch (cause) {
      setError(cause.message);
    } finally {
      setSaving(false);
    }
  };

  const online = devices.filter((device) => device.status === "online").length;
  const visibleDevices = devices
    .filter((device) => {
      const entry = registry[device._id] || {};
      const searchable = [
        device._id,
        entry.name,
        entry.deviceType,
        device.deviceType,
        entry.location,
        device.location,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      const matchesSearch = searchable.includes(search.trim().toLowerCase());
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "online" && device.status === "online") ||
        (statusFilter === "offline" && device.status !== "online");
      return matchesSearch && matchesStatus;
    })
    .sort((left, right) => {
      if (sortBy === "name") {
        return String(registry[left._id]?.name || left._id).localeCompare(
          String(registry[right._id]?.name || right._id)
        );
      }
      if (sortBy === "readings") {
        return (right.totalReadings || 0) - (left.totalReadings || 0);
      }
      return new Date(right.lastSeen || 0).getTime() - new Date(left.lastSeen || 0).getTime();
    });
  // The panel follows the app's selection when the user has not clicked a row, so
  // picking a device in the chart does not leave the panel describing another one.
  const detailsDevice =
    devices.find((device) => device._id === detailsId) ||
    devices.find((device) => device._id === selectedDeviceId) ||
    visibleDevices[0] ||
    null;

  const selectDevice = (deviceId) => {
    setDetailsId(deviceId);
    onSelect?.(deviceId);
  };
  const detailsUptime =
    detailsDevice?._id ? uptimeById[detailsDevice._id]?.uptimePercentage : null;

  return (
    <div className="dashboard-page">
      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Reporting devices</h2>
          <span className="muted">
            {visibleDevices.length} shown, {devices.length} total, {online} online
          </span>
        </div>

        <div className="device-management-toolbar">
          <input
            className="device-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search devices"
            aria-label="Search devices"
          />
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter device status">
            <option value="all">All statuses</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
          </select>
          <select value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort devices">
            <option value="lastSeen">Last seen</option>
            <option value="name">Name</option>
            <option value="readings">Reading count</option>
          </select>
        </div>

        {loading && <p className="muted">Loading devices…</p>}
        {error && <p className="muted">Devices unavailable: {error}</p>}

        {!loading && !error && devices.length === 0 && (
          <p className="muted">
            No device has sent a reading yet. Ingest one with{" "}
            <code>POST /api/telemetry/ingest</code>.
          </p>
        )}

        {visibleDevices.length > 0 && (
          <div className="device-table-wrap">
          <table className="device-table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Type</th>
                <th>Location</th>
                <th>Readings</th>
                <th>Last seen</th>
                <th>Status</th>
                <th>Uptime</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleDevices.map((device) => {
                const entry = registry[device._id] || {};
                const uptime = uptimeById[device._id]?.uptimePercentage;

                return (
                  <tr
                    key={device._id}
                    className={`${device.status !== "online" ? "device-row-offline" : ""} ${detailsId === device._id ? "device-row-selected" : ""}`}
                    onClick={() => selectDevice(device._id)}
                  >
                    <td>
                      {editing === device._id ? (
                        <span
                          className="rename-cell"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <input
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            placeholder="Name this device"
                            aria-label={`name for ${device._id}`}
                            maxLength={120}
                          />
                          <button
                            className="ack-button"
                            disabled={saving}
                            onClick={() => saveName(device._id)}
                          >
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            className="link-button"
                            onClick={() => setEditing(null)}
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <>
                          <button
                            className="link-button"
                            aria-pressed={device._id === selectedDeviceId}
                            onClick={(event) => {
                              event.stopPropagation();
                              selectDevice(device._id);
                            }}
                            title="Chart this device"
                          >
                            {deviceLabel(registry, device._id)}
                          </button>
                          {entry.name && (
                            <p className="muted device-id">{device._id}</p>
                          )}
                        </>
                      )}
                    </td>
                    <td>{entry.deviceType || device.deviceType || "-"}</td>
                    <td>{entry.location || device.location || "-"}</td>
                    <td>{device.totalReadings ?? 0}</td>
                    <td>{timeAgo(device.lastSeen)}</td>
                    <td>
                      <span
                        className={
                          device.status === "online"
                            ? "dashboard-status running"
                            : "dashboard-status paused"
                        }
                      >
                        {device.status}
                      </span>
                    </td>
                    <td>
                      {uptime === null || uptime === undefined ? "--" : (
                        <div className="uptime-cell" title={`${uptime}% uptime`}>
                          <span>{uptime}%</span>
                          <div className="uptime-track">
                            <div style={{ width: `${Math.max(0, Math.min(100, uptime))}%` }} />
                          </div>
                        </div>
                      )}
                    </td>
                    <td>
                      {editing !== device._id && (
                        <button
                          className="link-button"
                          onClick={() => startEditing(device._id)}
                        >
                          Rename
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </section>

      {detailsDevice && (
        <section className="dashboard-section device-details-panel">
          <div className="dashboard-section-heading">
            <h2>Device details</h2>
            <span className={detailsDevice.status === "online" ? "dashboard-status running" : "dashboard-status paused"}>
              {detailsDevice.status}
            </span>
          </div>
          <div className="device-details-grid">
            <div>
              <span className="muted">Device</span>
              <strong>{registry[detailsDevice._id]?.name || detailsDevice._id}</strong>
              {registry[detailsDevice._id]?.name && <small>{detailsDevice._id}</small>}
            </div>
            <div>
              <span className="muted">Last seen</span>
              <strong>{timeAgo(detailsDevice.lastSeen)}</strong>
              <small>{detailsDevice.lastSeen ? new Date(detailsDevice.lastSeen).toLocaleString() : "Never"}</small>
            </div>
            <div>
              <span className="muted">Uptime</span>
              <strong>{detailsUptime === null || detailsUptime === undefined ? "--" : `${detailsUptime}%`}</strong>
              <small>{detailsDevice.totalReadings ?? 0} readings</small>
            </div>
            {[
              ["Temperature", detailsDevice.latestReadings?.temperature, "°C"],
              ["Humidity", detailsDevice.latestReadings?.humidity, "%"],
              ["Pressure", detailsDevice.latestReadings?.pressure, "kPa"],
            ].map(([label, value, unit]) => (
              <div key={label}>
                <span className="muted">{label}</span>
                <strong>{Number.isFinite(value) ? `${value} ${unit}` : "--"}</strong>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Device summary</h2>
          <span className="muted">pick one to chart it</span>
        </div>

        <DevicesPanel
          onSelect={onSelect}
          selectedDeviceId={selectedDeviceId}
          registry={registry}
        />
      </section>
    </div>
  );
}
