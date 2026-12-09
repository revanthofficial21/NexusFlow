import {
  Activity,
  Bell,
  Cpu,
  LayoutDashboard,
  Menu,
  ScrollText,
  Settings,
  Workflow,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createDefaultPipelineGraph } from '../shared/nodeRegistry.ts';
import type {
  DatabaseStatus,
  DeviceRecord,
  ExecutionLogEntry,
  GeneratorStatus,
  ManagedPipelineSummary,
  NodeTraceSnapshot,
  PipelineAlertRecord,
  PipelineExecutionStatus,
  PipelineGraph,
  SmsProviderStatus,
  StreamPacket,
  TelemetryReading,
} from '../shared/types.ts';
import { AlertsPanel } from './components/dashboard/AlertsPanel.tsx';
import { DashboardOverview, type WorkspacePage } from './components/dashboard/DashboardOverview.tsx';
import { DevicesPanel } from './components/dashboard/DevicesPanel.tsx';
import { ExecutionLogsPanel } from './components/dashboard/ExecutionLogsPanel.tsx';
import { SettingsPanel } from './components/dashboard/SettingsPanel.tsx';
import { TelemetryGeneratorPanel } from './components/dashboard/TelemetryGeneratorPanel.tsx';
import { RuleBuilderCanvas } from './components/graph/RuleBuilderCanvas.tsx';
import { apiClient } from './services/api.ts';
import { getSocketClient } from './services/socket.ts';

const INITIAL_DB: DatabaseStatus = {
  state: 'not_configured',
  configured: false,
  dbName: null,
  collectionName: 'telemetry_readings',
  isTimeSeries: false,
  lastError: null,
};

const INITIAL_SMS: SmsProviderStatus = {
  mode: 'simulated',
  configured: false,
  description: 'Safe Simulated Mode active (SMS_WEBHOOK_URL not configured).',
};

const INITIAL_PIPELINE: PipelineExecutionStatus = {
  pipelineId: 'pipeline-default-temp-guard',
  pipelineName: 'Temperature Moving Average Guard',
  state: 'draft',
  compiledAt: null,
  startedAt: null,
  stoppedAt: null,
  totalPacketsProcessed: 0,
  totalAlertsTriggered: 0,
  activeSubscriptionCount: 0,
  topologicalOrder: [],
  lastError: null,
  nodeTraces: {},
};

const INITIAL_GENERATOR: GeneratorStatus = {
  running: false,
  config: {
    deviceId: 'sensor-temp-01',
    sensorType: 'temperature',
    unit: '°C',
    intervalMs: 1000,
    baseValue: 26,
    variance: 4.5,
    spikeProbability: 0.2,
    spikeDelta: 10,
  },
  startedAt: null,
  generatedCount: 0,
  storedInDbCount: 0,
  storedInMemoryCount: 0,
  pipelineForwardedCount: 0,
  failedCount: 0,
  lastReading: null,
  lastError: null,
};

const NAV_ITEMS: Array<{
  id: WorkspacePage;
  label: string;
  title: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Dashboard', title: 'Operations Dashboard', icon: LayoutDashboard },
  { id: 'builder', label: 'Visual Rule Builder', title: 'Visual Rule Builder', icon: Workflow },
  { id: 'devices', label: 'Devices', title: 'Connected Devices', icon: Cpu },
  {
    id: 'telemetry',
    label: 'Telemetry Monitoring',
    title: 'Telemetry Monitoring & Generator',
    icon: Activity,
  },
  { id: 'alerts', label: 'Alerts', title: 'Alert Engine & History', icon: Bell },
  { id: 'logs', label: 'Execution Logs', title: 'Pipeline Execution Logs', icon: ScrollText },
  {
    id: 'settings',
    label: 'Settings & Status',
    title: 'Settings, Storage & Benchmark',
    icon: Settings,
  },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspacePage>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [backendConnected, setBackendConnected] = useState(false);
  const [socketConnected, setSocketConnected] = useState(false);

  const [database, setDatabase] = useState<DatabaseStatus>(INITIAL_DB);
  const [smsProvider, setSmsProvider] = useState<SmsProviderStatus>(INITIAL_SMS);
  const [pipeline, setPipeline] = useState<PipelineExecutionStatus>(INITIAL_PIPELINE);
  const [pipelines, setPipelines] = useState<ManagedPipelineSummary[]>([]);
  const [currentGraph, setCurrentGraph] = useState<PipelineGraph>(() =>
    createDefaultPipelineGraph()
  );
  const [generator, setGenerator] = useState<GeneratorStatus>(INITIAL_GENERATOR);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [telemetryCount, setTelemetryCount] = useState(0);

  const [streamReadings, setStreamReadings] = useState<TelemetryReading[]>([]);
  const [results, setResults] = useState<
    Array<{ pipelineId?: string; nodeId: string; packet: StreamPacket; recordedAt: string }>
  >([]);
  const [alerts, setAlerts] = useState<PipelineAlertRecord[]>([]);
  const [logs, setLogs] = useState<ExecutionLogEntry[]>([]);
  const [headerBusy, setHeaderBusy] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const loadInitialState = useCallback(async () => {
    try {
      const [sys, pipeData, resData, bufData, logsData] = await Promise.all([
        apiClient.getSystemStatus(),
        apiClient.getCurrentPipeline(),
        apiClient.getPipelineResults(),
        apiClient.getStreamBuffer(),
        apiClient.getPipelineLogs({ limit: 80 }),
      ]);
      setBackendConnected(true);
      setDatabase(sys.database);
      if (sys.smsProvider) setSmsProvider(sys.smsProvider);
      setPipeline(pipeData.status);
      setPipelines(sys.pipelines ?? []);
      setCurrentGraph(pipeData.graph);
      setGenerator(sys.generator);
      setDevices(sys.devices ?? []);
      setTelemetryCount(sys.telemetryCount ?? bufData.length);
      setResults(resData.results);
      setAlerts(resData.alerts);
      setStreamReadings(bufData);
      setLogs(logsData);
      setBannerError(null);
    } catch (err) {
      setBackendConnected(false);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to reach NexusFlow backend API.'
      );
    }
  }, []);

  useEffect(() => {
    void loadInitialState();

    const socket = getSocketClient();

    const handleConnect = () => {
      setSocketConnected(true);
      setBackendConnected(true);
    };
    const handleDisconnect = () => {
      setSocketConnected(false);
    };
    const handleConnectError = () => {
      setSocketConnected(false);
    };

    const handleSystemInit = (payload: {
      database: DatabaseStatus;
      smsProvider?: SmsProviderStatus;
      pipeline: PipelineExecutionStatus;
      pipelines?: ManagedPipelineSummary[];
      generator: GeneratorStatus;
      devices?: DeviceRecord[];
      results: Array<{ pipelineId?: string; nodeId: string; packet: StreamPacket; recordedAt: string }>;
      alerts: PipelineAlertRecord[];
      logs?: ExecutionLogEntry[];
      telemetryCount?: number;
    }) => {
      setBackendConnected(true);
      if (payload.database) setDatabase(payload.database);
      if (payload.smsProvider) setSmsProvider(payload.smsProvider);
      if (payload.pipeline) setPipeline(payload.pipeline);
      if (payload.pipelines) setPipelines(payload.pipelines);
      if (payload.generator) setGenerator(payload.generator);
      if (payload.devices) setDevices(payload.devices);
      if (payload.results) setResults(payload.results);
      if (payload.alerts) setAlerts(payload.alerts);
      if (payload.logs) setLogs(payload.logs);
      if (typeof payload.telemetryCount === 'number') {
        setTelemetryCount(payload.telemetryCount);
      }
    };

    const handleDbStatus = (db: DatabaseStatus) => setDatabase(db);
    const handlePipelineStatus = (status: PipelineExecutionStatus) => setPipeline(status);
    const handlePipelinesUpdated = (list: ManagedPipelineSummary[]) => setPipelines(list);
    const handlePipelineTrace = (trace: NodeTraceSnapshot) => {
      setPipeline((prev) => {
        if (trace.pipelineId && trace.pipelineId !== prev.pipelineId) {
          return prev;
        }
        return {
          ...prev,
          nodeTraces: {
            ...prev.nodeTraces,
            [trace.nodeId]: trace,
          },
        };
      });
    };
    const handlePipelineResult = (entry: {
      pipelineId?: string;
      nodeId: string;
      packet: StreamPacket;
      recordedAt: string;
    }) => {
      setResults((prev) => [entry, ...prev].slice(0, 100));
    };
    const handlePipelineAlert = (alert: PipelineAlertRecord) => {
      setAlerts((prev) => {
        const filtered = prev.filter((a) => a.id !== alert.id);
        return [alert, ...filtered].slice(0, 150);
      });
    };
    const handleAlertUpdated = (updated: PipelineAlertRecord) => {
      setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    };
    const handlePipelineLog = (entry: ExecutionLogEntry) => {
      setLogs((prev) => [entry, ...prev].slice(0, 200));
    };
    const handleDeviceUpdated = (device: DeviceRecord) => {
      setDevices((prev) => {
        const others = prev.filter((d) => d.deviceId !== device.deviceId);
        return [device, ...others];
      });
    };
    const handleTelemetryIngested = (event: { reading: TelemetryReading }) => {
      if (event.reading) {
        setTelemetryCount((c) => c + 1);
        setStreamReadings((prev) => [event.reading, ...prev].slice(0, 100));
      }
    };
    const handleGeneratorStatus = (gen: GeneratorStatus) => setGenerator(gen);

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('system:init', handleSystemInit);
    socket.on('db:status', handleDbStatus);
    socket.on('pipeline:status', handlePipelineStatus);
    socket.on('pipelines:updated', handlePipelinesUpdated);
    socket.on('pipeline:trace', handlePipelineTrace);
    socket.on('pipeline:result', handlePipelineResult);
    socket.on('pipeline:alert', handlePipelineAlert);
    socket.on('alert:updated', handleAlertUpdated);
    socket.on('pipeline:log', handlePipelineLog);
    socket.on('device:updated', handleDeviceUpdated);
    socket.on('telemetry:ingested', handleTelemetryIngested);
    socket.on('generator:status', handleGeneratorStatus);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('system:init', handleSystemInit);
      socket.off('db:status', handleDbStatus);
      socket.off('pipeline:status', handlePipelineStatus);
      socket.off('pipelines:updated', handlePipelinesUpdated);
      socket.off('pipeline:trace', handlePipelineTrace);
      socket.off('pipeline:result', handlePipelineResult);
      socket.off('pipeline:alert', handlePipelineAlert);
      socket.off('alert:updated', handleAlertUpdated);
      socket.off('pipeline:log', handlePipelineLog);
      socket.off('device:updated', handleDeviceUpdated);
      socket.off('telemetry:ingested', handleTelemetryIngested);
      socket.off('generator:status', handleGeneratorStatus);
    };
  }, [loadInitialState]);

  const handleHeaderPrimaryAction = async () => {
    setHeaderBusy(true);
    setBannerError(null);
    try {
      if (pipeline.state === 'running') {
        const status = await apiClient.stopPipeline(pipeline.pipelineId);
        setPipeline(status);
      } else {
        const res = await apiClient.startPipeline(currentGraph);
        setPipeline(res.status);
        if (!res.ok) {
          setBannerError(res.error ?? 'Pipeline failed validation.');
          setActiveTab('builder');
        }
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Pipeline action failed.');
    } finally {
      setHeaderBusy(false);
    }
  };

  const activeAlertsCount = alerts.filter((a) => a.status === 'active').length;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex h-14 items-center border-b border-slate-200 px-5">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            NexusFlow
          </a>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Workspace navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'alerts' && activeAlertsCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-red-700 tabular-nums">
                    {activeAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-[11px] text-slate-500">
          <div className="flex items-center justify-between">
            <span>Socket.IO</span>
            <span className={socketConnected ? 'text-emerald-700 font-medium' : 'text-amber-700'}>
              {socketConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span>MongoDB</span>
            <span className="font-mono">
              {database.state === 'connected' ? 'Connected' : 'Not Configured'}
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-64 flex-col bg-white shadow-xl">
            <div className="flex h-14 items-center justify-between border-b border-slate-200 px-5">
              <span className="font-display text-lg font-bold text-slate-900">NexusFlow</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="rounded p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium ${
                      isActive ? 'bg-sky-50 text-sky-700' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'alerts' && activeAlertsCount > 0 && (
                      <span className="font-mono text-[11px] font-semibold text-red-700 tabular-nums">
                        {activeAlertsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="truncate text-xs text-slate-500">
              <span>NexusFlow</span>
              <span className="mx-1.5 text-slate-300">/</span>
              <span className="font-semibold text-slate-900">{activeNav.title}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleHeaderPrimaryAction}
              disabled={headerBusy}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                pipeline.state === 'running'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-sky-600 hover:bg-sky-700'
              }`}
            >
              {pipeline.state === 'running' ? 'Stop Pipeline' : 'Compile & Run'}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-5 sm:p-6">
          {bannerError && (
            <div className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError(null)}
                className="ml-4 font-medium underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'overview' && (
            <DashboardOverview
              backendConnected={backendConnected}
              socketConnected={socketConnected}
              database={database}
              pipeline={pipeline}
              pipelines={pipelines}
              currentGraph={currentGraph}
              generator={generator}
              devices={devices}
              telemetryCount={telemetryCount}
              streamReadings={streamReadings}
              results={results}
              alerts={alerts}
              logs={logs}
              onNavigateTab={setActiveTab}
              onManualTelemetryResult={(reading) => {
                setStreamReadings((prev) => [reading, ...prev].slice(0, 100));
              }}
            />
          )}

          {activeTab === 'builder' && (
            <RuleBuilderCanvas
              pipelineStatus={pipeline}
              initialGraph={currentGraph}
              pipelines={pipelines}
              onStatusUpdated={setPipeline}
              onGraphSynced={setCurrentGraph}
              onPipelinesChanged={setPipelines}
            />
          )}

          {activeTab === 'devices' && (
            <DevicesPanel
              devices={devices}
              onDeviceRegistered={(dev) => {
                setDevices((prev) => {
                  const others = prev.filter((d) => d.deviceId !== dev.deviceId);
                  return [dev, ...others];
                });
              }}
            />
          )}

          {activeTab === 'telemetry' && (
            <TelemetryGeneratorPanel
              database={database}
              generator={generator}
              streamReadings={streamReadings}
              processedResults={results}
              onGeneratorUpdated={setGenerator}
            />
          )}

          {activeTab === 'alerts' && (
            <AlertsPanel
              alerts={alerts}
              onAlertUpdated={(updated) => {
                setAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
              }}
            />
          )}

          {activeTab === 'logs' && (
            <ExecutionLogsPanel logs={logs} pipelines={pipelines} />
          )}

          {activeTab === 'settings' && (
            <SettingsPanel
              backendConnected={backendConnected}
              socketConnected={socketConnected}
              database={database}
              smsProvider={smsProvider}
            />
          )}
        </main>
      </div>
    </div>
  );
}
