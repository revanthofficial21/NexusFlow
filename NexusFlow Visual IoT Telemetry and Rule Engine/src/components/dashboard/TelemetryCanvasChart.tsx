import { useEffect, useRef } from 'react';
import type { StreamPacket, TelemetryReading } from '../../../shared/types.ts';

interface TelemetryCanvasChartProps {
  rawReadings: TelemetryReading[];
  processedResults: Array<{ nodeId: string; packet: StreamPacket; recordedAt: string }>;
}

export function TelemetryCanvasChart({
  rawReadings,
  processedResults,
}: TelemetryCanvasChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, rect.width);
    const height = Math.max(220, rect.height);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Background grid
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    const pad = { top: 20, right: 20, bottom: 28, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const rawSeries = rawReadings.slice(0, 40).reverse();
    const procSeries = processedResults.slice(0, 40).reverse();

    const allVals = [
      ...rawSeries.map((r) => r.value),
      ...procSeries.map((p) => p.packet.value),
    ];

    if (allVals.length === 0) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(width - pad.right, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#64748b';
      ctx.font = '12px "DM Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        'No telemetry readings yet. Start the Sensor Generator or POST to /api/telemetry.',
        width / 2,
        height / 2
      );
      return;
    }

    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = Math.max(1, maxVal - minVal);
    const yMin = minVal - span * 0.15;
    const yMax = maxVal + span * 0.15;

    // Horizontal grid & Y labels
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= 4; i++) {
      const ratio = i / 4;
      const y = pad.top + plotH * ratio;
      const labelVal = yMax - (yMax - yMin) * ratio;

      ctx.strokeStyle = '#f1f5f9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(width - pad.right, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.fillText(labelVal.toFixed(1), pad.left - 8, y);
    }

    const mapY = (v: number) =>
      pad.top + plotH - ((v - yMin) / Math.max(0.0001, yMax - yMin)) * plotH;

    // Draw raw sensor line
    if (rawSeries.length > 0) {
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      rawSeries.forEach((pt, idx) => {
        const x =
          rawSeries.length === 1
            ? pad.left + plotW / 2
            : pad.left + (idx / (rawSeries.length - 1)) * plotW;
        const y = mapY(pt.value);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      rawSeries.forEach((pt, idx) => {
        const x =
          rawSeries.length === 1
            ? pad.left + plotW / 2
            : pad.left + (idx / (rawSeries.length - 1)) * plotW;
        const y = mapY(pt.value);
        ctx.fillStyle = '#0284c7';
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Draw processed pipeline output line
    if (procSeries.length > 0) {
      ctx.strokeStyle = '#4f46e5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      procSeries.forEach((entry, idx) => {
        const x =
          procSeries.length === 1
            ? pad.left + plotW / 2
            : pad.left + (idx / (procSeries.length - 1)) * plotW;
        const y = mapY(entry.packet.value);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      procSeries.forEach((entry, idx) => {
        const x =
          procSeries.length === 1
            ? pad.left + plotW / 2
            : pad.left + (idx / (procSeries.length - 1)) * plotW;
        const y = mapY(entry.packet.value);
        ctx.fillStyle = entry.packet.breached ? '#dc2626' : '#4f46e5';
        ctx.beginPath();
        ctx.arc(x, y, entry.packet.breached ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Baseline axis label
    ctx.fillStyle = '#64748b';
    ctx.font = '11px "DM Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `Showing latest ${Math.max(rawSeries.length, procSeries.length)} samples`,
      pad.left,
      height - 8
    );
  }, [rawReadings, processedResults]);

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-sky-600" />
            Raw Sensor Stream
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-indigo-600" />
            Pipeline Output
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-red-600" />
            Threshold Breach
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-500">HTML5 Canvas</span>
      </div>
      <canvas
        ref={canvasRef}
        className="h-[230px] w-full rounded-lg border border-slate-200 bg-white"
      />
    </div>
  );
}
