import type { NodeProps } from '@xyflow/react';
import type { FlowNodeData } from '../../services/graphSerializer.ts';
import { BaseTelemetryNode } from './BaseTelemetryNode.tsx';
import type { CustomNodeRuntimeProps } from './SensorNode.tsx';

export function MovingAverageNode({
  id,
  data,
  selected,
}: NodeProps & { data: FlowNodeData & CustomNodeRuntimeProps }) {
  const cfg = data.config ?? {};
  return (
    <BaseTelemetryNode
      id={id}
      nodeType="movingAverage"
      selected={selected}
      title={data.label}
      trace={data.trace}
      hasError={data.hasError}
      summaryRows={[
        { label: 'Algorithm', value: 'Rolling Mean' },
        { label: 'Window Size', value: `${String(cfg.windowSize ?? 5)} samples` },
      ]}
    />
  );
}
