/**
 * Every endpoint the client calls must exist on the server.
 *
 * A view shipped on main that fetched /api/telemetry/summary, an endpoint that has
 * never existed in this repo: the server tests all passed, because the bug was on the
 * client. This checks the two halves against each other, so the next one fails here
 * instead of in a browser.
 *
 * Run with: npm test   (node --test tests/)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const clientSrc = join(here, "..", "src");
const serverSrc = join(here, "..", "..", "server", "src");

const walk = (dir) => {
  const found = [];

  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);

    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (/\.(js|jsx)$/.test(entry)) found.push(full);
  }

  return found;
};

/** Client calls, normalised: template holes become :param, queries are dropped. */
function clientPaths() {
  const found = new Set();

  for (const file of walk(clientSrc)) {
    const source = readFileSync(file, "utf8");

    // Paths appear as '/api/x' in plain strings and as `${BASE}/api/x` in template
    // literals, so match the path itself rather than what precedes it.
    for (const match of source.matchAll(/\/api\/[A-Za-z0-9/_:.${}()\-]*/g)) {
      const normalised = match[0]
        .replace(/\$\{[^}]*\}/g, ":param")
        .replace(/[)\]}]+$/, "")   // a template hole's closing bracket
        .replace(/\/+$/, "");

      if (normalised.length > 5) found.add(normalised);
    }
  }

  // A base constant like '/api/compiler' is a prefix the caller appends to; the real
  // calls are the longer paths, so a prefix of another call is not a call itself.
  return [...found]
    .filter(
      (path) =>
        ![...found].some((other) => other !== path && other.startsWith(`${path}/`))
    )
    .sort();
}

/** Mounts in app.js plus the routes each router declares. */
function serverPaths() {
  const app = readFileSync(join(serverSrc, "app.js"), "utf8");
  const mounts = new Map();

  for (const match of app.matchAll(/app\.use\("([^"]+)",\s*(\w+)\)/g)) {
    mounts.set(match[2], match[1]);
  }

  const requires = new Map();

  for (const match of app.matchAll(/const (\w+) = require\("\.\/routes\/([\w]+)"\)/g)) {
    requires.set(match[1], match[2]);
  }

  const paths = new Set();

  for (const [variable, mount] of mounts) {
    const routerFile = requires.get(variable);

    if (!routerFile) continue;

    const source = readFileSync(join(serverSrc, "routes", `${routerFile}.js`), "utf8");

    for (const match of source.matchAll(/router\.(get|post|put|patch|delete)\("([^"]*)"/g)) {
      const suffix = match[2] === "/" ? "" : match[2].replace(/\/$/, "");
      paths.add(`${mount}${suffix}`.replace(/\/+$/, ""));
    }
  }

  return [...paths].sort();
}

/** A server route matches a client path when every segment lines up. */
const matches = (route, called) => {
  const routeParts = route.split("/").filter(Boolean);
  const calledParts = called.split("/").filter(Boolean);

  if (routeParts.length !== calledParts.length) return false;

  return routeParts.every(
    (part, index) =>
      part.startsWith(":") || part === ":param" || part === calledParts[index]
  );
};

test("every endpoint the client calls exists on the server", () => {
  const routes = serverPaths();
  const called = clientPaths();

  assert.ok(routes.length > 10, `expected to read the server routes, got ${routes.length}`);
  assert.ok(called.length > 5, `expected to read the client calls, got ${called.length}`);

  // A path is fine if it matches a route, or if it is a mount the client appends to
  // (compilerService holds '/api/compiler' and adds '/execute').
  const missing = called.filter(
    (path) =>
      !routes.some((route) => matches(route, path)) &&
      !routes.some((route) => route.startsWith(`${path}/`))
  );

  assert.deepEqual(missing, [], `the client calls endpoints that do not exist: ${missing.join(", ")}`);
});

test("the known-good calls still resolve", () => {
  const routes = serverPaths();

  for (const path of ["/api/telemetry/device-status", "/api/telemetry/export", "/api/pipelines"]) {
    assert.ok(routes.some((route) => matches(route, path)), `${path} should exist`);
  }
});

test("a call to a route that was never written is caught", () => {
  const routes = serverPaths();

  // The exact bug this test exists for.
  assert.equal(
    routes.some((route) => matches(route, "/api/telemetry/summary")),
    false,
    "/api/telemetry/summary must not resolve"
  );
});
