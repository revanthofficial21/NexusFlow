import test from "node:test";
import assert from "node:assert/strict";
import {
  filterTelemetryRecords,
  getLatestTelemetryRecord,
  normalizeTelemetryRecords,
} from "../src/services/telemetryUtils.js";

test("telemetry records are sorted oldest to newest", () => {
  const records = normalizeTelemetryRecords([
    { timestamp: "2026-12-08T21:00:00Z", readings: { temperature: 20 } },
    { timestamp: "2026-12-08T20:00:00Z", readings: { temperature: 19 } },
  ]);

  assert.equal(records[0].readings.temperature, 19);
  assert.equal(records[1].readings.temperature, 20);
});

test("the latest record is returned from normalized records", () => {
  const latest = getLatestTelemetryRecord([
    { timestamp: "2026-12-08T20:00:00Z", readings: { temperature: 19 } },
    { timestamp: "2026-12-08T21:00:00Z", readings: { temperature: 20 } },
  ]);

  assert.equal(latest.readings.temperature, 20);
});

test("all range preserves historical telemetry", () => {
  const records = [
    { timestamp: "2026-11-20T16:54:25.290Z", readings: { temperature: 110 } },
  ];

  assert.equal(filterTelemetryRecords(records, "all").length, 1);
});

test("relative ranges filter records against the supplied current time", () => {
  const now = new Date("2026-12-08T22:00:00Z").getTime();
  const records = [
    { timestamp: "2026-12-08T20:30:00Z", readings: { temperature: 20 } },
    { timestamp: "2026-12-08T21:30:00Z", readings: { temperature: 21 } },
  ];

  assert.equal(filterTelemetryRecords(records, "1h", now).length, 1);
  assert.equal(filterTelemetryRecords(records, "24h", now).length, 2);
});

test("invalid timestamps are omitted", () => {
  assert.equal(normalizeTelemetryRecords([
    { timestamp: "not-a-date", readings: { temperature: 99 } },
  ]).length, 0);
});
