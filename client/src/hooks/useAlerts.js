import { useCallback, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";

const BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";
const MAX_ALERTS = 20;

async function fetchAlertHistory(acknowledged, ruleId) {
  const params = new URLSearchParams({ limit: String(MAX_ALERTS) });

  if (acknowledged) params.set("acknowledged", acknowledged);
  if (ruleId) params.set("ruleId", ruleId);

  const response = await fetch(`${BASE_URL}/api/alerts?${params}`);
  const data = await response.json().catch(() => ({}));

  if (!response.ok || !data.success) {
    throw new Error(data.message || `Unable to load alerts (${response.status})`);
  }

  return Array.isArray(data.alerts) ? data.alerts : [];
}

/**
 * Alert history plus live pushes.
 *
 * History and live events follow both filters. A live match is unacknowledged by
 * definition, so it does not belong in an acknowledged-only view.
 */
export function useAlerts({ deviceId, acknowledged, ruleId } = {}) {
  const [alerts, setAlerts] = useState([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const historyRequestId = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++historyRequestId.current;

    try {
      const history = await fetchAlertHistory(acknowledged, ruleId);

      if (requestId !== historyRequestId.current) return;

      setAlerts(history);
      setError("");
    } catch (cause) {
      if (requestId === historyRequestId.current) {
        setError(cause.message || "Unable to load alerts");
      }
    }
  }, [acknowledged, ruleId]);

  useEffect(() => {
    let active = true;
    const requestId = ++historyRequestId.current;

    const fetchHistory = async () => {
      try {
        const history = await fetchAlertHistory(acknowledged, ruleId);

        if (!active || requestId !== historyRequestId.current) return;

        setAlerts(history);
        setError("");
      } catch (cause) {
        if (active && requestId === historyRequestId.current) {
          setError(cause.message || "Unable to load alerts");
        }
      }
    };

    fetchHistory();

    return () => {
      active = false;
      historyRequestId.current += 1;
    };
  }, [acknowledged, ruleId]);

  useEffect(() => {
    let active = true;
    const socket = io(BASE_URL, { transports: ["websocket"] });

    socket.on("connect", () => {
      if (active) setConnected(true);
    });
    socket.on("disconnect", () => {
      if (active) setConnected(false);
    });
    socket.on("alert", (alert) => {
      // A new alert is unacknowledged, so it does not belong in an
      // "acknowledged only" view.
      if (!active) return;
      if (acknowledged === "true") return;
      if (ruleId && String(alert.ruleId) !== ruleId) return;

      setAlerts((previous) => [alert, ...previous].slice(0, MAX_ALERTS));
    });

    if (deviceId) socket.emit("subscribe:device", { deviceId });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [deviceId, acknowledged, ruleId]);

  /** Marks one alert acknowledged on the server, then locally. */
  const acknowledge = useCallback(
    async (alert) => {
      const id = alert._id || alert.id;

      if (!id) return;

      try {
        const response = await fetch(`${BASE_URL}/api/alerts/${id}/ack`, {
          method: "PATCH",
        });
        const body = await response.json().catch(() => ({}));

        if (!response.ok || !body.success) {
          throw new Error(body.message || `Unable to acknowledge alert (${response.status})`);
        }

        setError("");
        setAlerts((previous) => {
          // Under the "unacknowledged" filter the row no longer belongs in view.
          if (acknowledged === "false") {
            return previous.filter((item) => (item._id || item.id) !== id);
          }

          return previous.map((item) =>
            (item._id || item.id) === id ? { ...item, acknowledged: true } : item
          );
        });
      } catch (cause) {
        setError(cause.message || "Unable to acknowledge alert");
      }
    },
    [acknowledged]
  );

  return { alerts, connected, acknowledge, refresh: load, error };
}
