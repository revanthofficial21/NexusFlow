
const express = require("express");
const fs = require("node:fs");
const path = require("node:path");
const cors = require("cors");
const mongoose = require("mongoose");
const { databaseDiagnostics } = require("./config/db");

const compilerRoutes = require("./routes/compilerRoutes");
const pipelineRoutes = require("./routes/pipelineRoutes");
const telemetryRoutes = require("./routes/telemetryRoutes");
const alertRoutes = require("./routes/alertRoutes");
const deviceRoutes = require("./routes/deviceRoutes");

// Applies to every model, including when the app is mounted without a database
// (tests). Set here rather than only on connect(), because a model created before
// the connection exists would otherwise fall back to the 10s buffer timeout.
mongoose.set("bufferCommands", false);

const app = express();

// Middleware
// Vite prints both loopback spellings; the browser sends whichever one is in the
// address bar, so both have to be allowed.
const allowedOrigins = (
  process.env.CLIENT_ORIGIN ||
  "http://localhost:5173,http://127.0.0.1:5173"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));

// Behind a load balancer every request appears to come from the proxy, which would put
// all anonymous traffic in one rate-limit bucket. Trusting the forwarded header fixes
// that - but only when there really is a proxy, because otherwise a client can spoof
// X-Forwarded-For and dodge the limit. So it is opt-in, not a default.
const trustProxy = process.env.TRUST_PROXY;

if (trustProxy) {
  app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
}

// Batch telemetry bodies exceed the 100kb default.
app.use(express.json({ limit: "5mb" }));

// Telemetry ingestion
app.use("/api/telemetry", telemetryRoutes);

// Compiler API
app.use("/api/compiler", compilerRoutes);

// Pipeline Management API
app.use("/api/pipelines", pipelineRoutes);

// Alert history
app.use("/api/alerts", alertRoutes);

// Device registry
app.use("/api/devices", deviceRoutes);

// A plain answer for anyone who opens the API on its own. "/" belongs to the built
// client when there is one, so the banner lives on /api.
const apiBanner = (req, res) => {
  res.status(200).json({
    success: true,
    message: "NexusFlow Backend is running",
    project: "NexusFlow",
    version: "1.0.0",
  });
};

app.get("/api", apiBanner);

// API health route. Reports degraded (503) when Mongo is not connected, so a
// monitor can actually use it.
const CONNECTION_STATES = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

app.get("/api/health", (req, res) => {
  const state = mongoose.connection.readyState;
  const healthy = state === 1;

  res.status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? "healthy" : "degraded",
    service: "NexusFlow API",
    database: CONNECTION_STATES[state] || "unknown",
    // Only when something is wrong: the target and the driver's reason, without
    // credentials. A healthy response stays exactly as it was, so monitoring that
    // keys on the old shape keeps working.
    ...(healthy
      ? {}
      : {
          databaseDetail: databaseDiagnostics(),
        }),
  });
});

// Unknown route handler
/**
 * The built client, when it exists.
 *
 * In development Vite serves the UI on its own port. In the container there is no second
 * process, so the API serves `client/dist` and falls back to index.html for client-side
 * routes - otherwise a refresh on a deep link answers with the JSON 404 below.
 *
 * Mounted before the 404 handler and after every router, so /api keeps answering JSON.
 */
const clientDist = process.env.CLIENT_DIST || path.join(__dirname, "../../client/dist");

if (fs.existsSync(path.join(clientDist, "index.html"))) {
  app.use(express.static(clientDist));

  app.get(/^\/(?!api\/).*/, (req, res) => {
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

// Without a build there is no client, so the root still answers with the banner.
if (!fs.existsSync(path.join(clientDist, "index.html"))) {
  app.get("/", apiBanner);
}

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

/**
 * JSON error handler. Must be registered last and take four arguments.
 *
 * Without this, a malformed request body was answered by Express's default
 * handler with an HTML page containing a stack trace - unparseable for the client
 * and a leak of internal paths.
 */
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
    return res.status(400).json({
      success: false,
      message: "Malformed JSON body",
    });
  }

  if (err.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "Request body too large",
    });
  }

  console.error("Unhandled error:", err.message);

  const status = err.status || err.statusCode || 500;

  return res.status(status).json({
    success: false,
    message: status >= 500 ? "Internal server error" : err.message,
  });
});

module.exports = app;
