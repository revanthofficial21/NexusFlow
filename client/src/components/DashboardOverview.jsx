import { useEffect, useState } from "react";
import {
  Activity,
  Thermometer,
  Droplets,
  Gauge,
  Wifi,
  WifiOff,
} from "lucide-react";
import "./DashboardOverview.css";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

export default function DashboardOverview() {
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    const fetchData = async () => {
      try {
        const response = await fetch(
          `${API_BASE}/api/telemetry/latest?deviceId=Turbine-Sensor-01&limit=8`
        );

        if (!response.ok) throw new Error("Unable to fetch telemetry");

        const data = await response.json();
        if (!data.success) throw new Error(data.message || "Request failed");

        if (active) {
          const records = data.records || [];
          setRecord(records[records.length - 1] || null);
          setError("");
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 5000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const timestamp = record?.timestamp
    ? new Date(record.timestamp).getTime()
    : 0;

  const online = timestamp > 0 && Date.now() - timestamp <= 60000;
  const readings = record?.readings || {};

  const cards = [
    {
      title: "Temperature",
      value: readings.temperature ?? "--",
      unit: "°C",
      icon: Thermometer,
      color: "#f97316",
    },
    {
      title: "Humidity",
      value: readings.humidity ?? "--",
      unit: "%",
      icon: Droplets,
      color: "#38bdf8",
    },
    {
      title: "Pressure",
      value: readings.pressure ?? "--",
      unit: "kPa",
      icon: Gauge,
      color: "#a78bfa",
    },
  ];

  return (
    <div className="overview-dashboard">
      <div className="overview-heading">
        <div>
          <span className="overview-eyebrow">NEXUSFLOW WORKSPACE</span>
          <h1>Dashboard Overview</h1>
          <p>Monitor your IoT device and live sensor activity.</p>
        </div>

        <span className={`overview-status ${online ? "online" : "offline"}`}>
          {online ? <Wifi size={16} /> : <WifiOff size={16} />}
          {online ? "Device Online" : "Device Offline"}
        </span>
      </div>

      {loading && <p>Loading telemetry data...</p>}
      {error && <p className="overview-error">{error}</p>}

      <div className="overview-stats">
        {cards.map((card) => {
          const Icon = card.icon;

          return (
            <div className="overview-card" key={card.title}>
              <div className="overview-card-top">
                <span>{card.title}</span>
                <Icon size={21} color={card.color} />
              </div>

              <h2>
                {card.value} <small>{card.unit}</small>
              </h2>

              <p>Live sensor reading</p>
            </div>
          );
        })}
      </div>

      <div className="overview-device">
        <div className="overview-device-icon">
          <Activity size={23} />
        </div>

        <div>
          <h2>Turbine Sensor - 01</h2>
          <p>
            {record?.metadata?.location || "Location unavailable"}
          </p>
          <small>
            Last reading:{" "}
            {record?.timestamp
              ? new Date(record.timestamp).toLocaleString()
              : "No data available"}
          </small>
        </div>
      </div>
    </div>
  );
}