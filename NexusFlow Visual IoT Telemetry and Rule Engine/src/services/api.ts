import axios, { AxiosError } from 'axios';
import type {
  AlertSeverity,
  AlertStatus,
  AlertType,
  BenchmarkConfig,
  BenchmarkReport,
  DatabaseStatus,
  DeviceRecord,
  ExecutionLogEntry,
  GeneratorConfig,
  GeneratorStatus,
  GraphValidationResult,
  ManagedPipelineSummary,
  NodeDefinition,
  PipelineAlertRecord,
  PipelineExecutionStatus,
  PipelineGraph,
  SensorType,
  SmsProviderStatus,
  StreamPacket,
  TelemetryReading,
} from '../../shared/types.ts';

const http = axios.create({
  baseURL: '',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
  validateStatus: () => true,
});

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof AxiosError) {
    const data = err.response?.data as { error?: string } | undefined;
    return data?.error || err.message || fallback;
  }
  return err instanceof Error ? err.message : fallback;
}

export interface SystemStatusResponse {
  ok: boolean;
  backendConnected: boolean;
  timestamp: string;
  database: DatabaseStatus;
  smsProvider: SmsProviderStatus;
  pipeline: PipelineExecutionStatus;
  pipelineSummary: {
    totalPipelines: number;
    activePipelines: number;
    totalPacketsProcessed: number;
  };
  pipelines: ManagedPipelineSummary[];
  generator: GeneratorStatus;
  devices: DeviceRecord[];
  activeAlertCount: number;
  telemetryCount: number;
}

export const apiClient = {
  async getSystemStatus(): Promise<SystemStatusResponse> {
    try {
      const res = await http.get<SystemStatusResponse>('/api/system/status');
      if (res.status >= 400 || !res.data?.ok) {
        throw new Error('Failed to fetch system status.');
      }
      return res.data;
    } catch (err) {
      throw new Error(extractErrorMessage(err, 'Failed to fetch system status.'));
    }
  },

  async getNodeDefinitions(): Promise<NodeDefinition[]> {
    const res = await http.get<{ ok: boolean; nodes: NodeDefinition[] }>('/api/pipelines/nodes');
    if (res.status >= 400 || !res.data?.ok) throw new Error('Failed to load node registry.');
    return res.data.nodes;
  },

  async listPipelines(): Promise<ManagedPipelineSummary[]> {
    const res = await http.get<{ ok: boolean; pipelines: ManagedPipelineSummary[] }>('/api/pipelines');
    if (res.status >= 400 || !res.data?.ok) throw new Error('Failed to load pipelines.');
    return res.data.pipelines ?? [];
  },

  async createPipeline(graph: PipelineGraph): Promise<{
    ok: boolean;
    pipeline: ManagedPipelineSummary;
    validation: GraphValidationResult;
  }> {
    const res = await http.post<{
      ok: boolean;
      pipeline: ManagedPipelineSummary;
      validation: GraphValidationResult;
      error?: string;
    }>('/api/pipelines', { graph });
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to create pipeline.');
    }
    return res.data;
  },

  async updatePipeline(
    id: string,
    graph: PipelineGraph
  ): Promise<{
    ok: boolean;
    pipeline: ManagedPipelineSummary;
    validation?: GraphValidationResult;
  }> {
    const res = await http.put<{
      ok: boolean;
      pipeline: ManagedPipelineSummary;
      validation?: GraphValidationResult;
      error?: string;
    }>(`/api/pipelines/${encodeURIComponent(id)}`, { graph });
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to update pipeline.');
    }
    return res.data;
  },

  async deletePipeline(id: string): Promise<void> {
    const res = await http.delete<{ ok: boolean; error?: string }>(
      `/api/pipelines/${encodeURIComponent(id)}`
    );
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to delete pipeline.');
    }
  },

  async selectPipeline(id: string): Promise<ManagedPipelineSummary> {
    const res = await http.post<{ ok: boolean; pipeline: ManagedPipelineSummary; error?: string }>(
      `/api/pipelines/${encodeURIComponent(id)}/select`
    );
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to select pipeline.');
    }
    return res.data.pipeline;
  },

  async getCurrentPipeline(): Promise<{
    graph: PipelineGraph;
    status: PipelineExecutionStatus;
  }> {
    const res = await http.get<{
      ok: boolean;
      graph: PipelineGraph;
      status: PipelineExecutionStatus;
    }>('/api/pipelines/current');
    if (res.status >= 400 || !res.data?.ok) throw new Error('Failed to load current pipeline.');
    return res.data;
  },

  async validatePipeline(graph: PipelineGraph): Promise<{
    ok: boolean;
    validation: GraphValidationResult;
  }> {
    const res = await http.post<{
      ok: boolean;
      validation: GraphValidationResult;
    }>('/api/pipelines/validate', { graph });
    return res.data;
  },

  async startPipeline(graph: PipelineGraph): Promise<{
    ok: boolean;
    status: PipelineExecutionStatus;
    validation?: GraphValidationResult;
    error?: string;
  }> {
    const res = await http.post<{
      ok: boolean;
      status: PipelineExecutionStatus;
      validation?: GraphValidationResult;
      error?: string;
    }>('/api/pipelines/start', { graph });
    return res.data;
  },

  async executePipelineById(
    id: string,
    graph?: PipelineGraph
  ): Promise<{
    ok: boolean;
    status: PipelineExecutionStatus;
    validation?: GraphValidationResult;
    error?: string;
  }> {
    const res = await http.post<{
      ok: boolean;
      status: PipelineExecutionStatus;
      validation?: GraphValidationResult;
      error?: string;
    }>(`/api/pipelines/${encodeURIComponent(id)}/execute`, graph ? { graph } : {});
    return res.data;
  },

  async stopPipeline(pipelineId?: string): Promise<PipelineExecutionStatus> {
    const res = await http.post<{
      ok: boolean;
      status: PipelineExecutionStatus;
    }>('/api/pipelines/stop', pipelineId ? { pipelineId } : {});
    return res.data.status;
  },

  async resetPipeline(graph: PipelineGraph): Promise<PipelineExecutionStatus> {
    const res = await http.post<{
      ok: boolean;
      status: PipelineExecutionStatus;
    }>('/api/pipelines/reset', { graph });
    return res.data.status;
  },

  async getPipelineResults(): Promise<{
    results: Array<{ pipelineId?: string; nodeId: string; packet: StreamPacket; recordedAt: string }>;
    alerts: PipelineAlertRecord[];
  }> {
    const res = await http.get<{
      ok: boolean;
      results: Array<{ pipelineId?: string; nodeId: string; packet: StreamPacket; recordedAt: string }>;
      alerts: PipelineAlertRecord[];
    }>('/api/pipelines/results?limit=60');
    return { results: res.data?.results ?? [], alerts: res.data?.alerts ?? [] };
  },

  async getPipelineLogs(params?: {
    pipelineId?: string;
    level?: string;
    limit?: number;
  }): Promise<ExecutionLogEntry[]> {
    const res = await http.get<{ ok: boolean; logs: ExecutionLogEntry[] }>('/api/pipelines/logs', {
      params,
    });
    return res.data?.logs ?? [];
  },

  async exportPipeline(graph: PipelineGraph): Promise<PipelineGraph> {
    const res = await http.post<{ ok: boolean; graph: PipelineGraph }>('/api/pipelines/export', {
      graph,
    });
    return res.data.graph;
  },

  async importPipeline(graph: PipelineGraph): Promise<{
    ok: boolean;
    graph?: PipelineGraph;
    validation?: GraphValidationResult;
    status?: PipelineExecutionStatus;
    error?: string;
  }> {
    const res = await http.post<{
      ok: boolean;
      graph?: PipelineGraph;
      validation?: GraphValidationResult;
      status?: PipelineExecutionStatus;
      error?: string;
    }>('/api/pipelines/import', { graph });
    return res.data;
  },

  async ingestTelemetry(payload: Partial<TelemetryReading>): Promise<{
    status: number;
    ok: boolean;
    storedInDb: boolean;
    storedInMemory: boolean;
    storageBackend: 'mongodb' | 'in_memory' | 'none';
    pipelineForwarded: boolean;
    reading?: TelemetryReading;
    errors?: string[];
    error?: string;
  }> {
    const res = await http.post<{
      ok: boolean;
      storedInDb: boolean;
      storedInMemory: boolean;
      storageBackend: 'mongodb' | 'in_memory' | 'none';
      pipelineForwarded: boolean;
      reading?: TelemetryReading;
      errors?: string[];
      error?: string;
    }>('/api/telemetry', payload);
    return { status: res.status, ...res.data };
  },

  async getDbTelemetry(params: {
    deviceId?: string;
    sensorType?: string;
    limit?: number;
  }): Promise<{
    status: number;
    ok: boolean;
    source: 'mongodb' | 'in_memory';
    readings: TelemetryReading[];
    error?: string;
  }> {
    const res = await http.get<{
      ok: boolean;
      source: 'mongodb' | 'in_memory';
      readings: TelemetryReading[];
      error?: string;
    }>('/api/telemetry', { params });
    return { status: res.status, ...res.data };
  },

  async getStreamBuffer(): Promise<TelemetryReading[]> {
    const res = await http.get<{ ok: boolean; readings: TelemetryReading[] }>(
      '/api/telemetry/stream-buffer?limit=60'
    );
    return res.data?.readings ?? [];
  },

  async listDevices(): Promise<DeviceRecord[]> {
    const res = await http.get<{ ok: boolean; devices: DeviceRecord[] }>('/api/devices');
    return res.data?.devices ?? [];
  },

  async registerDevice(payload: {
    deviceId: string;
    name?: string;
    sensorType?: SensorType;
    unit?: string;
    location?: string;
  }): Promise<DeviceRecord> {
    const res = await http.post<{ ok: boolean; device: DeviceRecord; error?: string }>(
      '/api/devices',
      payload
    );
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to register device.');
    }
    return res.data.device;
  },

  async getAlerts(params?: {
    status?: AlertStatus;
    severity?: AlertSeverity;
    alertType?: AlertType;
    pipelineId?: string;
    deviceId?: string;
    limit?: number;
  }): Promise<{ alerts: PipelineAlertRecord[]; activeCount: number }> {
    const res = await http.get<{
      ok: boolean;
      alerts: PipelineAlertRecord[];
      activeCount: number;
    }>('/api/alerts', { params });
    return {
      alerts: res.data?.alerts ?? [],
      activeCount: res.data?.activeCount ?? 0,
    };
  },

  async resolveAlert(id: string, note?: string): Promise<PipelineAlertRecord> {
    const res = await http.patch<{ ok: boolean; alert: PipelineAlertRecord; error?: string }>(
      `/api/alerts/${encodeURIComponent(id)}/resolve`,
      { note }
    );
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Failed to resolve alert.');
    }
    return res.data.alert;
  },

  async startGenerator(config: Partial<GeneratorConfig>): Promise<GeneratorStatus> {
    const res = await http.post<{ ok: boolean; generator: GeneratorStatus }>(
      '/api/generator/start',
      config
    );
    return res.data.generator;
  },

  async stopGenerator(): Promise<GeneratorStatus> {
    const res = await http.post<{ ok: boolean; generator: GeneratorStatus }>('/api/generator/stop');
    return res.data.generator;
  },

  async runBenchmark(config: Partial<BenchmarkConfig>): Promise<BenchmarkReport> {
    const res = await http.post<{
      ok: boolean;
      report: BenchmarkReport;
      error?: string;
    }>('/api/benchmark/run', config);
    if (res.status >= 400 || !res.data?.ok) {
      throw new Error(res.data?.error ?? 'Benchmark failed.');
    }
    return res.data.report;
  },
};
