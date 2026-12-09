import test from "node:test";
import assert from "node:assert/strict";
import {
  getLatestReadingTimestamp,
  getNumericMetric,
  normalizeHistoryRecords,
  mergeSeries,
  withinHours,
} from "../src/services/comparisonUtils.js";

test("the reading timestamp is read from either field", () => {
  assert.ok(getLatestReadingTimestamp({ lastSeen: "2026-12-09T10:00:00Z" }) instanceof Date);
  assert.ok(getLatestReadingTimestamp({ latestTimestamp: "2026-12-09T10:00:00Z" }) instanceof Date);
  assert.equal(getLatestReadingTimestamp({}), null);
  assert.equal(getLatestReadingTimestamp({ lastSeen: "not a date" }), null);
});

test("a metric comes back as a number or null", () => {
  assert.equal(getNumericMetric({ latestReadings: { temperature: 21.5 } }, "temperature"), 21.5);
  assert.equal(getNumericMetric({ latestReadings: { temperature: "21.5" } }, "temperature"), 21.5);
  assert.equal(getNumericMetric({ latestReadings: { temperature: null } }, "temperature"), null);
  assert.equal(getNumericMetric({ latestReadings: { temperature: "hot" } }, "temperature"), null);
  assert.equal(getNumericMetric({}, "temperature"), null);
});

test("records are normalised, sorted oldest first, bad timestamps dropped", () => {
  const records = normalizeHistoryRecords([
    { timestamp: "2026-12-09T10:01:00Z", readings: { temperature: 21 } },
    { timestamp: "nonsense", readings: { temperature: 99 } },
    { timestamp: "2026-12-09T10:00:00Z", readings: { temperature: 20 } },
  ]);

  assert.equal(records.length, 2);
  assert.equal(records[0].temperature, 20);
  assert.equal(records[1].temperature, 21);
});

test("two series are joined on timestamp, gaps stay null", () => {
  const first = [
    { timestamp: 1, time: "a", temperature: 10 },
    { timestamp: 2, time: "b", temperature: 11 },
  ];
  const second = [{ timestamp: 2, time: "b", temperature: 20 }];

  const merged = mergeSeries(first, second, "temperature");

  assert.equal(merged.length, 2);
  // A timestamp only the first device has carries no second value at all; recharts
  // draws a gap rather than a line through zero.
  assert.deepEqual(merged[0], { timestamp: 1, time: "a", first: 10 });
  assert.equal(merged[0].second, undefined);
  assert.deepEqual(merged[1], { timestamp: 2, time: "b", first: 11, second: 20 });
});

test("a window keeps only recent points", () => {
  const now = Date.now();
  const points = [
    { timestamp: now - 2 * 60 * 60 * 1000 },
    { timestamp: now - 60 * 1000 },
  ];

  assert.equal(withinHours(points, 1).length, 1);
  assert.equal(withinHours(points, 0).length, 2, "0 keeps everything");
});
