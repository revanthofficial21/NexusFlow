import type {
  NodeDefinition,
  PipelineGraph,
  SupportedNodeType,
  ValidationIssue,
} from './types.ts';

const SENSOR_TYPE_OPTIONS = [
  { value: 'temperature', label: 'Temperature (°C)' },
  { value: 'humidity', label: 'Humidity (%)' },
  { value: 'pressure', label: 'Pressure (kPa)' },
  { value: 'vibration', label: 'Vibration (mm/s)' },
];

export const NODE_REGISTRY: Record<SupportedNodeType, NodeDefinition> = {
  sensor: {
    type: 'sensor',
    label: 'Data Source / Sensor',
    category: 'source',
    description: 'Subscribes to incoming IoT telemetry readings by device and sensor type.',
    inputs: [],
    outputs: [
      {
        id: 'out',
        label: 'Telemetry Out',
        dataType: 'telemetry',
      },
    ],
    defaultConfig: {
      deviceId: 'sensor-temp-01',
      sensorType: 'temperature',
      unit: '°C',
      sourceFilter: 'all',
    },
    configSchema: [
      {
        key: 'deviceId',
        label: 'Device ID (* for all)',
        type: 'string',
        required: true,
        placeholder: 'sensor-temp-01',
        helpText: 'Match exact deviceId or use * to ingest all devices.',
      },
      {
        key: 'sensorType',
        label: 'Sensor Type',
        type: 'select',
        required: true,
        options: SENSOR_TYPE_OPTIONS,
      },
      {
        key: 'unit',
        label: 'Engineering Unit',
        type: 'string',
        required: true,
        placeholder: '°C',
      },
      {
        key: 'sourceFilter',
        label: 'Source Filter',
        type: 'select',
        required: true,
        options: [
          { value: 'all', label: 'All Telemetry (Live + Generated)' },
          { value: 'physical', label: 'Physical Devices Only' },
          { value: 'generated', label: 'Generated Test Stream Only' },
        ],
      },
    ],
  },

  movingAverage: {
    type: 'movingAverage',
    label: 'Moving Average',
    category: 'transform',
    description: 'Computes a rolling arithmetic mean over the last N stream readings.',
    inputs: [
      {
        id: 'in',
        label: 'Telemetry In',
        accepts: ['telemetry', 'numeric'],
      },
    ],
    outputs: [
      {
        id: 'out',
        label: 'Averaged Out',
        dataType: 'numeric',
      },
    ],
    defaultConfig: {
      windowSize: 5,
      warmupMode: 'partial',
    },
    configSchema: [
      {
        key: 'windowSize',
        label: 'Window Size (N readings)',
        type: 'number',
        required: true,
        min: 1,
        max: 1000,
        step: 1,
        integer: true,
        helpText: 'Number of recent readings included in the rolling window (1–1000).',
      },
      {
        key: 'warmupMode',
        label: 'Warm-Up Handling',
        type: 'select',
        required: false,
        options: [
          { value: 'partial', label: 'Emit Partial Window (Immediate)' },
          { value: 'strict', label: 'Wait For Full Window (Strict)' },
        ],
        helpText: 'Emit rolling mean immediately during warm-up or wait until N samples arrive.',
      },
    ],
  },

  average: {
    type: 'average',
    label: 'Batch Average',
    category: 'transform',
    description: 'Emits the mean value every N incoming readings in tumbling batches.',
    inputs: [
      {
        id: 'in',
        label: 'Telemetry In',
        accepts: ['telemetry', 'numeric'],
      },
    ],
    outputs: [
      {
        id: 'out',
        label: 'Batch Mean Out',
        dataType: 'numeric',
      },
    ],
    defaultConfig: {
      sampleCount: 10,
    },
    configSchema: [
      {
        key: 'sampleCount',
        label: 'Batch Sample Count',
        type: 'number',
        required: true,
        min: 1,
        max: 1000,
        step: 1,
        integer: true,
        helpText: 'Number of readings buffered before emitting the batch average.',
      },
    ],
  },

  threshold: {
    type: 'threshold',
    label: 'Threshold',
    category: 'logic',
    description: 'Evaluates incoming stream values against >, <, >=, <=, or = conditions.',
    inputs: [
      {
        id: 'in',
        label: 'Value In',
        accepts: ['telemetry', 'numeric'],
      },
    ],
    outputs: [
      {
        id: 'out',
        label: 'Evaluation Out',
        dataType: 'evaluation',
      },
    ],
    defaultConfig: {
      operator: 'gt',
      value: 30,
      label: 'High Limit',
      severity: 'high',
    },
    configSchema: [
      {
        key: 'operator',
        label: 'Comparison Operator',
        type: 'select',
        required: true,
        options: [
          { value: 'gt', label: 'Greater Than (>)' },
          { value: 'gte', label: 'Greater or Equal (>=)' },
          { value: 'lt', label: 'Less Than (<)' },
          { value: 'lte', label: 'Less or Equal (<=)' },
          { value: 'eq', label: 'Equal (=)' },
        ],
      },
      {
        key: 'value',
        label: 'Threshold Value',
        type: 'number',
        required: true,
        step: 0.1,
      },
      {
        key: 'label',
        label: 'Rule Label',
        type: 'string',
        required: false,
        placeholder: 'High Temperature Guard',
      },
      {
        key: 'severity',
        label: 'Alert Severity',
        type: 'select',
        required: false,
        options: [
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'critical', label: 'Critical' },
        ],
      },
    ],
  },

  smsAlert: {
    type: 'smsAlert',
    label: 'SMS Alert',
    category: 'sink',
    description: 'Dispatches alerts via provider-independent SMS adapter (simulated mode when unconfigured) and logs to Alert Engine.',
    inputs: [
      {
        id: 'in',
        label: 'Trigger In',
        accepts: ['evaluation', 'numeric', 'telemetry'],
      },
    ],
    outputs: [],
    defaultConfig: {
      phoneNumber: '+15550100',
      messageTemplate: 'Alert: {{deviceId}} reading {{value}}{{unit}} breached limit {{threshold}}{{unit}}',
      triggerOn: 'breach_only',
      severity: '',
    },
    configSchema: [
      {
        key: 'phoneNumber',
        label: 'Recipient Phone (E.164)',
        type: 'string',
        required: true,
        placeholder: '+15550100',
      },
      {
        key: 'messageTemplate',
        label: 'Message Template',
        type: 'string',
        required: true,
        placeholder: 'Alert: {{deviceId}} at {{value}}',
      },
      {
        key: 'triggerOn',
        label: 'Trigger Mode',
        type: 'select',
        required: true,
        options: [
          { value: 'breach_only', label: 'On Threshold Breach Only' },
          { value: 'every_reading', label: 'On Every Reading' },
        ],
      },
      {
        key: 'severity',
        label: 'Alert Severity',
        type: 'select',
        required: false,
        options: [
          { value: '', label: 'Inherit from Threshold (Default: High)' },
          { value: 'low', label: 'Low' },
          { value: 'medium', label: 'Medium' },
          { value: 'high', label: 'High' },
          { value: 'critical', label: 'Critical' },
        ],
      },
    ],
    scopeNote:
      'Provider-independent SMS adapter: runs in safe Simulated Delivery mode unless SMS_WEBHOOK_URL is configured on the server.',
  },

  webhook: {
    type: 'webhook',
    label: 'Webhook',
    category: 'sink',
    description: 'Dispatches structured JSON events to an external HTTP(S) endpoint.',
    inputs: [
      {
        id: 'in',
        label: 'Event In',
        accepts: ['evaluation', 'numeric', 'telemetry'],
      },
    ],
    outputs: [],
    defaultConfig: {
      url: 'https://example.com/hooks/nexusflow',
      method: 'POST',
      triggerOn: 'breach_only',
    },
    configSchema: [
      {
        key: 'url',
        label: 'Endpoint URL',
        type: 'string',
        required: true,
        placeholder: 'https://example.com/hooks/nexusflow',
      },
      {
        key: 'method',
        label: 'HTTP Method',
        type: 'select',
        required: true,
        options: [
          { value: 'POST', label: 'POST' },
          { value: 'PUT', label: 'PUT' },
        ],
      },
      {
        key: 'triggerOn',
        label: 'Trigger Mode',
        type: 'select',
        required: true,
        options: [
          { value: 'breach_only', label: 'On Threshold Breach Only' },
          { value: 'every_reading', label: 'On Every Reading' },
        ],
      },
    ],
  },
};

export const NODE_DEFINITIONS_LIST: NodeDefinition[] = Object.values(NODE_REGISTRY);

export function isSupportedNodeType(type: unknown): type is SupportedNodeType {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(NODE_REGISTRY, type);
}

export function getNodeDefinition(type: string): NodeDefinition | undefined {
  if (!isSupportedNodeType(type)) {
    return undefined;
  }
  return NODE_REGISTRY[type];
}

export function validateNodeConfig(
  nodeId: string,
  type: string,
  config: Record<string, unknown> | undefined
): ValidationIssue[] {
  const def = getNodeDefinition(type);
  if (!def) {
    return [
      {
        code: 'UNSUPPORTED_NODE_TYPE',
        severity: 'error',
        nodeId,
        message: `Unsupported node type "${type}".`,
      },
    ];
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return [
      {
        code: 'INVALID_NODE_CONFIG',
        severity: 'error',
        nodeId,
        message: `Node "${nodeId}" (${def.label}) is missing a configuration object.`,
      },
    ];
  }

  const issues: ValidationIssue[] = [];

  for (const field of def.configSchema) {
    const raw = config[field.key];
    if (field.required && (raw === undefined || raw === null || raw === '')) {
      issues.push({
        code: 'MISSING_REQUIRED_CONFIG',
        severity: 'error',
        nodeId,
        field: field.key,
        message: `${def.label} (${nodeId}) requires "${field.label}".`,
      });
      continue;
    }

    if (raw === undefined || raw === null || raw === '') {
      continue;
    }

    if (field.type === 'number') {
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (!Number.isFinite(num)) {
        issues.push({
          code: 'INVALID_NUMBER_CONFIG',
          severity: 'error',
          nodeId,
          field: field.key,
          message: `${def.label} (${nodeId}) field "${field.label}" must be a finite number.`,
        });
        continue;
      }
      if (field.integer && !Number.isInteger(num)) {
        issues.push({
          code: 'INVALID_INTEGER_CONFIG',
          severity: 'error',
          nodeId,
          field: field.key,
          message: `${def.label} (${nodeId}) field "${field.label}" must be an integer.`,
        });
      }
      if (field.min !== undefined && num < field.min) {
        issues.push({
          code: 'CONFIG_BELOW_MIN',
          severity: 'error',
          nodeId,
          field: field.key,
          message: `${def.label} (${nodeId}) field "${field.label}" must be >= ${field.min}.`,
        });
      }
      if (field.max !== undefined && num > field.max) {
        issues.push({
          code: 'CONFIG_ABOVE_MAX',
          severity: 'error',
          nodeId,
          field: field.key,
          message: `${def.label} (${nodeId}) field "${field.label}" must be <= ${field.max}.`,
        });
      }
    }

    if (field.type === 'select' && field.options) {
      const validValues = field.options.map((o) => o.value);
      if (!validValues.includes(String(raw))) {
        issues.push({
          code: 'INVALID_SELECT_OPTION',
          severity: 'error',
          nodeId,
          field: field.key,
          message: `${def.label} (${nodeId}) field "${field.label}" has invalid value "${String(raw)}".`,
        });
      }
    }

    if (type === 'smsAlert' && field.key === 'phoneNumber') {
      const phone = String(raw).trim();
      if (!/^\+?[1-9]\d{6,14}$/.test(phone)) {
        issues.push({
          code: 'INVALID_PHONE_NUMBER',
          severity: 'error',
          nodeId,
          field: 'phoneNumber',
          message: `SMS Alert (${nodeId}) phoneNumber "${phone}" must be a valid E.164 phone number (e.g. +15550100).`,
        });
      }
    }

    if (type === 'webhook' && field.key === 'url') {
      const urlStr = String(raw).trim();
      try {
        const parsed = new URL(urlStr);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          issues.push({
            code: 'INVALID_WEBHOOK_SCHEME',
            severity: 'error',
            nodeId,
            field: 'url',
            message: `Webhook (${nodeId}) URL must use http:// or https://.`,
          });
        }
      } catch {
        issues.push({
          code: 'INVALID_WEBHOOK_URL',
          severity: 'error',
          nodeId,
          field: 'url',
          message: `Webhook (${nodeId}) URL "${urlStr}" is not a valid URL.`,
        });
      }
    }
  }

  return issues;
}

export function arePortsCompatible(
  sourceNodeType: string,
  sourceHandleId: string | null | undefined,
  targetNodeType: string,
  targetHandleId: string | null | undefined
): { compatible: boolean; reason?: string } {
  const sourceDef = getNodeDefinition(sourceNodeType);
  const targetDef = getNodeDefinition(targetNodeType);

  if (!sourceDef) {
    return { compatible: false, reason: `Unsupported source node type "${sourceNodeType}".` };
  }
  if (!targetDef) {
    return { compatible: false, reason: `Unsupported target node type "${targetNodeType}".` };
  }

  const resolvedSourceHandle = sourceHandleId ?? sourceDef.outputs[0]?.id;
  const resolvedTargetHandle = targetHandleId ?? targetDef.inputs[0]?.id;

  const sourcePort = sourceDef.outputs.find((p) => p.id === resolvedSourceHandle);
  if (!sourcePort) {
    return {
      compatible: false,
      reason: `Node "${sourceDef.label}" does not have output handle "${String(sourceHandleId ?? 'default')}".`,
    };
  }

  const targetPort = targetDef.inputs.find((p) => p.id === resolvedTargetHandle);
  if (!targetPort) {
    return {
      compatible: false,
      reason: `Node "${targetDef.label}" does not have input handle "${String(targetHandleId ?? 'default')}".`,
    };
  }

  if (
    sourcePort.dataType &&
    targetPort.accepts &&
    !targetPort.accepts.includes(sourcePort.dataType)
  ) {
    return {
      compatible: false,
      reason: `Incompatible connection: "${sourceDef.label}" outputs ${sourcePort.dataType}, but "${targetDef.label}" accepts ${targetPort.accepts.join(', ')}.`,
    };
  }

  return { compatible: true };
}

export function createDefaultPipelineGraph(): PipelineGraph {
  return {
    id: 'pipeline-default-temp-guard',
    version: '1.0.0',
    name: 'Temperature Moving Average Guard',
    nodes: [
      {
        id: 'node-sensor-1',
        type: 'sensor',
        position: { x: 60, y: 150 },
        data: {
          label: 'Data Source / Sensor',
          nodeType: 'sensor',
          config: { ...NODE_REGISTRY.sensor.defaultConfig },
        },
      },
      {
        id: 'node-ma-1',
        type: 'movingAverage',
        position: { x: 370, y: 150 },
        data: {
          label: 'Moving Average',
          nodeType: 'movingAverage',
          config: { ...NODE_REGISTRY.movingAverage.defaultConfig },
        },
      },
      {
        id: 'node-threshold-1',
        type: 'threshold',
        position: { x: 680, y: 150 },
        data: {
          label: 'Threshold',
          nodeType: 'threshold',
          config: { ...NODE_REGISTRY.threshold.defaultConfig },
        },
      },
      {
        id: 'node-sms-1',
        type: 'smsAlert',
        position: { x: 990, y: 150 },
        data: {
          label: 'SMS Alert',
          nodeType: 'smsAlert',
          config: { ...NODE_REGISTRY.smsAlert.defaultConfig },
        },
      },
    ],
    edges: [
      {
        id: 'edge-sensor-ma',
        source: 'node-sensor-1',
        target: 'node-ma-1',
        sourceHandle: 'out',
        targetHandle: 'in',
      },
      {
        id: 'edge-ma-threshold',
        source: 'node-ma-1',
        target: 'node-threshold-1',
        sourceHandle: 'out',
        targetHandle: 'in',
      },
      {
        id: 'edge-threshold-sms',
        source: 'node-threshold-1',
        target: 'node-sms-1',
        sourceHandle: 'out',
        targetHandle: 'in',
      },
    ],
  };
}
