/**
 * Every `require` destructuring must match what the target actually exports.
 *
 * This is the bug I shipped: db.js stopped exporting connectDB as the module itself and
 * index.js still required it that way. Nothing in the suite noticed, because no test
 * boots the entrypoint. This checks it statically, across every file.
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const files = [];

(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".js")) files.push(full);
  }
})(root);

const problems = [];

for (const file of files) {
  const source = fs.readFileSync(file, "utf8");
  const pattern = /const\s*\{([^}]+)\}\s*=\s*require\(\s*["']([^"']+)["']\s*\)/g;

  for (const match of source.matchAll(pattern)) {
    const names = match[1]
      .split(",")
      .map((part) => part.split(":")[0].trim())
      .filter(Boolean);
    const target = match[2];

    if (!target.startsWith(".")) continue;

    let resolved;
    try {
      resolved = require.resolve(path.resolve(path.dirname(file), target));
    } catch {
      problems.push(`${path.relative(root, file)}: cannot resolve ${target}`);
      continue;
    }

    let exported;
    try {
      exported = require(resolved);
    } catch (error) {
      problems.push(`${path.relative(root, file)}: requiring ${target} throws: ${error.message}`);
      continue;
    }

    if (exported === null || typeof exported !== "object") {
      problems.push(
        `${path.relative(root, file)}: destructures {${names.join(", ")}} from ${target}, which exports ${typeof exported}`
      );
      continue;
    }

    for (const name of names) {
      if (!(name in exported)) {
        problems.push(
          `${path.relative(root, file)}: {${name}} is not exported by ${target}`
        );
      }
    }
  }
}

if (problems.length === 0) {
  console.log(
    `All import tests passed! ${files.length} files checked, every destructured require resolves.`
  );
} else {
  console.error(problems.map((line) => `BUG ${line}`).join("\n"));
  process.exit(1);
}
