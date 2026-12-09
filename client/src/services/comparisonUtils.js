/**
 * Helpers for comparing two devices over time.
 *
 * Kept out of the component so the merging and filtering can be tested without React:
 * two series have to be joined on timestamp, and a device that reports every second
 * next to one that reports every minute produces very uneven arrays.
 */

/** The reading timestamp, from either shape the API uses. */
export function getLatestReadingTimestamp(device) {
  const timestamp = device?.lastSeen || device?.latestTimestamp || null;

  if (!timestamp) return null;

  const date = new Date(timestamp);

  return Number.isFinite(date.getTime()) ? date : null;
}

/** A metric as a number, or null. Guards against "" and "12abc". */
export function getNumericMetric(device, key) {
  const value = device?.latestReadings?.[key];

  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

/** API records to {timestamp, time, temperature, humidity, pressure}, oldest first. */
export function normalizeHistoryRecords(records = []) {
  return (Array.isArray(records) ? records : [])
    .map((record) => {
      const timestamp = new Date(record?.timestamp).getTime();

      if (!Number.isFinite(timestamp)) return null;

      return {
        timestamp,
        time: new Date(timestamp).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
        temperature: numberOrNull(record?.readings?.temperature),
        humidity: numberOrNull(record?.readings?.humidity),
        pressure: numberOrNull(record?.readings?.pressure),
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.timestamp - right.timestamp);
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

/**
 * Two devices' series joined on timestamp, so one chart can show both.
 *
 * Only timestamps present in either series appear; a missing side is null and recharts
 * draws a gap rather than a line through zero.
 */
export function mergeSeries(first = [], second = [], metric = "temperature") {
  const byTimestamp = new Map();

  for (const point of first) {
    byTimestamp.set(point.timestamp, {
      timestamp: point.timestamp,
      time: point.time,
      first: point[metric],
    });
  }

  for (const point of second) {
    const existing = byTimestamp.get(point.timestamp) || {
      timestamp: point.timestamp,
      time: point.time,
      first: null,
    };

    byTimestamp.set(point.timestamp, { ...existing, second: point[metric] });
  }

  return [...byTimestamp.values()].sort((left, right) => left.timestamp - right.timestamp);
}

/** Keeps the last `hours` of a series; 0 or less keeps everything. */
export function withinHours(points = [], hours = 0) {
  if (!hours || hours <= 0) return points;

  const cutoff = Date.now() - hours * 60 * 60 * 1000;

  return points.filter((point) => point.timestamp >= cutoff);
}
