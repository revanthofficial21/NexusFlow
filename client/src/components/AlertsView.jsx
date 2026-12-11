import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAlerts } from "../hooks/useAlerts";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

// Matches the hook's MAX_ALERTS, so "page 2" means the next twenty.
const MAX_ALERTS_PER_PAGE = 20;

const when = (timestamp) =>
  timestamp ? new Date(timestamp).toLocaleString() : "-";

/**
 * Alerts view: the full history, filterable by state and by rule, acknowledgeable
 * per row. The sidebar panel shows the newest few; this is the page you work
 * through after an incident.
 */
export default function AlertsView() {
  const [stateFilter, setStateFilter] = useState("");
  const [ruleFilter, setRuleFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [search, setSearch] = useState("");
  const [rules, setRules] = useState([]);
  const [page, setPage] = useState(1);

  const { alerts, total, connected, acknowledge, error } = useAlerts({
    acknowledged: stateFilter || undefined,
    ruleId: ruleFilter || undefined,
    page,
  });

  // A new filter means a new result set: staying on page 4 of the old one shows an
  // empty table and looks like a bug.
  const changeFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  const lastPage = Math.max(1, Math.ceil(total / MAX_ALERTS_PER_PAGE));

  // Rule names come from the pipeline list; alerts only carry the id.
  useEffect(() => {
    let cancelled = false;

    fetch(`${BASE_URL}/api/pipelines`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        setRules(data?.pipelines || []);
      })
      .catch(() => {
        // The filter is a convenience; without it the list still works.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleAlerts = alerts.filter((alert) => {
    const matchesSeverity =
      !severityFilter || String(alert.level || "warn").toLowerCase() === severityFilter;
    const searchable = [
      alert.ruleName,
      alert.message,
      alert.deviceId,
      alert.channel,
      alert.value,
    ]
      .filter((value) => value !== undefined && value !== null)
      .join(" ")
      .toLowerCase();
    return matchesSeverity && searchable.includes(search.trim().toLowerCase());
  });

  return (
    <div className="dashboard-page">
      <section className="dashboard-section">
        <div className="dashboard-section-heading">
          <h2>Alert history</h2>
          <span className="muted">
            <span className={connected ? "dot-on" : "dot-off"} /> live
          </span>
        </div>

        <div className="alert-filters">
          <button
            className={stateFilter === "" ? "active" : ""}
            onClick={() => changeFilter(setStateFilter)("")}
          >
            All
          </button>
          <button
            className={stateFilter === "false" ? "active" : ""}
            onClick={() => changeFilter(setStateFilter)("false")}
          >
            Unacknowledged
          </button>
          <button
            className={stateFilter === "true" ? "active" : ""}
            onClick={() => changeFilter(setStateFilter)("true")}
          >
            Acknowledged
          </button>

          <select
            className="rule-filter"
            value={ruleFilter}
            onChange={(event) => changeFilter(setRuleFilter)(event.target.value)}
            aria-label="filter by rule"
          >
            <option value="">Every rule</option>
            {rules.map((rule) => (
              <option key={rule._id} value={rule._id}>
                {rule.name}
              </option>
            ))}
          </select>
          <select
            className="rule-filter"
            value={severityFilter}
            onChange={(event) => changeFilter(setSeverityFilter)(event.target.value)}
            aria-label="filter by severity"
          >
            <option value="">Every severity</option>
            <option value="critical">Critical</option>
            <option value="warn">Warning</option>
            <option value="info">Info</option>
          </select>
          <input
            className="device-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search alerts"
            aria-label="Search alerts"
          />
        </div>

        {error && (
          <p className="pipeline-error" role="alert">
            Alerts unavailable: {error}
          </p>
        )}

        {total > 0 && (
          <p className="muted">
            {total} alert{total === 1 ? "" : "s"} in total, page {page} of {lastPage}
          </p>
        )}

        {visibleAlerts.length === 0 ? (
          <p className="muted">
            {error ? "Alert history is unavailable." : "No alerts match the current filters."}
          </p>
        ) : (
          <table className="device-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Rule</th>
                <th>Message</th>
                <th>Channel</th>
                <th>Value</th>
                <th>Severity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleAlerts.map((alert) => (
                <tr key={alert._id || `${alert.ruleId}-${alert.at}`}>
                  <td>{when(alert.at)}</td>
                  <td>{alert.ruleName || "-"}</td>
                  <td>{alert.message}</td>
                  <td>{alert.channel || "socket"}</td>
                  <td>{alert.value ?? "-"}</td>
                  <td>
                    <span className={`severity-badge ${String(alert.level || "warn").toLowerCase()}`}>
                      {alert.level || "warn"}
                    </span>
                  </td>
                  <td>
                    {alert.acknowledged ? (
                      <span className="muted">acknowledged</span>
                    ) : (
                      <button
                        className="ack-button"
                        onClick={() => acknowledge(alert)}
                      >
                        Acknowledge
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {lastPage > 1 && (
        <div className="alert-filters">
          <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>
            <ChevronLeft size={15} /> Newer
          </button>
          <button
            disabled={page >= lastPage}
            onClick={() => setPage((current) => current + 1)}
          >
            Older <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
