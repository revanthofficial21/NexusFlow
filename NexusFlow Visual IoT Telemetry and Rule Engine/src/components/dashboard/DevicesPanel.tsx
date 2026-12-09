import { Plus, Radio, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { DeviceRecord, SensorType } from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';

interface DevicesPanelProps {
  devices: DeviceRecord[];
  onDeviceRegistered: (device: DeviceRecord) => void;
}

export function DevicesPanel({ devices, onDeviceRegistered }: DevicesPanelProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'idle' | 'registered'>('all');

  const [deviceId, setDeviceId] = useState('');
  const [name, setName] = useState('');
  const [sensorType, setSensorType] = useState<SensorType>('temperature');
  const [location, setLocation] = useState('');
  const [busy, setBusy] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return (
        d.deviceId.toLowerCase().includes(q) ||
        d.name.toLowerCase().includes(q) ||
        (d.location ?? '').toLowerCase().includes(q)
      );
    });
  }, [devices, search, statusFilter]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceId.trim()) return;
    setBusy(true);
    setFormMsg(null);
    try {
      const created = await apiClient.registerDevice({
        deviceId: deviceId.trim(),
        name: name.trim() || undefined,
        sensorType,
        location: location.trim() || undefined,
      });
      onDeviceRegistered(created);
      setDeviceId('');
      setName('');
      setLocation('');
      setFormMsg({ type: 'ok', text: `Device "${created.deviceId}" registered.` });
    } catch (err) {
      setFormMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to register device.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="border-b border-slate-100 pb-3">
          <h2 className="font-display text-sm font-semibold text-slate-900">
            Register IoT Sensor Device
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Pre-register physical or simulated devices, or stream telemetry directly to auto-discover
            new sensors.
          </p>
        </div>

        <form
          onSubmit={handleRegister}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700">Device ID *</label>
            <input
              type="text"
              required
              value={deviceId}
              onChange={(e) => setDeviceId(e.target.value)}
              placeholder="boiler-temp-02"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Display Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Boiler Outlet Probe"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Primary Sensor</label>
            <select
              value={sensorType}
              onChange={(e) => setSensorType(e.target.value as SensorType)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            >
              <option value="temperature">Temperature (°C)</option>
              <option value="humidity">Humidity (%)</option>
              <option value="pressure">Pressure (kPa)</option>
              <option value="vibration">Vibration (mm/s)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">Zone / Location</label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Plant Floor B"
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              {busy ? 'Registering...' : 'Register Device'}
            </button>
          </div>
        </form>

        {formMsg && (
          <div
            className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
              formMsg.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            {formMsg.text}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-sky-600" />
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Connected &amp; Registered Devices
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              ({filtered.length})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search device ID or zone..."
                className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | 'online' | 'idle' | 'registered')
              }
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="all">All Statuses</option>
              <option value="online">Online</option>
              <option value="idle">Idle</option>
              <option value="registered">Registered</option>
            </select>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
            No devices tracked yet. Register a device above or start the Sensor Data Generator in
            Telemetry Monitoring.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Device ID</th>
                  <th className="py-2 pr-4 font-medium">Name / Zone</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Sensors</th>
                  <th className="py-2 pr-4 font-medium text-right">Last Reading</th>
                  <th className="py-2 pr-4 font-medium text-right">Total Readings</th>
                  <th className="py-2 font-medium">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((dev) => (
                  <tr key={dev.deviceId} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">
                      {dev.deviceId}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {dev.name}
                      {dev.location ? (
                        <span className="ml-1.5 text-slate-400">· {dev.location}</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 font-medium capitalize ${
                          dev.status === 'online'
                            ? 'text-emerald-700'
                            : dev.status === 'idle'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            dev.status === 'online'
                              ? 'bg-emerald-600'
                              : dev.status === 'idle'
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        {dev.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600">{dev.sensorTypes.join(', ')}</td>
                    <td className="py-2.5 pr-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {dev.lastValue !== null ? `${dev.lastValue} ${dev.unit}` : '—'}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-slate-700 tabular-nums">
                      {dev.readingCount}
                    </td>
                    <td className="py-2.5 font-mono text-slate-500 tabular-nums">
                      {dev.lastSeen ? new Date(dev.lastSeen).toLocaleTimeString() : 'Never'}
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
