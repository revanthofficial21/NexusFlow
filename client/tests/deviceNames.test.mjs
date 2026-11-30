import test from "node:test";
import assert from "node:assert/strict";
import { deviceLabel, deviceSubLabel, deviceOptions } from "../src/services/deviceNames.js";

const registry = {
  "turbine-01": { deviceId: "turbine-01", name: "Turbine A", location: "Plant 1" },
  "pump-07": { deviceId: "pump-07", name: "  ", location: "Plant 2" },
};

test("a named device shows its name", () => {
  assert.equal(deviceLabel(registry, "turbine-01"), "Turbine A");
});

test("an unnamed device shows its id", () => {
  assert.equal(deviceLabel(registry, "unknown-9"), "unknown-9");
});

test("a blank name is treated as no name", () => {
  assert.equal(deviceLabel(registry, "pump-07"), "pump-07");
});

test("a missing registry still renders ids", () => {
  assert.equal(deviceLabel(undefined, "turbine-01"), "turbine-01");
  assert.equal(deviceLabel({}, "turbine-01"), "turbine-01");
});

test("the sub-label is the id when a name is shown", () => {
  assert.equal(deviceSubLabel(registry, "turbine-01"), "turbine-01");
});

test("the sub-label is the location when no name is set", () => {
  assert.equal(deviceSubLabel(registry, "pump-07"), "Plant 2");
});

test("options carry the label and the location", () => {
  assert.deepEqual(deviceOptions(registry, ["turbine-01", "pump-07"]), [
    { deviceId: "turbine-01", label: "Turbine A", detail: "Plant 1" },
    { deviceId: "pump-07", label: "pump-07", detail: "Plant 2" },
  ]);
});
