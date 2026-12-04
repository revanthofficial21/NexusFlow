const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { getTelemetryDataQuality } = require("../controllers/telemetryController");

function installAggregationResults(results) {
  let pipeline;
  const originalDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "db");
  Object.defineProperty(mongoose.connection, "db", {
    configurable: true,
    value: {
      collection(name) {
        assert.equal(name, "telemetry");
        return {
          aggregate(aggregationPipeline, options) {
            pipeline = aggregationPipeline;
            assert.deepEqual(options, { allowDiskUse: true });
            return { toArray: async () => results };
          }
        };
      }
    }
  });

  return {
    getPipeline: () => pipeline,
    restore() {
      if (originalDescriptor) {
        Object.defineProperty(mongoose.connection, "db", originalDescriptor);
      } else {
        delete mongoose.connection.db;
      }
    }
  };
}

function createResponse() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

async function requestQuality(query, results = []) {
  const database = installAggregationResults(results);
  const response = createResponse();
  try {
    await getTelemetryDataQuality({ query }, response);
    return { response, pipeline: database.getPipeline() };
  } finally {
    database.restore();
  }
}

test("returns quality and reliability metrics using all supported filters", async () => {
  const first = new Date("2025-03-01T00:00:00.000Z");
  const latest = new Date("2025-03-01T00:00:20.000Z");
  const aggregateResult = {
    deviceId: "sensor-1",
    deviceType: "temperature",
    location: "lab",
    totalReadings: 4,
    receivedReadings: 3,
    validReadings: 3,
    invalidReadings: 1,
    missingSensorValues: 2,
    invalidSensorValues: 1,
    duplicateReadings: 1,
    completenessPercentage: 66.67,
    firstReadingTimestamp: first,
    latestReadingTimestamp: latest,
    averageIntervalMs: 10000,
    inferredReportingIntervalMs: 10000
  };
  const query = {
    deviceId: " sensor-1 ",
    deviceType: " temperature ",
    location: " lab ",
    from: "2025-03-01T00:00:00.000Z",
    to: "2025-03-01T00:00:30.000Z"
  };

  const { response, pipeline } = await requestQuality(query, [aggregateResult]);

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.deviceCount, 1);
  assert.deepEqual(response.body.filters, {
    deviceId: "sensor-1",
    deviceType: "temperature",
    location: "lab",
    from: query.from,
    to: query.to
  });
  assert.deepEqual(pipeline[0].$match, {
    "metadata.deviceId": "sensor-1",
    "metadata.deviceType": "temperature",
    "metadata.location": "lab",
    timestamp: {
      $gte: first,
      $lte: new Date(query.to)
    }
  });

  const [device] = response.body.data;
  assert.equal(device.totalReadings, 4);
  assert.equal(device.receivedReadings, 3);
  assert.equal(device.expectedReadings, 4);
  assert.equal(device.reportingConsistencyPercentage, 75);
  assert.equal(device.averageIntervalMs, 10000);
  assert.equal(device.reliabilityStatus, "calculated");
});

test("classifies missing and invalid sensor values in the MongoDB pipeline", async () => {
  const aggregateResult = {
    deviceId: "sensor-2",
    totalReadings: 3,
    receivedReadings: 3,
    validReadings: 2,
    invalidReadings: 1,
    missingSensorValues: 4,
    invalidSensorValues: 1,
    duplicateReadings: 0,
    completenessPercentage: 44.44,
    firstReadingTimestamp: new Date("2025-03-01T00:00:00.000Z"),
    latestReadingTimestamp: new Date("2025-03-01T00:00:10.000Z"),
    averageIntervalMs: 5000,
    inferredReportingIntervalMs: 5000
  };

  const { response, pipeline } = await requestQuality({}, [aggregateResult]);
  const qualityExpressions = pipeline.find(stage => stage.$set?._quality).$set._quality;
  const serializedExpressions = JSON.stringify(qualityExpressions);

  assert.equal(response.body.data[0].missingSensorValues, 4);
  assert.equal(response.body.data[0].invalidSensorValues, 1);
  assert.equal(response.body.data[0].validReadings, 2);
  assert.match(serializedExpressions, /"missing"/);
  assert.match(serializedExpressions, /"null"/);
  assert.match(serializedExpressions, /"\$isNumber"/);
  assert.match(serializedExpressions, /"\$toString"/);
  assert.match(serializedExpressions, /"Infinity"/);
});

test("detects exact duplicate readings in the aggregation pipeline", async () => {
  const { pipeline } = await requestQuality({});
  const duplicateGroup = pipeline.find(stage =>
    stage.$group && stage.$group.duplicateReadings
  );

  assert.ok(duplicateGroup);
  assert.deepEqual(duplicateGroup.$group.duplicateReadings, {
    $sum: { $subtract: ["$totalReadings", 1] }
  });
  assert.ok(pipeline.some(stage =>
    stage.$group?._id?.readings === "$readings"
  ));
});

test("reports insufficient reliability data for a device with one timestamp", async () => {
  const result = {
    deviceId: "sensor-3",
    totalReadings: 1,
    receivedReadings: 1,
    validReadings: 1,
    invalidReadings: 0,
    missingSensorValues: 2,
    invalidSensorValues: 0,
    duplicateReadings: 0,
    completenessPercentage: 33.33,
    firstReadingTimestamp: new Date("2025-03-01T00:00:00.000Z"),
    latestReadingTimestamp: new Date("2025-03-01T00:00:00.000Z"),
    averageIntervalMs: null,
    inferredReportingIntervalMs: null
  };

  const { response } = await requestQuality({}, [result]);
  const [device] = response.body.data;

  assert.equal(device.expectedReadings, null);
  assert.equal(device.reportingConsistencyPercentage, null);
  assert.equal(device.reliabilityStatus, "insufficient-data");
});

test("returns a successful empty result when no readings match", async () => {
  const { response } = await requestQuality({ deviceId: "missing-device" });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.success, true);
  assert.equal(response.body.deviceCount, 0);
  assert.deepEqual(response.body.data, []);
});

test("rejects invalid date ranges before querying MongoDB", async () => {
  const database = installAggregationResults([]);
  const response = createResponse();
  try {
    await getTelemetryDataQuality({
      query: { from: "not-a-date", to: "2025-03-01" }
    }, response);

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.success, false);
    assert.equal(database.getPipeline(), undefined);
  } finally {
    database.restore();
  }
});
