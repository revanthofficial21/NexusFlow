export function decodeHtmlEntities(value) {
  if (typeof value !== "string") return value ?? "";

  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);?/g, (_, decimal) =>
      String.fromCodePoint(Number.parseInt(decimal, 10))
    )
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x2f;/gi, "/");
}

export function getLatestReadingTimestamp(device) {
  const timestamp = device?.lastSeen || device?.latestTimestamp || null;
  if (!timestamp) return null;

  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function getNumericMetric(device, key) {
  const value = device?.latestReadings?.[key];
  if (value === null || value === undefined || value === "") return null;

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeHistoryRecords(records = []) {
  return (Array.isArray(records) ? records : [])
    .map((record) => {
      const timestamp = new Date(record?.timestamp).getTime();
      if (!Number.isFinite(timestamp)) return null;

      return {
        timestamp,
        time: new Date(timestamp).toLocaleString([], {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }),
        temperature: Number.isFinite(record.readings?.temperature)
          ? record.readings.temperature
          : null,
        humidity: Number.isFinite(record.readings?.humidity)
          ? record.readings.humidity
          : null,
        pressure: Number.isFinite(record.readings?.pressure)
          ? record.readings.pressure
          : null,
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.timestamp - right.timestamp);
}
