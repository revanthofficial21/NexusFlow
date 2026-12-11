# NexusFlow – Visual IoT Telemetry & Rule Engine

**A visual, no-code platform for building IoT data pipelines and monitoring sensor telemetry.**

NexusFlow is a web-based IoT telemetry and dynamic rule-engine project designed to allow factory operators and developers to create data-processing workflows through a visual drag-and-drop interface.

Instead of hardcoding business rules, a user connects sensor sources, processing
operations, conditions and alert actions on a visual node canvas, and the server compiles
that graph into a running stream.

The project is being developed using React, React Flow, Node.js, Express, MongoDB Time-Series, and RxJS.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Problem Statement](#problem-statement)
- [Project Objectives](#project-objectives)
- [Screenshots](#screenshots)
- [Features](#features)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Installation and Setup](#installation-and-setup)
- [Running the Application](#running-the-application)
- [Visual Rule Builder](#visual-rule-builder)
- [Example IoT Pipeline](#example-iot-pipeline)
- [Team Responsibilities](#team-responsibilities)
- [Development Roadmap](#development-roadmap)
- [Verification](#verification)
- [Deployment](#deployment)
- [Future Enhancements](#future-enhancements)

## Project Overview

NexusFlow is a visual programming environment for IoT data pipelines. You wire a graph
on a canvas - a sensor, a moving average, a threshold, an alert - and the server compiles
that graph into a running RxJS stream. Change the rule in the browser and the running
logic changes with it; no redeploy.

What it does today:

- **Ingest** telemetry over HTTP, single point or batch, rate-limited per device.
- **Compile** a saved graph into one observable per node, evaluated continuously.
- **Alert** when a condition holds, over WebSocket, mock SMS and webhooks with retries.
- **Analyse** the stored data: quality, anomalies, missing readings, uptime, trends.
- **Show** it all in eight views: builder, dashboard, devices, comparison, alerts,
  insights, device health, overview.

The point is that business logic lives in data, not in code. A new rule is a row in the
`pipelines` collection, not a commit.

## Problem Statement

Traditional IoT applications often require developers to hardcode business rules.

For example:

`If temperature > 80°C, send an alert.`

Whenever a business requirement changes, developers may need to modify and redeploy application code.

Additionally, high-frequency sensor telemetry creates challenges involving data ingestion, storage efficiency, and real-time rule evaluation.

NexusFlow addresses these challenges through a visual graph builder, optimized time-series storage, and a reactive stream-processing architecture.

## Project Objectives

1. Build a visual drag-and-drop IoT workflow editor.
2. Support reusable custom processing nodes.
3. Store high-frequency telemetry in MongoDB Time-Series collections.
4. Convert visual graph configurations into executable RxJS pipelines.
5. Process incoming telemetry continuously.
6. Evaluate user-defined business rules dynamically.
7. Generate alerts when configured conditions are satisfied.
8. Provide real-time monitoring dashboards.

## Screenshots

All eight views, from the running application.

| Visual Rule Builder | Telemetry Dashboard |
| --- | --- |
| ![Rule builder](docs/screenshots/builder.png) | ![Dashboard](docs/screenshots/dashboard.png) |
| Drag nodes onto the canvas, wire them, run a dry test, save the rule | One device over time, with a 1h / 6h / 24h / week window and metric toggles |

| Devices | Device Comparison |
| --- | --- |
| ![Devices](docs/screenshots/devices.png) | ![Comparison](docs/screenshots/comparison.png) |
| What is reporting, the registry names, uptime, and per-device details | Two devices side by side: latest reading, stored range, and both on one axis |

| Alerts | Insights |
| --- | --- |
| ![Alerts](docs/screenshots/alerts.png) | ![Insights](docs/screenshots/insights.png) |
| Every rule match, filterable by state, rule and severity, acknowledgeable, paged | Data quality, anomalies, missing data and trends |

| Device Health | Workspace Overview |
| --- | --- |
| ![Device health](docs/screenshots/deviceHealth.png) | ![Overview](docs/screenshots/overview.png) |
| Connectivity, latest readings and uptime for every device, searchable | Rules, devices, readings and alerts at a glance |

## Features

### Visual rule builder

- Drag-and-drop canvas (React Flow) with six node types: **Data Source, Moving Average,
  Threshold, Alert, Webhook, SMS**.
- Live validation in the browser: a sensor with no device, a node with no input, an action
  with an output, a webhook without an `http(s)` URL, a window size out of range - each is
  flagged on the node with an amber ring and a `!` badge before you save.
- **Execute Pipeline** runs the graph against readings you type in, with no side effects.
- Save, load, update, pause/resume and delete rules; the list is searchable and paged.

### Streaming engine

- Saved graphs are compiled to **RxJS**: one observable per node, memoised, fan-in merged.
- One process-wide `Subject` carries every reading; each rule holds its own filtered
  subscription, so fifty rules cost one ingest subscription, not fifty.
- One alert per rule per cooldown window (30 s default); suppressed matches are counted.

### Telemetry and devices

- Time-series ingest, single point or batch, with per-device rate limiting.
- Device registry: give a device a human name and location; renaming never touches history.
- Live charts over WebSocket, history, statistics, CSV export, and a 30-day retention.

### Analysis

- **Data quality** - completeness per device, measured against the fields that device
  actually reports, plus duplicate timestamps.
- **Anomalies** - per-device, per-field z-score against that device's own baseline.
- **Missing data** - silences longer than an expected interval, with the readings that
  never arrived.
- **Uptime**, **trends** (hourly/daily), **comparison** and **per-device analytics**.

### Alerting

- Alerts persisted with level, channel, value and acknowledgement state, filterable and
  paged, with a 90-day retention.
- **SMS** through one provider function (log or fail, for testing).
- **Webhook** delivery with three attempts and backoff; a 4xx is never retried, and a
  final failure becomes a critical alert naming the attempt count.

## Technology Stack

| Layer | Technology | Used for |
| --- | --- | --- |
| Client | React 19, Vite | Views, dev server, production build |
| Client | @xyflow/react | The node canvas |
| Client | Recharts | Every chart |
| Client | Socket.IO client | Live telemetry, alerts, canvas activity |
| Client | lucide-react | Icons |
| Server | Node.js 20, Express | The API |
| Server | RxJS | The rule engine |
| Server | Socket.IO | Rooms and broadcasts |
| Server | Mongoose | Models and aggregation |
| Data | MongoDB 5.2+ | Time-series telemetry, rules, alerts, devices |
| Tests | node:test, assert | 16 server scripts, 24 client cases |
| CI | GitHub Actions | Server tests, client lint/build/tests, e2e with `mongo:7` |

## Architecture

```text
                      Browser (React + Vite, :5173)
                        │                    │
             REST /api/*│                    │ WebSocket
                        ▼                    ▼
              ┌─────────────────────────────────────┐
              │      Express + Socket.IO (:5000)    │
              │                                     │
              │  cors → json(5mb) → routers → 404   │
              │  → JSON error handler               │
              │                                     │
              │  ingest: key → rate limit → validate│
              │  → insert → publish                 │
              └───────┬──────────────────┬──────────┘
                      │                  │
             ┌────────▼────────┐   ┌─────▼──────────────┐
             │  telemetryBus   │   │  Socket.IO rooms   │
             │  (RxJS Subject) │   │  device:<id>       │
             └────────┬────────┘   └─────┬──────────────┘
                      │                  │ telemetry (room)
             ┌────────▼────────┐         │ alert (everyone)
             │  ruleRegistry   │         │ edge:activity
             │  compiled rules │         │
             └────────┬────────┘         │
                      │ alerts           │
             ┌────────▼────────┐         │
             │  alertService   │─────────┘
             │  persist+broadcast
             └────────┬────────┘
                      │
             ┌────────▼────────────────────────────┐
             │  MongoDB                            │
             │  telemetry (time-series, 30d TTL)   │
             │  pipelines · alerts (90d TTL) · devices │
             └─────────────────────────────────────┘
```

**How a rule runs.** The canvas serialises to `{nodes, edges}`. `POST /api/pipelines`
validates it (`validateGraph`) and saves it; `ruleRegistry.compile` then builds one
observable per node, merges fan-in, and subscribes to `liveSourceFor(bus, deviceId)` -
which fails closed when a sensor names no device. Readings published by ingest flow
through that graph; a threshold crossing reaches an action node, which calls
`alertService.record`.

**How the two halves talk.** REST for anything that can be asked for later; WebSocket for
what only matters now. Telemetry is room-scoped to `device:<id>`; alerts are broadcast to
everyone, because a manager watching one device still needs to know a rule fired elsewhere.

**How failures are answered.**

| Situation | Response |
| --- | --- |
| MongoDB unreachable | 503 in milliseconds (`bufferCommands: false`, 5 s selection timeout) |
| Health check | `/api/health` → 503 `degraded` with the connection state |
| Malformed JSON | 400 JSON, not Express's HTML stack trace |
| Body over 5 MB | 413 |
| Invalid reading | 400 listing every validation error |
| Repeated query parameter | 400 - an array would silently change what the filter means |
| Ingest flood from one device | 429 with `Retry-After` and `X-RateLimit-*` |
| Invalid graph | 400 with every error, from parse and execute alike |

**Data model.**

| Collection | Kind | Retention |
| --- | --- | --- |
| `telemetry` | time-series (`timeField: timestamp`, `metaField: metadata`, seconds) | 30 days (`TELEMETRY_RETENTION_DAYS`) |
| `pipelines` | documents: `name`, `description`, `nodes`, `edges`, `enabled` | - |
| `alerts` | documents: `ruleId`, `ruleName`, `deviceId`, `value`, `level`, `channel`, `acknowledged`, `at` | 90 days (`ALERT_RETENTION_DAYS`) |
| `devices` | registry: `deviceId` (unique), `name`, `location`, `deviceType` | - |

Retention is enforced by MongoDB (TTL / `expireAfterSeconds`), not by a scheduled job.

## Project Structure

```text
NexusFlow/
├── client/                          React application
│   ├── src/
│   │   ├── App.jsx                  shell: navigation, live panel, builder wiring
│   │   ├── App.css                  the whole visual system
│   │   ├── components/
│   │   │   ├── graph/               FlowCanvas, nodeLibrary, custom nodes
│   │   │   ├── telemetry/           TelemetryDashboard (range + metric toggles)
│   │   │   ├── dashboard/           OverviewDashboard
│   │   │   ├── DevicesView.jsx      registry, uptime, details, filters
│   │   │   ├── DevicesPanel.jsx     device summary cards
│   │   │   ├── AlertsView.jsx       filters, severity, paging, acknowledge
│   │   │   ├── InsightsView.jsx     quality, anomalies, gaps, trends
│   │   │   ├── DeviceHealth.jsx     connectivity and health cards
│   │   │   └── DeviceComparison.jsx two devices: latest, range, overlay chart
│   │   ├── hooks/                   useTelemetry, useAlerts, useDevices, useEdgeActivity
│   │   ├── services/                API clients, graph helpers, device names
│   │   └── main.jsx
│   ├── tests/                       apiContract, graphWarnings, deviceNames, comparisonUtils
│   └── vite.config.js
├── server/                          Express API
│   ├── src/
│   │   ├── index.js                 boot: env → Mongo → collections → registry → socket → listen
│   │   ├── app.js                   middleware order, routers, health, error handler
│   │   ├── compiler/                validateGraph, describeGraph, graphCompiler (RxJS)
│   │   ├── controllers/             telemetry, pipelines, alerts, devices, compiler
│   │   ├── streams/                 telemetryBus (Subject), ruleRegistry (live rules)
│   │   ├── realtime/                socket.js - rooms and broadcasts
│   │   ├── services/                alertService, smsProvider
│   │   ├── models/                  Telemetry, Pipeline, Alert, Device
│   │   ├── middleware/              requireIngestKey, rateLimit
│   │   ├── config/                  loadEnv, env (envInt), timeseries, alertRetention, db
│   │   └── utils/                   paging, queryParam, dbError
│   ├── tests/                       16 scripts, no database needed
│   └── scripts/                     seedDemo, generateTelemetry, smoke-test, benchmarkIngestion
├── docs/
│   ├── ARCHITECTURE.md              components and where the seams are
│   ├── GRAPH_FORMAT.md              the canvas/server node contract
│   ├── DEMO.md                      a runbook for showing the project
│   └── screenshots/                 the eight views
├── .github/workflows/ci.yml         server, client, and database-backed jobs
└── README.md
```

## Installation and Setup

### Prerequisites

- Node.js 20 or newer
- npm
- Git
- **MongoDB** — a local server, or a free Atlas cluster. Version 5.2 or newer is
  required: the device-status rollup uses `$top`.
- Visual Studio Code (optional)

### 1. Clone the repository

```bash
git clone https://github.com/revanthofficial21/NexusFlow.git
cd NexusFlow
```

### 2. Install both halves

```bash
cd server && npm install
cd ../client && npm install
```

### 3. Configure the server

```bash
cd server
cp .env.example .env
```

Open `server/.env` and set one line:

```
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/nexusflow
```

Everything else has a working default. The server reads `server/.env` (falling back to
a repo-root `.env`), and on boot it prints which file it used:

```
env: C:\...\NexusFlow\server\.env
MongoDB connected successfully!
```

If `MONGODB_URI` is missing or the database is unreachable, the server says so and exits
within five seconds instead of hanging.

### 4. Configure the client

```bash
cd client
cp .env.example .env
```

`VITE_API_URL=http://localhost:5000` is the default, so this step only matters if your
API runs elsewhere.

### 5. Start both processes

```bash
# terminal 1
cd server && npm run dev      # API on http://localhost:5000

# terminal 2
cd client && npm run dev      # UI on http://localhost:5173
```

### 6. Check it is alive

```bash
curl http://localhost:5000/api/health
```

```json
{"success":true,"status":"healthy","service":"NexusFlow API","database":"connected"}
```

A 503 with `"status":"degraded"` and `"database":"disconnected"` means the API is up but
MongoDB is not — check `MONGODB_URI` before anything else.

### 7. Put data in it

The UI is empty until something reports. Two scripts stand in for hardware:

```bash
cd server
npm run seed     # creates and starts a sample rule
npm run gen      # posts readings ~5/sec, with occasional spikes
```

Then open `http://localhost:5173` — the dashboard shows live readings, the rule fires
when temperature crosses the threshold, and alerts appear in the sidebar.

### 8. Prove the installation (optional)

```bash
cd server && npm test              # 16 scripts, no database needed
cd client && npm test              # 24 cases
node server/scripts/smoke-test.js  # 70 checks against the running API
```

The smoke test needs the server running and a reachable database; everything else runs
anywhere.

## Running the Application

Two processes: the Vite dev server on port 5173 and the Express API on port 5000.

```bash
# terminal 1
cd server && npm run dev

# terminal 2
cd client && npm run dev
```

### API surface

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness plus MongoDB connection state |
| POST | `/api/telemetry/ingest` | Ingest a single reading |
| POST | `/api/telemetry/batch` | Ingest up to 2000 readings |
| GET | `/api/telemetry/latest` | Latest readings; filters: `deviceId`, `startDate`, `endDate`, `limit` |
| GET | `/api/telemetry/history` | Paginated readings: `page`, `limit`, `deviceId` |
| GET | `/api/telemetry/device-status` | Online/offline per device, its latest readings, and the total reading count: `minutes` window |
| GET | `/api/telemetry/export` | CSV download: `deviceId`, `startDate`, `endDate` |
| GET | `/api/telemetry/stats` | Per-device rollup: readings, avg/max temperature and humidity, last seen |
| POST | `/api/compiler/parse` | Validate a graph and report the execution plan, without running it |

Graphs are DAGs, not chains: one sensor can feed several branches (an average into
a threshold and a raw alert, say), and a node with several inputs merges them. The
parse endpoint reports `branches` - every node with more than one outgoing edge.
| POST | `/api/compiler/execute` | Compile and run a graph against sample readings |
| GET/POST/PUT/DELETE | `/api/pipelines` | Saved pipeline CRUD, each with a `running` flag. The list is paged and searchable: `page`, `limit` (max 200), `q` on the name |
| GET | `/api/telemetry/gaps` | Missing readings between consecutive points: `expectedIntervalMinutes`, `deviceId`, `from`, `to` |
| GET | `/api/telemetry/anomalies` | Readings far from their own device baseline (z-score): `deviceId`, `startDate`, `endDate`, `threshold`, `limit` |
| GET | `/api/telemetry/quality` | Missing fields and duplicate timestamps per device, with a completeness percentage |
| GET | `/api/telemetry/compare` | Two devices side by side |
| GET | `/api/telemetry/device/:id/analytics` | Per-device analytics |
| GET | `/api/telemetry/device/:id/trends` | Per-device trend series |
| GET | `/api/devices` | The registry: names and locations for device ids |
| GET | `/api/devices/:deviceId` | One registry entry |
| PUT | `/api/devices/:deviceId` | Create or rename (upsert) |
| DELETE | `/api/devices/:deviceId` | Remove the entry, leaving telemetry alone |
| GET | `/api/alerts` | Alert history, newest first; filters: `limit`, `page`, `ruleId`, `acknowledged`; returns `total` and `page` |
| PATCH | `/api/alerts/:id/ack` | Acknowledge an alert |

`GET /api/health` returns `503` when MongoDB is disconnected, so it is safe to use
as a real health check.

### Tests

```bash
npm test              # from the repository root, or: cd server && npm test
```

Covers graph validation (including cycles), the RxJS operators, and telemetry
validation. CI runs the same suite plus a client build on every pull request.

### Ingestion benchmark

```bash
cd server && npm run bench        # 5,000 writes/sec for 10s
RATE=10000 DURATION=20 npm run bench
```

Reports achieved writes/sec and p50/p95 batch latency, and exits non-zero if the
target is missed. Read the storage footprint separately with `db.telemetry.stats()`
in mongosh.

### Live pipelines

Saving a pipeline compiles it immediately: ingestion publishes each stored point
onto one shared RxJS subject, and every saved rule subscribes to the readings for
its sensor node's `deviceId`. Rules are recompiled at boot from MongoDB, so they
survive a restart. `GET /api/pipelines` reports `running` per pipeline and
`suppressedAlerts` for each.

Pausing: `PUT /api/pipelines/:id` with `{"enabled": false}` stops a rule without
deleting it - it keeps its graph and its alert history but holds no subscription, so
it evaluates nothing until resumed. `GET /api/pipelines` reports `running`,
`enabled` and `suppressedAlerts` per rule, and the dashboard's Pause / Resume button
drives the same endpoint.

Alert throttling: a rule records at most one alert per `ALERT_COOLDOWN_MS`
(default 30s). Matches inside the window are counted, not silently dropped - the
count shows up as `suppressedAlerts` in the pipeline status. Without it, a stream
above the threshold would write an alert per point.

The dashboard shows a live chart for one device: the server broadcasts each stored
point into a `device:<id>` room and the client's `useTelemetry` hook joins it.

Edge activity: as a value crosses a node, the compiler reports the wire it left, so
the canvas can light that connection up. Events are capped at one per wire per
`EDGE_ACTIVITY_INTERVAL_MS` (default 100ms) - without the cap a 5,000 writes/sec
stream would emit 5,000 socket messages per second per wire.

### CI

Three jobs: server tests, client build, and an e2e job that starts a `mongo:7`
service container, boots the API against it, runs `scripts/smoke-test.js` and
records an ingestion benchmark at a reduced rate.

### Socket.IO

The API and the socket server share port 5000.

| Direction | Event | Payload |
| --- | --- | --- |
| client to server | `subscribe:device` | `{ deviceId }` |
| client to server | `unsubscribe:device` | `{ deviceId }` |
| server to client | `telemetry` | `{ deviceId, metric, value, timestamp }` for that device only |
| server to client | `alert` | the recorded alert document, broadcast to everyone |
| server to client | `edge:activity` | `{ ruleId, edgeId, nodeId }`, rate-limited per wire |

### Alerts

When a rule's alert node matches, the registry hands the alert to
`services/alertService`, which stores it in the `alerts` collection and broadcasts
it. `POST /api/compiler/execute` passes no alert handler, so a dry run never
writes an alert.

### Views

Three views share the same header: **Rule builder** (canvas, saved pipelines, live
chart, devices, alerts), **Dashboard** (a single device's live readings) and
**Overview** (rules, devices, readings and alerts at a glance, refreshed every 15s).

### Dashboard

The client shows three live views, all fed by what the API already exposes: a
telemetry chart for the selected device (Socket.IO `telemetry`), a device rollup
from `/api/telemetry/stats` where clicking a card switches the chart, and the alert
feed with an All / Unacknowledged filter and per-alert acknowledge.

### Ingest payload

```json
{
  "deviceId": "turbine-01",
  "deviceType": "temperature",
  "location": "Plant A",
  "temperature": 92.4,
  "humidity": 48,
  "pressure": 101.3,
  "timestamp": "2026-11-28T09:15:00Z"
}
```

`deviceId` and `deviceType` are required; at least one reading is required; every
reading must be a finite number. `timestamp` is optional — a device should send its
own, since the server clock is only a fallback, and a reading dated in the future is
rejected. Without it, every point in one batch shares the ingest millisecond, which
makes "the latest reading" ambiguous.

### Protecting the write path

`POST /api/telemetry/ingest` and `/batch` accept data from hardware, so they can be
locked with a shared key:

```bash
# server/.env
INGEST_API_KEY=some-long-random-string
```

Every write then needs `x-api-key: some-long-random-string`, compared in constant
time. Reads (`latest`, `history`, `stats`, `export`) stay open, so a dashboard can
poll without the secret. `npm run gen` sends the header automatically when
`INGEST_API_KEY` is in its environment. Left empty, writes are open and the server
prints a warning at boot.

### Setup

```bash
cd server
cp .env.example .env      # Windows: copy .env.example .env
# then edit .env and set MONGODB_URI
npm install
npm run dev
```

The server reads `server/.env`. If it cannot find one it says so at boot and names the
exact path it looked at, so a missing file is obvious instead of showing up later as a
connection error.

### Environment variables

Numeric settings are parsed defensively: a typo falls back to the default and logs
which variable was ignored, rather than becoming `NaN`. That matters more than it
sounds - `NaN` makes every comparison false, so a mistyped `INGEST_BATCH_LIMIT` used
to remove the batch cap entirely instead of failing loudly.

| Variable | Default | Effect |
| --- | --- | --- |
| `PORT` | 5000 | HTTP + Socket.IO port |
| `MONGODB_URI` | - | required |
| `CLIENT_ORIGIN` | both loopback spellings | CORS allowlist, comma separated |
| `INGEST_API_KEY` | empty | when set, writes need `x-api-key` |
| `INGEST_BATCH_LIMIT` | 2000 | max points per `/batch` call |
| `INGEST_RATE_LIMIT` | 600 | readings per device per window before a 429; `0` disables it |
| `INGEST_RATE_WINDOW_MS` | 60000 | the window for that limit |
| `EXPORT_MAX_ROWS` | 10000 | max rows in a CSV export |
| `TELEMETRY_RETENTION_DAYS` | 30 | time-series TTL, applied at creation and via `collMod` |
| `ALERT_RETENTION_DAYS` | 90 | alert-history TTL; kept longer than readings because it is the audit trail |
| `ALERT_COOLDOWN_MS` | 30000 | minimum gap between two alerts from one rule |
| `EDGE_ACTIVITY_INTERVAL_MS` | 100 | minimum gap between edge-activity events per wire |
| `SMS_PROVIDER` | `log` | `log` records, `fail` simulates an outage |

### Requirements

Node 20+ and MongoDB **5.2+** (the device-status rollup uses `$top`, added in 5.2).
The time-series collections themselves need 5.0+.

### Views

Seven views share the header: **Rule builder** (canvas, pipelines, live chart,
devices, alerts), **Dashboard** (one device's live readings), **Devices** (registry
names, online state, last seen), **Alerts** (history with filters and acknowledge),
**Insights** (data quality, anomalies, trends), **Device health** (connectivity and
latest readings, searchable) and **Overview** (the workspace at a glance).

The sidebar, the header pills and the page heading are generated from one table in
`App.jsx`, so a view cannot exist in one place and not the others.

Insights reads the analysis endpoints rather than recomputing anything: completeness
per device, readings beyond 2σ of their own baseline, and hourly or daily buckets for
one device.

### Checking the two halves agree

`client/tests/apiContract.test.mjs` reads every `/api/...` path the client calls and
every route the server declares, and fails when a call has no route. It exists because
a view shipped that fetched `/api/telemetry/summary` - an endpoint that has never
existed - and every server test passed, since the bug was entirely on the client.

Run it with the rest of the client tests: `npm test --prefix client`. It is part of
the client job in CI.

### Canvas warnings

The canvas flags a node that would fail validation while you build, instead of
letting you find out from a 400 on save: a node with no input, a source with nothing
downstream, an action node with an output, a webhook URL that is not http(s), a phone
number that is too short, a window size out of range. The toolbar shows how many need
attention, and the reason is the badge's tooltip.

The rules live in `client/src/services/graphWarnings.js` and mirror the server's
validator; `npm test` in `client/` covers them.

### Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) - the two flows, module by module,
  and why the compiler builds a DAG
- [`docs/GRAPH_FORMAT.md`](docs/GRAPH_FORMAT.md) - the canvas/server contract: node
  types, their parameters, and the rules both sides enforce
- [`docs/DEMO.md`](docs/DEMO.md) - a runbook for showing the project: what to start,
  what each screen proves, and the limits worth stating plainly
- [`DEPLOY.md`](DEPLOY.md) - shipping it: the image, the three variables that matter, and
  what to know before exposing the API

### See it running

With MongoDB configured and the server started:

```bash
cd server
npm run seed     # creates the Turbine Temperature Monitoring rule
npm run gen      # posts readings at 5/sec, with an occasional spike
```

The generator is a mock sensor: a slow sine wave around 72°C with noise and a 2%
chance of a spike, so a threshold rule fires every so often instead of never. Knobs:
`RATE`, `DEVICE`, `DURATION` (0 = until Ctrl+C), `SPIKE`, `LOCATION`, `BASE_URL`.

Readings carry temperature, humidity and pressure; all three are charted, rolled up
per device by `/api/telemetry/stats` and included in the CSV export.

### End-to-end check

With MongoDB configured and the server running in another terminal:

```bash
cd server && node scripts/smoke-test.js
```

Exercises ingestion, batch ingest, latest readings and the full pipeline CRUD
cycle against the real database - the paths the unit tests deliberately avoid
because they never touch MongoDB. Exits non-zero on any failure.

## Visual Rule Builder

The initial pipeline demonstrates how different processing nodes can be connected.

### Available node types

**Data Source**

Represents an IoT device or sensor that provides telemetry.

Example: Turbine temperature sensor.

**Moving Average**

Represents a rolling-average operation over a configurable sample window.

**Threshold**

Represents a condition that compares an incoming value against a configured threshold.

**SMS Alert**

A notification action: when the condition it receives holds, an alert is recorded, pushed
to the browser and delivered on its channel.

**Webhook**

POSTs (or PUTs/PATCHes) the matched value as JSON to a URL you configure. Delivery
never blocks the pipeline and has a 3 second timeout per attempt.

Transient failures are retried: network errors, 5xx and 429 get three attempts with
a 200ms then 500ms backoff. A 4xx is not retried - repeating a malformed request
just repeats the rejection. A successful delivery is silent; a failure after the
final attempt is recorded as a critical alert on the `webhook` channel, with the
status and attempt count, so a dead endpoint shows up in the alert history instead
of only in the server log.

**SMS**

Texts a phone number through `services/smsProvider.js`. The default provider logs
the message and reports success, so no account or credit is needed for the demo;
set `SMS_PROVIDER=fail` to exercise the failure path. Templates support
`{{deviceId}}`, `{{metric}}`, `{{value}}` and `{{time}}`. The delivery outcome is
recorded on the alert, so the history shows whether the text actually went out.

Outbound actions - webhook and SMS - only fire for a **live** pipeline. A dry run
through `/api/compiler/execute` reports the results without posting or texting
anybody.

## Example IoT Pipeline

A sample turbine temperature monitoring workflow:

```text
Turbine Sensor
      |
      v
Moving Average
      |
      v
Threshold Check
      |
      v
SMS Alert
```

Example configuration:

| Parameter | Value |
|---|---|
| Device | Turbine Sensor |
| Measurement | Temperature |
| Moving Average Window | 5 samples |
| Threshold | 80°C |
| Comparison | Greater than |
| Action | SMS Alert |

The intended behavior is to trigger an alert when the moving-average temperature exceeds the configured threshold.

## Team Responsibilities

| Team Member | Role | Responsibilities |
|---|---|---|
| Revanth | Project Lead & Backend Stream Compiler Developer | Architecture, RxJS compiler, dynamic rule execution, backend integration |
| Naseema | Database & IoT Backend Developer | MongoDB Time-Series, schemas, telemetry ingestion |
| Vivek | Frontend Developer & Visual Graph Builder | React, React Flow, canvas, graph serialization |
| Janakirani Venkatesan | Node Library & Dashboard Developer | Custom nodes, charts, alerts visualization |

## Development Roadmap

All four weeks are complete. The state below is the state of `main`.

### Week 1 - Foundation

- [x] Repository, branch workflow and folder layout.
- [x] React + Vite client, dark themed shell.
- [x] React Flow canvas with six custom node types and a node library panel.
- [x] Express API skeleton with CORS, JSON body handling and a JSON error handler.
- [x] MongoDB time-series collection created on boot, with 30-day retention.
- [x] Ingest API (single point and batch) with validation.
- [x] Sensor data generator and demo seed script.
- [x] Graph serialisation between canvas and server.

### Week 2 - Logic Compiler

- [x] Graph validator: one sensor, no cycles, every node connected, device required.
- [x] RxJS compiler: one observable per node, memoised, fan-in merged.
- [x] Dry-run endpoint that executes a graph without side effects.
- [x] Pipeline persistence: save, load, update, delete, list with paging and search.
- [x] Ingestion performance benchmark (`npm run bench`).

### Week 3 - Live Rule Execution

- [x] Telemetry bus (one `Subject`) wired to the compiled rule registry.
- [x] Continuous evaluation of every saved rule, with pause/resume.
- [x] WebSocket telemetry in device rooms, plus alerts and canvas activity.
- [x] Live charts, history, statistics and CSV export.
- [x] Pipeline execution status, suppressed-alert counts and execution results.

### Week 4 - Alerting and Final Integration

- [x] Webhook action with three attempts and backoff; 4xx never retried.
- [x] Mock SMS provider (`log` / `fail`) behind one function.
- [x] Visual feedback: node warnings, connection state, alert panel, ack flow.
- [x] Device registry with human names, plus uptime, health and comparison views.
- [x] Insights: data quality, anomalies, missing data, trends.
- [x] Ingest rate limiting, alert retention, health endpoint.
- [x] Sixteen server test scripts, 24 client tests, contract test, 70-check smoke test.
- [x] CI: server tests, client lint + build + tests, and a database-backed job.
- [x] Documentation: architecture, graph format, demo runbook.

## Verification

| Command | What it proves | Needs a database |
| --- | --- | --- |
| `cd server && npm test` | 16 scripts: validator, compiler, regressions, HTTP surface, socket, alerts, SMS, webhook, env, paging, retention, rate limit | No |
| `cd client && npm test` | 24 cases: graph warnings, device naming, comparison helpers, client/server endpoint contract | No |
| `cd client && npx eslint .` | no unused code, no hooks-rule violations | No |
| `cd client && npm run build` | the production bundle builds | No |
| `node server/scripts/smoke-test.js` | 70 checks end to end: ingest, stats, history, device-status, export, registry, quality, anomalies, gaps, uptime, compare, analytics, trends, pipeline CRUD, pause/resume, compiler | **Yes** |
| `cd server && npm run bench` | ingestion throughput | **Yes** |

CI runs the first four and the smoke test (against a `mongo:7` service) on every push to
`main` and `revanth`.

## Deployment

The project ships as a single image: the client is built and then served by the API, so a
deployment is one URL with no CORS to arrange between two hosts.

```bash
docker compose up --build     # MongoDB + the app on http://localhost:5000
```

Three variables matter on a real host: `MONGODB_URI`, `CLIENT_ORIGIN` (your public URL)
and `INGEST_API_KEY` (empty means anyone can post telemetry). `TRUST_PROXY=1` when the API
sits behind a load balancer, so the rate limit sees client addresses rather than the
proxy's.

The image runs unprivileged, is stateless, creates its collections and indexes on boot,
and exposes `/api/health` for a platform health check - it answers 503 until MongoDB is
reachable, so traffic is not routed to an instance that cannot serve it.

Full instructions, including hosting the two halves separately: [`DEPLOY.md`](DEPLOY.md).

## Future Enhancements

Real candidates, in rough order of value - none of them is started.

- **Authentication and roles.** Reads are open by design so a dashboard can poll without
  a secret; writes are keyed. A real deployment wants users, roles and audit trails.
- **Shared rate-limit store.** The ingest limit is per process; several instances would
  need Redis or similar.
- **Multi-tenancy.** One database, one team. Tenants would need a scope on every model.
- **Conditional branching in the canvas.** The compiler already handles fan-out; an
  `if` node would make it a decision engine rather than a filter chain.
- **Rule execution history.** Alerts are recorded; the values that led to them are only
  in telemetry.
- **Deployment.** No Dockerfile or compose file yet - the fastest path is a compose file
  with MongoDB, the API and a built client.

---

## Project Information

**Project Name:** NexusFlow

**Category:** Full-Stack Development / IoT / Real-Time Data Processing

**Project Type:** Team-Based Development Project

**Repository:** https://github.com/revanthofficial21/NexusFlow

**Development Status:** Complete - v1.0.0

**Primary Objective:** Building a visual IoT telemetry platform with a dynamic, user-defined rule engine.
