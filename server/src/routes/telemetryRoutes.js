const express = require("express");
const { requireIngestKey } = require("../middleware/requireIngestKey");
const { ingestRateLimit } = require("../middleware/rateLimit");

const {
  receiveTelemetry,
  receiveTelemetryBatch,
  getLatestTelemetry,
  getTelemetryStats,
  getTelemetryHistory,
  getDeviceStatus,
  getTelemetryAlerts,
  getDeviceAnalytics,
  getDeviceComparison,
  getDeviceUptime,
  getTelemetryGaps,
  getDeviceTrends,
  exportTelemetryCSV,
  getTelemetryAnomalies,
  getTelemetryQuality,
} = require("../controllers/telemetryController");

const router = express.Router();

// Reads stay open; the two write routes are behind the key.
router.post("/ingest", requireIngestKey, ingestRateLimit, receiveTelemetry);
router.post("/batch", requireIngestKey, ingestRateLimit, receiveTelemetryBatch);
router.get("/latest", getLatestTelemetry);
router.get("/stats", getTelemetryStats);

// History and export are read-only views over the same collection.
router.get("/history", getTelemetryHistory);
router.get("/device-status", getDeviceStatus);
router.get("/compare", getDeviceComparison);
router.get("/uptime", getDeviceUptime);
router.get("/gaps", getTelemetryGaps);
router.get("/alerts", getTelemetryAlerts);
router.get("/device/:deviceId/analytics", getDeviceAnalytics);
router.get("/device/:deviceId/trends", getDeviceTrends);
router.get("/export", exportTelemetryCSV);

// Analysis over what is already stored.
router.get("/anomalies", getTelemetryAnomalies);
router.get("/quality", getTelemetryQuality);

module.exports = router;

