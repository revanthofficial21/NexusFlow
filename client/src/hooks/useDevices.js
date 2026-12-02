import { useCallback, useEffect, useState } from "react";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

/**
 * The device registry, keyed by deviceId, plus the devices that are reporting.
 *
 * The registry only has entries for devices somebody has named, so a fresh install
 * would show nothing to pick from. `reportingDevices` comes from device-status and is
 * what the pickers are filled with; `byId` is what turns an id into a name.
 *
 * Refreshed slowly: a rename is a human action, not a live event.
 */
export function useDevices({ refreshMs = 30000 } = {}) {
  const [devices, setDevices] = useState([]);
  const [byId, setById] = useState({});
  const [reportingDevices, setReportingDevices] = useState([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [registryRes, statusRes] = await Promise.all([
        fetch(`${BASE_URL}/api/devices`),
        fetch(`${BASE_URL}/api/telemetry/device-status`),
      ]);

      if (registryRes.ok) {
        const body = await registryRes.json();
        const list = body.devices || [];

        setDevices(list);
        setById(Object.fromEntries(list.map((entry) => [entry.deviceId, entry])));
      } else {
        // A missing registry is not an error worth shouting about: ids still work.
        setDevices([]);
        setById({});
      }

      if (statusRes.ok) {
        const body = await statusRes.json();
        setReportingDevices(body.devices || []);
      }

      setError("");
    } catch (cause) {
      setError(cause.message);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (!cancelled) await load();
    };

    run();

    const timer = setInterval(run, refreshMs);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [load, refreshMs]);

  return { devices, byId, reportingDevices, error, reload: load };
}
