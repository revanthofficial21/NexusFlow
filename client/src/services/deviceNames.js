export const DEFAULT_DEVICE_ID = "Turbine-Sensor-01";

/**
 * How a device is shown once the registry exists.
 *
 * Telemetry only knows ids; the registry knows names. Every screen that lists a
 * device goes through here, so a display name and its device id never appear as two
 * different devices depending on which page you are on.
 */

/** The label to show: the registry name, else the id itself. */
export function deviceLabel(registry, deviceId) {
  if (!deviceId) return "";

  const name = registry?.[deviceId]?.name;

  return name && name.trim() !== "" ? name : deviceId;
}

/** A secondary line: the id when a name is being shown, else the location. */
export function deviceSubLabel(registry, deviceId) {
  const entry = registry?.[deviceId];
  const hasName = Boolean(entry?.name && entry.name.trim() !== "");

  if (hasName) return deviceId;

  return entry?.location || "";
}

/** Options for a device picker, name first and id in brackets. */
export function deviceOptions(registry, deviceIds = []) {
  return deviceIds.map((deviceId) => ({
    deviceId,
    label: deviceLabel(registry, deviceId),
    detail: registry?.[deviceId]?.location || "",
  }));
}
