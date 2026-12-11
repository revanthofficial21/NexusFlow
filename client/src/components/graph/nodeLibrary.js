/**
 * The nodes the canvas can create. Lives in its own module so both the canvas
 * and the overview can import it - a component file must only export components
 * for React fast refresh to work.
 */
import { Bell, Link2, Settings2, Smartphone, Thermometer, TrendingUp } from "lucide-react";

export const NODE_LIBRARY = [
  {
    type: "sensor",
    name: "Data Source",
    description: "Receive IoT sensor data",
    icon: Thermometer,
    color: "#1d4ed8",
  },
  {
    type: "average",
    name: "Moving Average",
    description: "Calculate rolling average",
    icon: TrendingUp,
    color: "#7c3aed",
  },
  {
    type: "threshold",
    name: "Threshold",
    description: "Compare sensor values",
    icon: Settings2,
    color: "#b45309",
  },
  {
    type: "alert",
    // Not "SMS Alert": the sms node below is the one that texts somebody, and two
    // palette entries with the same name were impossible to tell apart.
    name: "Alert",
    description: "Record and broadcast a rule match",
    icon: Bell,
    color: "#be123c",
  },
  {
    type: "webhook",
    name: "Webhook",
    description: "POST the value to a URL",
    icon: Link2,
    color: "#9333ea",
  },
  {
    type: "sms",
    name: "SMS Alert",
    description: "Text a phone number",
    icon: Smartphone,
    color: "#047857",
  },
];
