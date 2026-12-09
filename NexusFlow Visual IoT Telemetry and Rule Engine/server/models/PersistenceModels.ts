import mongoose from 'mongoose';

const pipelineDocSchema = new mongoose.Schema(
  {
    pipelineId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    description: { type: String, default: '' },
    graph: { type: mongoose.Schema.Types.Mixed, required: true },
    state: { type: String, default: 'draft' },
    createdAt: { type: Date, default: () => new Date() },
    updatedAt: { type: Date, default: () => new Date() },
  },
  { versionKey: false }
);

const alertDocSchema = new mongoose.Schema(
  {
    alertId: { type: String, required: true, unique: true, index: true },
    pipelineId: { type: String, required: true, index: true },
    pipelineName: { type: String, required: true },
    nodeId: { type: String, required: true },
    sinkType: { type: String, required: true },
    alertType: { type: String, required: true, index: true },
    triggeredCondition: { type: String, required: true },
    deviceId: { type: String, required: true, index: true },
    sensorType: { type: String, required: true },
    value: { type: Number, required: true },
    actualValue: { type: Number, required: true },
    rawValue: { type: Number, required: true },
    unit: { type: String, default: '' },
    threshold: { type: Number },
    thresholdOperator: { type: String },
    breached: { type: Boolean, default: true },
    severity: { type: String, default: 'high', index: true },
    status: { type: String, default: 'active', index: true },
    message: { type: String, required: true },
    target: { type: String, default: '' },
    deliveryMode: { type: String, default: 'simulated' },
    deliveryDetail: { type: String },
    timestamp: { type: Date, default: () => new Date(), index: true },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: null },
    isGenerated: { type: Boolean, default: false },
    error: { type: String },
  },
  { versionKey: false }
);

const executionLogDocSchema = new mongoose.Schema(
  {
    logId: { type: String, required: true, unique: true, index: true },
    pipelineId: { type: String, required: true, index: true },
    pipelineName: { type: String, required: true },
    nodeId: { type: String },
    event: { type: String, required: true },
    level: { type: String, required: true, index: true },
    message: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed },
    timestamp: { type: Date, default: () => new Date(), index: true },
  },
  { versionKey: false }
);

export function getPipelineModel() {
  return (
    mongoose.models.NexusPipeline ||
    mongoose.model('NexusPipeline', pipelineDocSchema, 'pipelines')
  );
}

export function getAlertModel() {
  return (
    mongoose.models.NexusAlert ||
    mongoose.model('NexusAlert', alertDocSchema, 'alerts')
  );
}

export function getExecutionLogModel() {
  return (
    mongoose.models.NexusExecutionLog ||
    mongoose.model('NexusExecutionLog', executionLogDocSchema, 'execution_logs')
  );
}
