import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeHtmlEntities,
  getLatestReadingTimestamp,
  getNumericMetric,
  normalizeHistoryRecords,
} from "../src/services/comparisonUtils.js";

test("numeric device ids with HTML entity prefixes are decoded", () => {
  assert.equal(decodeHtmlEntities("&#x44;eviceHealth-Live-Test"), "DeviceHealth-Live-Test");
  assert.equal(decodeHtmlEntities("&#x42;ulk-Test-01"), "Bulk-Test-01");
});

test("the status API lastSeen value is used as the latest reading timestamp", () => {
  const timestamp = getLatestReadingTimestamp({
    lastSeen: "2026-11-30T13:37:04.782Z",
  });

  assert.equal(timestamp?.toISOString(), "2026-11-30T13:37:04.782Z");
});

test("invalid or absent timestamps do not produce a fabricated date", () => {
  assert.equal(getLatestReadingTimestamp({ lastSeen: "not-a-date" }), null);
  assert.equal(getLatestReadingTimestamp({}), null);
});

test("missing metric values remain null and numeric values are preserved", () => {
  const device = {
    latestReadings: {
      temperature: 110,
      humidity: null,
      pressure: undefined,
    },
  };

  assert.equal(getNumericMetric(device, "temperature"), 110);
  assert.equal(getNumericMetric(device, "humidity"), null);
  assert.equal(getNumericMetric(device, "pressure"), null);
});

test("history normalization keeps missing pressure as null", () => {
  const history = normalizeHistoryRecords([
    {
      timestamp: "2026-11-20T16:54:25.290Z",
      readings: { temperature: 110, humidity: 62 },
    },
  ]);

  assert.equal(history.length, 1);
  assert.equal(history[0].temperature, 110);
  assert.equal(history[0].pressure, null);
});
