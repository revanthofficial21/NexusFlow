export function normalizeTelemetryRecords(records = []) {
  return (Array.isArray(records) ? records : [])
    .map((record) => {
      const timestamp = new Date(record?.timestamp).getTime();
      if (!Number.isFinite(timestamp)) return null;

      return {
        ...record,
        timestamp,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.timestamp - right.timestamp);
}

export function filterTelemetryRecords(records, range, now = Date.now()) {
  const normalized = normalizeTelemetryRecords(records);

  if (range === "all") return normalized;

  const RANGE_HOURS = {
    "1h": 1,
    "6h": 6,
    "24h": 24,
    "7d": 168,
  };
  const hours = RANGE_HOURS[range];
  if (!Number.isFinite(hours)) return normalized;

  const start = now - hours * 60 * 60 * 1000;
  return normalized.filter((record) => record.timestamp >= start);
}

export function getLatestTelemetryRecord(records = []) {
  const normalized = normalizeTelemetryRecords(records);
  return normalized.at(-1) || null;
}
