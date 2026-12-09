import type { Server as SocketIOServer } from 'socket.io';
import type {
  DeviceRecord,
  SensorType,
  TelemetryReading,
  TelemetrySourceKind,
} from '../../shared/types.ts';

class DeviceService {
  private io: SocketIOServer | null = null;
  private devices = new Map<string, DeviceRecord>();

  attachSocketServer(io: SocketIOServer): void {
    this.io = io;
  }

  private computeStatus(lastSeenIso: string | null): 'online' | 'idle' | 'registered' {
    if (!lastSeenIso) return 'registered';
    const ageMs = Date.now() - new Date(lastSeenIso).getTime();
    return ageMs <= 60_000 ? 'online' : 'idle';
  }

  recordDeviceReading(reading: TelemetryReading): DeviceRecord {
    const existing = this.devices.get(reading.deviceId);
    const sensorTypes = existing
      ? Array.from(new Set([...existing.sensorTypes, reading.sensorType]))
      : [reading.sensorType];

    const updated: DeviceRecord = {
      deviceId: reading.deviceId,
      name: existing?.name || reading.deviceId,
      sensorTypes,
      lastSensorType: reading.sensorType,
      lastValue: reading.value,
      unit: reading.unit,
      lastSeen: reading.timestamp || new Date().toISOString(),
      readingCount: (existing?.readingCount ?? 0) + 1,
      status: 'online',
      source: reading.source,
      location: existing?.location,
    };

    this.devices.set(reading.deviceId, updated);
    this.io?.emit('device:updated', updated);
    return updated;
  }

  registerDevice(input: {
    deviceId: string;
    name?: string;
    sensorType?: SensorType;
    unit?: string;
    location?: string;
    source?: TelemetrySourceKind;
  }): DeviceRecord {
    const cleanId = input.deviceId.trim();
    const existing = this.devices.get(cleanId);
    const sensorType = input.sensorType ?? existing?.lastSensorType ?? 'temperature';
    const sensorTypes = existing
      ? Array.from(new Set([...existing.sensorTypes, sensorType]))
      : [sensorType];

    const unitByType: Record<SensorType, string> = {
      temperature: '°C',
      humidity: '%',
      pressure: 'kPa',
      vibration: 'mm/s',
    };

    const record: DeviceRecord = {
      deviceId: cleanId,
      name: input.name?.trim() || existing?.name || cleanId,
      sensorTypes,
      lastSensorType: sensorType,
      lastValue: existing?.lastValue ?? null,
      unit: input.unit?.trim() || existing?.unit || unitByType[sensorType],
      lastSeen: existing?.lastSeen ?? null,
      readingCount: existing?.readingCount ?? 0,
      status: this.computeStatus(existing?.lastSeen ?? null),
      source: input.source ?? existing?.source ?? 'physical',
      location: input.location?.trim() || existing?.location,
    };

    this.devices.set(cleanId, record);
    this.io?.emit('device:updated', record);
    return record;
  }

  listDevices(): DeviceRecord[] {
    return Array.from(this.devices.values())
      .map((d) => ({
        ...d,
        status: this.computeStatus(d.lastSeen),
      }))
      .sort((a, b) => {
        if (a.lastSeen && b.lastSeen) {
          return new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime();
        }
        return a.deviceId.localeCompare(b.deviceId);
      });
  }

  getDeviceCount(): number {
    return this.devices.size;
  }
}

export const deviceService = new DeviceService();
