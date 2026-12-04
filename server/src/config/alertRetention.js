const Alert = require("../models/Alert");
const { envInt } = require("./env");

const ALERT_RETENTION_DAYS = envInt("ALERT_RETENTION_DAYS", 90, {
  min: 1,
  max: 3650,
});
const ALERT_RETENTION_SECONDS = ALERT_RETENTION_DAYS * 24 * 60 * 60;

const INDEX_NAME = "at_ttl";

/**
 * Expires alerts the same way telemetry expires.
 *
 * Telemetry had a TTL from the start; the alerts collection had none, so it grew
 * without limit - one rule matching a noisy sensor could add tens of thousands of rows
 * a day, forever. Alerts are kept longer than raw readings because they are the audit
 * trail, but they do expire now.
 *
 * Runs on every boot: a TTL index cannot be edited in place, so a changed
 * ALERT_RETENTION_DAYS is applied by dropping and recreating it.
 */
async function ensureAlertRetention() {
  const collection = Alert.collection;

  const existing = await collection.indexes().catch(() => []);
  const ttlIndex = existing.find((index) => index.name === INDEX_NAME);
  const current = ttlIndex?.expireAfterSeconds;

  if (ttlIndex && current === ALERT_RETENTION_SECONDS) {
    return { created: false, updated: false, retentionSeconds: ALERT_RETENTION_SECONDS };
  }

  if (ttlIndex) {
    await collection.dropIndex(INDEX_NAME);

    console.log(
      `[db] alert retention updated ${current} -> ${ALERT_RETENTION_SECONDS}s`
    );
  }

  await collection.createIndex(
    { at: 1 },
    { name: INDEX_NAME, expireAfterSeconds: ALERT_RETENTION_SECONDS }
  );

  if (!ttlIndex) {
    console.log(
      `[db] alerts expire after ${ALERT_RETENTION_DAYS} days`
    );
  }

  return { created: !ttlIndex, updated: Boolean(ttlIndex), retentionSeconds: ALERT_RETENTION_SECONDS };
}

module.exports = {
  ensureAlertRetention,
  ALERT_RETENTION_DAYS,
  ALERT_RETENTION_SECONDS,
};
