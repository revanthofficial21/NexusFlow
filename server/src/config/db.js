const mongoose = require("mongoose");
const { envPath } = require("./loadEnv");

/**
 * `host/database` from a connection string, never the credentials.
 *
 * A regex rather than the URL parser: `mongodb+srv://` is not a special scheme, and the
 * parser is inconsistent about userinfo in it across Node versions.
 */
let lastConnectionError = "";

/**
 * What the connection is aimed at and, if it failed, why - with no credentials.
 *
 * "Database is not connected" is the same sentence for a missing variable, a host that
 * does not resolve, an Atlas allowlist and a wrong password. This makes the health
 * endpoint answer which one it is, so nobody has to reach for platform logs.
 */
/** Lets the boot sequence record a failure that happened after the connection. */
function recordConnectionError(message) {
  lastConnectionError = String(message || "");
}

function databaseDiagnostics() {
  const uri = process.env.MONGODB_URI;

  return {
    target: uri ? describeTarget(uri) : null,
    lastError: lastConnectionError,
  };
}

function describeTarget(uri) {
  const withoutCredentials = String(uri).replace(/\/\/[^@/]*@/, "//");
  const match = withoutCredentials.match(/^mongodb(?:\+srv)?:\/\/([^/?]+)(?:\/([^?]*))?/);

  if (!match) return "unparseable connection string - check for stray quotes or spaces";

  const host = match[1];
  const database = match[2] || "(default)";
  const source = process.env.MONGODB_URI ? "environment" : "unknown";

  return `${host} / ${database} (from ${source})`;
}

const connectDB = async () => {
  const mongoURI = process.env.MONGODB_URI;

  if (!mongoURI) {
    lastConnectionError = "MONGODB_URI is not set";
    // Name the file the server actually reads, not the one it should have.
    throw new Error(
      `MONGODB_URI is not set. Add it to ${envPath} (copy server/.env.example to server/.env if you have not yet)`
    );
  }

  // What the process actually received, with the credentials stripped. When a
  // deployment says "database is not connected", the first question is always whether
  // the variable arrived at all and which host it points at - printing that saves a
  // round trip through the platform's dashboard.
  console.log(`  mongo: ${describeTarget(mongoURI)}`);

  try {
    await mongoose.connect(mongoURI, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    });
  } catch (error) {
    // Keep it for the health endpoint. The driver's message names the host and the
    // reason, never the password.
    lastConnectionError = error.message;
    throw new Error(`MongoDB connection failed: ${error.message}`);
  }

  console.log("MongoDB connected successfully!");
  console.log("Database:", mongoose.connection.name);

  // Collection creation and retention live in config/timeseries.js: one owner for
  // the time-series options, reading TELEMETRY_RETENTION_DAYS. This function used to
  // do the same job with a hardcoded 90 days, so two paths raced to create the same
  // collection and the env var was honoured by only one of them.
};


module.exports = { connectDB, databaseDiagnostics, recordConnectionError };
