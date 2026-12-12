import { useEffect, useState } from "react";
import { io } from "socket.io-client";

import { API_BASE as BASE_URL } from "../services/apiBase";
const MAX_POINTS = 60;

function mergePoints(existing, incoming) {
  const byTimestamp = new Map();

  for (const point of [...incoming, ...existing]) {
    byTimestamp.set(point.timestamp, point);
  }

  return [...byTimestamp.values()]
    .sort((left, right) => left.timestamp - right.timestamp)
    .slice(-MAX_POINTS);
}

/**
 * Live readings for one device.
 *
 * The hook loads recent stored points, then joins the device room to keep the
 * chart current. The device filter is repeated client-side as a guard against a
 * stale room.
 */
export function useTelemetry({ deviceId } = {}) {
  // The device id travels with the buffer, so switching devices shows an empty
  // chart without a setState in the effect body (which causes cascading renders).
  const [buffer, setBuffer] = useState({ deviceId: null, points: [] });
  const [connected, setConnected] = useState(false);
  const [historyState, setHistoryState] = useState({ deviceId: null, error: "" });

  useEffect(() => {
    if (!deviceId) return undefined;

    let active = true;
    // An empty base means "this origin": socket.io-client falls back to window.location,
    // which is what a production build relies on. Polling is kept as a fallback for
    // hosts whose proxy does not carry the websocket upgrade.
    const socket = io(BASE_URL, { transports: ["websocket", "polling"] });

    const fetchHistory = async () => {
      try {
        const response = await fetch(
          `${BASE_URL}/api/telemetry/latest?deviceId=${encodeURIComponent(deviceId)}&limit=${MAX_POINTS}`
        );

        if (!response.ok) {
          throw new Error(`API answered ${response.status}`);
        }

        const data = await response.json();

        if (!data.success) {
          throw new Error(data.message || "Telemetry request failed");
        }

        const points = (Array.isArray(data.records) ? data.records : [])
          .slice()
          .reverse()
          .map((record) => {
            const timestamp = new Date(record.timestamp).getTime();
            const value = record.readings?.temperature;

            if (!Number.isFinite(timestamp) || !Number.isFinite(value)) return null;

            return {
              timestamp,
              time: new Date(timestamp).toLocaleTimeString(),
              value,
            };
          })
          .filter(Boolean);

        if (!active) return;

        setBuffer((previous) => ({
          deviceId,
          points: mergePoints(
            previous.deviceId === deviceId ? previous.points : [],
            points
          ),
        }));
        setHistoryState({ deviceId, error: "" });
      } catch (cause) {
        if (active) {
          setHistoryState({
            deviceId,
            error: cause.message || "Unable to fetch telemetry history",
          });
        }
      }
    };

    fetchHistory();

    // Every handler checks `active`: socket.disconnect() on cleanup still fires the
    // disconnect event, and setting state on an unmounted component is a leak React
    // warns about.
    socket.on("connect", () => {
      if (!active) return;

      setConnected(true);
      socket.emit("subscribe:device", { deviceId });
    });

    socket.on("disconnect", () => {
      if (active) setConnected(false);
    });

    socket.on("telemetry", (event) => {
      if (!active) return;
      if (event?.deviceId !== deviceId) return;

      const timestamp = new Date(event.timestamp).getTime();

      if (!Number.isFinite(timestamp) || !Number.isFinite(event.value)) return;

      const point = {
        timestamp,
        time: new Date(timestamp).toLocaleTimeString(),
        value: event.value,
      };

      setBuffer((previous) =>
        previous.deviceId === deviceId
          ? { deviceId, points: mergePoints(previous.points, [point]) }
          : { deviceId, points: [point] }
      );
    });

    return () => {
      active = false;
      socket.disconnect();
    };
  }, [deviceId]);

  const points = buffer.deviceId === deviceId ? buffer.points : [];

  return {
    points,
    connected,
    historyError:
      historyState.deviceId === deviceId ? historyState.error : "",
  };
}
