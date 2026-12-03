const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");

/**
 * Loads the server's .env, from the right file.
 *
 * This used to resolve `__dirname/../../.env`, which is the repository root - one
 * directory above where .env.example lives and where the README tells you to put your
 * settings. Anyone who followed the instructions got "MONGODB_URI is missing in
 * server/.env" while the server was reading a different file entirely.
 *
 * server/.env wins. A root .env is still honoured, so a checkout that already has one
 * keeps working, and whichever file was used is reported at boot.
 */
const SERVER_ENV = path.resolve(__dirname, "../../.env");
const ROOT_ENV = path.resolve(__dirname, "../../../.env");

const candidates = [SERVER_ENV, ROOT_ENV];
const envPath = candidates.find((candidate) => fs.existsSync(candidate)) || SERVER_ENV;

dotenv.config({ path: envPath, quiet: true });

module.exports = { envPath, envFound: fs.existsSync(envPath), SERVER_ENV };
