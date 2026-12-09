import type { NodeProps } from '@xyflow/react';
import type { FlowNodeData } from '../../services/graphSerializer.ts';
import { BaseTelemetryNode } from './BaseTelemetryNode.tsx';
import type { CustomNodeRuntimeProps } from './SensorNode.tsx';

export function WebhookNode({
  id,
  data,
  selected,
}: NodeProps & { data: FlowNodeData & CustomNodeRuntimeProps }) {
  const cfg = data.config ?? {};
  return (
    <BaseTelemetryNode
      id={id}
      nodeType="webhook"
      selected={selected}
      title={data.label}
      trace={data.trace}
      hasError={data.hasError}
      summaryRows={[
        { label: 'Method', value: String(cfg.method ?? 'POST') },
        { label: 'Endpoint', value: String(cfg.url ?? 'https://...') },
        {
          label: 'Trigger',
          value: cfg.triggerOn === 'every_reading' ? 'Every Reading' : 'Breach Only',
        },
      ]}
    />
  );
}
