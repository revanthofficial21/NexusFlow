import { useCallback, useEffect, useState } from "react";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

/**
 * The device registry, keyed by deviceId.
 *
 * Loaded once per screen rather than per row, and refreshed slowly: a rename is a
 * human action, not a live event.
 */
export function useDevices({ refreshMs = 30000 } = {}) {
  const [devices, setDevices] = useState([]);
  const [byId, setById] = useState({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${BASE_URL}/api/devices`);

      if (!response.ok) {
        // A missing registry is not an error worth shouting about: ids still work.
        setDevices([]);
        setById({});
        return;
      }

      const body = await response.json();
      const list = body.devices || [];

      setDevices(list);
      setById(Object.fromEntries(list.map((entry) => [entry.deviceId, entry])));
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

  return { devices, byId, error, reload: load };
}
