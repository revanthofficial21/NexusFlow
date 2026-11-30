import { useMemo, useState } from "react";
import "./AlertsDashboard.css";

const initialAlerts = [
  { id: 1, device: "Turbine-Sensor-01", type: "High Temperature", severity: "Critical", message: "Temperature reached 110°C, exceeding the configured threshold.", time: "Today, 10:42 AM", status: "Active" },
  { id: 2, device: "Pressure-Sensor-02", type: "Low Pressure", severity: "Warning", message: "Pressure reading dropped below the expected range.", time: "Today, 10:18 AM", status: "Active" },
  { id: 3, device: "Humidity-Sensor-03", type: "High Humidity", severity: "Warning", message: "Humidity level is above the recommended operating range.", time: "Today, 9:56 AM", status: "Acknowledged" },
  { id: 4, device: "Turbine-Sensor-01", type: "Device Offline", severity: "Critical", message: "No recent telemetry received from this device.", time: "Yesterday, 8:30 PM", status: "Active" },
  { id: 5, device: "Flow-Sensor-04", type: "Connection Restored", severity: "Info", message: "Device connection has been restored.", time: "Yesterday, 6:15 PM", status: "Acknowledged" },
];

function AlertsDashboard() {
  const [alerts, setAlerts] = useState(initialAlerts);
  const [severity, setSeverity] = useState("All");
  const [status, setStatus] = useState("All");
  const [search, setSearch] = useState("");

  const filteredAlerts = useMemo(() => alerts.filter((alert) => {
    const matchesSeverity = severity === "All" || alert.severity === severity;
    const matchesStatus = status === "All" || alert.status === status;
    const matchesSearch = `${alert.device} ${alert.type} ${alert.message}`.toLowerCase().includes(search.toLowerCase());
    return matchesSeverity && matchesStatus && matchesSearch;
  }), [alerts, severity, status, search]);

  const acknowledgeAlert = (id) => {
    setAlerts((current) => current.map((alert) =>
      alert.id === id ? { ...alert, status: "Acknowledged" } : alert
    ));
  };

  const activeCount = alerts.filter((alert) => alert.status === "Active").length;
  const criticalCount = alerts.filter((alert) => alert.severity === "Critical" && alert.status === "Active").length;
  const warningCount = alerts.filter((alert) => alert.severity === "Warning" && alert.status === "Active").length;

  return (
    <section className="alerts-page">
      <div className="alerts-heading">
        <div>
          <h1>Alerts Center</h1>
          <p>Review device events and monitor alert activity.</p>
        </div>
        <span className="alerts-demo-label">Sample data</span>
      </div>

      <div className="alerts-summary">
        <article className="alert-summary-card">
          <span>Total Alerts</span>
          <strong>{alerts.length}</strong>
          <small>All recorded events</small>
        </article>
        <article className="alert-summary-card critical-card">
          <span>Critical</span>
          <strong>{criticalCount}</strong>
          <small>Require attention</small>
        </article>
        <article className="alert-summary-card warning-card">
          <span>Warnings</span>
          <strong>{warningCount}</strong>
          <small>Active warnings</small>
        </article>
        <article className="alert-summary-card active-card">
          <span>Active Alerts</span>
          <strong>{activeCount}</strong>
          <small>Awaiting acknowledgement</small>
        </article>
      </div>

      <div className="alerts-toolbar">
        <input
          type="search"
          placeholder="Search device or alert..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select value={severity} onChange={(event) => setSeverity(event.target.value)}>
          <option value="All">All severities</option>
          <option value="Critical">Critical</option>
          <option value="Warning">Warning</option>
          <option value="Info">Info</option>
        </select>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="All">All statuses</option>
          <option value="Active">Active</option>
          <option value="Acknowledged">Acknowledged</option>
        </select>
      </div>

      <div className="alerts-list">
        <div className="alerts-list-heading">
          <h2>Recent Alerts</h2>
          <span>{filteredAlerts.length} results</span>
        </div>

        {filteredAlerts.length ? filteredAlerts.map((alert) => (
          <article className="alert-item" key={alert.id}>
            <div className={`alert-severity-icon ${alert.severity.toLowerCase()}`}>
              {alert.severity === "Critical" ? "!" : alert.severity === "Warning" ? "?" : "i"}
            </div>
            <div className="alert-content">
              <div className="alert-title-row">
                <h3>{alert.type}</h3>
                <span className={`alert-badge ${alert.severity.toLowerCase()}`}>{alert.severity}</span>
              </div>
              <p>{alert.message}</p>
              <div className="alert-meta">
                <span>{alert.device}</span>
                <span>{alert.time}</span>
                <span className={`alert-status ${alert.status.toLowerCase()}`}>{alert.status}</span>
              </div>
            </div>
            {alert.status === "Active" && (
              <button className="acknowledge-button" onClick={() => acknowledgeAlert(alert.id)}>
                Acknowledge
              </button>
            )}
          </article>
        )) : (
          <div className="alerts-empty">No alerts match your filters.</div>
        )}
      </div>
    </section>
  );
}

export default AlertsDashboard;
