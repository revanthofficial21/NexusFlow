# Backend integration — technical brief

Everything below matches the code in this repository. File references are given so you
can open the source during a viva.

## 1. The shape of the system

```
React (Vite dev server :5173)
   │  REST  (JSON)                    Socket.IO (same origin as the API)
   ▼                                     ▼
Express app (:5000)  ──────────►  Socket.IO server (:5000)
   │  mongoose                          ▲
   ▼                                    │ in-process events
MongoDB (time-series `telemetry`, `pipelines`, `alerts`, `devices`)
```

Three integration surfaces, and it helps to name them separately:

1. **REST** — request/response for everything that can be asked for later.
2. **WebSocket** — server-pushed telemetry, alerts and canvas activity, because polling
   a chart every second would be worse in every way.
3. **In-process event flow** — ingest publishes to an RxJS `Subject`; compiled rules
   subscribe to it. The browser is not involved in rule evaluation.

## 2. Boot sequence (`server/src/index.js`)

Order matters, and each step has a reason:

| Step | Call | Why it is here |
| --- | --- | --- |
| 1 | `config/loadEnv` | Resolves `server/.env` (falls back to a repo-root `.env`). Must run before anything reads `process.env`. |
| 2 | `connectDB()` | `bufferCommands: false` and `serverSelectionTimeoutMS: 5000` — a dead database fails in seconds instead of buffering for ten. |
| 3 | `ensureTelemetryCollection()` | Mongo will not infer a time-series collection from a schema, so it is created explicitly; an existing one gets `collMod` if `TELEMETRY_RETENTION_DAYS` changed. |
| 4 | `ensureAlertRetention()` | TTL index on `alerts.at` (`ALERT_RETENTION_DAYS`, default 90). A TTL cannot be edited in place, so a changed value drops and recreates the index. |
| 5 | `getRegistry().bootstrap(Pipeline)` | Every saved rule is compiled and subscribed **before** the port opens, so a restart does not lose live rules. |
| 6 | `initSocket(httpServer, { origin })` | Attaches Socket.IO to the same HTTP server — one port, one CORS list. |
| 7 | `alerts.setBroadcast(realtime.broadcastAlert)` | Wires the alert service to the socket layer; without this, alerts persist but never reach the browser. |
| 8 | `httpServer.listen(PORT)` | Only now does traffic arrive. |
| 9 | `SIGINT`/`SIGTERM` handler | Closes the HTTP server, then the Mongo connection. |

If startup fails, the error is printed and the process exits — `Server startup failed:
<reason>` — rather than running half-initialised.

## 3. HTTP layer (`server/src/app.js`)

Middleware order is the integration contract:

1. `cors({ origin: allowedOrigins })` — `CLIENT_ORIGIN`, comma-separated, defaulting to
   both loopback spellings of the Vite dev server (`localhost:5173`,
   `127.0.0.1:5173`), because the browser sends whichever is in the address bar.
2. `express.json({ limit: "5mb" })` — batch telemetry bodies exceed the 100 kB default.
3. Routers: `/api/telemetry`, `/api/compiler`, `/api/pipelines`, `/api/alerts`,
   `/api/devices`.
4. `GET /api/health` — 200 when `mongoose.connection.readyState === 1`, otherwise **503
   with `status: "degraded"`**, so a monitor can act on it.
5. 404 handler — JSON, not Express's HTML page.
6. Error handler — registered last, four arguments. Malformed JSON → 400
   `{success:false, message:"Malformed JSON body"}`; oversized → 413.

Every error response in the API has the same shape: `{ success: false, message }`.

## 4. Data layer

| Model | Storage | Notes |
| --- | --- | --- |
| `Telemetry` | **time-series** collection, `timeField: timestamp`, `metaField: metadata`, granularity seconds | One document per reading: `{timestamp, metadata:{deviceId, deviceType, location}, readings:{temperature, humidity, pressure}}` |
| `Pipeline` | normal collection | The saved graph: `name`, `description`, `nodes[]`, `edges[]`, `enabled` |
| `Alert` | normal collection | `ruleId`, `ruleName`, `deviceId`, `value`, `message`, `level`, `channel`, `delivery`, `acknowledged`, `at` |
| `Device` | normal collection | The registry: `deviceId` (unique), `name`, `location`, `deviceType`, `notes` |

Retention is enforced by Mongo, not by a cron job: `expireAfterSeconds` on the
time-series collection (`TELEMETRY_RETENTION_DAYS`, default 30) and a TTL index on
`alerts.at` (default 90). Alerts live longer because they are the audit trail.

## 5. Ingest path — the most integration-heavy route

`POST /api/telemetry/ingest` (one point) and `POST /api/telemetry/batch` (array):

1. **`requireIngestKey`** — when `INGEST_API_KEY` is set, `x-api-key` must match,
   compared with `timingSafeEqual` so it cannot be timed. Reads stay open.
2. **`rateLimit`** — fixed window per device (id from the body, else the caller's
   address): `INGEST_RATE_LIMIT` per `INGEST_RATE_WINDOW_MS` (default 600/min). Sets
   `X-RateLimit-Limit` / `-Remaining` on every response and `Retry-After` on a 429.
   Every device named in a request is charged, so reordering a batch cannot evade it.
3. **`validatePoint`** — `deviceId` and `deviceType` required; at least one reading
   required; every reading must be a finite number; `timestamp` optional but must parse
   and must not be in the future. Returns `{errors, point}`, and the controller answers
   400 with every error.
4. **Insert** — `insertOne` / `insertMany({ordered:false})` against the time-series
   collection.
5. **Publish** — each stored document goes to `streams/telemetryBus` (a module-level
   RxJS `Subject`) and to `socket.broadcastTelemetry`.

The publish step is the seam between "stored" and "live": a rule only ever sees data
that was successfully written.

## 6. Realtime layer (`server/src/realtime/socket.js`)

| Direction | Event | Payload |
| --- | --- | --- |
| client → server | `subscribe:device` | `{deviceId}` → joins room `device:<id>` |
| client → server | `unsubscribe:device` | `{deviceId}` → leaves the room |
| server → client | `telemetry` | `{deviceId, metric:"temperature", value, timestamp}` — to that device's room only |
| server → client | `alert` | the saved alert document — broadcast to everyone |
| server → client | `edge:activity` | `{ruleId, edgeId, value, at}` — for the canvas wire glow |

Two deliberate choices: telemetry is room-scoped (a chart for one device should not
receive the plant), alerts are global (a manager watching one device still needs to know
a rule fired elsewhere). Humidity-only readings are **not** broadcast, because
`value: null` puts a hole in the chart.

## 7. Rule engine — how saved graphs become running code

- `POST /api/compiler/parse` → `validateGraph` + `describeGraph`: structure, exactly one
  sensor, every sensor naming a `deviceId`, no cycles, every non-source node connected,
  action nodes without outputs, and range checks on parameters.
- `POST /api/compiler/execute` → compiles and runs against `sensorData` **without**
  `live: true`, so no webhook POST, no SMS, no alert row. This is the dry run the canvas
  button uses.
- `POST /api/pipelines` / `PUT` → saved, then `ruleRegistry.compile(document)`, which
  builds one Observable per node (memoised), merges fan-in, and subscribes to
  `liveSourceFor(bus, deviceId)`.
- `liveSourceFor` filters by device and by a numeric temperature, and **fails closed**:
  no `deviceId` matches nothing rather than everything.
- One alert per rule per `ALERT_COOLDOWN_MS` (default 30 s); suppressed matches are
  counted and reported as `suppressedAlerts` on the pipeline list.

## 8. Alerting and side effects

`services/alertService.record()` writes the alert, then broadcasts the saved document
(`toObject()`), so the live push and the history row are identical in shape.

- **SMS** — `services/smsProvider.js`, one function, `SMS_PROVIDER=log|fail`. The mock
  records the message; `fail` simulates an outage so the delivery path is testable.
- **Webhook** — network errors, 5xx and 429 get three attempts with 200 ms then 500 ms
  backoff; a 4xx is not retried. A final failure is recorded as a critical alert on the
  `webhook` channel with the attempt count.

## 9. Frontend ↔ backend contract

The client talks to the API through `import.meta.env.VITE_API_URL ||
"http://localhost:5000"` (documented in `client/.env.example`).

**REST** (full table in the README): ingest, batch, latest, history, stats,
device-status, export (CSV), anomalies, quality, gaps, uptime, compare, per-device
analytics and trends, telemetry alerts; pipeline CRUD; alert list/acknowledge; device
registry CRUD; compiler parse/execute; health.

**Client-side integration points:**

| File | Job |
| --- | --- |
| `services/pipelineService.js`, `compilerService.js` | axios calls for pipelines and the compiler |
| `hooks/useTelemetry.js` | loads the last 60 stored points, then keeps the chart current from the `telemetry` event |
| `hooks/useAlerts.js` | history query + live `alert` pushes, with a request-id guard against out-of-order responses |
| `hooks/useEdgeActivity.js` | `edge:activity` events → which wires are glowing |
| `hooks/useDevices.js` | the registry plus which devices are reporting |

`client/tests/apiContract.test.mjs` reads every `/api/...` path the client calls and every
route the server declares, and fails when one has no route. It exists because a view
once shipped calling `/api/telemetry/summary`, which has never existed — every server
test passed, because the bug was entirely on the client.

## 10. Failure semantics — the answers a reviewer wants

| Situation | Response |
| --- | --- |
| Mongo unreachable | 503 in milliseconds (`bufferCommands: false`); `/api/health` reports `degraded` |
| Bad body (malformed JSON) | 400 JSON, not an HTML stack trace |
| Body over 5 MB | 413 |
| Invalid reading | 400 listing every validation error |
| Repeated query parameter (`?deviceId=a&deviceId=b`) | 400 — an array would silently change what the filter means |
| Batch over `INGEST_BATCH_LIMIT` | 413 |
| Ingest flood from one device | 429 with `Retry-After` |
| Wrong/missing ingest key (when set) | 401 |
| Invalid graph | 400 with every error, from parse and execute alike |
| Failed webhook | retried 3×, then a critical alert; a 4xx is not retried |

## 11. Configuration

All numeric settings go through `config/env.js`'s `envInt`, which falls back on a
non-numeric value and **says which variable it ignored**. That exists because `NaN`
makes every comparison false — a mistyped `INGEST_BATCH_LIMIT` used to remove the cap
rather than fail. The full table is in the README; the ones a viva usually asks about:
`MONGODB_URI`, `PORT`, `CLIENT_ORIGIN`, `INGEST_API_KEY`, `INGEST_RATE_LIMIT`,
`TELEMETRY_RETENTION_DAYS`, `ALERT_RETENTION_DAYS`, `ALERT_COOLDOWN_MS`,
`INGEST_BATCH_LIMIT`, `SMS_PROVIDER`.

## 12. Tests and CI — what proves what

| Where | What it proves |
| --- | --- |
| `server/tests/*.js` (16 scripts) | validator, compiler, regressions, HTTP surface, serializer, live pipeline, alerts, socket, edge activity, SMS, webhook, env parsing, paging, env file, alert retention, rate limit — **no database needed** |
| `client/tests/*.mjs` (24 cases) | graph warnings, device naming, comparison helpers, and the client/server contract |
| `server/scripts/smoke-test.js` | 65 checks against a **real MongoDB**: ingest, stats, history, device-status, export, registry, quality, anomalies, gaps, uptime, compare, analytics, trends, pipeline CRUD, pause/resume, compiler |
| CI (`.github/workflows/ci.yml`) | three jobs — `server` tests, `client` lint + tests + **real Vite build**, `e2e` with a `mongo:7` service that starts the API and runs the smoke test |

The split is deliberate: the unit scripts run anywhere, and everything that needs a
database is in the smoke test, which CI runs against a real Mongo.

## 13. Questions you should be able to answer

**"Why a time-series collection?"** One document per reading, bucketed by
`metadata.deviceId`. It compresses better, and range queries over `timestamp` use the
bucket index instead of scanning.

**"What happens if MongoDB dies mid-flight?"** Every controller maps the driver's
connection error to a 503 through `utils/dbError`. The process does not crash, and
`/api/health` flips to `degraded`.

**"How do two rules on the same device both get data?"** One `Subject`; each compiled
rule holds its own subscription with its own filter. Fifty rules are fifty
subscriptions to one in-process stream, not fifty database reads.

**"What stops a rule from firing ten thousand alerts?"** `ALERT_COOLDOWN_MS`, one alert
per rule per window; the suppressed count is reported rather than hidden.

**"How is a webhook failure handled?"** Three attempts with backoff on network/5xx/429;
a 4xx is not retried because repeating a malformed request cannot help. The final
failure becomes a critical alert naming the attempt count.

**"How do you know the client and server agree?"** `apiContract.test.mjs` compares the
paths the client calls with the routes the server declares, and CI runs it.

**"Why does ingest need both an API key and a rate limit?"** The key stops callers who
should not write at all; the rate limit stops a caller who should be writing from
writing too much.

**"What is the difference between the Execute button and a saved rule?"** Execute runs
the graph against the readings in the request with `live: false` — no side effects. A
saved rule is compiled into the registry and subscribes to the live bus with
`live: true`.
