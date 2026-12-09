import { useState } from 'react';
import { NODE_DEFINITIONS_LIST } from '../../../shared/nodeRegistry.ts';
import type {
  DatabaseStatus,
  DeviceRecord,
  ExecutionLogEntry,
  GeneratorStatus,
  ManagedPipelineSummary,
  PipelineAlertRecord,
  PipelineExecutionStatus,
  PipelineGraph,
  StreamPacket,
  TelemetryReading,
} from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';
import { TelemetryCanvasChart } from './TelemetryCanvasChart.tsx';

export type WorkspacePage =
  | 'overview'
  | 'builder'
  | 'devices'
  | 'telemetry'
  | 'alerts'
  | 'logs'
  | 'settings';

interface DashboardOverviewProps {
  backendConnected: boolean;
  socketConnected: boolean;
  database: DatabaseStatus;
  pipeline: PipelineExecutionStatus;
  pipelines: ManagedPipelineSummary[];
  currentGraph: PipelineGraph;
  generator: GeneratorStatus;
  devices: DeviceRecord[];
  telemetryCount: number;
  streamReadings: TelemetryReading[];
  results: Array<{ pipelineId?: string; nodeId: string; packet: StreamPacket; recordedAt: string }>;
  alerts: PipelineAlertRecord[];
  logs: ExecutionLogEntry[];
  onNavigateTab: (tab: WorkspacePage) => void;
  onManualTelemetryResult: (reading: TelemetryReading, storedInDb: boolean) => void;
}

const STATE_LABEL: Record<PipelineExecutionStatus['state'], { text: string; tone: string }> = {
  draft: { text: 'Draft', tone: 'text-slate-700' },
  validated: { text: 'Validated', tone: 'text-sky-700' },
  running: { text: 'Running', tone: 'text-emerald-700' },
  stopped: { text: 'Stopped', tone: 'text-amber-700' },
  failed: { text: 'Failed', tone: 'text-red-700' },
};

export function DashboardOverview({
  backendConnected,
  socketConnected,
  database,
  pipeline,
  pipelines,
  currentGraph,
  generator,
  devices,
  telemetryCount,
  streamReadings,
  results,
  alerts,
  logs,
  onNavigateTab,
  onManualTelemetryResult,
}: DashboardOverviewProps) {
  const [testDeviceId, setTestDeviceId] = useState('sensor-temp-01');
  const [testValue, setTestValue] = useState('34.5');
  const [injectStatus, setInjectStatus] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const handleSendSingleReading = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setInjectStatus(null);
    try {
      const res = await apiClient.ingestTelemetry({
        deviceId: testDeviceId,
        sensorType: 'temperature',
        value: Number(testValue),
        unit: '°C',
        timestamp: new Date().toISOString(),
        source: 'generated',
        isGenerated: true,
      });
      if (res.reading) {
        onManualTelemetryResult(res.reading, res.storedInDb);
      }
      if (res.storedInDb) {
        setInjectStatus(
          `HTTP ${res.status}: Reading stored in MongoDB Time-Series and dispatched to RxJS stream.`
        );
      } else if (res.storedInMemory) {
        setInjectStatus(
          `HTTP ${res.status}: Reading stored in In-Memory Fallback and dispatched to RxJS stream.`
        );
      } else {
        setInjectStatus(`HTTP ${res.status}: Rejected — ${res.error ?? 'Invalid payload'}`);
      }
    } catch (err) {
      setInjectStatus(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setSending(false);
    }
  };

  const stateMeta = STATE_LABEL[pipeline.state];
  const activePipelinesCount = pipelines.filter((p) => p.status.state === 'running').length;
  const activeAlertsCount = alerts.filter((a) => a.status === 'active').length;
  const onlineDevicesCount = devices.filter((d) => d.status === 'online').length;

  const dbLabel =
    database.state === 'connected'
      ? 'Connected'
      : database.state === 'not_configured'
      ? 'Not Configured'
      : database.state === 'connecting'
      ? 'Connecting...'
      : 'Disconnected';

  return (
    <div className="space-y-6">
      {/* Core KPI Grid (Driven Strictly by Real Application State) */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Total / Active Pipelines</div>
          <div className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {pipelines.length} / {activePipelinesCount}
          </div>
          <div className="mt-1 truncate text-xs text-slate-600">
            Selected:{' '}
            <span className={`font-semibold ${stateMeta.tone}`}>{stateMeta.text}</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Connected Devices</div>
          <div className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {devices.length}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Online now: <span className="font-mono tabular-nums">{onlineDevicesCount}</span> ·
            Generator: {generator.running ? 'Running' : 'Stopped'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Telemetry Readings</div>
          <div className="mt-2 font-mono text-xl font-semibold text-slate-900 tabular-nums">
            {Math.max(telemetryCount, streamReadings.length)}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Stream processed:{' '}
            <span className="font-mono tabular-nums">{pipeline.totalPacketsProcessed}</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Active Alerts</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              activeAlertsCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {activeAlertsCount}
          </div>
          <div className="mt-1 text-xs text-slate-600">
            Total recorded: <span className="font-mono tabular-nums">{alerts.length}</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Backend &amp; Storage</div>
          <div className="mt-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
            <span
              className={`h-2 w-2 rounded-full ${
                backendConnected && socketConnected ? 'bg-emerald-600' : 'bg-amber-600'
              }`}
            />
            <span>{backendConnected ? 'API Online' : 'Offline'}</span>
            <span className="text-slate-400">·</span>
            <span className="text-xs font-medium text-slate-700">DB: {dbLabel}</span>
          </div>
          <div className="mt-1.5 truncate text-xs text-slate-500">
            {database.state === 'connected'
              ? `${database.dbName}.${database.collectionName}`
              : 'In-memory fallback active'}
          </div>
        </div>
      </section>

      {pipeline.lastError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          <span className="font-semibold">Pipeline Execution Error: </span>
          {pipeline.lastError}
        </div>
      )}

      {/* Telemetry Oscilloscope + Quick Test Ingestion */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Live Telemetry &amp; Pipeline Output Stream
              </h2>
              <p className="text-xs text-slate-500">
                Real-time stream values rendered from incoming telemetry and compiled RxJS output.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigateTab('telemetry')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Telemetry Monitor
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('builder')}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Open Rule Builder
              </button>
            </div>
          </div>
          <TelemetryCanvasChart rawReadings={streamReadings} processedResults={results} />
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Pipeline &amp; Telemetry Test Input
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Send a test reading to <code className="text-[11px]">POST /api/telemetry</code>.
            </p>

            <form onSubmit={handleSendSingleReading} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Device ID</label>
                <input
                  type="text"
                  value={testDeviceId}
                  onChange={(e) => setTestDeviceId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Temperature Value (°C)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={testValue}
                  onChange={(e) => setTestValue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={sending}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {sending ? 'Sending...' : 'Send Test Telemetry'}
              </button>
            </form>

            {injectStatus && (
              <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
                {injectStatus}
              </p>
            )}
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Active Graph Nodes</span>
              <span className="font-mono text-[11px] tabular-nums">
                {currentGraph.nodes.length} nodes / {currentGraph.edges.length} edges
              </span>
            </div>
            <div className="mt-1 flex justify-between">
              <span>Execution Order</span>
              <span className="font-mono text-[11px]">
                {pipeline.topologicalOrder.length > 0
                  ? `${pipeline.topologicalOrder.length} compiled`
                  : 'Not compiled'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Execution Results & Alerts Grid */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Pipeline Execution Results
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {results.length} recent
            </span>
          </div>

          {results.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
              No pipeline execution output yet. Start a pipeline and send or generate telemetry.
            </div>
          ) : (
            <div className="max-h-72 overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Device</th>
                    <th className="py-2 pr-3 font-medium text-right">Raw</th>
                    <th className="py-2 pr-3 font-medium text-right">Output</th>
                    <th className="py-2 pr-3 font-medium">Evaluation</th>
                    <th className="py-2 font-medium">Origin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {results.slice(0, 20).map((row, idx) => (
                    <tr key={`${row.packet.packetId}-${idx}`} className="hover:bg-slate-50">
                      <td className="py-2 pr-3 font-mono text-slate-900">
                        {row.packet.deviceId}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono text-slate-600 tabular-nums">
                        {row.packet.rawValue} {row.packet.unit}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                        {row.packet.value} {row.packet.unit}
                      </td>
                      <td className="py-2 pr-3">
                        {row.packet.evaluationStatus ? (
                          <span
                            className={`font-mono font-semibold ${
                              row.packet.breached ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {row.packet.evaluationStatus}
                          </span>
                        ) : (
                          <span className="text-slate-500">{row.packet.operator ?? 'stream'}</span>
                        )}
                      </td>
                      <td className="py-2 text-slate-600">
                        {row.packet.isGenerated ? 'Generated' : 'Physical'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Recent Alert Engine Events
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('alerts')}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              Manage All Alerts ({alerts.length})
            </button>
          </div>

          {alerts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
              No threshold breaches or telemetry anomalies recorded yet.
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
              {alerts.slice(0, 15).map((alert) => (
                <div key={alert.id} className="py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-semibold ${
                        alert.status === 'resolved' ? 'text-slate-600' : 'text-red-700'
                      }`}
                    >
                      {alert.alertType.replaceAll('_', ' ')} · {alert.deviceId}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {new Date(alert.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-800">{alert.message}</p>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Status: <span className="font-mono">{alert.status}</span> · Mode:{' '}
                    <span className="font-mono">{alert.deliveryMode}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Recent Pipeline Activity + Node Registry */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Recent Pipeline Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('logs')}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              View Logs
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
              No pipeline lifecycle events logged yet.
            </div>
          ) : (
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 text-xs">
              {logs.slice(0, 10).map((log) => (
                <div key={log.id} className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{log.pipelineName}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="mt-0.5 text-slate-600">{log.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Centralized Node Library Registry
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {NODE_DEFINITIONS_LIST.length} node types
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Node Type</th>
                  <th className="py-2 pr-4 font-medium">Category</th>
                  <th className="py-2 pr-4 font-medium">Ports</th>
                  <th className="py-2 font-medium">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {NODE_DEFINITIONS_LIST.map((def) => (
                  <tr key={def.type}>
                    <td className="py-2 pr-4 font-semibold text-slate-900">
                      {def.label}
                    </td>
                    <td className="py-2 pr-4 capitalize text-slate-600">{def.category}</td>
                    <td className="py-2 pr-4 font-mono text-slate-600 tabular-nums">
                      {def.inputs.length} in / {def.outputs.length} out
                    </td>
                    <td className="py-2 text-slate-600">{def.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}
