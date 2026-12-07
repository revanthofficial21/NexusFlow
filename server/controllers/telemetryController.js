
const mongoose = require("mongoose");
const { BSON } = require("mongodb");
const { EJSON } = BSON;

function decodeHistoryCursor(cursor, deviceId) {
  if (
    typeof cursor !== "string" ||
    cursor.length > 2048 ||
    !/^[A-Za-z0-9_-]+$/.test(cursor)
  ) {
    return null;
  }

  try {
    const serialized = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    );
    const payload = EJSON.deserialize(serialized, { relaxed: false });

    if (
      !payload ||
      Number(payload.version) !== 1 ||
      !(payload.timestamp instanceof Date) ||
      Number.isNaN(payload.timestamp.getTime()) ||
      payload.id === undefined ||
      (payload.deviceId !== null && typeof payload.deviceId !== "string") ||
      payload.deviceId !== deviceId
    ) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

function encodeHistoryCursor(record, deviceId) {
  const serialized = EJSON.serialize({
    version: 1,
    timestamp: record.timestamp,
    id: record._id,
    deviceId
  }, { relaxed: false });

  return Buffer.from(JSON.stringify(serialized)).toString("base64url");
}

// 1. Receive and store sensor telemetry
async function receiveTelemetry(req, res) {
  try {
    const { deviceId, deviceType, location, temperature, humidity } = req.body;

    if (
      typeof deviceId !== "string" || !deviceId.trim() ||
      typeof deviceType !== "string" || !deviceType.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid deviceId and deviceType are required",
      });
    }

    if (
      (temperature !== undefined &&
        (typeof temperature !== "number" || !Number.isFinite(temperature))) ||
      (humidity !== undefined &&
        (typeof humidity !== "number" || !Number.isFinite(humidity)))
    ) {
      return res.status(400).json({
        success: false,
        message: "Temperature and humidity must be valid numbers",
      });
    }

    if (temperature === undefined && humidity === undefined) {
      return res.status(400).json({
        success: false,
        message: "At least one sensor reading is required",
      });
    }

    const db = mongoose.connection.db;

    const sensorData = {
      timestamp: new Date(),
      metadata: {
        deviceId: deviceId.trim(),
        deviceType: deviceType.trim(),
        location: location || "Unknown",
      },
      readings: { temperature, humidity },
    };

    const result = await db.collection("telemetry").insertOne(sensorData);

    return res.status(201).json({
      success: true,
      message: "Telemetry received successfully",
      insertedId: result.insertedId,
      data: sensorData,
    });
  } catch (error) {
    console.error("Telemetry error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to save telemetry",
    });
  }
}

// 2. Fetch latest telemetry with device and date filters
async function getLatestTelemetry(req, res) {
  try {
    const db = mongoose.connection.db;
    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 10, 1),
      100
    );

    const filter = {};
    const { deviceId, startDate, endDate } = req.query;

    if (deviceId) {
      filter["metadata.deviceId"] = deviceId;
    }

    if (startDate || endDate) {
      filter.timestamp = {};

      if (startDate) {
        const start = new Date(startDate);

        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid startDate",
          });
        }

        filter.timestamp.$gte = start;
      }

      if (endDate) {
        const end = new Date(endDate);

        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Invalid endDate",
          });
        }

        filter.timestamp.$lte = end;
      }

      if (
        startDate &&
        endDate &&
        new Date(startDate) > new Date(endDate)
      ) {
        return res.status(400).json({
          success: false,
          message: "startDate must be before endDate",
        });
      }
    }

    const records = await db.collection("telemetry")
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(limit)
      .toArray();

    return res.status(200).json({
      success: true,
      count: records.length,
      filters: {
        deviceId: deviceId || null,
        startDate: startDate || null,
        endDate: endDate || null,
      },
      data: records,
    });
  } catch (error) {
    console.error("Telemetry read error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch telemetry",
    });
  }
}

// 3. Get device-wise telemetry statistics
async function getTelemetryStats(req, res) {
  try {
    const db = mongoose.connection.db;

    const stats = await db.collection("telemetry").aggregate([
      { $sort: { timestamp: -1 } },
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
          latestTimestamp: { $first: "$timestamp" },
        },
      },
      { $sort: { latestTimestamp: -1 } },
    ]).toArray();

    return res.status(200).json({
      success: true,
      deviceCount: stats.length,
      data: stats,
    });
  } catch (error) {
    console.error("Telemetry statistics error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch telemetry statistics",
    });
  }
}

module.exports = {
  receiveTelemetry,
  getLatestTelemetry,
  getTelemetryStats,
  bulkReceiveTelemetry,
  getTelemetryHistory
};


// 4. Bulk telemetry ingestion
async function bulkReceiveTelemetry(req, res) {
  try {
    const { readings } = req.body;

    if (!Array.isArray(readings) || readings.length === 0 || readings.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Provide between 1 and 100 telemetry readings",
      });
    }

    const documents = [];

    for (const item of readings) {
      const { deviceId, deviceType, location, temperature, humidity } = item;

      if (
        typeof deviceId !== "string" || !deviceId.trim() ||
        typeof deviceType !== "string" || !deviceType.trim() ||
        (temperature === undefined && humidity === undefined) ||
        (temperature !== undefined && (typeof temperature !== "number" || !Number.isFinite(temperature))) ||
        (humidity !== undefined && (typeof humidity !== "number" || !Number.isFinite(humidity)))
      ) {
        return res.status(400).json({
          success: false,
          message: "Each reading must contain valid device details and at least one valid sensor value",
        });
      }

      documents.push({
        timestamp: new Date(),
        metadata: {
          deviceId: deviceId.trim(),
          deviceType: deviceType.trim(),
          location: location || "Unknown",
        },
        readings: { temperature, humidity },
      });
    }

    const result = await mongoose.connection.db
      .collection("telemetry")
      .insertMany(documents);

    return res.status(201).json({
      success: true,
      message: "Bulk telemetry saved successfully",
      insertedCount: result.insertedCount,
    });
  } catch (error) {
    console.error("Bulk telemetry error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to save bulk telemetry",
    });
  }
}



// 5. Paginated telemetry history
async function getTelemetryHistory(req, res) {
  try {
    const db = mongoose.connection.db;
    const pagination = req.query.pagination === undefined
      ? "offset"
      : req.query.pagination;

    if (pagination !== "offset" && pagination !== "cursor") {
      return res.status(400).json({
        success: false,
        message: "pagination must be offset or cursor"
      });
    }

    const collection = db.collection("telemetry");

    if (pagination === "cursor") {
      const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        return res.status(400).json({
          success: false,
          message: "limit must be an integer between 1 and 100"
        });
      }

      let deviceId = null;
      if (req.query.deviceId !== undefined) {
        if (typeof req.query.deviceId !== "string" || !req.query.deviceId.trim()) {
          return res.status(400).json({
            success: false,
            message: "deviceId must be a non-empty string"
          });
        }
        deviceId = req.query.deviceId.trim();
      }

      let cursorPayload = null;
      if (req.query.cursor !== undefined) {
        cursorPayload = decodeHistoryCursor(req.query.cursor, deviceId);
        if (!cursorPayload) {
          return res.status(400).json({
            success: false,
            message: "cursor is invalid or does not match the requested device"
          });
        }
      }

      const filter = {};
      if (deviceId !== null) {
        filter["metadata.deviceId"] = deviceId;
      }
      if (cursorPayload) {
        filter.$or = [
          { timestamp: { $lt: cursorPayload.timestamp } },
          {
            timestamp: cursorPayload.timestamp,
            _id: { $lt: cursorPayload.id }
          }
        ];
      }

      const records = await collection
        .find(filter)
        .sort({ timestamp: -1, _id: -1 })
        .limit(limit + 1)
        .toArray();
      const hasMore = records.length > limit;
      const data = hasMore ? records.slice(0, limit) : records;
      const lastRecord = data[data.length - 1];

      return res.status(200).json({
        success: true,
        pagination: {
          mode: "cursor",
          limit,
          hasMore,
          nextCursor: hasMore ? encodeHistoryCursor(lastRecord, deviceId) : null
        },
        data
      });
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const skip = (page - 1) * limit;
    const filter = {};
    if (req.query.deviceId) {
      filter["metadata.deviceId"] = req.query.deviceId;
    }

    const [records, totalRecords] = await Promise.all([
      collection.find(filter).sort({ timestamp: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      pagination: {
        currentPage: page,
        limit,
        totalRecords,
        totalPages: Math.ceil(totalRecords / limit),
      },
      data: records,
    });
  } catch (error) {
    console.error("Telemetry history error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch telemetry history",
    });
  }
}



async function getDeviceStatus(req, res) {
  try {
    const minutes = Math.min(Math.max(Number(req.query.minutes) || 5, 1), 1440);
    const cutoff = new Date(Date.now() - minutes * 60 * 1000);

    const devices = await mongoose.connection.db.collection("telemetry").aggregate([
      { $sort: { timestamp: -1 } },
      {
        $group: {
          _id: "$metadata.deviceId",
          deviceType: { $first: "$metadata.deviceType" },
          location: { $first: "$metadata.location" },
          lastSeen: { $first: "$timestamp" }
        }
      },
      { $sort: { lastSeen: -1 } }
    ]).toArray();

    const data = devices.map(device => ({
      ...device,
      status: device.lastSeen >= cutoff ? "online" : "offline"
    }));

    res.status(200).json({
      success: true,
      onlineCount: data.filter(d => d.status === "online").length,
      offlineCount: data.filter(d => d.status === "offline").length,
      data
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Failed to fetch device status"
    });
  }
}




module.exports.getDeviceStatus = getDeviceStatus;


async function getTelemetryAlerts(req, res) {
  try {
    const {
      deviceId,
      startDate,
      endDate,
      temperatureLimit,
      humidityLimit
    } = req.query;

    const temperature = temperatureLimit === undefined ? 40 : Number(temperatureLimit);
    const humidity = humidityLimit === undefined ? 80 : Number(humidityLimit);

    if (!Number.isFinite(temperature) || !Number.isFinite(humidity)) {
      return res.status(400).json({
        success: false,
        message: "Thresholds must be valid numbers"
      });
    }

    const filter = {
      $or: [
        { "readings.temperature": { $gt: temperature } },
        { "readings.humidity": { $gt: humidity } }
      ]
    };

    if (deviceId) {
      filter["metadata.deviceId"] = deviceId.trim();
    }

    if (startDate || endDate) {
      filter.timestamp = {};

      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid startDate" });
        }
        filter.timestamp.$gte = start;
      }

      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid endDate" });
        }
        filter.timestamp.$lte = end;
      }

      if (startDate && endDate && new Date(startDate) > new Date(endDate)) {
        return res.status(400).json({
          success: false,
          message: "startDate must be before endDate"
        });
      }
    }

    const alerts = await mongoose.connection.db
      .collection("telemetry")
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(100)
      .toArray();

    return res.status(200).json({
      success: true,
      alertCount: alerts.length,
      filters: {
        deviceId: deviceId || null,
        startDate: startDate || null,
        endDate: endDate || null,
        temperatureLimit: temperature,
        humidityLimit: humidity
      },
      data: alerts
    });
  } catch (error) {
    console.error("Telemetry alerts error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch telemetry alerts"
    });
  }
}

module.exports.getTelemetryAlerts = getTelemetryAlerts;


async function getDeviceAnalytics(req, res) {
  try {
    const { deviceId } = req.params;
    const { from, to } = req.query;

    if (!deviceId?.trim()) {
      return res.status(400).json({ success: false, message: "deviceId is required" });
    }

    const match = { "metadata.deviceId": deviceId };
    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;

    if ((from && isNaN(start.getTime())) || (to && isNaN(end.getTime())) || (start && end && start > end)) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    if (start || end) {
      match.timestamp = {};
      if (start) match.timestamp.$gte = start;
      if (end) match.timestamp.$lte = end;
    }

    const data = await mongoose.connection.db.collection("telemetry").aggregate([
      { $match: match },
      { $group: {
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
        firstTimestamp: { $min: "$timestamp" },
        latestTimestamp: { $max: "$timestamp" }
      }}
    ]).toArray();

    if (!data.length) {
      return res.status(404).json({ success: false, message: "No telemetry readings found for this device" });
    }

    return res.json({ success: true, filters: { deviceId, from: from || null, to: to || null }, data: data[0] });
  } catch (error) {
    console.error("Device analytics error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch device analytics" });
  }
}

async function getDeviceTrends(req, res) {
  try {
    const { deviceId } = req.params;
    const { interval = "day", from, to } = req.query;

    if (!deviceId?.trim()) {
      return res.status(400).json({ success: false, message: "deviceId is required" });
    }
    if (!["hour", "day"].includes(interval)) {
      return res.status(400).json({ success: false, message: "interval must be hour or day" });
    }

    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;

    if ((from && isNaN(start.getTime())) || (to && isNaN(end.getTime())) || (start && end && start > end)) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    const match = { "metadata.deviceId": deviceId };
    if (start || end) {
      match.timestamp = {};
      if (start) match.timestamp.$gte = start;
      if (end) match.timestamp.$lte = end;
    }

    const format = interval === "hour" ? "%Y-%m-%d %H:00" : "%Y-%m-%d";

    const data = await mongoose.connection.db.collection("telemetry").aggregate([
      { $match: match },
      { $group: {
        _id: { $dateToString: { format, date: "$timestamp", timezone: "UTC" } },
        totalReadings: { $sum: 1 },
        avgTemperature: { $avg: "$readings.temperature" },
        avgHumidity: { $avg: "$readings.humidity" },
        avgPressure: { $avg: "$readings.pressure" }
      }},
      { $sort: { _id: 1 } },
      { $project: {
        _id: 0,
        period: "$_id",
        totalReadings: 1,
        avgTemperature: 1,
        avgHumidity: 1,
        avgPressure: 1
      }}
    ]).toArray();

    return res.json({ success: true, deviceId, interval, count: data.length, data });
  } catch (error) {
    console.error("Device trends error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to fetch device trends" });
  }
}

module.exports.getDeviceAnalytics = getDeviceAnalytics;
module.exports.getDeviceTrends = getDeviceTrends;

const TELEMETRY_SENSOR_FIELDS = ["temperature", "humidity", "pressure"];

function roundToTwoDecimals(value) {
  return value == null ? null : Number(value.toFixed(2));
}

async function getTelemetryDataQuality(req, res) {
  try {
    const filters = {};
    for (const field of ["deviceId", "deviceType", "location"]) {
      const value = req.query[field];
      if (value === undefined) continue;
      if (typeof value !== "string" || !value.trim()) {
        return res.status(400).json({
          success: false,
          message: `${field} must be a non-empty string`
        });
      }
      filters[field] = value.trim();
    }

    const parseDate = (value, field, isEndDate = false) => {
      if (value === undefined) return null;
      if (typeof value !== "string" || !value.trim()) {
        return { error: `${field} must be a valid date` };
      }

      const dateString = value.trim();
      const date = new Date(dateString);
      if (Number.isNaN(date.getTime())) {
        return { error: `${field} must be a valid date` };
      }

      if (isEndDate && /^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        date.setUTCHours(23, 59, 59, 999);
      }
      return date;
    };

    const start = parseDate(req.query.from, "from");
    const end = parseDate(req.query.to, "to", true);
    if (start && !(start instanceof Date)) {
      return res.status(400).json({ success: false, message: start.error });
    }
    if (end && !(end instanceof Date)) {
      return res.status(400).json({ success: false, message: end.error });
    }
    if (start && end && start > end) {
      return res.status(400).json({
        success: false,
        message: "from must be before or equal to to"
      });
    }

    const match = {};
    if (filters.deviceId) match["metadata.deviceId"] = filters.deviceId;
    if (filters.deviceType) match["metadata.deviceType"] = filters.deviceType;
    if (filters.location) match["metadata.location"] = filters.location;
    if (start || end) {
      match.timestamp = {};
      if (start) match.timestamp.$gte = start;
      if (end) match.timestamp.$lte = end;
    }

    const missingValueExpressions = TELEMETRY_SENSOR_FIELDS.map(field => ({
      $in: [{ $type: `$readings.${field}` }, ["missing", "null"]]
    }));
    const validNumericExpressions = TELEMETRY_SENSOR_FIELDS.map(field => ({
      $cond: [
        { $isNumber: `$readings.${field}` },
        {
          $not: [{
            $in: [
              { $toString: `$readings.${field}` },
              ["NaN", "Infinity", "-Infinity"]
            ]
          }]
        },
        false
      ]
    }));
    const validValueExpressions = validNumericExpressions.map(expression => ({
      $cond: [expression, 1, 0]
    }));
    const invalidValueExpressions = TELEMETRY_SENSOR_FIELDS.map((field, index) => ({
      $cond: [
        missingValueExpressions[index],
        0,
        { $cond: [validNumericExpressions[index], 0, 1] }
      ]
    }));
    const missingSensorValues = {
      $add: missingValueExpressions.map(expression => ({
        $cond: [expression, 1, 0]
      }))
    };
    const validSensorValues = { $add: validValueExpressions };
    const invalidSensorValues = { $add: invalidValueExpressions };

    const pipeline = [
      { $match: match },
      {
        $set: {
          _quality: {
            missingSensorValues,
            validSensorValues,
            invalidSensorValues,
            validReading: {
              $and: [
                { $gt: [validSensorValues, 0] },
                { $eq: [invalidSensorValues, 0] }
              ]
            },
            invalidReading: { $gt: [invalidSensorValues, 0] }
          }
        }
      },
      {
        $group: {
          _id: {
            deviceId: "$metadata.deviceId",
            timestamp: "$timestamp",
            readings: "$readings"
          },
          deviceType: { $first: "$metadata.deviceType" },
          location: { $first: "$metadata.location" },
          totalReadings: { $sum: 1 },
          validReadings: {
            $sum: { $cond: ["$_quality.validReading", 1, 0] }
          },
          invalidReadings: {
            $sum: { $cond: ["$_quality.invalidReading", 1, 0] }
          },
          missingSensorValues: { $sum: "$_quality.missingSensorValues" },
          validSensorValues: { $sum: "$_quality.validSensorValues" },
          invalidSensorValues: { $sum: "$_quality.invalidSensorValues" }
        }
      },
      {
        $group: {
          _id: {
            deviceId: "$_id.deviceId",
            timestamp: "$_id.timestamp"
          },
          deviceType: { $first: "$deviceType" },
          location: { $first: "$location" },
          totalReadings: { $sum: "$totalReadings" },
          uniqueTimestampReadings: { $sum: 1 },
          duplicateReadings: {
            $sum: { $subtract: ["$totalReadings", 1] }
          },
          validReadings: { $sum: "$validReadings" },
          invalidReadings: { $sum: "$invalidReadings" },
          missingSensorValues: { $sum: "$missingSensorValues" },
          validSensorValues: { $sum: "$validSensorValues" },
          invalidSensorValues: { $sum: "$invalidSensorValues" }
        }
      },
      {
        $setWindowFields: {
          partitionBy: "$_id.deviceId",
          sortBy: { "_id.timestamp": 1 },
          output: {
            previousTimestamp: {
              $shift: { output: "$_id.timestamp", by: -1 }
            }
          }
        }
      },
      {
        $set: {
          intervalMs: {
            $cond: [
              { $eq: ["$previousTimestamp", null] },
              "$$REMOVE",
              { $subtract: ["$_id.timestamp", "$previousTimestamp"] }
            ]
          }
        }
      },
      {
        $group: {
          _id: "$_id.deviceId",
          deviceType: { $first: "$deviceType" },
          location: { $first: "$location" },
          totalReadings: { $sum: "$totalReadings" },
          receivedReadings: { $sum: 1 },
          duplicateReadings: { $sum: "$duplicateReadings" },
          validReadings: { $sum: "$validReadings" },
          invalidReadings: { $sum: "$invalidReadings" },
          missingSensorValues: { $sum: "$missingSensorValues" },
          validSensorValues: { $sum: "$validSensorValues" },
          invalidSensorValues: { $sum: "$invalidSensorValues" },
          firstReadingTimestamp: { $min: "$_id.timestamp" },
          latestReadingTimestamp: { $max: "$_id.timestamp" },
          averageIntervalMs: { $avg: "$intervalMs" },
          inferredReportingIntervalMs: { $min: "$intervalMs" }
        }
      },
      {
        $project: {
          _id: 0,
          deviceId: "$_id",
          deviceType: 1,
          location: 1,
          totalReadings: 1,
          receivedReadings: 1,
          validReadings: 1,
          invalidReadings: 1,
          missingSensorValues: 1,
          invalidSensorValues: 1,
          duplicateReadings: 1,
          firstReadingTimestamp: 1,
          latestReadingTimestamp: 1,
          averageIntervalMs: 1,
          inferredReportingIntervalMs: 1,
          completenessPercentage: {
            $round: [{
              $multiply: [{
                $divide: [
                  "$validSensorValues",
                  { $multiply: ["$totalReadings", TELEMETRY_SENSOR_FIELDS.length] }
                ]
              }, 100]
            }, 2]
          }
        }
      },
      { $sort: { deviceId: 1 } }
    ];

    const results = await mongoose.connection.db
      .collection("telemetry")
      .aggregate(pipeline, { allowDiskUse: true })
      .toArray();

    const data = results.map(result => {
      const rangeStart = start || result.firstReadingTimestamp;
      const rangeEnd = end || result.latestReadingTimestamp;
      const interval = result.inferredReportingIntervalMs;
      const expectedReadings = Number.isFinite(interval) && interval > 0
        ? Math.max(1, Math.floor((rangeEnd - rangeStart) / interval) + 1)
        : null;
      const reportingConsistencyPercentage = expectedReadings === null
        ? null
        : roundToTwoDecimals(Math.min(
          result.receivedReadings / expectedReadings * 100,
          100
        ));

      return {
        ...result,
        averageIntervalMs: roundToTwoDecimals(result.averageIntervalMs),
        inferredReportingIntervalMs: roundToTwoDecimals(interval),
        expectedReadings,
        reportingConsistencyPercentage,
        reliabilityStatus: expectedReadings === null ? "insufficient-data" : "calculated"
      };
    });

    return res.status(200).json({
      success: true,
      filters: {
        deviceId: filters.deviceId || null,
        deviceType: filters.deviceType || null,
        location: filters.location || null,
        from: req.query.from || null,
        to: req.query.to || null
      },
      deviceCount: data.length,
      data
    });
  } catch (error) {
    console.error("Telemetry data quality error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Failed to calculate telemetry data quality"
    });
  }
}

module.exports.getTelemetryDataQuality = getTelemetryDataQuality;

async function getTelemetryAnomalies(req, res) {
  try {
    const { deviceId, from, to } = req.query;
    const filter = {};

    if (deviceId?.trim()) filter["metadata.deviceId"] = deviceId.trim();

    if (from || to) {
      filter.timestamp = {};
      if (from) {
        const start = new Date(from);
        if (Number.isNaN(start.getTime())) return res.status(400).json({ success: false, message: "Invalid from date" });
        filter.timestamp.$gte = start;
      }
      if (to) {
        const end = new Date(to);
        if (Number.isNaN(end.getTime())) return res.status(400).json({ success: false, message: "Invalid to date" });
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
      if (from && to && new Date(from) > new Date(to)) {
        return res.status(400).json({ success: false, message: "from must be before to" });
      }
    }

    const records = await mongoose.connection.db.collection("telemetry")
      .find(filter).sort({ timestamp: 1 }).limit(10000).toArray();

    const fields = ["temperature", "humidity"];
    const deviceStats = {};

    for (const record of records) {
      const id = record.metadata?.deviceId || "Unknown";
      if (!deviceStats[id]) deviceStats[id] = {};
      for (const field of fields) {
        const value = record.readings?.[field];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        if (!deviceStats[id][field]) deviceStats[id][field] = [];
        deviceStats[id][field].push(value);
      }
    }

    const baselines = {};
    for (const [id, measurements] of Object.entries(deviceStats)) {
      baselines[id] = {};
      for (const [field, values] of Object.entries(measurements)) {
        if (values.length < 5) continue;
        const average = values.reduce((sum, value) => sum + value, 0) / values.length;
        const variance = values.reduce((sum, value) => sum + Math.pow(value - average, 2), 0) / values.length;
        baselines[id][field] = { average, standardDeviation: Math.sqrt(variance), sampleCount: values.length };
      }
    }

    const anomalies = [];
    for (const record of records) {
      const id = record.metadata?.deviceId || "Unknown";
      for (const field of fields) {
        const value = record.readings?.[field];
        const baseline = baselines[id]?.[field];
        if (!baseline || typeof value !== "number" || !Number.isFinite(value) || baseline.standardDeviation === 0) continue;

        const zScore = Math.abs(value - baseline.average) / baseline.standardDeviation;
        if (zScore < 2) continue;

        anomalies.push({
          deviceId: id,
          timestamp: record.timestamp,
          field,
          value,
          average: Number(baseline.average.toFixed(2)),
          standardDeviation: Number(baseline.standardDeviation.toFixed(2)),
          zScore: Number(zScore.toFixed(2)),
          severity: zScore >= 3 ? "high" : "medium"
        });
      }
    }

    anomalies.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return res.json({
      success: true,
      filters: { deviceId: deviceId || null, from: from || null, to: to || null },
      totalReadingsAnalyzed: records.length,
      anomalyCount: anomalies.length,
      severityCounts: {
        high: anomalies.filter(item => item.severity === "high").length,
        medium: anomalies.filter(item => item.severity === "medium").length
      },
      data: anomalies
    });
  } catch (error) {
    console.error("Telemetry anomaly detection error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to detect telemetry anomalies" });
  }
}

module.exports.getTelemetryAnomalies = getTelemetryAnomalies;


async function getDeviceComparison(req, res) {
  try {
    const { deviceIds, from, to } = req.query;

    if (!deviceIds) {
      return res.status(400).json({ success: false, message: "Provide at least two deviceIds separated by commas" });
    }

    const ids = [...new Set(deviceIds.split(",").map(id => id.trim()).filter(Boolean))];

    if (ids.length < 2 || ids.length > 10) {
      return res.status(400).json({ success: false, message: "Compare between 2 and 10 devices" });
    }

    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;

    if ((from && isNaN(start.getTime())) || (to && isNaN(end.getTime())) || (start && end && start > end)) {
      return res.status(400).json({ success: false, message: "Invalid date range" });
    }

    const match = { "metadata.deviceId": { $in: ids } };
    if (start || end) {
      match.timestamp = {};
      if (start) match.timestamp.$gte = start;
      if (end) {
        end.setHours(23, 59, 59, 999);
        match.timestamp.$lte = end;
      }
    }

    const data = await mongoose.connection.db.collection("telemetry").aggregate([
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
    ]).toArray();

    return res.json({
      success: true,
      comparedDevices: ids.length,
      filters: { deviceIds: ids, from: from || null, to: to || null },
      data
    });
  } catch (error) {
    console.error("Device comparison error:", error.message);
    return res.status(500).json({ success: false, message: "Failed to compare devices" });
  }
}

module.exports.getDeviceComparison = getDeviceComparison;
async function exportTelemetryCSV(req, res) {
  try {
    const { deviceId, startDate, endDate } = req.query;
    const filter = {};

    if (deviceId) filter["metadata.deviceId"] = deviceId;

    if (startDate || endDate) {
      filter.timestamp = {};

      if (startDate) {
        const start = new Date(startDate);
        if (isNaN(start.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid startDate" });
        }
        filter.timestamp.$gte = start;
      }

      if (endDate) {
        const end = new Date(endDate);
        if (isNaN(end.getTime())) {
          return res.status(400).json({ success: false, message: "Invalid endDate" });
        }
        filter.timestamp.$lte = end;
      }
    }

    const records = await mongoose.connection.db
      .collection("telemetry")
      .find(filter)
      .sort({ timestamp: -1 })
      .limit(10000)
      .toArray();

    const headers = ["timestamp", "deviceId", "deviceType", "location", "temperature", "humidity", "pressure"];
    const escapeCSV = value => '"' + String(value ?? "").replace(/"/g, '""') + '"';

    const rows = records.map(record => [
      record.timestamp?.toISOString(),
      record.metadata?.deviceId,
      record.metadata?.deviceType,
      record.metadata?.location,
      record.readings?.temperature,
      record.readings?.humidity,
      record.readings?.pressure
    ].map(escapeCSV).join(","));

    const csv = [headers.join(","), ...rows].join("\r\n");

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=telemetry-export.csv");
    res.status(200).send(csv);
  } catch (error) {
    res.status(500).json({ success: false, message: "Failed to export telemetry data" });
  }
}

module.exports.exportTelemetryCSV = exportTelemetryCSV;
