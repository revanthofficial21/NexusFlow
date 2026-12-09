import { Database, ShieldCheck, Smartphone } from 'lucide-react';
import type { DatabaseStatus, SmsProviderStatus } from '../../../shared/types.ts';
import { BenchmarkPanel } from './BenchmarkPanel.tsx';

interface SettingsPanelProps {
  backendConnected: boolean;
  socketConnected: boolean;
  database: DatabaseStatus;
  smsProvider: SmsProviderStatus;
}

export function SettingsPanel({
  backendConnected,
  socketConnected,
  database,
  smsProvider,
}: SettingsPanelProps) {
  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Database className="h-4 w-4 text-sky-600" />
            <span>Database Configuration</span>
          </div>
          <div className="mt-2 text-base font-semibold text-slate-900">
            {database.state === 'connected'
              ? 'MongoDB Time-Series Connected'
              : database.state === 'not_configured'
              ? 'Not Configured (Local / Demo Mode)'
              : `Unavailable (${database.state})`}
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            {database.state === 'connected'
              ? `Database: ${database.dbName}.${database.collectionName} (Time-Series=${String(
                  database.isTimeSeries
                )})`
              : 'MONGODB_URI is not set. Telemetry, pipelines, alerts, and logs operate using the in-memory runtime fallback without external credentials.'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Smartphone className="h-4 w-4 text-indigo-600" />
            <span>SMS Alert Adapter</span>
          </div>
          <div className="mt-2 text-base font-semibold text-slate-900">
            {smsProvider.mode === 'live_webhook' ? 'Live Webhook Configured' : 'Simulated Mode'}
          </div>
          <p className="mt-1.5 text-xs text-slate-600">{smsProvider.description}</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>Runtime &amp; Security Status</span>
          </div>
          <div className="mt-2 text-base font-semibold text-slate-900">
            API: {backendConnected ? 'Online' : 'Offline'} · Socket.IO:{' '}
            {socketConnected ? 'Connected' : 'Disconnected'}
          </div>
          <p className="mt-1.5 text-xs text-slate-600">
            Outbound Webhook nodes validate URLs and block private, loopback, link-local, and
            metadata IP ranges with DNS checks and 4s timeouts.
          </p>
        </div>
      </section>

      <BenchmarkPanel database={database} />
    </div>
  );
}
