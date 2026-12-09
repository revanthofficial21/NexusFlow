import type { NodeProps } from '@xyflow/react';
import type { FlowNodeData } from '../../services/graphSerializer.ts';
import { BaseTelemetryNode } from './BaseTelemetryNode.tsx';
import type { CustomNodeRuntimeProps } from './SensorNode.tsx';

export function SmsAlertNode({
  id,
  data,
  selected,
}: NodeProps & { data: FlowNodeData & CustomNodeRuntimeProps }) {
  const cfg = data.config ?? {};
  return (
    <BaseTelemetryNode
      id={id}
      nodeType="smsAlert"
      selected={selected}
      title={data.label}
      trace={data.trace}
      hasError={data.hasError}
      summaryRows={[
        { label: 'Recipient', value: String(cfg.phoneNumber ?? '+15550100') },
        {
          label: 'Trigger',
          value: cfg.triggerOn === 'every_reading' ? 'Every Reading' : 'Breach Only',
        },
      ]}
      footerNote="Provider-independent SMS adapter (simulated unless configured)"
    />
  );
}
