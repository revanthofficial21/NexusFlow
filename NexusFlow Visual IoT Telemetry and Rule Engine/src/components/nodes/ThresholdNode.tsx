import type { NodeProps } from '@xyflow/react';
import type { FlowNodeData } from '../../services/graphSerializer.ts';
import { BaseTelemetryNode } from './BaseTelemetryNode.tsx';
import type { CustomNodeRuntimeProps } from './SensorNode.tsx';

const OP_LABELS: Record<string, string> = {
  gt: '> Greater Than',
  gte: '>= Greater or Equal',
  lt: '< Less Than',
  lte: '<= Less or Equal',
  eq: '= Equal To',
};

export function ThresholdNode({
  id,
  data,
  selected,
}: NodeProps & { data: FlowNodeData & CustomNodeRuntimeProps }) {
  const cfg = data.config ?? {};
  const opLabel = OP_LABELS[String(cfg.operator ?? 'gt')] ?? '> Greater Than';
  return (
    <BaseTelemetryNode
      id={id}
      nodeType="threshold"
      selected={selected}
      title={data.label}
      trace={data.trace}
      hasError={data.hasError}
      summaryRows={[
        { label: 'Condition', value: opLabel },
        { label: 'Limit', value: String(cfg.value ?? 30) },
        { label: 'Rule', value: String(cfg.label || 'Standard') },
      ]}
    />
  );
}
