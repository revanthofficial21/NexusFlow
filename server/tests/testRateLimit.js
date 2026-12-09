/**
 * The ingest rate limit: per device, headers on every response, 429 past the limit,
 * and a way to switch it off.
 */
const assert = require("node:assert");
const { createRateLimiter, resetRateLimits, deviceKeys } = require("../src/middleware/rateLimit");

const fakeRes = () => {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader: (name, value) => {
      headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
};

const run = (limiter, req) => {
  const res = fakeRes();
  let passed = false;

  limiter(req, res, () => {
    passed = true;
  });

  return { res, passed };
};

const main = () => {
  // 1. Every distinct device in the body is a key, falling back to the address.
  assert.deepStrictEqual(deviceKeys({ body: { deviceId: "a" }, ip: "1.2.3.4" }), ["device:a"]);
  assert.deepStrictEqual(deviceKeys({ body: [{ deviceId: "b" }], ip: "1.2.3.4" }), ["device:b"]);
  assert.deepStrictEqual(deviceKeys({ body: {}, ip: "1.2.3.4" }), ["ip:1.2.3.4"]);
  assert.deepStrictEqual(
    deviceKeys({ body: [{ deviceId: "a" }, { deviceId: "b" }, { deviceId: "a" }], ip: "1.2.3.4" }),
    ["device:a", "device:b"],
    "a mixed batch charges every device it names, once each"
  );
  console.log("Test 1 passed: every distinct device in a request is charged, or the address");

  // 2. Up to the limit passes, past it is a 429 with Retry-After.
  process.env.TEST_RATE_LIMIT = "2";
  process.env.TEST_RATE_WINDOW_MS = "60000";
  resetRateLimits();

  const limiter = createRateLimiter({
    keysOf: deviceKeys,
    limitEnv: "TEST_RATE_LIMIT",
    windowEnv: "TEST_RATE_WINDOW_MS",
  });

  const req = { body: { deviceId: "turbine-01" }, ip: "1.2.3.4" };

  const first = run(limiter, req);
  const second = run(limiter, req);
  const third = run(limiter, req);

  assert.strictEqual(first.passed, true);
  assert.strictEqual(second.passed, true);
  assert.strictEqual(third.passed, false);
  assert.strictEqual(third.res.statusCode, 429);
  assert.match(third.res.body.message, /Too many readings/);
  assert.ok(Number(third.res.headers["Retry-After"]) > 0);
  console.log("Test 2 passed: the third request over a limit of two is a 429");

  // 3. Headers report the budget.
  assert.strictEqual(first.res.headers["X-RateLimit-Limit"], "2");
  assert.strictEqual(first.res.headers["X-RateLimit-Remaining"], "1");
  assert.strictEqual(third.res.headers["X-RateLimit-Remaining"], "0");
  console.log("Test 3 passed: every response carries the limit and what is left");

  // 4. A different device has its own budget.
  const other = run(limiter, { body: { deviceId: "pump-07" }, ip: "1.2.3.4" });
  assert.strictEqual(other.passed, true);
  console.log("Test 4 passed: one device exhausting its budget does not affect another");

  // 5. Zero disables the limit.
  process.env.TEST_RATE_LIMIT = "0";
  resetRateLimits();

  for (let i = 0; i < 10; i += 1) {
    assert.strictEqual(run(limiter, req).passed, true, "a disabled limit must not block");
  }
  console.log("Test 5 passed: a limit of zero disables it");

  // 6. A typo falls back to the default rather than disabling the limit.
  process.env.TEST_RATE_LIMIT = "lots";
  resetRateLimits();

  const fallback = createRateLimiter({
    keysOf: deviceKeys,
    limitEnv: "TEST_RATE_LIMIT",
    windowEnv: "TEST_RATE_WINDOW_MS",
    max: 2,
  });

  assert.strictEqual(run(fallback, req).passed, true);
  assert.strictEqual(run(fallback, req).passed, true);
  assert.strictEqual(run(fallback, req).passed, false, "a typo must not remove the limit");
  console.log("Test 6 passed: a non-numeric limit falls back instead of disabling");

  delete process.env.TEST_RATE_LIMIT;
  delete process.env.TEST_RATE_WINDOW_MS;

  console.log("\nAll rate limit tests passed!");
};

main();
