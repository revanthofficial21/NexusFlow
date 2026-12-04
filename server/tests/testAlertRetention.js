/**
 * Alerts expire like telemetry does.
 *
 * The TTL index cannot be edited in place, so a changed retention has to drop and
 * recreate it - which is the part worth testing without a database.
 */
const assert = require("node:assert");
const Alert = require("../src/models/Alert");

const fakeCollection = (existingIndexes) => {
  const calls = { dropped: [], created: [] };

  return {
    calls,
    indexes: async () => existingIndexes,
    dropIndex: async (name) => {
      calls.dropped.push(name);
    },
    createIndex: async (keys, options) => {
      calls.created.push({ keys, options });
    },
  };
};

const loadWith = (collection) => {
  Alert.collection = collection;
  delete require.cache[require.resolve("../src/config/alertRetention")];

  return require("../src/config/alertRetention");
};

const main = async () => {
  // 1. No TTL index yet: create one.
  const fresh = fakeCollection([{ name: "at_-1" }]);
  let module = loadWith(fresh);
  let result = await module.ensureAlertRetention();

  assert.strictEqual(result.created, true);
  assert.deepStrictEqual(fresh.calls.created[0].keys, { at: 1 });
  assert.strictEqual(
    fresh.calls.created[0].options.expireAfterSeconds,
    module.ALERT_RETENTION_SECONDS
  );
  assert.strictEqual(module.ALERT_RETENTION_DAYS, 90, "the default is 90 days");
  console.log("Test 1 passed: a missing TTL index is created at the default 90 days");

  // 2. The right TTL is already there: do nothing.
  const inPlace = fakeCollection([
    { name: "at_ttl", expireAfterSeconds: module.ALERT_RETENTION_SECONDS },
  ]);
  module = loadWith(inPlace);
  result = await module.ensureAlertRetention();

  assert.strictEqual(result.created, false);
  assert.strictEqual(result.updated, false);
  assert.deepStrictEqual(inPlace.calls.created, []);
  console.log("Test 2 passed: a correct TTL index is left alone");

  // 3. A different TTL: drop, then recreate with the new value.
  const stale = fakeCollection([{ name: "at_ttl", expireAfterSeconds: 60 }]);
  module = loadWith(stale);
  result = await module.ensureAlertRetention();

  assert.deepStrictEqual(stale.calls.dropped, ["at_ttl"]);
  assert.strictEqual(stale.calls.created.length, 1);
  assert.strictEqual(result.updated, true);
  console.log("Test 3 passed: a changed retention replaces the index");

  // 4. The retention is env-driven, and nonsense falls back.
  process.env.ALERT_RETENTION_DAYS = "7";
  module = loadWith(fakeCollection([]));
  assert.strictEqual(module.ALERT_RETENTION_DAYS, 7);
  assert.strictEqual(module.ALERT_RETENTION_SECONDS, 7 * 24 * 60 * 60);

  process.env.ALERT_RETENTION_DAYS = "seven";
  module = loadWith(fakeCollection([]));
  assert.strictEqual(module.ALERT_RETENTION_DAYS, 90, "a typo falls back to 90");
  console.log("Test 4 passed: the retention is env-driven and a typo falls back");

  delete process.env.ALERT_RETENTION_DAYS;
  console.log("\nAll alert retention tests passed!");
};

main().catch((error) => {
  console.error("Alert retention test failed:", error.message);
  process.exitCode = 1;
});
