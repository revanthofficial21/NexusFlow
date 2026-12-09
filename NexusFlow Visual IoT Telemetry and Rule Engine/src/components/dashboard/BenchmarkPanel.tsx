import { Gauge, Play } from 'lucide-react';
import { useState } from 'react';
import type { BenchmarkReport, DatabaseStatus } from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';

interface BenchmarkPanelProps {
  database: DatabaseStatus;
}

export function BenchmarkPanel({ database }: BenchmarkPanelProps) {
  const [totalReadings, setTotalReadings] = useState(500);
  const [concurrency, setConcurrency] = useState(25);
  const [mode, setMode] = useState<'pipeline' | 'api_db'>('pipeline');
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await apiClient.runBenchmark({
        totalReadings,
        concurrency,
        mode,
        sensorType: 'temperature',
        deviceIdPrefix: 'bench-device',
      });
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benchmark failed.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Ingestion Performance Benchmark
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Executes a reproducible high-throughput workload and reports actual measured latency
              and throughput.
            </p>
          </div>

          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running Benchmark...' : 'Run Benchmark'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Readings Count (10–10,000)
            </label>
            <input
              type="number"
              min={10}
              max={10000}
              value={totalReadings}
              onChange={(e) => setTotalReadings(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Worker Concurrency (1–200)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Benchmark Mode</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as 'pipeline' | 'api_db')}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
            >
              <option value="pipeline">Validation + RxJS Pipeline Stream</option>
              <option value="api_db">
                Validation +{' '}
                {database.state === 'connected' ? 'MongoDB Write' : 'In-Memory Storage'} + Stream (DB:{' '}
                {database.state === 'not_configured' ? 'Not Configured' : database.state})
              </option>
            </select>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            {error}
          </div>
        )}
      </section>

      {report ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-sky-600" />
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Measured Benchmark Results ({report.mode})
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500">
              {new Date(report.completedAt).toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Throughput</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {report.throughputPerSec.toLocaleString()} /s
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Total Duration</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {report.durationMs} ms
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Succeeded</div>
              <div className="mt-1 font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                {report.successfulReadings}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">Failed</div>
              <div className="mt-1 font-mono text-lg font-semibold text-red-700 tabular-nums">
                {report.failedReadings}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="text-xs text-slate-500">p95 Latency</div>
              <div className="mt-1 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                {report.latencyMs.p95} ms
              </div>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Min Latency</th>
                  <th className="py-2 pr-4 font-medium">Avg Latency</th>
                  <th className="py-2 pr-4 font-medium">p50 Latency</th>
                  <th className="py-2 pr-4 font-medium">p95 Latency</th>
                  <th className="py-2 font-medium">Max Latency</th>
                </tr>
              </thead>
              <tbody>
                <tr className="font-mono text-slate-900 tabular-nums">
                  <td className="py-2.5 pr-4">{report.latencyMs.min} ms</td>
                  <td className="py-2.5 pr-4">{report.latencyMs.avg} ms</td>
                  <td className="py-2.5 pr-4">{report.latencyMs.p50} ms</td>
                  <td className="py-2.5 pr-4">{report.latencyMs.p95} ms</td>
                  <td className="py-2.5">{report.latencyMs.max} ms</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-slate-600">{report.notes}</p>
        </section>
      ) : (
        <section className="rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
          Run the benchmark above or via CLI (<code className="font-mono">npm run benchmark</code>)
          to inspect real latency and throughput metrics.
        </section>
      )}
    </div>
  );
}
