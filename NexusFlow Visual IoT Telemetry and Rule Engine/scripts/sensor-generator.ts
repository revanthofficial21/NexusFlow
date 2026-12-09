import dotenv from 'dotenv';

dotenv.config();

interface CliOptions {
  apiUrl: string;
  deviceId: string;
  sensorType: 'temperature' | 'humidity' | 'pressure' | 'vibration';
  unit: string;
  intervalMs: number;
  count: number;
  baseValue: number;
  variance: number;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  const map = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token.startsWith('--')) {
      const [key, inlineVal] = token.slice(2).split('=');
      if (inlineVal !== undefined) {
        map.set(key, inlineVal);
      } else if (args[i + 1] && !args[i + 1].startsWith('--')) {
        map.set(key, args[i + 1]);
        i += 1;
      }
    }
  }

  const sensorType = (map.get('sensor') ?? 'temperature') as CliOptions['sensorType'];
  const units: Record<CliOptions['sensorType'], string> = {
    temperature: '°C',
    humidity: '%',
    pressure: 'kPa',
    vibration: 'mm/s',
  };

  return {
    apiUrl: (map.get('url') ?? process.env.NEXUSFLOW_API_URL ?? 'http://localhost:3000').replace(
      /\/$/,
      ''
    ),
    deviceId: map.get('device') ?? 'sensor-temp-01',
    sensorType,
    unit: map.get('unit') ?? units[sensorType] ?? '°C',
    intervalMs: Math.max(100, Number(map.get('interval') ?? 1000) || 1000),
    count: Number(map.get('count') ?? 0) || 0,
    baseValue: Number(map.get('base') ?? 26) || 26,
    variance: Number(map.get('variance') ?? 5) || 5,
  };
}

async function main(): Promise<void> {
  const opts = parseArgs();
  let stopped = false;
  let sent = 0;
  let dbStored = 0;
  let errors = 0;

  const stop = () => {
    stopped = true;
    console.log(
      `\n[Generator] Stopped. Sent=${sent}, StoredInDB=${dbStored}, Errors=${errors}`
    );
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  console.log(
    `[Generator] Starting generated test stream -> ${opts.apiUrl}/api/telemetry (device=${opts.deviceId}, sensor=${opts.sensorType}, interval=${opts.intervalMs}ms)`
  );

  while (!stopped && (opts.count === 0 || sent < opts.count)) {
    const wave = Math.sin(sent * 0.4) * (opts.variance * 0.6);
    const noise = (Math.random() - 0.5) * opts.variance;
    const spike = Math.random() < 0.2 ? 9 : 0;
    const value = Math.round((opts.baseValue + wave + noise + spike) * 100) / 100;

    const payload = {
      deviceId: opts.deviceId,
      sensorType: opts.sensorType,
      value,
      unit: opts.unit,
      timestamp: new Date().toISOString(),
      source: 'generated',
      isGenerated: true,
    };

    sent += 1;

    try {
      const response = await fetch(`${opts.apiUrl}/api/telemetry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        storedInDb?: boolean;
        storedInMemory?: boolean;
        storageBackend?: string;
        pipelineForwarded?: boolean;
        error?: string;
      };

      if (body.ok && (body.storedInDb || body.storedInMemory)) {
        dbStored += 1;
        const storeLabel = body.storedInDb ? 'MongoDB' : 'In-Memory';
        console.log(
          `[Generator #${sent}] ${payload.deviceId} = ${payload.value}${payload.unit} (HTTP ${response.status}, Storage=${storeLabel}, Pipeline=${body.pipelineForwarded})`
        );
      } else {
        errors += 1;
        console.warn(
          `[Generator #${sent}] ${payload.deviceId} = ${payload.value}${payload.unit} (HTTP ${response.status}, Error=${body.error ?? 'unknown'})`
        );
      }
    } catch (err) {
      errors += 1;
      console.error(
        `[Generator #${sent}] Connection failure: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (!stopped && (opts.count === 0 || sent < opts.count)) {
      await new Promise((resolve) => setTimeout(resolve, opts.intervalMs));
    }
  }
}

main().catch((err) => {
  console.error('[Generator] Fatal error:', err);
  process.exit(1);
});
