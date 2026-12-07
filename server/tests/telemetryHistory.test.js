const assert = require("node:assert/strict");
const test = require("node:test");
const mongoose = require("mongoose");
const { BSON, ObjectId } = require("mongodb");
const { getTelemetryHistory } = require("../controllers/telemetryController");

function installTelemetryCollection({ records = [], count = 0, error } = {}) {
  let filter;
  let sort;
  let limit;
  let skip;
  const originalDescriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "db");
  Object.defineProperty(mongoose.connection, "db", {
    configurable: true,
    value: {
      collection(name) {
        assert.equal(name, "telemetry");
        return {
          find(query) {
            filter = query;
            return {
              sort(value) {
                sort = value;
                return this;
              },
              skip(value) {
                skip = value;
                return this;
              },
              limit(value) {
                limit = value;
                return this;
              },
              async toArray() {
                if (error) throw error;
                return records;
              }
            };
          },
          async countDocuments(query) {
            assert.deepEqual(query, filter);
            return count;
          }
        };
      }
    }
  });

  return {
    getQuery: () => ({ filter, sort, limit, skip }),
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

async function requestHistory(query, collectionOptions) {
  const database = installTelemetryCollection(collectionOptions);
  const response = createResponse();
  try {
    await getTelemetryHistory({ query }, response);
    return { response, query: database.getQuery() };
  } finally {
    database.restore();
  }
}

function createCursor({ timestamp, id, deviceId = null }) {
  const serialized = BSON.EJSON.serialize({
    version: 1,
    timestamp,
    id,
    deviceId
  }, { relaxed: false });
  return Buffer.from(JSON.stringify(serialized)).toString("base64url");
}

test("cursor mode returns a continuation token and fetches one extra record", async () => {
  const timestamp = new Date("2026-11-01T10:00:00.000Z");
  const records = [
    { _id: new ObjectId(), timestamp },
    { _id: new ObjectId(), timestamp }
  ];
  const { response, query } = await requestHistory(
    { pagination: "cursor", limit: "1", deviceId: " sensor-1 " },
    { records }
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.data.length, 1);
  assert.equal(response.body.pagination.mode, "cursor");
  assert.equal(response.body.pagination.hasMore, true);
  assert.equal(typeof response.body.pagination.nextCursor, "string");
  assert.equal(query.limit, 2);
  assert.deepEqual(query.sort, { timestamp: -1, _id: -1 });
  assert.deepEqual(query.filter, { "metadata.deviceId": "sensor-1" });
});

test("cursor page applies a stable timestamp and id continuation filter", async () => {
  const timestamp = new Date("2026-11-01T10:00:00.000Z");
  const id = new ObjectId();
  const cursor = createCursor({ timestamp, id, deviceId: "sensor-1" });
  const { response, query } = await requestHistory(
    { pagination: "cursor", cursor, deviceId: "sensor-1" },
    { records: [] }
  );

  assert.equal(response.body.pagination.hasMore, false);
  assert.equal(response.body.pagination.nextCursor, null);
  assert.deepEqual(query.filter, {
    "metadata.deviceId": "sensor-1",
    $or: [
      { timestamp: { $lt: timestamp } },
      { timestamp, _id: { $lt: id } }
    ]
  });
  assert.equal(query.limit, 11);
});

test("cursor rejects malformed tokens, mismatched device filters, and invalid limits", async t => {
  const cursor = createCursor({
    timestamp: new Date("2026-11-01T10:00:00.000Z"),
    id: new ObjectId(),
    deviceId: "sensor-1"
  });

  for (const [query, message] of [
    [{ pagination: "cursor", cursor: "not-valid!" }, /cursor is invalid/],
    [{ pagination: "cursor", cursor, deviceId: "sensor-2" }, /does not match/],
    [{ pagination: "cursor", limit: "101" }, /limit must be an integer/]
  ]) {
    await t.test(message.source, async () => {
      const { response } = await requestHistory(query);
      assert.equal(response.statusCode, 400);
      assert.match(response.body.message, message);
    });
  }
});

test("offset history behavior remains the default", async () => {
  const record = { _id: new ObjectId(), timestamp: new Date() };
  const { response, query } = await requestHistory(
    { page: "2", limit: "3", deviceId: "sensor-1" },
    { records: [record], count: 7 }
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.pagination.currentPage, 2);
  assert.equal(response.body.pagination.totalRecords, 7);
  assert.deepEqual(query.filter, { "metadata.deviceId": "sensor-1" });
  assert.equal(query.skip, 3);
  assert.equal(query.limit, 3);
});

test("database failures return an explicit history error response", async () => {
  const { response } = await requestHistory(
    { pagination: "cursor" },
    { error: new Error("database unavailable") }
  );

  assert.equal(response.statusCode, 500);
  assert.equal(response.body.success, false);
  assert.equal(response.body.message, "Failed to fetch telemetry history");
});
