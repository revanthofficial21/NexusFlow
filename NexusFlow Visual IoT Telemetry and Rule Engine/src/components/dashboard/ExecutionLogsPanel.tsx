import { ScrollText, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ExecutionLogEntry, ManagedPipelineSummary } from '../../../shared/types.ts';

interface ExecutionLogsPanelProps {
  logs: ExecutionLogEntry[];
  pipelines: ManagedPipelineSummary[];
}

export function ExecutionLogsPanel({ logs, pipelines }: ExecutionLogsPanelProps) {
  const [pipelineFilter, setPipelineFilter] = useState('all');
  const [levelFilter, setLevelFilter] = useState<'all' | 'info' | 'warn' | 'error'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (pipelineFilter !== 'all' && log.pipelineId !== pipelineFilter) return false;
      if (levelFilter !== 'all' && log.level !== levelFilter) return false;
      if (!q) return true;
      return (
        log.pipelineName.toLowerCase().includes(q) ||
        log.event.toLowerCase().includes(q) ||
        log.message.toLowerCase().includes(q) ||
        (log.nodeId ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, pipelineFilter, levelFilter, search]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ScrollText className="h-4 w-4 text-sky-600" />
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Pipeline Execution Logs
            </h2>
            <p className="text-xs text-slate-500">
              Live compilation, lifecycle, threshold trigger, and error diagnostics streamed via
              Socket.IO.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search logs..."
              className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <select
            value={pipelineFilter}
            onChange={(e) => setPipelineFilter(e.target.value)}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="all">All Pipelines</option>
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as 'all' | 'info' | 'warn' | 'error')}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="all">All Levels</option>
            <option value="info">Info</option>
            <option value="warn">Warn</option>
            <option value="error">Error</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
          No pipeline execution logs match the active filter yet. Validate, compile, start, or stop
          a pipeline in the Rule Builder to record execution traces.
        </div>
      ) : (
        <div className="max-h-[540px] overflow-x-auto overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500">
              <tr>
                <th className="py-2 pr-3 font-medium">Timestamp</th>
                <th className="py-2 pr-3 font-medium">Level</th>
                <th className="py-2 pr-3 font-medium">Pipeline</th>
                <th className="py-2 pr-3 font-medium">Event</th>
                <th className="py-2 pr-3 font-medium">Node</th>
                <th className="py-2 font-medium">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </td>
                  <td
                    className={`py-2 pr-3 font-mono text-[11px] uppercase font-semibold ${
                      log.level === 'error'
                        ? 'text-red-700'
                        : log.level === 'warn'
                        ? 'text-amber-700'
                        : 'text-sky-700'
                    }`}
                  >
                    {log.level}
                  </td>
                  <td className="py-2 pr-3 font-medium text-slate-900">{log.pipelineName}</td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-600">{log.event}</td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-500">
                    {log.nodeId ?? '—'}
                  </td>
                  <td className="py-2 text-slate-700">{log.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
