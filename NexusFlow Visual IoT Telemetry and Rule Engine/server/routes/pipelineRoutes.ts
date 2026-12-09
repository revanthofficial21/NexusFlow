import { Router } from 'express';
import { NODE_DEFINITIONS_LIST } from '../../shared/nodeRegistry.ts';
import type { PipelineGraph } from '../../shared/types.ts';
import { pipelineManager } from '../services/pipelineManager.ts';
import { ingestTelemetryReading } from '../services/telemetryService.ts';

export const pipelineRoutes = Router();

pipelineRoutes.get('/nodes', (_req, res) => {
  res.json({
    ok: true,
    nodes: NODE_DEFINITIONS_LIST,
  });
});

pipelineRoutes.get('/current', (_req, res) => {
  res.json({
    ok: true,
    graph: pipelineManager.getCurrentGraph(),
    status: pipelineManager.getStatus(),
  });
});

pipelineRoutes.get('/status', (_req, res) => {
  res.json({
    ok: true,
    status: pipelineManager.getStatus(),
    aggregate: pipelineManager.getAggregateStats(),
  });
});

pipelineRoutes.get('/results', (req, res) => {
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50;
  const pipelineId =
    typeof req.query.pipelineId === 'string' ? req.query.pipelineId : undefined;
  const safeLimit = Number.isFinite(limit) ? limit : 50;
  res.json({
    ok: true,
    results: pipelineManager.getResults(safeLimit, pipelineId),
    alerts: pipelineManager.getAlerts(safeLimit, pipelineId),
  });
});

pipelineRoutes.get('/logs', (req, res) => {
  const pipelineId =
    typeof req.query.pipelineId === 'string' ? req.query.pipelineId : undefined;
  const level = typeof req.query.level === 'string' ? req.query.level : undefined;
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
  const logs = pipelineManager.getLogs({
    pipelineId,
    level,
    limit: Number.isFinite(limit) ? limit : 100,
  });
  res.json({
    ok: true,
    count: logs.length,
    logs,
  });
});

pipelineRoutes.post('/validate', (req, res) => {
  const graph = req.body?.graph ?? req.body;
  const validation = pipelineManager.validate(graph);
  res.status(validation.valid ? 200 : 400).json({
    ok: validation.valid,
    validation,
  });
});

pipelineRoutes.post('/compile', (req, res) => {
  const graph = (req.body?.graph ?? req.body) as PipelineGraph;
  const outcome = pipelineManager.compile(graph);
  if (!outcome.ok) {
    res.status(400).json({
      ok: false,
      validation: outcome.validation,
      error: outcome.validation.errors[0]?.message ?? 'Graph validation failed.',
    });
    return;
  }
  res.json({
    ok: true,
    validation: outcome.validation,
    compiledAt: outcome.compiled?.compiledAt,
    topologicalOrder: outcome.compiled?.topologicalOrder,
  });
});

pipelineRoutes.post('/start', (req, res) => {
  const graph = req.body?.graph ?? (req.body?.nodes ? req.body : undefined);
  const result = pipelineManager.start(graph as PipelineGraph | undefined);
  if (!result.ok) {
    res.status(400).json({
      ok: false,
      status: result.status,
      validation: result.validation,
      error: result.error,
    });
    return;
  }
  res.json({
    ok: true,
    status: result.status,
  });
});

pipelineRoutes.post('/stop', (req, res) => {
  const pipelineId =
    typeof req.body?.pipelineId === 'string' ? req.body.pipelineId : undefined;
  const status = pipelineManager.stop(pipelineId);
  res.json({
    ok: true,
    status,
  });
});

pipelineRoutes.post('/reset', (req, res) => {
  const graph = (req.body?.graph ?? req.body) as PipelineGraph;
  const status = pipelineManager.resetToDraft(graph);
  res.json({
    ok: true,
    status,
  });
});

pipelineRoutes.post('/export', (req, res) => {
  const graph = (req.body?.graph ?? pipelineManager.getCurrentGraph()) as PipelineGraph;
  const exported: PipelineGraph = {
    id: graph.id,
    version: graph.version || '1.0.0',
    name: graph.name || 'Untitled Pipeline',
    exportedAt: new Date().toISOString(),
    nodes: graph.nodes ?? [],
    edges: graph.edges ?? [],
  };
  res.json({
    ok: true,
    graph: exported,
  });
});

pipelineRoutes.post('/import', (req, res) => {
  const graph = req.body?.graph ?? req.body;
  const validation = pipelineManager.validate(graph);
  if (!validation.valid) {
    res.status(400).json({
      ok: false,
      validation,
      error: validation.errors[0]?.message ?? 'Imported graph is invalid.',
    });
    return;
  }
  res.json({
    ok: true,
    graph: pipelineManager.getCurrentGraph(),
    validation,
    status: pipelineManager.getStatus(),
  });
});

pipelineRoutes.post('/inject', async (req, res, next) => {
  try {
    const outcome = await ingestTelemetryReading(req.body, {
      forwardToPipeline: true,
      skipDbWrite: true,
    });
    if (!outcome.ok) {
      res.status(outcome.statusCode).json(outcome);
      return;
    }
    res.json({
      ok: true,
      reading: outcome.reading,
      pipelineForwarded: true,
      storedInDb: false,
    });
  } catch (err) {
    next(err);
  }
});

// Multi-pipeline CRUD & per-pipeline lifecycle controls (Week 3)
pipelineRoutes.get('/', (_req, res) => {
  const pipelines = pipelineManager.listPipelines();
  res.json({
    ok: true,
    count: pipelines.length,
    pipelines,
  });
});

pipelineRoutes.post('/', (req, res) => {
  const graph = (req.body?.graph ?? req.body) as PipelineGraph;
  if (!graph || typeof graph !== 'object' || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    res.status(400).json({
      ok: false,
      error: 'Pipeline payload must include nodes and edges arrays.',
    });
    return;
  }
  const created = pipelineManager.createPipeline(graph);
  res.status(201).json({
    ok: true,
    pipeline: created.pipeline,
    validation: created.validation,
  });
});

pipelineRoutes.get('/:id', (req, res) => {
  const pipeline = pipelineManager.getPipeline(req.params.id);
  if (!pipeline) {
    res.status(404).json({ ok: false, error: `Pipeline "${req.params.id}" not found.` });
    return;
  }
  res.json({ ok: true, pipeline });
});

pipelineRoutes.put('/:id', (req, res) => {
  const graph = (req.body?.graph ?? req.body) as PipelineGraph;
  if (!graph || typeof graph !== 'object' || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    res.status(400).json({
      ok: false,
      error: 'Pipeline payload must include nodes and edges arrays.',
    });
    return;
  }
  const updated = pipelineManager.updatePipeline(req.params.id, graph);
  if (!updated.ok) {
    res.status(404).json({ ok: false, error: updated.error });
    return;
  }
  res.json({
    ok: true,
    pipeline: updated.pipeline,
    validation: updated.validation,
  });
});

pipelineRoutes.delete('/:id', (req, res) => {
  const deleted = pipelineManager.deletePipeline(req.params.id);
  if (!deleted.ok) {
    res.status(404).json({ ok: false, error: deleted.error });
    return;
  }
  res.json({ ok: true });
});

pipelineRoutes.post('/:id/select', (req, res) => {
  const selected = pipelineManager.selectActivePipeline(req.params.id);
  if (!selected) {
    res.status(404).json({ ok: false, error: `Pipeline "${req.params.id}" not found.` });
    return;
  }
  res.json({ ok: true, pipeline: selected });
});

pipelineRoutes.post('/:id/validate', (req, res) => {
  const existing = pipelineManager.getPipeline(req.params.id);
  const graph = req.body?.graph ?? existing?.graph;
  if (!graph) {
    res.status(404).json({ ok: false, error: `Pipeline "${req.params.id}" not found.` });
    return;
  }
  const validation = pipelineManager.validate(graph, req.params.id);
  res.status(validation.valid ? 200 : 400).json({
    ok: validation.valid,
    validation,
  });
});

function handleExecuteById(
  req: { params: { id: string }; body?: { graph?: PipelineGraph } },
  res: {
    status: (code: number) => { json: (body: unknown) => void };
    json: (body: unknown) => void;
  }
) {
  const existing = pipelineManager.getPipeline(req.params.id);
  const graph = req.body?.graph ?? existing?.graph;
  if (!graph) {
    res.status(404).json({ ok: false, error: `Pipeline "${req.params.id}" not found.` });
    return;
  }
  const result = pipelineManager.start(graph, req.params.id);
  if (!result.ok) {
    res.status(400).json({
      ok: false,
      status: result.status,
      validation: result.validation,
      error: result.error,
    });
    return;
  }
  res.json({
    ok: true,
    status: result.status,
  });
}

pipelineRoutes.post('/:id/execute', handleExecuteById);
pipelineRoutes.post('/:id/start', handleExecuteById);

pipelineRoutes.post('/:id/stop', (req, res) => {
  const existing = pipelineManager.getPipeline(req.params.id);
  if (!existing) {
    res.status(404).json({ ok: false, error: `Pipeline "${req.params.id}" not found.` });
    return;
  }
  const status = pipelineManager.stop(req.params.id);
  res.json({ ok: true, status });
});

pipelineRoutes.get('/:id/logs', (req, res) => {
  const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 100;
  const logs = pipelineManager.getLogs({
    pipelineId: req.params.id,
    limit: Number.isFinite(limit) ? limit : 100,
  });
  res.json({
    ok: true,
    count: logs.length,
    logs,
  });
});
