
const assert = require("node:assert");
const { validateGraph } = require("../src/compiler/validateGraph");

// Test 1: Valid graph
const validGraph = {
  nodes: [
    { id: "1", type: "sensor", data: { deviceId: "turbine-01" } },
    { id: "2", type: "average" },
    { id: "3", type: "threshold" },
    { id: "4", type: "alert" },
  ],
  edges: [
    { source: "1", target: "2" },
    { source: "2", target: "3" },
    { source: "3", target: "4" },
  ],
};

const validResult = validateGraph(validGraph);

assert.strictEqual(validResult.valid, true);
console.log("Test 1 passed: Valid graph accepted");

// Test 1b: A sensor must name its device, or the rule watches every device
const noDevice = {
  nodes: [
    { id: "1", type: "sensor", data: {} },
    { id: "2", type: "alert", data: {} },
  ],
  edges: [{ id: "e1", source: "1", target: "2" }],
};

const noDeviceResult = validateGraph(noDevice);

assert.strictEqual(noDeviceResult.valid, false);
assert.match(noDeviceResult.errors.join(" "), /deviceId/);
console.log("Test 1b passed: a sensor without a deviceId is rejected");

const blankDevice = {
  nodes: [
    { id: "1", type: "sensor", data: { deviceId: "   " } },
    { id: "2", type: "alert", data: {} },
  ],
  edges: [{ id: "e1", source: "1", target: "2" }],
};

assert.strictEqual(validateGraph(blankDevice).valid, false);
console.log("Test 1c passed: a whitespace deviceId counts as missing");

// Test 2: Unsupported node type
const invalidGraph = {
  nodes: [{ id: "1", type: "unknown" }],
  edges: [],
};

const invalidResult = validateGraph(invalidGraph);

assert.strictEqual(invalidResult.valid, false);
console.log("Test 2 passed: Unsupported node rejected");

// Test 3: Missing connection target
const brokenGraph = {
  nodes: [{ id: "1", type: "sensor" }],
  edges: [{ source: "1", target: "99" }],
};

const brokenResult = validateGraph(brokenGraph);

assert.strictEqual(brokenResult.valid, false);
console.log("Test 3 passed: Missing target rejected");

console.log("\nAll validator tests passed!");
