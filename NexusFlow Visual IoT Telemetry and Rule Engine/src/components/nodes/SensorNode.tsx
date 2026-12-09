import type { NodeProps } from '@xyflow/react';
import type { NodeTraceSnapshot } from '../../../shared/types.ts';
import type { FlowNodeData } from '../../services/graphSerializer.ts';
import { BaseTelemetryNode } from './BaseTelemetryNode.tsx';

export interface CustomNodeRuntimeProps {
  trace?: NodeTraceSnapshot;
  hasError?: boolean;
}

export function SensorNode({
  id,
  data,
  selected,
}: NodeProps & { data: FlowNodeData & CustomNodeRuntimeProps }) {
  const cfg = data.config ?? {};
  return (
    <BaseTelemetryNode
      id={id}
      nodeType="sensor"
      selected={selected}
      title={data.label}
      trace={data.trace}
      hasError={data.hasError}
      summaryRows={[
        { label: 'Device', value: String(cfg.deviceId ?? '*') },
        { label: 'Sensor', value: String(cfg.sensorType ?? 'temperature') },
        { label: 'Unit', value: String(cfg.unit ?? '°C') },
        { label: 'Stream', value: String(cfg.sourceFilter ?? 'all') },
      ]}
    />
  );
}
