import { Bell, CheckCircle2, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  AlertSeverity,
  AlertStatus,
  AlertType,
  PipelineAlertRecord,
} from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';

interface AlertsPanelProps {
  alerts: PipelineAlertRecord[];
  onAlertUpdated: (alert: PipelineAlertRecord) => void;
}

const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  threshold_exceeded: 'Threshold Exceeded',
  threshold_below_limit: 'Threshold Below Limit',
  abnormal_telemetry: 'Abnormal Telemetry',
  pipeline_execution_failure: 'Pipeline Failure',
};

const SEVERITY_TONE: Record<AlertSeverity, string> = {
  low: 'text-slate-600',
  medium: 'text-amber-700',
  high: 'text-orange-700',
  critical: 'text-red-700 font-semibold',
};

export function AlertsPanel({ alerts, onAlertUpdated }: AlertsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | AlertStatus>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | AlertType>('all');
  const [search, setSearch] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (typeFilter !== 'all' && a.alertType !== typeFilter) return false;
      if (!q) return true;
      return (
        a.id.toLowerCase().includes(q) ||
        a.deviceId.toLowerCase().includes(q) ||
        a.pipelineName.toLowerCase().includes(q) ||
        a.message.toLowerCase().includes(q)
      );
    });
  }, [alerts, statusFilter, severityFilter, typeFilter, search]);

  const activeCount = useMemo(
    () => alerts.filter((a) => a.status === 'active').length,
    [alerts]
  );

  const handleResolve = async (alertId: string) => {
    setResolvingId(alertId);
    setErrorMsg(null);
    try {
      const updated = await apiClient.resolveAlert(alertId, 'Resolved via Alerts console');
      onAlertUpdated(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to resolve alert.');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Active Alerts</div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              activeCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {activeCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Resolved Alerts</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {alerts.length - activeCount}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Total Alert History</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {alerts.length}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-rose-600" />
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Alert Engine History &amp; Resolution
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID, device, message..."
                className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | AlertStatus)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="resolved">Resolved</option>
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'all' | AlertSeverity)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | AlertType)}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Alert Types</option>
              <option value="threshold_exceeded">Threshold Exceeded</option>
              <option value="threshold_below_limit">Threshold Below Limit</option>
              <option value="abnormal_telemetry">Abnormal Telemetry</option>
              <option value="pipeline_execution_failure">Pipeline Failure</option>
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            {errorMsg}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
            No alerts match the current filters. Alerts trigger automatically when compiled
            pipelines breach thresholds, detect abnormal telemetry, or encounter execution failures.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Alert ID</th>
                  <th className="py-2 pr-3 font-medium">Type</th>
                  <th className="py-2 pr-3 font-medium">Device / Pipeline</th>
                  <th className="py-2 pr-3 font-medium">Condition</th>
                  <th className="py-2 pr-3 font-medium text-right">Value / Limit</th>
                  <th className="py-2 pr-3 font-medium">Severity</th>
                  <th className="py-2 pr-3 font-medium">Delivery</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Time</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((alert) => (
                  <tr key={alert.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700">
                      {alert.id}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {ALERT_TYPE_LABELS[alert.alertType] ?? alert.alertType}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-mono text-slate-900">{alert.deviceId}</div>
                      <div className="text-[11px] text-slate-500">{alert.pipelineName}</div>
                    </td>
                    <td className="py-2.5 pr-3 max-w-xs text-slate-700">
                      <div className="truncate" title={alert.message}>
                        {alert.triggeredCondition}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">{alert.message}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900">
                      {alert.actualValue}
                      {alert.unit}
                      {alert.threshold !== undefined ? (
                        <span className="text-slate-400">
                          {' '}
                          / {alert.threshold}
                          {alert.unit}
                        </span>
                      ) : null}
                    </td>
                    <td className={`py-2.5 pr-3 capitalize ${SEVERITY_TONE[alert.severity]}`}>
                      {alert.severity}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600">
                      {alert.deliveryMode}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`font-medium capitalize ${
                          alert.status === 'resolved' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {alert.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-500 tabular-nums">
                      {new Date(alert.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 text-right">
                      {alert.status === 'active' ? (
                        <button
                          type="button"
                          disabled={resolvingId === alert.id}
                          onClick={() => handleResolve(alert.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                          {resolvingId === alert.id ? 'Resolving...' : 'Resolve'}
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {alert.resolvedAt
                            ? new Date(alert.resolvedAt).toLocaleTimeString()
                            : 'Resolved'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
