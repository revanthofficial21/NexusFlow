# NexusFlow — Visual IoT Telemetry & RxJS Rule Engine

NexusFlow is a full-stack, real-time IoT telemetry and no-code visual rule-engine platform covering the complete **Week 1 – Week 4** architecture. Users can design multi-node sensor processing pipelines visually, compile graphs into live RxJS execution streams, ingest telemetry via REST or Socket.IO, evaluate moving/batch averages and thresholds, trigger simulated or webhook-backed alerts, manage devices, inspect execution logs, and run load/throughput benchmarks.

## Technology Stack

- **Frontend**: React 19, Vite, `@xyflow/react` (React Flow), Axios, Recharts, Lucide React, Socket.IO Client, Tailwind CSS v4, HTML5 Canvas
- **Backend**: Node.js, Express.js, Socket.IO, RxJS
- **Database**: MongoDB + Mongoose Time-Series collections (optional `MONGODB_URI`, with automatic in-memory Local/Demo fallback when unconfigured)
- **Testing & Benchmarking**: Vitest, Supertest, Node.js test utilities, throughput benchmark runner, and 50-concurrent-user load test runner

## Folder Structure

```text
├── server.ts                       # Unified HTTP + Socket.IO + Vite dev/prod entry point (port 3000)
├── shared/
│   ├── types.ts                    # Shared TypeScript interfaces for graphs, telemetry, alerts, devices, logs
│   └── nodeRegistry.ts             # Canonical node definitions, port compatibility & default pipeline template
├── server/
│   ├── app.ts                      # Express app factory, security headers, rate limiter & route mounting
│   ├── compiler/
│   │   ├── graphValidator.ts       # Structural, cycle, port-compatibility & config validator
│   │   ├── nodeRegistry.ts         # Backend node catalog adapter
│   │   └── rxjsCompiler.ts         # Topological DAG compiler generating live RxJS observable branches
│   ├── db/
│   │   └── mongo.ts                # Optional MongoDB Time-Series connection + in-memory demo fallback
│   ├── middleware/
│   │   ├── rateLimiter.ts          # Sliding-window API rate limiter
│   │   └── validation.ts           # Telemetry validation, sanitization & SSRF-safe webhook checks
│   ├── models/
│   │   ├── PersistenceModels.ts    # Mongoose schemas for pipelines, alerts & execution logs
│   │   └── Telemetry.ts            # Mongoose Time-Series model helper
│   ├── operators/
│   │   ├── average.ts              # Batch window average RxJS operator
│   │   ├── movingAverage.ts        # Sliding window moving average RxJS operator (partial/strict warmup)
│   │   └── threshold.ts            # Threshold evaluator RxJS operator (gt, gte, lt, lte, eq)
│   ├── routes/
│   │   ├── alertRoutes.ts          # Alert list, filtering & resolution endpoints
│   │   ├── benchmarkRoutes.ts      # Throughput benchmark execution & history endpoints
│   │   ├── deviceRoutes.ts         # Device listing & registration endpoints
│   │   ├── generatorRoutes.ts      # Built-in sensor simulator controls
│   │   ├── healthRoutes.ts         # System health, storage mode & aggregate telemetry status
│   │   ├── pipelineRoutes.ts       # Multi-pipeline CRUD, validate, compile, start/stop, logs, export/import
│   │   └── telemetryRoutes.ts      # Telemetry ingestion & historical query endpoints
│   ├── services/
│   │   ├── alertService.ts         # Alert lifecycle, anomaly detection & pipeline failure alerts
│   │   ├── benchmarkService.ts     # Concurrent pipeline & API/storage benchmark runner
│   │   ├── deviceService.ts        # Device registry & heartbeat tracking
│   │   ├── pipelineManager.ts      # Concurrent multi-pipeline orchestration & execution logs
│   │   ├── sensorGeneratorService.ts # Configurable virtual sensor stream generator
│   │   ├── smsProvider.ts          # Simulated / webhook-backed SMS notification adapter
│   │   └── telemetryService.ts     # Telemetry normalization, storage dispatch & pipeline forwarding
│   └── tests/                      # Vitest + Supertest + Socket.IO + 50-user load tests
├── scripts/
│   ├── sensor-generator.ts         # Standalone CLI sensor stream generator
│   ├── benchmark.ts                # Standalone throughput & latency benchmark CLI
│   └── load-test-50-users.ts       # 50-concurrent-user load test script
└── src/
    ├── App.tsx                     # 7-page NexusFlow workspace & Socket.IO client
    ├── services/
    │   ├── api.ts                  # Typed Axios HTTP client
    │   └── graphSerializer.ts      # React Flow <-> PipelineGraph serializer & validator
    └── components/
        ├── dashboard/              # Dashboard, Devices, Telemetry & Recharts, Alerts, Logs, Settings & Benchmark
        ├── graph/                  # Visual Rule Builder (Node Library search, React Flow canvas, Inspector)
        └── nodes/                  # Custom React Flow node renderers
```

## Workspace Pages

1. **Dashboard** — Live KPIs (Total Pipelines, Active Pipelines, Connected Devices, Telemetry Readings, Active Alerts, Storage Mode), HTML5 Canvas oscilloscope, quick test injection, execution stream, active alerts feed, and recent pipeline activity logs.
2. **Rule Builder** — Multi-pipeline switcher (`New`, `Save`, `Delete`), searchable Node Library (`sensor`, `movingAverage`, `average`, `threshold`, `smsAlert`, `webhook`), React Flow drag-and-connect canvas, live node parameter inspector, backend validation diagnostics, JSON export/import, and Compile & Run / Stop controls.
3. **Devices** — Register virtual/physical sensors, search and filter by online/offline status, and monitor last reading and timestamps.
4. **Telemetry** — Interactive Recharts live time-series chart, Sensor Data Generator controls, and historical readings explorer.
5. **Alerts** — Active vs. resolved alert overview, filter by status/severity/type/search, and one-click alert resolution.
6. **Logs** — Structured pipeline execution logs filterable by pipeline, severity level (`info`, `warn`, `error`, `alert`), and text search.
7. **Settings & Status** — MongoDB Time-Series connection status (`Not Configured` in Local/Demo Mode vs. `Connected`), SMS adapter status (`simulated` vs. `webhook`), security safeguards, and integrated ingestion/pipeline performance benchmark suite.

## Environment Variables

Copy `.env.example` to `.env` if you wish to override defaults:

- `PORT` — HTTP & Socket.IO server port (default `3000`)
- `MONGODB_URI` — Optional MongoDB connection string for Time-Series persistence. When omitted, NexusFlow runs in **Local / Demo Mode** using an in-memory store and displays MongoDB as **Not Configured**.
- `MONGODB_DB_NAME` — Database name (default `nexusflow`)
- `MONGODB_TIMESERIES_COLLECTION` — Time-Series collection name (default `telemetry_readings`)
- `NEXUSFLOW_API_URL` — Base URL for standalone CLI scripts (default `http://localhost:3000`)
- `SMS_WEBHOOK_URL` — Optional HTTP endpoint for live SMS gateway dispatch. When omitted, the `smsAlert` node operates cleanly in `simulated` delivery mode.

## Commands

### Install Dependencies
```bash
npm install
```

### Start Development Server (Port 3000)
```bash
npm run dev
```

### Type Check, Build & Start Production Server
```bash
npm run lint
npm run build
npm start
```

### Run Automated Test Suite (Vitest + Supertest + Socket.IO)
```bash
npm test
```

### Run Standalone Sensor Data Generator
```bash
npm run generator -- --device sensor-temp-01 --sensor temperature --interval 1000 --count 20
```

### Run Reproducible Benchmarks & 50-User Load Test
```bash
npm run benchmark -- --mode pipeline --count 1000 --concurrency 25
npm run benchmark -- --mode api_db --count 500 --concurrency 25
npm run load-test
```
