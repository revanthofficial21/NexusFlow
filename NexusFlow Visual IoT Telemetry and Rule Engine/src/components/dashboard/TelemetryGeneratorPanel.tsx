import { Play, RefreshCw, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  DatabaseStatus,
  GeneratorConfig,
  GeneratorStatus,
  SensorType,
  StreamPacket,
  TelemetryReading,
} from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';

interface TelemetryGeneratorPanelProps {
  database: DatabaseStatus;
  generator: GeneratorStatus;
  streamReadings: TelemetryReading[];
  processedResults?: Array<{
    pipelineId?: string;
    nodeId: string;
    packet: StreamPacket;
    recordedAt: string;
  }>;
  onGeneratorUpdated: (status: GeneratorStatus) => void;
}

export function TelemetryGeneratorPanel({
  database,
  generator,
  streamReadings,
  processedResults = [],
  onGeneratorUpdated,
}: TelemetryGeneratorPanelProps) {
  const [form, setForm] = useState<GeneratorConfig>(generator.config);
  const [busy, setBusy] = useState(false);

  const [storedReadings, setStoredReadings] = useState<TelemetryReading[]>([]);
  const [storageSource, setStorageSource] = useState<'mongodb' | 'in_memory'>('in_memory');
  const [dbError, setDbError] = useState<string | null>(null);
  const [dbLoading, setDbLoading] = useState(false);
  const [filterDeviceId, setFilterDeviceId] = useState('');

  const fetchStoredTelemetry = useCallback(async () => {
    setDbLoading(true);
    setDbError(null);
    try {
      const res = await apiClient.getDbTelemetry({
        deviceId: filterDeviceId || undefined,
        limit: 40,
      });
      setStoredReadings(res.readings ?? []);
      setStorageSource(res.source ?? 'in_memory');
      if (res.error) {
        setDbError(res.error);
      }
    } catch (err) {
      setStoredReadings([]);
      setDbError(err instanceof Error ? err.message : 'Failed to query telemetry.');
    } finally {
      setDbLoading(false);
    }
  }, [filterDeviceId]);

  useEffect(() => {
    void fetchStoredTelemetry();
  }, [fetchStoredTelemetry, database.state, generator.generatedCount]);

  const handleStart = async () => {
    setBusy(true);
    try {
      const status = await apiClient.startGenerator(form);
      onGeneratorUpdated(status);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      const status = await apiClient.stopGenerator();
      onGeneratorUpdated(status);
    } finally {
      setBusy(false);
    }
  };

  const chartData = useMemo(() => {
    const rawSlice = streamReadings.slice(0, 30).reverse();
    const procSlice = processedResults.slice(0, 30).reverse();
    return rawSlice.map((r, idx) => ({
      time: new Date(r.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
      raw: r.value,
      processed: procSlice[idx]?.packet?.value ?? null,
    }));
  }, [streamReadings, processedResults]);

  const dbStatusLabel =
    database.state === 'connected'
      ? `Connected (${database.dbName}.${database.collectionName})`
      : database.state === 'not_configured'
      ? 'Not Configured (Using In-Memory Fallback)'
      : `${database.state} (Using In-Memory Fallback)`;

  return (
    <div className="space-y-6">
      {/* Live Recharts Telemetry Trend */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Live Telemetry &amp; Stream Chart (Recharts)
            </h2>
            <p className="text-xs text-slate-500">
              Updates automatically via Socket.IO as readings arrive and pipelines process values.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {chartData.length} samples plotted
          </span>
        </div>

        {chartData.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
            No live telemetry plotted yet. Start the Sensor Data Generator below or send readings
            to <code className="font-mono">POST /api/telemetry</code>.
          </div>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={44} />
                <Tooltip
                  contentStyle={{
                    fontSize: '12px',
                    borderRadius: '8px',
                    borderColor: '#e2e8f0',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="raw"
                  name="Raw Sensor"
                  stroke="#0284c7"
                  fill="#bae6fd"
                  fillOpacity={0.35}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="processed"
                  name="Pipeline Output"
                  stroke="#4f46e5"
                  fill="#c7d2fe"
                  fillOpacity={0.2}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Sensor Data Generator */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Sensor Data Generator (Synthetic Test Stream)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Produces clearly tagged <code className="text-[11px]">source=&quot;generated&quot;</code>{' '}
              test readings for pipeline execution and telemetry storage.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!generator.running ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                Start Generator
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5" />
                Stop Generator
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="block text-xs font-medium text-slate-700">Device ID</label>
            <input
              type="text"
              value={form.deviceId}
              onChange={(e) => setForm({ ...form, deviceId: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Sensor Type</label>
            <select
              value={form.sensorType}
              onChange={(e) => {
                const sensorType = e.target.value as SensorType;
                const units: Record<SensorType, string> = {
                  temperature: '°C',
                  humidity: '%',
                  pressure: 'kPa',
                  vibration: 'mm/s',
                };
                setForm({ ...form, sensorType, unit: units[sensorType] });
              }}
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <option value="temperature">Temperature (°C)</option>
              <option value="humidity">Humidity (%)</option>
              <option value="pressure">Pressure (kPa)</option>
              <option value="vibration">Vibration (mm/s)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Interval (ms)</label>
            <input
              type="number"
              min={100}
              max={60000}
              step={100}
              value={form.intervalMs}
              onChange={(e) => setForm({ ...form, intervalMs: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Base Value</label>
            <input
              type="number"
              step="0.5"
              value={form.baseValue}
              onChange={(e) => setForm({ ...form, baseValue: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Variance</label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={form.variance}
              onChange={(e) => setForm({ ...form, variance: Number(e.target.value) })}
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Spike Prob (0–1)</label>
            <input
              type="number"
              min={0}
              max={1}
              step="0.05"
              value={form.spikeProbability}
              onChange={(e) =>
                setForm({ ...form, spikeProbability: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
        </div>

        {/* Generator Live Stats */}
        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 text-xs sm:grid-cols-4">
          <div>
            <div className="text-slate-500">Status</div>
            <div className="mt-0.5 font-semibold text-slate-900">
              {generator.running ? 'Running' : 'Stopped'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Generated / Streamed</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {generator.generatedCount} / {generator.pipelineForwardedCount}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Stored (MongoDB / In-Memory)</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {generator.storedInDbCount} / {generator.storedInMemoryCount ?? 0}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Last Reading</div>
            <div className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {generator.lastReading
                ? `${generator.lastReading.value} ${generator.lastReading.unit}`
                : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Telemetry Storage Explorer (MongoDB Time-Series or In-Memory Fallback) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Telemetry Storage Explorer
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              MongoDB Status: <span className="font-semibold text-slate-700">{dbStatusLabel}</span>{' '}
              · Active Store:{' '}
              <span className="font-mono">
                {storageSource === 'mongodb' ? 'MongoDB Time-Series' : 'In-Memory Fallback'}
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={filterDeviceId}
              onChange={(e) => setFilterDeviceId(e.target.value)}
              placeholder="Filter deviceId..."
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={fetchStoredTelemetry}
              disabled={dbLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${dbLoading ? 'animate-spin' : ''}`} />
              Refresh Storage
            </button>
          </div>
        </div>

        {database.state === 'not_configured' && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            MongoDB is <span className="font-semibold">Not Configured</span>. Running in local/demo
            mode using the in-memory telemetry store.
          </div>
        )}

        {dbError && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            {dbError}
          </div>
        )}

        {storedReadings.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
            No stored telemetry records match your query yet. Start the Sensor Data Generator or
            send readings to <code className="font-mono">POST /api/telemetry</code>.
          </div>
        ) : (
          <div className="mt-4 max-h-72 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Device ID</th>
                  <th className="py-2 pr-4 font-medium">Sensor</th>
                  <th className="py-2 pr-4 font-medium text-right">Value</th>
                  <th className="py-2 font-medium">Origin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {storedReadings.map((r, i) => (
                  <tr key={r.id ?? `${r.timestamp}-${i}`}>
                    <td className="py-2 pr-4 font-mono text-slate-600 tabular-nums">
                      {new Date(r.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2 pr-4 font-mono text-slate-900">{r.deviceId}</td>
                    <td className="py-2 pr-4 text-slate-600">{r.sensorType}</td>
                    <td className="py-2 pr-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {r.value} {r.unit}
                    </td>
                    <td className="py-2 text-slate-600">
                      {r.isGenerated ? 'Generated (Test)' : 'Physical'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Live Stream Ring Buffer */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Runtime Stream Buffer (In-Memory RxJS Bus)
            </h2>
            <p className="text-xs text-slate-500">
              Recent validated readings forwarded through the live RxJS telemetry bus.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {streamReadings.length} buffered
          </span>
        </div>

        {streamReadings.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-500">
            No live readings received yet.
          </div>
        ) : (
          <div className="max-h-56 overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Timestamp</th>
                  <th className="py-2 pr-4 font-medium">Device ID</th>
                  <th className="py-2 pr-4 font-medium">Sensor</th>
                  <th className="py-2 pr-4 font-medium text-right">Value</th>
                  <th className="py-2 font-medium">Origin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {streamReadings.slice(0, 25).map((r, i) => (
                  <tr key={`${r.timestamp}-${r.deviceId}-${i}`}>
                    <td className="py-2 pr-4 font-mono text-slate-600 tabular-nums">
                      {new Date(r.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-4 font-mono text-slate-900">{r.deviceId}</td>
                    <td className="py-2 pr-4 text-slate-600">{r.sensorType}</td>
                    <td className="py-2 pr-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {r.value} {r.unit}
                    </td>
                    <td className="py-2 text-slate-600">
                      {r.isGenerated ? 'Generated (Test)' : 'Physical'}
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
