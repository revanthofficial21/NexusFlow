export type NodeCategory = 'source' | 'transform' | 'logic' | 'sink';

export type SupportedNodeType =
  | 'sensor'
  | 'movingAverage'
  | 'average'
  | 'threshold'
  | 'smsAlert'
  | 'webhook';

export type StreamDataType = 'telemetry' | 'numeric' | 'evaluation';

export type SensorType = 'temperature' | 'humidity' | 'pressure' | 'vibration';

export type TelemetrySourceKind = 'physical' | 'generated' | 'benchmark';

export interface TelemetryReading {
  id?: string;
  deviceId: string;
  sensorType: SensorType;
  value: number;
  unit: string;
  timestamp: string;
  source: TelemetrySourceKind;
  isGenerated: boolean;
  receivedAt?: string;
}

export type ThresholdOperatorKind = 'gt' | 'lt' | 'gte' | 'lte' | 'eq';

export interface StreamPacket {
  packetId: string;
  pipelineId?: string;
  pipelineName?: string;
  deviceId: string;
  sensorType: SensorType;
  unit: string;
  timestamp: string;
  source: TelemetrySourceKind;
  isGenerated: boolean;
  rawValue: number;
  value: number;
  operator?: string;
  windowSize?: number;
  sampleCount?: number;
  thresholdValue?: number;
  thresholdOperator?: ThresholdOperatorKind;
  thresholdSeverity?: AlertSeverity;
  breached?: boolean;
  evaluationStatus?: 'BREACH' | 'OK';
  evaluatedAt?: string;
  label?: string;
}

export interface NodePortDefinition {
  id: string;
  label: string;
  dataType?: StreamDataType;
  accepts?: StreamDataType[];
}

export type ConfigFieldType = 'string' | 'number' | 'select';

export interface ConfigFieldSchema {
  key: string;
  label: string;
  type: ConfigFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  options?: Array<{ value: string; label: string }>;
}

export interface NodeDefinition {
  type: SupportedNodeType;
  label: string;
  category: NodeCategory;
  description: string;
  inputs: NodePortDefinition[];
  outputs: NodePortDefinition[];
  defaultConfig: Record<string, unknown>;
  configSchema: ConfigFieldSchema[];
  scopeNote?: string;
}

export interface SerializedNodeData extends Record<string, unknown> {
  label?: string;
  nodeType?: SupportedNodeType;
  config: Record<string, unknown>;
}

export interface SerializedNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: SerializedNodeData;
}

export interface SerializedEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface PipelineGraph {
  id?: string;
  version: string;
  name: string;
  description?: string;
  exportedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  nodes: SerializedNode[];
  edges: SerializedEdge[];
}

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  nodeId?: string;
  edgeId?: string;
  field?: string;
}

export interface GraphValidationResult {
  valid: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  topologicalOrder: string[];
  sourceNodeIds: string[];
  sinkNodeIds: string[];
}

export type PipelineLifecycleState =
  | 'draft'
  | 'validated'
  | 'running'
  | 'stopped'
  | 'failed';

export interface NodeTraceSnapshot {
  pipelineId?: string;
  nodeId: string;
  nodeType: SupportedNodeType;
  processedCount: number;
  lastUpdatedAt: string;
  lastPacket: StreamPacket;
}

export type AlertType =
  | 'threshold_exceeded'
  | 'threshold_below_limit'
  | 'abnormal_telemetry'
  | 'pipeline_execution_failure';

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';

export type AlertStatus = 'active' | 'resolved';

export type AlertDeliveryMode =
  | 'simulated'
  | 'live_provider'
  | 'http_dispatched'
  | 'http_failed'
  | 'internal';

export interface PipelineAlertRecord {
  id: string;
  pipelineId: string;
  pipelineName: string;
  nodeId: string;
  sinkType: 'smsAlert' | 'webhook' | 'system';
  alertType: AlertType;
  triggeredCondition: string;
  deviceId: string;
  sensorType: SensorType;
  value: number;
  actualValue: number;
  rawValue: number;
  unit: string;
  threshold?: number;
  thresholdValue?: number;
  thresholdOperator?: ThresholdOperatorKind;
  breached: boolean;
  severity: AlertSeverity;
  status: AlertStatus;
  message: string;
  target: string;
  deliveryMode: AlertDeliveryMode;
  deliveryDetail?: string;
  timestamp: string;
  createdAt: string;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  isGenerated: boolean;
  error?: string;
}

export interface PipelineExecutionStatus {
  pipelineId: string;
  pipelineName: string;
  state: PipelineLifecycleState;
  compiledAt: string | null;
  startedAt: string | null;
  stoppedAt: string | null;
  totalPacketsProcessed: number;
  totalAlertsTriggered: number;
  activeSubscriptionCount: number;
  topologicalOrder: string[];
  lastError: string | null;
  nodeTraces: Record<string, NodeTraceSnapshot>;
}

export interface ManagedPipelineSummary {
  id: string;
  name: string;
  description?: string;
  graph: PipelineGraph;
  status: PipelineExecutionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionLogEntry {
  id: string;
  pipelineId: string;
  pipelineName: string;
  nodeId?: string;
  event:
    | 'created'
    | 'updated'
    | 'validated'
    | 'validation_failed'
    | 'compiled'
    | 'started'
    | 'stopped'
    | 'node_executed'
    | 'alert_triggered'
    | 'error';
  level: 'info' | 'warn' | 'error';
  message: string;
  details?: Record<string, unknown>;
  timestamp: string;
}

export interface DeviceRecord {
  deviceId: string;
  name: string;
  sensorTypes: SensorType[];
  lastSensorType: SensorType;
  lastValue: number | null;
  unit: string;
  lastSeen: string | null;
  readingCount: number;
  status: 'online' | 'idle' | 'registered';
  source: TelemetrySourceKind;
  location?: string;
}

export interface DatabaseStatus {
  state: 'connected' | 'not_configured' | 'disconnected' | 'connecting' | 'error';
  configured: boolean;
  dbName: string | null;
  collectionName: string;
  isTimeSeries: boolean;
  lastError: string | null;
}

export interface SmsProviderStatus {
  mode: 'simulated' | 'live_webhook';
  configured: boolean;
  description: string;
}

export interface GeneratorConfig {
  deviceId: string;
  sensorType: SensorType;
  unit: string;
  intervalMs: number;
  baseValue: number;
  variance: number;
  spikeProbability: number;
  spikeDelta: number;
}

export interface GeneratorStatus {
  running: boolean;
  config: GeneratorConfig;
  startedAt: string | null;
  generatedCount: number;
  storedInDbCount: number;
  storedInMemoryCount: number;
  pipelineForwardedCount: number;
  failedCount: number;
  lastReading: TelemetryReading | null;
  lastError: string | null;
}

export interface BenchmarkConfig {
  totalReadings: number;
  concurrency: number;
  mode: 'pipeline' | 'api_db';
  deviceIdPrefix: string;
  sensorType: SensorType;
}

export interface BenchmarkReport {
  id: string;
  mode: 'pipeline' | 'api_db';
  startedAt: string;
  completedAt: string;
  totalReadings: number;
  concurrency: number;
  successfulReadings: number;
  failedReadings: number;
  durationMs: number;
  throughputPerSec: number;
  latencyMs: {
    min: number;
    avg: number;
    p50: number;
    p95: number;
    max: number;
  };
  dbConnectedDuringRun: boolean;
  notes: string;
}
