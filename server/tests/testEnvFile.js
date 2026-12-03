/**
 * The server must read server/.env, not a file one level up.
 *
 * The README and .env.example both live in server/, so that is where a reader puts
 * their settings. The loader used to resolve `__dirname/../../.env`, the repository
 * root, and the startup error then told people to fix a file the server never opened.
 */
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const serverDir = path.resolve(__dirname, "..");
const serverEnv = path.join(serverDir, ".env");
const rootEnv = path.resolve(serverDir, "../.env");

const hadServerEnv = fs.existsSync(serverEnv);
const hadRootEnv = fs.existsSync(rootEnv);
const serverBackup = hadServerEnv ? fs.readFileSync(serverEnv, "utf8") : null;

const freshLoad = () => {
  // Re-require with a cleared cache so each case starts from the file system.
  delete require.cache[require.resolve("../src/config/loadEnv")];
  return require("../src/config/loadEnv");
};

try {
  // 1. server/.env wins.
  fs.writeFileSync(serverEnv, "MONGODB_URI=mongodb://from-server-env\n");
  const first = freshLoad();

  assert.strictEqual(first.envPath, serverEnv);
  assert.strictEqual(first.envFound, true);
  console.log("Test 1 passed: the loader reads server/.env");

  // 2. A root .env is still honoured when server/.env is absent.
  fs.unlinkSync(serverEnv);
  fs.writeFileSync(rootEnv, "MONGODB_URI=mongodb://from-root-env\n");

  const second = freshLoad();

  assert.strictEqual(second.envPath, rootEnv);
  console.log("Test 2 passed: a repository-root .env still works");

  // 3. With neither present, the reported path is the one to create.
  fs.unlinkSync(rootEnv);
  const third = freshLoad();

  assert.strictEqual(third.envPath, serverEnv);
  assert.strictEqual(third.envFound, false);
  console.log("Test 3 passed: with no .env, it names server/.env as the file to create");

  console.log("\nAll env-file tests passed!");
} finally {
  // Leave the tree exactly as it was found.
  if (fs.existsSync(serverEnv)) fs.unlinkSync(serverEnv);
  if (fs.existsSync(rootEnv)) fs.unlinkSync(rootEnv);

  if (serverBackup !== null) fs.writeFileSync(serverEnv, serverBackup);
}
