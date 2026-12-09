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
  lastPruneAt = 0;
}

// Sweeping the whole map on every request is O(buckets) per request, which is exactly
// the wrong shape when the map is large - and the map is large because of a flood,
// which is when this limiter matters. Once a second is plenty: a stale bucket only
// costs memory until the next sweep.
const PRUNE_INTERVAL_MS = 1000;
const PRUNE_WHEN_LARGE = 50_000;
let lastPruneAt = 0;

function pruneExpired(now) {
  if (now - lastPruneAt < PRUNE_INTERVAL_MS && buckets.size < PRUNE_WHEN_LARGE) return;

  lastPruneAt = now;

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

// Parsing two env vars on every request also means warning about a typo on every
// request. The parsed pair is cached against the raw values, so a test that changes
// the environment still takes effect immediately.
const configCache = new Map();

function readConfig(limitEnv, windowEnv, max, windowMs) {
  const key = `${limitEnv}:${process.env[limitEnv] ?? ""}|${windowEnv}:${process.env[windowEnv] ?? ""}|${max}|${windowMs}`;
  const cached = configCache.get(key);

  if (cached) return cached;

  const config = {
    limit: envInt(limitEnv, max, { min: 0, max: 100000 }),
    window: envInt(windowEnv, windowMs, { min: 1000, max: 3600000 }),
  };

  // Only a handful of distinct combinations can exist, but keep it bounded anyway.
  if (configCache.size > 32) configCache.clear();

  configCache.set(key, config);

  return config;
}

/**
 * `keysOf` decides what is being limited, and may return several keys.
 *
 * A batch may carry more than one device - the ingest API does not require otherwise -
 * so charging only the first device's bucket would let a caller spread its writes
 * across buckets just by reordering the array. Every distinct device in the request is
 * charged, and the request is refused if any of them is over its limit.
 */
function createRateLimiter({ keysOf, limitEnv, windowEnv, max = DEFAULTS.maxRequests, windowMs = DEFAULTS.windowMs } = {}) {
  return function rateLimiter(req, res, next) {
    const { limit, window } = readConfig(limitEnv, windowEnv, max, windowMs);

    // Zero disables the limit, for a benchmark or a deliberate flood test.
    if (limit === 0) return next();

    const now = Date.now();

    pruneExpired(now);

    const keys = keysOf ? keysOf(req) : [`ip:${req.ip || "unknown"}`];
    let remaining = limit;
    let refusedUntil = 0;

    for (const key of keys) {
      const current = buckets.get(key);

      if (!current || current.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + window });
        remaining = Math.min(remaining, limit - 1);
        continue;
      }

      current.count += 1;
      remaining = Math.min(remaining, Math.max(0, limit - current.count));

      if (current.count > limit) {
        refusedUntil = Math.max(refusedUntil, current.resetAt);
      }
    }

    res.setHeader("X-RateLimit-Limit", String(limit));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, remaining)));

    if (refusedUntil > 0) {
      const retryAfterSeconds = Math.max(1, Math.ceil((refusedUntil - now) / 1000));

      res.setHeader("Retry-After", String(retryAfterSeconds));

      return res.status(429).json({
        success: false,
        message: `Too many readings from this device; retry in ${retryAfterSeconds}s`,
      });
    }

    return next();
  };
}

// A single request naming thousands of devices would build thousands of buckets; the
// batch cap already limits the payload, and this bounds the bookkeeping.
const MAX_KEYS_PER_REQUEST = 100;

/** Every distinct device in the body, or the caller's address when there is none. */
function deviceKeys(req) {
  const body = req.body;
  const points = Array.isArray(body) ? body : body ? [body] : [];
  const ids = [...new Set(points.map((point) => point?.deviceId).filter(Boolean))];

  if (ids.length === 0) return [`ip:${req.ip || "unknown"}`];

  return ids.slice(0, MAX_KEYS_PER_REQUEST).map((id) => `device:${id}`);
}

const ingestRateLimit = createRateLimiter({
  keysOf: deviceKeys,
  limitEnv: "INGEST_RATE_LIMIT",
  windowEnv: "INGEST_RATE_WINDOW_MS",
});

module.exports = { createRateLimiter, ingestRateLimit, resetRateLimits, deviceKeys };
