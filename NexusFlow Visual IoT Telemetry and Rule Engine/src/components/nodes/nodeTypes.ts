import type { NodeTypes } from '@xyflow/react';
import { AverageNode } from './AverageNode.tsx';
import { MovingAverageNode } from './MovingAverageNode.tsx';
import { SensorNode } from './SensorNode.tsx';
import { SmsAlertNode } from './SmsAlertNode.tsx';
import { ThresholdNode } from './ThresholdNode.tsx';
import { WebhookNode } from './WebhookNode.tsx';

export const CUSTOM_NODE_TYPES: NodeTypes = {
  sensor: SensorNode,
  movingAverage: MovingAverageNode,
  average: AverageNode,
  threshold: ThresholdNode,
  smsAlert: SmsAlertNode,
  webhook: WebhookNode,
};
