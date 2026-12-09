const { envInt } = require("../config/env");

/**
 * A fixed-window rate limit, per device where we can identify one.
 *
 * Ingest is the one endpoint that accepts data from outside, and a device stuck in a
 * retry loop - or a script with a bug - can write as fast as the network allows. The
 * ingest key stops callers who should not be writing at all; this stops the ones who
 * should be writing from writing too much.
 *
 * Counts are kept in memory: this is a single-process limit, which is what the project
 * has. Behind several instances it would need a shared store, and that is worth saying
 * out loud rather than discovering later.
 */
const buckets = new Map();

const DEFAULTS = {
  windowMs: 60_000,
  maxRequests: 600,
};

/** Clears every bucket. Used by tests, and harmless elsewhere. */
function resetRateLimits() {
  buckets.clear();
}

function pruneExpired(now) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

/**
 * `keyOf` decides what is being limited. For ingest that is the device id when the
 * body carries one, and the caller's address otherwise.
 */
function createRateLimiter({ keyOf, limitEnv, windowEnv, max = DEFAULTS.maxRequests, windowMs = DEFAULTS.windowMs } = {}) {
  return function rateLimiter(req, res, next) {
    const limit = envInt(limitEnv, max, { min: 0, max: 100000 });

    // Zero disables the limit, for a benchmark or a deliberate flood test.
    if (limit === 0) return next();

    const window = envInt(windowEnv, windowMs, { min: 1000, max: 3600000 });
    const now = Date.now();

    pruneExpired(now);

    const key = keyOf ? keyOf(req) : req.ip || "unknown";
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + window });

      res.setHeader("X-RateLimit-Limit", String(limit));
      res.setHeader("X-RateLimit-Remaining", String(limit - 1));

      return next();
    }

    current.count += 1;

    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, limit - current.count)));

    if (current.count > limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));

      res.setHeader("Retry-After", String(retryAfterSeconds));

      return res.status(429).json({
        success: false,
        message: `Too many readings from this device; retry in ${retryAfterSeconds}s`,
      });
    }

    return next();
  };
}

/** The device id from a single point or the first point of a batch. */
function deviceKey(req) {
  const body = req.body;

  const deviceId = Array.isArray(body) ? body[0]?.deviceId : body?.deviceId;

  return deviceId ? `device:${deviceId}` : `ip:${req.ip || "unknown"}`;
}

const ingestRateLimit = createRateLimiter({
  keyOf: deviceKey,
  limitEnv: "INGEST_RATE_LIMIT",
  windowEnv: "INGEST_RATE_WINDOW_MS",
});

module.exports = { createRateLimiter, ingestRateLimit, resetRateLimits, deviceKey };
