const Telemetry = require("../models/Telemetry");
const { publishTelemetry } = require("../streams/telemetryBus");
const {
  isDatabaseUnavailable,
  respondDatabaseUnavailable,
} = require("../utils/dbError");

const { envInt } = require("../config/env");
const { readSingle } = require("../utils/queryParam");

const MAX_BATCH = envInt("INGEST_BATCH_LIMIT", 2000, { min: 1, max: 50000 });

/**
 * Readings used to be accepted as anything and stored as-is, so a string
 * temperature broke every later aggregation. Validation happens here, before the
 * write, and reports which field is wrong.
 */
function validatePoint(input) {
  const errors = [];

  if (!input || typeof input !== "object") {
    return { errors: ["point must be an object"], point: null };
  }

  const {
    deviceId,
    deviceType,
    location,
    temperature,
    humidity,
    pressure,
    timestamp,
  } = input;

  if (!deviceId || typeof deviceId !== "string") {
    errors.push("deviceId is required and must be a string");
  }

  if (!deviceType || typeof deviceType !== "string") {
    errors.push("deviceType is required and must be a string");
  }

  if (location !== undefined && location !== null && typeof location !== "string") {
    errors.push("location must be a string");
  }

  // A device knows when it took the reading; the server clock is only a fallback.
  // Without this, points arriving in one batch all shared the ingest millisecond and
  // "the latest reading" was whichever the database happened to return first.
  let readingTime = new Date();

  if (timestamp !== undefined && timestamp !== null && timestamp !== "") {
    const parsed = new Date(timestamp);

    if (Number.isNaN(parsed.getTime())) {
      errors.push("timestamp must be a valid date");
    } else if (parsed.getTime() > Date.now() + 60_000) {
      errors.push("timestamp cannot be in the future");
    } else {
      readingTime = parsed;
    }
  }

  const readings = {};

  for (const [field, value] of Object.entries({ temperature, humidity, pressure })) {
    if (value === undefined || value === null || value === "") continue;

    const numeric = Number(value);

    if (!Number.isFinite(numeric)) {
      errors.push(`${field} must be a finite number`);
      continue;
    }

    readings[field] = numeric;
  }

  if (errors.length === 0 && Object.keys(readings).length === 0) {
    errors.push("at least one of temperature, humidity or pressure is required");
  }

  if (errors.length > 0) {
    return { errors, point: null };
  }

  return {
    errors: [],
    point: {
      timestamp: readingTime,
      metadata: {
        deviceId,
        deviceType,
        location: location || "Unknown",
      },
      readings: {
        temperature: readings.temperature ?? null,
        humidity: readings.humidity ?? null,
        pressure: readings.pressure ?? null,
      },
    },
  };
}

async function receiveTelemetry(req, res) {
  const { errors, point } = validatePoint(req.body);

  if (errors.length > 0) {
    return res.status(400).json({ success: false, message: errors[0], errors });
  }

  try {
    const saved = await Telemetry.create(point);

    // Stored first, then published: a rule should not fire for a point that
    // never made it into the database.
    publishTelemetry(point);

    return res.status(201).json({
      success: true,
      message: "Telemetry received successfully",
      insertedId: saved._id,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Telemetry error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to save telemetry",
    });
  }
}

async function receiveTelemetryBatch(req, res) {
  const points = Array.isArray(req.body) ? req.body : req.body?.points;

  if (!Array.isArray(points) || points.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Expected a non-empty array of telemetry points",
    });
  }

  if (points.length > MAX_BATCH) {
    return res.status(413).json({
      success: false,
      message: `Batch exceeds the limit of ${MAX_BATCH} points`,
    });
  }

  const documents = [];
  const errors = [];

  points.forEach((input, index) => {
    const result = validatePoint(input);

    if (result.errors.length > 0) {
      errors.push({ index, errors: result.errors });
      return;
    }

    documents.push(result.point);
  });

  if (errors.length > 0) {
    return res.status(400).json({
      success: false,
      message: `Invalid telemetry at ${errors.length} index(es)`,
      errors: errors.slice(0, 10),
    });
  }

  try {
    // ordered:false so one bad document cannot stall the batch.
    const result = await Telemetry.collection.insertMany(documents, {
      ordered: false,
    });

    documents.forEach(publishTelemetry);

    return res.status(201).json({
      success: true,
      message: "Telemetry batch received successfully",
      insertedCount: result.insertedCount,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Telemetry batch error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to save telemetry batch",
    });
  }
}

/**
 * Parses an optional ISO date. Returns { value } or { error } so the caller can
 * answer 400 instead of letting an Invalid Date reach the query.
 */
function parseDateParam(raw, name) {
  if (raw === undefined || raw === "") return { value: null };

  const value = new Date(raw);

  if (Number.isNaN(value.getTime())) {
    return { error: `${name} is not a valid date` };
  }

  return { value };
}

async function getLatestTelemetry(req, res) {
  // A negative or fractional limit used to reach the driver, which rejected it
  // and turned a bad query into a 500.
  const requested = Number(req.query.limit);
  const limit = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 500)
    : 50;

  const { value: deviceId, error: deviceIdError } = readSingle(
    req.query.deviceId,
    "deviceId"
  );

  if (deviceIdError) {
    return res.status(400).json({ success: false, message: deviceIdError });
  }

  // Date range filtering, as the dashboard needs for "last hour" style views.
  const start = parseDateParam(req.query.startDate, "startDate");
  const end = parseDateParam(req.query.endDate, "endDate");

  if (start.error || end.error) {
    return res.status(400).json({
      success: false,
      message: start.error || end.error,
    });
  }

  if (start.value && end.value && start.value > end.value) {
    return res.status(400).json({
      success: false,
      message: "startDate must be before endDate",
    });
  }

  try {
    const query = {};

    if (deviceId) query["metadata.deviceId"] = deviceId;

    if (start.value || end.value) {
      query.timestamp = {
        ...(start.value ? { $gte: start.value } : {}),
        ...(end.value ? { $lte: end.value } : {}),
      };
    }

    const records = await Telemetry.find(query)
      .sort({ timestamp: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      count: records.length,
      filters: {
        deviceId: deviceId || null,
        startDate: start.value,
        endDate: end.value,
        limit,
      },
      records,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Telemetry read error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to read telemetry",
    });
  }
}

/**
 * Per-device rollup: reading counts, average and peak readings, last seen.
 * Backs the device cards on the dashboard.
 */
async function getTelemetryStats(req, res) {
  try {
    // No leading $sort: sorting the whole collection before grouping was a full
    // pass over every reading. $max gives the same "last seen" value for free, and
    // deviceType/location are constant per device, so $first is safe without it.
    const devices = await Telemetry.aggregate([
      {
        $group: {
          _id: "$metadata.deviceId",
          deviceType: { $first: "$metadata.deviceType" },
          location: { $first: "$metadata.location" },
          totalReadings: { $sum: 1 },
          avgTemperature: { $avg: "$readings.temperature" },
          maxTemperature: { $max: "$readings.temperature" },
          avgHumidity: { $avg: "$readings.humidity" },
          maxHumidity: { $max: "$readings.humidity" },
          avgPressure: { $avg: "$readings.pressure" },
          maxPressure: { $max: "$readings.pressure" },
          latestTimestamp: { $max: "$timestamp" },
        },
      },
      { $sort: { latestTimestamp: -1 } },
    ]);

    return res.status(200).json({
      success: true,
      deviceCount: devices.length,
      devices,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);

    console.error("Telemetry statistics error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch telemetry statistics",
    });
  }
}


/**
 * Paginated history for a data table.
 *
 * `latest` caps at 500 and has no total, which is fine for a chart but not for
 * paging through readings.
 */
async function getTelemetryHistory(req, res) {
  const page = Math.max(Math.trunc(Number(req.query.page)) || 1, 1);
  const requestedLimit = Math.trunc(Number(req.query.limit));
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(Math.max(requestedLimit, 1), 100)
    : 20;

  const { value: deviceId, error: deviceIdError } = readSingle(
    req.query.deviceId,
    "deviceId"
  );

  if (deviceIdError) {
    return res.status(400).json({ success: false, message: deviceIdError });
  }

  try {
    const query = {};

    if (deviceId) query["metadata.deviceId"] = deviceId;

    const [records, totalRecords] = await Promise.all([
      Telemetry.find(query)
        .sort({ timestamp: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Telemetry.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      pagination: {
        page,
        limit,
        totalRecords,
        totalPages: Math.max(Math.ceil(totalRecords / limit), 1),
      },
      records,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Telemetry history error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to read telemetry history",
    });
  }
}

/**
 * Which devices are reporting, judged by when they were last heard from.
 * `minutes` is how long a gap may be before a device counts as offline.
 */
async function getDeviceStatus(req, res) {
  const requested = Number(req.query.minutes);
  const minutes = Number.isFinite(requested)
    ? Math.min(Math.max(Math.trunc(requested), 1), 1440)
    : 5;

  const cutoff = new Date(Date.now() - minutes * 60 * 1000);

  try {
    // $max rather than a leading $sort: same answer, one pass instead of two.
    // $top picks the whole latest document per device, which is what the device
    // cards need to show the current reading rather than only the last timestamp.
    const [devices, totalReadings] = await Promise.all([
      Telemetry.aggregate([
        {
          $group: {
            _id: "$metadata.deviceId",
            deviceType: { $first: "$metadata.deviceType" },
            location: { $first: "$metadata.location" },
            lastSeen: { $max: "$timestamp" },
            totalReadings: { $sum: 1 },
            latestReadings: {
              // _id breaks ties: two readings can land in the same millisecond, and
              // without it "latest" is whichever the engine returns first.
              $top: { sortBy: { timestamp: -1, _id: -1 }, output: "$readings" },
            },
          },
        },
        { $sort: { lastSeen: -1 } },
      ]),
      Telemetry.countDocuments(),
    ]);

    const data = devices.map((device) => ({
      ...device,
      status: device.lastSeen >= cutoff ? "online" : "offline",
    }));

    return res.status(200).json({
      success: true,
      windowMinutes: minutes,
      totalReadings,
      onlineCount: data.filter((device) => device.status === "online").length,
      offlineCount: data.filter((device) => device.status === "offline").length,
      devices: data,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Device status error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to read device status",
    });
  }
}

/** Quotes a CSV field, doubling any quotes inside it. */
function csvCell(value) {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

/**
 * CSV download of readings, for a spreadsheet or a report.
 *
 * A spreadsheet is where this data goes next, so the export is capped rather than
 * unbounded: EXPORT_MAX_ROWS readings per request.
 */
async function exportTelemetryCSV(req, res) {
  const { value: deviceId, error: deviceIdError } = readSingle(
    req.query.deviceId,
    "deviceId"
  );

  if (deviceIdError) {
    return res.status(400).json({ success: false, message: deviceIdError });
  }
  const start = parseDateParam(req.query.startDate, "startDate");
  const end = parseDateParam(req.query.endDate, "endDate");

  if (start.error || end.error) {
    return res.status(400).json({
      success: false,
      message: start.error || end.error,
    });
  }

  if (start.value && end.value && start.value > end.value) {
    return res.status(400).json({
      success: false,
      message: "startDate must be before endDate",
    });
  }

  const maxRows = envInt("EXPORT_MAX_ROWS", 10000, { min: 1, max: 100000 });

  try {
    const query = {};

    if (deviceId) query["metadata.deviceId"] = deviceId;

    if (start.value || end.value) {
      query.timestamp = {
        ...(start.value ? { $gte: start.value } : {}),
        ...(end.value ? { $lte: end.value } : {}),
      };
    }

    const records = await Telemetry.find(query)
      .sort({ timestamp: -1 })
      .limit(maxRows)
      .lean();

    const header = [
      "timestamp",
      "deviceId",
      "deviceType",
      "location",
      "temperature",
      "humidity",
      "pressure",
    ].join(",");

    const rows = records.map((record) =>
      [
        record.timestamp?.toISOString(),
        record.metadata?.deviceId,
        record.metadata?.deviceType,
        record.metadata?.location,
        record.readings?.temperature,
        record.readings?.humidity,
        record.readings?.pressure,
      ]
        .map(csvCell)
        .join(",")
    );

    const csv = [header, ...rows].join("\r\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="telemetry-export.csv"'
    );
    res.setHeader("X-Row-Count", String(records.length));

    return res.status(200).send(csv);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return respondDatabaseUnavailable(res);
    }

    console.error("Telemetry export error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to export telemetry",
    });
  }
}


async function getTelemetryAlerts(req, res) {
  try {
    const { startDate, endDate } = req.query;

    // Read through readSingle: a repeated ?deviceId= arrives as an array, and
    // deviceId.trim() on an array threw a 500 here.
    const { value: alertDeviceId, error: alertDeviceError } = readSingle(
      req.query.deviceId,
      "deviceId"
    );

    if (alertDeviceError) {
      return res.status(400).json({ success: false, message: alertDeviceError });
    }

    const deviceId = alertDeviceId;
    const temperatureLimit = req.query.temperatureLimit === undefined ? 40 : Number(req.query.temperatureLimit);
    const humidityLimit = req.query.humidityLimit === undefined ? 80 : Number(req.query.humidityLimit);

    if (!Number.isFinite(temperatureLimit) || !Number.isFinite(humidityLimit)) {
      return res.status(400).json({ success: false, message: "Thresholds must be valid numbers" });
    }

    // A negative threshold would match every reading, which is never what was meant.
    if (temperatureLimit < -100 || temperatureLimit > 1000 || humidityLimit < 0 || humidityLimit > 100) {
      return res.status(400).json({
        success: false,
        message: "temperatureLimit must be between -100 and 1000, humidityLimit between 0 and 100",
      });
    }

    const query = {
      $or: [
        { "readings.temperature": { $gt: temperatureLimit } },
        { "readings.humidity": { $gt: humidityLimit } }
      ]
    };

    if (deviceId?.trim()) query["metadata.deviceId"] = deviceId.trim();

    if (startDate || endDate) {
      query.timestamp = {};

      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid startDate" });
        }
        query.timestamp.$gte = start;
      }

      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid endDate" });
        }
        query.timestamp.$lte = end;
      }

      if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
        return res.status(400).json({ success: false, message: "startDate must be before endDate" });
      }
    }

    const alerts = await Telemetry.find(query).sort({ timestamp: -1 }).limit(100).lean();

    return res.status(200).json({
      success: true,
      alertCount: alerts.length,
      filters: { deviceId: deviceId || null, startDate: startDate || null, endDate: endDate || null, temperatureLimit, humidityLimit },
      data: alerts
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Telemetry alerts error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch telemetry alerts" });
  }
}


async function getDeviceAnalytics(req, res) {
  try {
    const { deviceId } = req.params;
    const { from, to } = req.query;

    if (!deviceId || !deviceId.trim()) {
      return res.status(400).json({ success: false, message: "deviceId is required" });
    }

    const query = { "metadata.deviceId": deviceId.trim() };
    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;

    if ((from && Number.isNaN(start.getTime())) || (to && Number.isNaN(end.getTime()))) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }
    if (start && end && start > end) {
      return res.status(400).json({ success: false, message: "from must be before to" });
    }

    if (start || end) {
      query.timestamp = {};
      if (start) query.timestamp.$gte = start;
      if (end) query.timestamp.$lte = end;
    }

    const results = await Telemetry.aggregate([
      { $match: query },
      {
        $group: {
          _id: "$metadata.deviceId",
          deviceType: { $first: "$metadata.deviceType" },
          location: { $first: "$metadata.location" },
          totalReadings: { $sum: 1 },
          avgTemperature: { $avg: "$readings.temperature" },
          minTemperature: { $min: "$readings.temperature" },
          maxTemperature: { $max: "$readings.temperature" },
          avgHumidity: { $avg: "$readings.humidity" },
          minHumidity: { $min: "$readings.humidity" },
          maxHumidity: { $max: "$readings.humidity" },
          avgPressure: { $avg: "$readings.pressure" },
          minPressure: { $min: "$readings.pressure" },
          maxPressure: { $max: "$readings.pressure" },
          firstTimestamp: { $min: "$timestamp" },
          latestTimestamp: { $max: "$timestamp" }
        }
      }
    ]);

    if (!results.length) {
      return res.status(404).json({ success: false, message: "No telemetry readings found for this device" });
    }

    return res.status(200).json({
      success: true,
      filters: { deviceId, from: from || null, to: to || null },
      data: results[0]
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Device analytics error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch device analytics" });
  }
}

async function getDeviceTrends(req, res) {
  try {
    const { deviceId } = req.params;
    const { interval = "day", from, to } = req.query;

    if (!deviceId || !deviceId.trim()) {
      return res.status(400).json({ success: false, message: "deviceId is required" });
    }

    if (!["hour", "day"].includes(interval)) {
      return res.status(400).json({ success: false, message: "interval must be hour or day" });
    }

    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;

    if ((from && Number.isNaN(start.getTime())) || (to && Number.isNaN(end.getTime()))) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }
    if (start && end && start > end) {
      return res.status(400).json({ success: false, message: "from must be before to" });
    }

    const match = { "metadata.deviceId": deviceId };
    if (start || end) {
      match.timestamp = {};
      if (start) match.timestamp.$gte = start;
      if (end) match.timestamp.$lte = end;
    }

    const dateFormat = interval === "hour" ? "%Y-%m-%d %H:00" : "%Y-%m-%d";

    const trends = await Telemetry.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: dateFormat, date: "$timestamp", timezone: "UTC" } },
          totalReadings: { $sum: 1 },
          avgTemperature: { $avg: "$readings.temperature" },
          avgHumidity: { $avg: "$readings.humidity" },
          avgPressure: { $avg: "$readings.pressure" }
        }
      },
      { $sort: { _id: 1 } },
      // Five years of hourly buckets is 43,000 rows; a chart cannot use them.
      { $limit: 2000 },
      {
        $project: {
          _id: 0,
          period: "$_id",
          totalReadings: 1,
          avgTemperature: 1,
          avgHumidity: 1,
          avgPressure: 1
        }
      }
    ]);

    return res.status(200).json({
      success: true,
      deviceId,
      interval,
      count: trends.length,
      data: trends
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Device trends error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch device trends" });
  }
}

async function getDeviceComparison(req, res) {
  try {
    const { deviceIds, from, to } = req.query;

    // A repeated param arrives as an array, and .split would throw a 500.
    if (typeof deviceIds !== "string") {
      return res.status(400).json({
        success: false,
        message: "deviceIds must be a single comma-separated value",
      });
    }

    if (!deviceIds.trim()) return res.status(400).json({ success: false, message: "Provide at least two deviceIds separated by commas" });

    const ids = [...new Set(deviceIds.split(",").map(id => id.trim()).filter(Boolean))];
    if (ids.length < 2 || ids.length > 10) return res.status(400).json({ success: false, message: "Compare between 2 and 10 devices" });

    const start = parseDateParam(from, "from");
    const end = parseDateParam(to, "to");
    if (start.error || end.error) return res.status(400).json({ success: false, message: start.error || end.error });
    if (start.value && end.value && start.value > end.value) return res.status(400).json({ success: false, message: "from must be before to" });

    const match = { "metadata.deviceId": { $in: ids } };
    if (start.value || end.value) {
      match.timestamp = {
        ...(start.value ? { $gte: start.value } : {}),
        ...(end.value ? { $lte: end.value } : {})
      };
    }

    const data = await Telemetry.aggregate([
      { $match: match },
      {
        $group: {
          _id: "$metadata.deviceId",
          deviceType: { $first: "$metadata.deviceType" },
          location: { $first: "$metadata.location" },
          totalReadings: { $sum: 1 },
          avgTemperature: { $avg: "$readings.temperature" },
          minTemperature: { $min: "$readings.temperature" },
          maxTemperature: { $max: "$readings.temperature" },
          avgHumidity: { $avg: "$readings.humidity" },
          minHumidity: { $min: "$readings.humidity" },
          maxHumidity: { $max: "$readings.humidity" },
          avgPressure: { $avg: "$readings.pressure" },
          minPressure: { $min: "$readings.pressure" },
          maxPressure: { $max: "$readings.pressure" }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    return res.status(200).json({
      success: true,
      comparedDevices: ids.length,
      // Some ids may have no readings; say how many actually answered.
      foundDevices: data.length,
      filters: { deviceIds: ids, from: from || null, to: to || null },
      data
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Device comparison error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to compare devices" });
  }
}


/**
 * Readings that sit far from their device's own baseline.
 *
 * A z-score against the mean and standard deviation of the same device and field,
 * rather than a fixed threshold: 92C is normal for a turbine and alarming for a cold
 * store, and a rule engine already covers fixed thresholds. This is the "something
 * changed" view.
 */
async function getTelemetryAnomalies(req, res) {
  const { value: deviceId, error: deviceIdError } = readSingle(
    req.query.deviceId,
    "deviceId"
  );

  if (deviceIdError) {
    return res.status(400).json({ success: false, message: deviceIdError });
  }
  const start = parseDateParam(req.query.startDate, "startDate");
  const end = parseDateParam(req.query.endDate, "endDate");

  if (start.error || end.error) {
    return res.status(400).json({ success: false, message: start.error || end.error });
  }

  if (start.value && end.value && start.value > end.value) {
    return res.status(400).json({ success: false, message: "startDate must be before endDate" });
  }

  const requestedZ = Number(req.query.threshold);
  const threshold = Number.isFinite(requestedZ)
    ? Math.min(Math.max(requestedZ, 1), 6)
    : 2;

  const requestedWindow = Number(req.query.limit);
  const window = Number.isFinite(requestedWindow)
    ? Math.min(Math.max(Math.trunc(requestedWindow), 10), 10000)
    : 2000;

  const FIELDS = ["temperature", "humidity", "pressure"];

  try {
    const query = {};

    if (deviceId) query["metadata.deviceId"] = deviceId;

    if (start.value || end.value) {
      query.timestamp = {
        ...(start.value ? { $gte: start.value } : {}),
        ...(end.value ? { $lte: end.value } : {}),
      };
    }

    // Oldest first: the baseline is built from the same window it is applied to.
    const records = await Telemetry.find(query)
      .sort({ timestamp: 1 })
      .limit(window)
      .lean();

    // mean and standard deviation per device per field
    const samples = new Map();

    for (const record of records) {
      const id = record.metadata?.deviceId || "unknown";

      for (const field of FIELDS) {
        const value = record.readings?.[field];

        if (typeof value !== "number" || !Number.isFinite(value)) continue;

        const key = `${id}:${field}`;
        const bucket = samples.get(key) || { id, field, values: [] };

        bucket.values.push(value);
        samples.set(key, bucket);
      }
    }

    const baselines = new Map();

    for (const [key, bucket] of samples) {
      // Five points is the least that can say anything about a spread.
      if (bucket.values.length < 5) continue;

      const mean = bucket.values.reduce((total, value) => total + value, 0) / bucket.values.length;
      const variance =
        bucket.values.reduce((total, value) => total + (value - mean) ** 2, 0) /
        bucket.values.length;

      baselines.set(key, {
        deviceId: bucket.id,
        field: bucket.field,
        mean,
        standardDeviation: Math.sqrt(variance),
        sampleCount: bucket.values.length,
      });
    }

    const anomalies = [];

    for (const record of records) {
      const id = record.metadata?.deviceId || "unknown";

      for (const field of FIELDS) {
        const value = record.readings?.[field];
        const baseline = baselines.get(`${id}:${field}`);

        // A flat baseline has no spread to measure against; z is undefined, not 0.
        if (!baseline || baseline.standardDeviation === 0) continue;
        if (typeof value !== "number" || !Number.isFinite(value)) continue;

        const zScore = Math.abs(value - baseline.mean) / baseline.standardDeviation;

        if (zScore < threshold) continue;

        anomalies.push({
          deviceId: id,
          field,
          value,
          timestamp: record.timestamp,
          zScore: Number(zScore.toFixed(2)),
          baseline: {
            mean: Number(baseline.mean.toFixed(2)),
            standardDeviation: Number(baseline.standardDeviation.toFixed(2)),
          },
        });
      }
    }

    anomalies.sort((a, b) => b.zScore - a.zScore);

    return res.status(200).json({
      success: true,
      threshold,
      window,
      readingsScanned: records.length,
      baselines: [...baselines.values()].map((baseline) => ({
        ...baseline,
        mean: Number(baseline.mean.toFixed(2)),
        standardDeviation: Number(baseline.standardDeviation.toFixed(2)),
      })),
      count: anomalies.length,
      anomalies: anomalies.slice(0, 200),
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);

    console.error("Telemetry anomaly error:", error.message);

    return res.status(500).json({ success: false, message: "Failed to scan for anomalies" });
  }
}

/**
 * How complete the stored data is.
 *
 * Missing fields and repeated timestamps are the two things that quietly corrupt an
 * analysis later, so they are counted per device rather than assumed absent.
 */
async function getTelemetryQuality(req, res) {
  const { value: deviceId, error: deviceIdError } = readSingle(
    req.query.deviceId,
    "deviceId"
  );

  if (deviceIdError) {
    return res.status(400).json({ success: false, message: deviceIdError });
  }
  const start = parseDateParam(req.query.startDate, "startDate");
  const end = parseDateParam(req.query.endDate, "endDate");

  if (start.error || end.error) {
    return res.status(400).json({ success: false, message: start.error || end.error });
  }

  if (start.value && end.value && start.value > end.value) {
    return res.status(400).json({ success: false, message: "startDate must be before endDate" });
  }

  const match = {};

  if (deviceId) match["metadata.deviceId"] = deviceId;

  if (start.value || end.value) {
    match.timestamp = {
      ...(start.value ? { $gte: start.value } : {}),
      ...(end.value ? { $lte: end.value } : {}),
    };
  }

  try {
    const [perDevice, duplicates] = await Promise.all([
      Telemetry.aggregate([
        { $match: match },
        {
          $group: {
            _id: "$metadata.deviceId",
            totalReadings: { $sum: 1 },
            missingTemperature: {
              $sum: { $cond: [{ $eq: ["$readings.temperature", null] }, 1, 0] },
            },
            missingHumidity: {
              $sum: { $cond: [{ $eq: ["$readings.humidity", null] }, 1, 0] },
            },
            missingPressure: {
              $sum: { $cond: [{ $eq: ["$readings.pressure", null] }, 1, 0] },
            },
            // A device that only reports temperature is complete for what it does,
            // not 33% broken. These counts decide which fields it actually uses.
            withTemperature: {
              $sum: { $cond: [{ $ne: ["$readings.temperature", null] }, 1, 0] },
            },
            withHumidity: {
              $sum: { $cond: [{ $ne: ["$readings.humidity", null] }, 1, 0] },
            },
            withPressure: {
              $sum: { $cond: [{ $ne: ["$readings.pressure", null] }, 1, 0] },
            },
            firstReading: { $min: "$timestamp" },
            lastReading: { $max: "$timestamp" },
          },
        },
        { $sort: { totalReadings: -1 } },
      ]),
      // Same device, same millisecond: two readings claiming to be the same instant.
      Telemetry.aggregate([
        { $match: match },
        {
          $group: {
            _id: {
              deviceId: "$metadata.deviceId",
              timestamp: "$timestamp",
            },
            count: { $sum: 1 },
          },
        },
        { $match: { count: { $gt: 1 } } },
        {
          $group: {
            _id: "$_id.deviceId",
            duplicateTimestamps: { $sum: 1 },
            duplicateReadings: { $sum: { $subtract: ["$count", 1] } },
          },
        },
      ]),
    ]);

    const duplicateById = new Map(
      duplicates.map((entry) => [
        entry._id,
        {
          duplicateTimestamps: entry.duplicateTimestamps,
          duplicateReadings: entry.duplicateReadings,
        },
      ])
    );

    const devices = perDevice.map((device) => {
      const inUse = [
        device.withTemperature > 0 ? "temperature" : null,
        device.withHumidity > 0 ? "humidity" : null,
        device.withPressure > 0 ? "pressure" : null,
      ].filter(Boolean);

      const missing = {
        temperature: device.missingTemperature,
        humidity: device.missingHumidity,
        pressure: device.missingPressure,
      };

      const expected = device.totalReadings * inUse.length;
      const missingInUse = inUse.reduce((total, field) => total + missing[field], 0);

      const duplicate = duplicateById.get(device._id) || {
        duplicateTimestamps: 0,
        duplicateReadings: 0,
      };

      return {
        deviceId: device._id,
        totalReadings: device.totalReadings,
        fields: inUse,
        missing,
        ...duplicate,
        firstReading: device.firstReading,
        lastReading: device.lastReading,
        // Against the fields this device reports, so a temperature-only sensor is
        // complete rather than a third of one.
        completeness:
          expected === 0
            ? 0
            : Number((((expected - missingInUse) / expected) * 100).toFixed(1)),
      };
    });

    const totals = devices.reduce(
      (accumulator, device) => ({
        readings: accumulator.readings + device.totalReadings,
        expected: accumulator.expected + device.totalReadings * device.fields.length,
        missing:
          accumulator.missing +
          device.fields.reduce((sum, field) => sum + device.missing[field], 0),
        duplicates: accumulator.duplicates + device.duplicateReadings,
      }),
      { readings: 0, expected: 0, missing: 0, duplicates: 0 }
    );

    const expected = totals.expected;

    return res.status(200).json({
      success: true,
      summary: {
        devices: devices.length,
        readings: totals.readings,
        missingReadings: totals.missing,
        duplicateReadings: totals.duplicates,
        completeness:
          expected === 0 ? 0 : Number((((expected - totals.missing) / expected) * 100).toFixed(1)),
      },
      devices,
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);

    console.error("Telemetry quality error:", error.message);

    return res.status(500).json({ success: false, message: "Failed to calculate data quality" });
  }
}

async function getDeviceUptime(req, res) {
  try {
    const interval = Number(req.query.expectedIntervalMinutes || 1);
    if (!Number.isFinite(interval) || interval <= 0 || interval > 1440) {
      return res.status(400).json({ success: false, message: "expectedIntervalMinutes must be between 1 and 1440" });
    }

    const data = await Telemetry.aggregate([
      { $group: {
        _id: "$metadata.deviceId",
        firstSeen: { $min: "$timestamp" },
        lastSeen: { $max: "$timestamp" },
        totalReadings: { $sum: 1 }
      }},
      { $sort: { _id: 1 } }
    ]);

    const devices = data.map(device => {
      const elapsedMinutes = Math.max(0, (device.lastSeen - device.firstSeen) / 60000);
      const estimatedUptimeMinutes = Math.min(elapsedMinutes, device.totalReadings * interval);
      const downtimeMinutes = Math.max(0, elapsedMinutes - estimatedUptimeMinutes);
      return {
        deviceId: device._id,
        firstSeen: device.firstSeen,
        lastSeen: device.lastSeen,
        totalReadings: device.totalReadings,
        estimatedUptimeMinutes: Number(estimatedUptimeMinutes.toFixed(2)),
        estimatedDowntimeMinutes: Number(downtimeMinutes.toFixed(2)),
        // A single reading has no elapsed window, so there is no percentage to
        // report. Returning 100 used to make a brand-new device look perfect.
        uptimePercentage: elapsedMinutes
          ? Number((estimatedUptimeMinutes / elapsedMinutes * 100).toFixed(2))
          : null
      };
    });

    return res.status(200).json({ success: true, expectedIntervalMinutes: interval, devices });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Device uptime error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to calculate device uptime" });
  }
}


async function getTelemetryGaps(req, res) {
  try {
    const interval = Number(req.query.expectedIntervalMinutes || 1);
    if (!Number.isFinite(interval) || interval <= 0 || interval > 1440)
      return res.status(400).json({ success: false, message: "expectedIntervalMinutes must be between 1 and 1440" });

    const start = parseDateParam(req.query.from, "from");
    const end = parseDateParam(req.query.to, "to");
    if (start.error || end.error)
      return res.status(400).json({ success: false, message: start.error || end.error });
    if (start.value && end.value && start.value > end.value)
      return res.status(400).json({ success: false, message: "from must be before to" });

    const match = {};
    const { value: gapDeviceId, error: gapDeviceError } = readSingle(
      req.query.deviceId,
      "deviceId"
    );

    if (gapDeviceError) {
      return res.status(400).json({ success: false, message: gapDeviceError });
    }

    if (gapDeviceId) match["metadata.deviceId"] = gapDeviceId;
    if (start.value || end.value) {
      match.timestamp = {
        ...(start.value ? { $gte: start.value } : {}),
        ...(end.value ? { $lte: end.value } : {})
      };
    }

    const gaps = await Telemetry.aggregate([
      { $match: match },
      { $setWindowFields: {
        partitionBy: "$metadata.deviceId",
        sortBy: { timestamp: 1 },
        output: {
          previousTimestamp: { $shift: { output: "$timestamp", by: -1 } }
        }
      }},
      { $match: { previousTimestamp: { $ne: null } } },
      { $project: {
        _id: 0,
        deviceId: "$metadata.deviceId",
        previousTimestamp: 1,
        nextTimestamp: "$timestamp",
        gapMinutes: {
          $divide: [{ $subtract: ["$timestamp", "$previousTimestamp"] }, 60000]
        }
      }},
      { $match: { gapMinutes: { $gt: interval } } },
      { $addFields: {
        missingReadings: {
          $max: [0, { $subtract: [{ $ceil: { $divide: ["$gapMinutes", interval] } }, 1] }]
        }
      }},
      { $sort: { gapMinutes: -1 } },
      { $limit: 1000 }
    ]);

    return res.status(200).json({
      success: true,
      expectedIntervalMinutes: interval,
      totalGaps: gaps.length,
      // The aggregate is capped at 1000 gaps, so these totals describe what is
      // returned - truncated says so rather than letting a partial count look exact.
      truncated: gaps.length === 1000,
      totalMissingReadings: gaps.reduce((sum, gap) => sum + gap.missingReadings, 0),
      gaps
    });
  } catch (error) {
    if (isDatabaseUnavailable(error)) return respondDatabaseUnavailable(res);
    console.error("Telemetry gap detection error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to detect telemetry gaps" });
  }
}

module.exports = {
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
  validatePoint,
};

