const express = require("express");
const router = express.Router();

const {
  receiveTelemetry,
  getLatestTelemetry,
  getTelemetryStats,
  bulkReceiveTelemetry,
  getTelemetryHistory,
  getDeviceStatus,
  getTelemetryAlerts,
  getDeviceAnalytics,
  getDeviceComparison,
  getDeviceTrends,
  getTelemetryDataQuality,
  getTelemetryAnomalies,
  exportTelemetryCSV
} = require("../controllers/telemetryController");

router.post("/ingest", receiveTelemetry);
router.post("/bulk", bulkReceiveTelemetry);
router.get("/latest", getLatestTelemetry);
router.get("/stats", getTelemetryStats);
router.get("/history", getTelemetryHistory);

router.get("/device-status", getDeviceStatus);
router.get("/compare", getDeviceComparison);
router.get("/alerts", getTelemetryAlerts);
router.get("/device/:deviceId/analytics", getDeviceAnalytics);
router.get("/device/:deviceId/trends", getDeviceTrends);
router.get("/data-quality", getTelemetryDataQuality);
router.get("/anomalies", getTelemetryAnomalies);
router.get("/export", exportTelemetryCSV);
module.exports = router;
