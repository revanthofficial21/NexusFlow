/**
 * End-to-end check against a running server and a real database.
 *
 *   cd server
 *   npm run dev                 # in one terminal, with MONGODB_URI set
 *   node scripts/smoke-test.js  # in another
 *
 * Covers telemetry ingestion and pipeline CRUD, which the unit tests cannot reach
 * because they never touch MongoDB. Exits non-zero if anything fails.
 */
const BASE = process.env.BASE_URL || "http://localhost:5000";

let passed = 0;
let failed = 0;
const failures = [];

// The response the last call() produced, so a failing check can show what the
// server actually answered instead of only that a boolean was false.
let lastCall = null;

function describeLastCall() {
  if (!lastCall) return "";

  const body =
    typeof lastCall.body === "object" && lastCall.body !== null
      ? JSON.stringify(lastCall.body)
      : String(lastCall.raw || "");

  return `${lastCall.method} ${lastCall.path} -> ${lastCall.status} ${body.slice(0, 300)}`;
}

function check(label, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${label}`);
    return;
  }

  failed += 1;

  // Always show what came back: a bare 'got 200' costs another CI run to explain.
  const context = detail || describeLastCall();
  failures.push(`${label}${context ? ` -> ${context}` : ""}`);
  console.log(`  FAIL  ${label}${context ? ` -> ${context}` : ""}`);
}

async function call(method, path, body) {
  // If the server is running with INGEST_API_KEY set, writes need the header.
  const key = process.env.INGEST_API_KEY;
  const headers = {};

  if (body) headers["content-type"] = "application/json";
  if (key) headers["x-api-key"] = key;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();

  let payload = null;
  try {
    payload = JSON.parse(text);
  } catch {
    payload = null;
  }

  // CSV responses have no JSON body; keep the raw text so they can be checked.
  lastCall = { method, path, status: res.status, body: payload, raw: text };

  return { status: res.status, body: payload, raw: text };
}

const deviceId = `smoke-${Date.now()}`;
const pipelineName = `smoke pipeline ${Date.now()}`;

async function main() {
  console.log(`NexusFlow smoke test against ${BASE}\n`);

  // ---------------------------------------------------------------- health
  console.log("Health");
  const health = await call("GET", "/api/health");
  check("GET /api/health returns 200", health.status === 200, `got ${health.status}`);
  check(
    "health reports the database as connected",
    health.body?.database === "connected",
    `got "${health.body?.database}"`
  );

  // ---------------------------------------------------------------- telemetry
  console.log("\nTelemetry ingestion");
  // Every point gets a timestamp derived from one captured instant, oldest first,
  // so "the latest reading" is the same answer on a fast machine and a slow one.
  const now = Date.now();

  const single = await call("POST", "/api/telemetry/ingest", {
    deviceId,
    deviceType: "temperature",
    location: "Smoke room",
    temperature: 28.5,
    humidity: 61,
    timestamp: new Date(now - 10_000).toISOString(),
  });
  check("POST /api/telemetry/ingest returns 201", single.status === 201, `got ${single.status}`);
  check("ingest returns an insertedId", Boolean(single.body?.insertedId));

  const batch = await call("POST", "/api/telemetry/batch", [
    { deviceId, deviceType: "temperature", temperature: 30.1, timestamp: new Date(now - 3000).toISOString() },
    { deviceId, deviceType: "temperature", temperature: 31.4, timestamp: new Date(now - 2000).toISOString() },
    { deviceId, deviceType: "temperature", humidity: 58, timestamp: new Date(now - 1000).toISOString() },
  ]);
  check("POST /api/telemetry/batch returns 201", batch.status === 201, `got ${batch.status}`);
  check("batch reports 3 inserted", batch.body?.insertedCount === 3, `got ${batch.body?.insertedCount}`);

  const bad = await call("POST", "/api/telemetry/ingest", {
    deviceId,
    deviceType: "temperature",
    temperature: "hot",
  });
  check("non numeric reading is rejected with 400", bad.status === 400, `got ${bad.status}`);

  const latest = await call("GET", `/api/telemetry/latest?deviceId=${deviceId}&limit=10`);
  check("GET /api/telemetry/latest returns 200", latest.status === 200, `got ${latest.status}`);
  check(
    "latest returns the 4 points just written",
    latest.body?.count === 4,
    `got ${latest.body?.count}`
  );
  check(
    "latest points carry timestamp, metadata and readings",
    Boolean(latest.body?.records?.[0]?.timestamp) &&
      Boolean(latest.body?.records?.[0]?.metadata?.deviceId) &&
      latest.body?.records?.[0]?.readings !== undefined
  );

  const from = new Date(Date.now() - 3600_000).toISOString();
  const to = new Date(Date.now() + 60_000).toISOString();
  const ranged = await call(
    "GET",
    `/api/telemetry/latest?deviceId=${deviceId}&startDate=${encodeURIComponent(from)}&endDate=${encodeURIComponent(to)}`
  );
  check("latest honours a date range", ranged.status === 200 && ranged.body?.count === 4, `got ${ranged.status}, count ${ranged.body?.count}`);

  const stats = await call("GET", "/api/telemetry/stats");
  check("GET /api/telemetry/stats returns 200", stats.status === 200, `got ${stats.status}`);

  const statsForDevice = (stats.body?.devices || []).find((device) => device._id === deviceId);
  check("stats include the device just written to", Boolean(statsForDevice));
  check(
    "stats report the reading count for that device",
    statsForDevice?.totalReadings === 4,
    `got ${statsForDevice?.totalReadings}`
  );
  check(
    "stats include an average, which the device cards display",
    typeof statsForDevice?.avgTemperature === "number",
    `got ${JSON.stringify(statsForDevice?.avgTemperature)}`
  );

  // Paging: the view can reach older alerts only if the API reports a total.
  const alertPage = await call("GET", "/api/alerts?limit=1&page=1");
  check("GET /api/alerts?limit=1&page=1 returns 200", alertPage.status === 200, `got ${alertPage.status}`);
  check(
    "the alert list reports a total and the page it returned",
    typeof alertPage.body?.total === "number" && alertPage.body?.page === 1,
    JSON.stringify({ total: alertPage.body?.total, page: alertPage.body?.page })
  );
  check(
    "a page size of one returns at most one alert",
    (alertPage.body?.alerts || []).length <= 1,
    `got ${(alertPage.body?.alerts || []).length}`
  );

  const farPage = await call("GET", "/api/alerts?limit=1&page=9999");
  check(
    "a page past the end is empty, not an error",
    farPage.status === 200 && (farPage.body?.alerts || []).length === 0,
    `got ${farPage.status}`
  );

  const alerts = await call("GET", "/api/alerts?limit=5");
  check("GET /api/alerts returns 200", alerts.status === 200, `got ${alerts.status}`);
  check("alerts response carries an array", Array.isArray(alerts.body?.alerts));

  // ---------------------------------------------------------------- pipelines
  console.log("\nPipeline CRUD");
  const graph = {
    nodes: [
      { id: "1", type: "sensor", data: { label: "Smoke sensor", deviceId } },
      { id: "2", type: "average", data: { windowSize: 3 } },
      { id: "3", type: "threshold", data: { threshold: 105, operator: "greaterThan" } },
      { id: "4", type: "alert", data: { label: "Smoke alert" } },
    ],
    edges: [
      { id: "e1", source: "1", target: "2" },
      { id: "e2", source: "2", target: "3" },
      { id: "e3", source: "3", target: "4" },
    ],
  };

  const created = await call("POST", "/api/pipelines", {
    name: pipelineName,
    description: "created by smoke-test.js",
    ...graph,
  });
  check("POST /api/pipelines returns 201", created.status === 201, `got ${created.status}`);

  const pipelineId = created.body?.pipeline?._id;
  check("save returns a pipeline id", Boolean(pipelineId));

  if (pipelineId) {
    const fetched = await call("GET", `/api/pipelines/${pipelineId}`);
    check("GET /api/pipelines/:id returns 200", fetched.status === 200, `got ${fetched.status}`);
    check(
      "loaded pipeline has the 4 nodes that were saved",
      fetched.body?.pipeline?.nodes?.length === 4,
      `got ${fetched.body?.pipeline?.nodes?.length}`
    );

    const listed = await call("GET", "/api/pipelines");
    check("GET /api/pipelines returns 200", listed.status === 200, `got ${listed.status}`);
    check(
      "list contains the saved pipeline",
      Boolean(listed.body?.pipelines?.some((p) => p._id === pipelineId))
    );

    // Paging and search, against real data.
    const paged = await call("GET", "/api/pipelines?limit=1");
    check(
      "the list reports paging",
      paged.body?.pagination?.limit === 1 &&
        typeof paged.body?.pagination?.totalRecords === "number",
      `got ${JSON.stringify(paged.body?.pagination)}`
    );

    const searched = await call("GET", "/api/pipelines?q=smoke");
    check(
      "a name search finds the pipeline",
      (searched.body?.pipelines || []).some((item) => item.name.includes("smoke")),
      `got ${searched.body?.count}`
    );

    const missed = await call("GET", "/api/pipelines?q=zzz-no-such-name");
    check("a search with no match returns none", missed.body?.count === 0, `got ${missed.body?.count}`);

    const updated = await call("PUT", `/api/pipelines/${pipelineId}`, {
      name: `${pipelineName} (renamed)`,
      description: "updated by smoke-test.js",
    });
    check("PUT /api/pipelines/:id returns 200", updated.status === 200, `got ${updated.status}`);
    check(
      "update persisted the new name",
      updated.body?.pipeline?.name === `${pipelineName} (renamed)`,
      `got "${updated.body?.pipeline?.name}"`
    );

    // The read-only views: pagination, device liveness, CSV.
    const history = await call("GET", `/api/telemetry/history?deviceId=${deviceId}&limit=2`);
    check(
      "history paginates",
      history.status === 200 && history.body?.pagination?.totalRecords === 4,
      `got ${history.status}, total ${history.body?.pagination?.totalRecords}`
    );

    const status = await call("GET", "/api/telemetry/device-status");
    const statusEntry = (status.body?.devices || []).find((device) => device._id === deviceId);
    check("device-status marks the device online", statusEntry?.status === "online");
    // The newest point in the batch is humidity-only, so the latest reading for
    // this device has a null temperature and a humidity value.
    check(
      "device-status carries the latest reading",
      statusEntry?.latestReadings?.humidity === 58,
      `got ${JSON.stringify(statusEntry?.latestReadings)}`
    );
    check(
      "device-status reports the total reading count",
      status.body?.totalReadings >= 4,
      `got ${status.body?.totalReadings}`
    );

    const exported = await call("GET", `/api/telemetry/export?deviceId=${deviceId}`);
    check(
      "export returns CSV",
      exported.status === 200 && String(exported.raw || "").includes("timestamp,deviceId"),
      `got ${exported.status}`
    );

    // Analysis endpoints: nothing to flag in four clean points, but they must answer.
    // A second device that only reports temperature: it is complete for what it
    // reports, so its completeness must be 100, not 33.
    await call("POST", "/api/telemetry/batch", [
      { deviceId: `${deviceId}-temp-only`, deviceType: "temperature", temperature: 20, timestamp: new Date(Date.now() - 4000).toISOString() },
      { deviceId: `${deviceId}-temp-only`, deviceType: "temperature", temperature: 21, timestamp: new Date(Date.now() - 3000).toISOString() },
    ]);

    const tempOnly = await call("GET", `/api/telemetry/quality?deviceId=${deviceId}-temp-only`);
    check(
      "a temperature-only device is complete for its own fields",
      tempOnly.body?.devices?.[0]?.completeness === 100,
      `got ${tempOnly.body?.devices?.[0]?.completeness}`
    );

    const quality = await call("GET", `/api/telemetry/quality?deviceId=${deviceId}`);
    check("GET /api/telemetry/quality returns 200", quality.status === 200, `got ${quality.status}`);
    check(
      "quality reports the readings it saw",
      quality.body?.summary?.readings === 4,
      `got ${quality.body?.summary?.readings}`
    );

    // Gaps: the readings are seconds apart, so a 5-minute expectation finds none -
    // the assertion is that the endpoint answers and reports what it scanned.
    const gaps = await call("GET", `/api/telemetry/gaps?deviceId=${deviceId}&expectedIntervalMinutes=5`);
    check("GET /api/telemetry/gaps returns 200", gaps.status === 200, `got ${gaps.status}`);
    check(
      "gaps reports the interval it used",
      gaps.body?.expectedIntervalMinutes === 5,
      `got ${gaps.body?.expectedIntervalMinutes}`
    );
    check(
      "gaps says whether the list was truncated",
      typeof gaps.body?.truncated === "boolean",
      `got ${JSON.stringify(gaps.body?.truncated)}`
    );

    const anomalies = await call("GET", `/api/telemetry/anomalies?deviceId=${deviceId}`);
    check("GET /api/telemetry/anomalies returns 200", anomalies.status === 200, `got ${anomalies.status}`);
    check(
      "anomalies reports how many readings it scanned",
      anomalies.body?.readingsScanned === 4,
      `got ${anomalies.body?.readingsScanned}`
    );

    // Uptime: four readings minutes apart, so a percentage is meaningful.
    const uptime = await call("GET", "/api/telemetry/uptime");
    const uptimeEntry = (uptime.body?.devices || []).find((entry) => entry.deviceId === deviceId);
    check("GET /api/telemetry/uptime returns 200", uptime.status === 200, `got ${uptime.status}`);
    check(
      "uptime reports a percentage once there is an elapsed window",
      typeof uptimeEntry?.uptimePercentage === "number",
      `got ${JSON.stringify(uptimeEntry?.uptimePercentage)}`
    );

    // Device registry: name a device that is already reporting.
    const named = await call("PUT", `/api/devices/${deviceId}`, {
      name: "Smoke turbine",
      location: "Smoke room",
    });
    check("PUT /api/devices/:id returns 200", named.status === 200, `got ${named.status}`);
    check("the registry keeps the name", named.body?.device?.name === "Smoke turbine");

    const devices = await call("GET", "/api/devices");
    const entry = (devices.body?.devices || []).find((device) => device.deviceId === deviceId);
    check("the device is in the registry", Boolean(entry));

    const readBack = await call("GET", `/api/devices/${deviceId}`);
    check("a single device can be read back", readBack.body?.device?.location === "Smoke room");

    const registryRemoved = await call("DELETE", `/api/devices/${deviceId}`);
    check("DELETE /api/devices/:id returns 200", registryRemoved.status === 200, `got ${registryRemoved.status}`);

    const registryGone = await call("GET", `/api/devices/${deviceId}`);
    check("the registry entry is gone", registryGone.status === 404, `got ${registryGone.status}`);

    // Analytics, trends and compare: the three endpoints whose happy path had no
    // coverage at all - only their input validation was tested.
    const analytics = await call("GET", `/api/telemetry/device/${deviceId}/analytics`);
    check("analytics returns 200", analytics.status === 200, `got ${analytics.status}`);
    check(
      "analytics reports the device's readings",
      analytics.body?.data?.totalReadings === 4,
      `got ${analytics.body?.data?.totalReadings}`
    );
    check(
      "analytics carries an average temperature",
      typeof analytics.body?.data?.avgTemperature === "number",
      `got ${JSON.stringify(analytics.body?.data?.avgTemperature)}`
    );
    check(
      "analytics includes pressure, like the other rollups",
      analytics.body?.data && "avgPressure" in analytics.body.data,
      "avgPressure missing"
    );

    const trends = await call("GET", `/api/telemetry/device/${deviceId}/trends?interval=hour`);
    check("trends returns 200", trends.status === 200, `got ${trends.status}`);
    check("trends returns at least one bucket", trends.body?.count >= 1, `got ${trends.body?.count}`);
    check(
      "each trend bucket has a period",
      Boolean(trends.body?.data?.[0]?.period),
      JSON.stringify(trends.body?.data?.[0])
    );

    const comparison = await call(
      "GET",
      `/api/telemetry/compare?deviceIds=${deviceId},${deviceId}-temp-only`
    );
    check("compare returns 200", comparison.status === 200, `got ${comparison.status}`);
    check(
      "compare found both devices",
      comparison.body?.foundDevices === 2,
      `got ${comparison.body?.foundDevices}`
    );

    // Pause and resume - the lifecycle a manager actually uses.
    const paused = await call("PUT", `/api/pipelines/${pipelineId}`, { enabled: false });
    check(
      "a rule can be paused",
      paused.status === 200 && paused.body?.pipeline?.enabled === false,
      `got ${paused.status}, enabled ${paused.body?.pipeline?.enabled}`
    );

    const listedAfterPause = await call("GET", "/api/pipelines");
    const pausedEntry = (listedAfterPause.body?.pipelines || []).find((item) => item._id === pipelineId);
    check("a paused rule reports running: false", pausedEntry?.running === false);

    const resumed = await call("PUT", `/api/pipelines/${pipelineId}`, { enabled: true });
    check(
      "a paused rule can be resumed",
      resumed.status === 200 && resumed.body?.pipeline?.enabled === true,
      `got ${resumed.status}`
    );

    const removed = await call("DELETE", `/api/pipelines/${pipelineId}`);
    check("DELETE /api/pipelines/:id returns 200", removed.status === 200, `got ${removed.status}`);

    const gone = await call("GET", `/api/pipelines/${pipelineId}`);
    check("deleted pipeline is gone (404)", gone.status === 404, `got ${gone.status}`);
  }

  const invalid = await call("POST", "/api/pipelines", {
    name: "invalid graph",
    nodes: [{ id: "1", type: "not-a-real-node" }],
    edges: [],
  });
  check("invalid graph is rejected with 400", invalid.status === 400, `got ${invalid.status}`);

  // ---------------------------------------------------------------- compiler
  console.log("\nCompiler");
  const executed = await call("POST", "/api/compiler/execute", {
    graph,
    sensorData: [90, 100, 110, 120],
  });
  check("POST /api/compiler/execute returns 200", executed.status === 200, `got ${executed.status}`);
  check(
    "compiler returns the expected readings",
    JSON.stringify(executed.body?.results) === JSON.stringify([110]),
    `got ${JSON.stringify(executed.body?.results)}`
  );

  // ---------------------------------------------------------------- summary
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log("\nFailures:");
    failures.forEach((failure) => console.log(`  - ${failure}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`\nSmoke test could not run: ${error.message}`);
  console.error(`Is the server running at ${BASE}?`);
  process.exitCode = 1;
});
