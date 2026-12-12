/**
 * The boot path itself.
 *
 * Every other test requires app.js, which never touches src/index.js - so a broken
 * import in the entrypoint is invisible to them. One shipped: a refactor changed
 * db.js's exports and the container died with "connectDB is not a function" while the
 * whole suite stayed green.
 *
 * This runs the entrypoint as a child process and checks it reports the failure
 * instead of crashing on a missing symbol.
 */
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const path = require("node:path");

const entry = path.join(__dirname, "..", "src", "index.js");

const boot = (env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [entry], {
      env: { ...process.env, ...env },
      cwd: path.join(__dirname, ".."),
    });

    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    // It is expected to keep running (degraded), so stop it ourselves.
    const timer = setTimeout(() => child.kill("SIGKILL"), 9000);

    child.on("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, output });
    });
  });

const main = async () => {
  delete process.env.MONGODB_URI;

  // 1. Production without a database: the process stays up and says why.
  const degraded = await boot({
    NODE_ENV: "production",
    PORT: "5099",
    MONGODB_URI: "",
  });

  assert.ok(
    !degraded.output.includes("is not a function"),
    `the entrypoint must not crash on a broken import:\n${degraded.output}`
  );
  assert.match(degraded.output, /Database startup failed/);
  assert.match(degraded.output, /Starting anyway/);
  assert.match(degraded.output, /DEGRADED/);
  console.log("Test 1 passed: production starts degraded instead of crashing");

  // 2. Development without a database: it stops, so the mistake is visible.
  const strict = await boot({ NODE_ENV: "development", MONGODB_URI: "" });

  assert.match(strict.output, /Server startup failed/);
  assert.strictEqual(strict.code, 1, "development should exit non-zero");
  console.log("Test 2 passed: development still stops with the reason");

  console.log("\nAll boot tests passed!");
};

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
