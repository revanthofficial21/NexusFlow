import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  NODE_DEFINITIONS_LIST,
  arePortsCompatible,
  createDefaultPipelineGraph,
  getNodeDefinition,
} from '../../../shared/nodeRegistry.ts';
import type {
  GraphValidationResult,
  ManagedPipelineSummary,
  PipelineExecutionStatus,
  PipelineGraph,
  SupportedNodeType,
} from '../../../shared/types.ts';
import { apiClient } from '../../services/api.ts';
import {
  deserializePipelineGraph,
  serializePipelineGraph,
  type FlowNodeData,
} from '../../services/graphSerializer.ts';
import { CUSTOM_NODE_TYPES } from '../nodes/nodeTypes.ts';

interface RuleBuilderCanvasProps {
  pipelineStatus: PipelineExecutionStatus;
  initialGraph: PipelineGraph;
  pipelines?: ManagedPipelineSummary[];
  onStatusUpdated: (status: PipelineExecutionStatus) => void;
  onGraphSynced: (graph: PipelineGraph) => void;
  onPipelinesChanged?: (pipelines: ManagedPipelineSummary[]) => void;
}

function graphToFlowState(graph: PipelineGraph): {
  nodes: Node<FlowNodeData>[];
  edges: Edge[];
} {
  return {
    nodes: graph.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      position: n.position,
      data: {
        label: n.data?.label ?? getNodeDefinition(n.type)?.label ?? n.type,
        nodeType: (n.data?.nodeType ?? n.type) as SupportedNodeType,
        config: structuredClone(n.data?.config ?? {}),
      },
    })),
    edges: graph.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? 'out',
      targetHandle: e.targetHandle ?? 'in',
      animated: true,
    })),
  };
}

export function RuleBuilderCanvas({
  pipelineStatus,
  initialGraph,
  pipelines = [],
  onStatusUpdated,
  onGraphSynced,
  onPipelinesChanged,
}: RuleBuilderCanvasProps) {
  const [activePipelineId, setActivePipelineId] = useState<string | undefined>(initialGraph.id);
  const [initialFlow] = useState(() => graphToFlowState(initialGraph));
  const [pipelineName, setPipelineName] = useState(initialGraph.name);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<FlowNodeData>>(initialFlow.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(initialFlow.edges);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialFlow.nodes[0]?.id ?? null
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [validation, setValidation] = useState<GraphValidationResult | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const [showJsonModal, setShowJsonModal] = useState<'export' | 'import' | null>(null);
  const [jsonBuffer, setJsonBuffer] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [nodeSearchQuery, setNodeSearchQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredNodeDefinitions = useMemo(() => {
    const query = nodeSearchQuery.trim().toLowerCase();
    if (!query) return NODE_DEFINITIONS_LIST;
    return NODE_DEFINITIONS_LIST.filter(
      (def) =>
        def.label.toLowerCase().includes(query) ||
        def.type.toLowerCase().includes(query) ||
        def.category.toLowerCase().includes(query)
    );
  }, [nodeSearchQuery]);

  // Attach live trace snapshots & validation error markers into node data without losing graph state
  const errorNodeIds = useMemo(() => {
    const set = new Set<string>();
    for (const err of validation?.errors ?? []) {
      if (err.nodeId) set.add(err.nodeId);
    }
    return set;
  }, [validation]);

  const decoratedNodes = useMemo(() => {
    return nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        trace: pipelineStatus.nodeTraces[n.id],
        hasError: errorNodeIds.has(n.id),
      },
    }));
  }, [nodes, pipelineStatus.nodeTraces, errorNodeIds]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const selectedNodeDef = useMemo(
    () => (selectedNode ? getNodeDefinition(String(selectedNode.type)) : undefined),
    [selectedNode]
  );

  // Sync serialized graph outward when pipeline name/nodes/edges change
  useEffect(() => {
    const graph = serializePipelineGraph(pipelineName, nodes, edges);
    if (activePipelineId) {
      graph.id = activePipelineId;
    }
    onGraphSynced(graph);
  }, [activePipelineId, pipelineName, nodes, edges, onGraphSynced]);

  const refreshPipelineList = useCallback(async () => {
    if (!onPipelinesChanged) return;
    try {
      const list = await apiClient.listPipelines();
      onPipelinesChanged(list);
    } catch {
      // Ignore transient refresh failure
    }
  }, [onPipelinesChanged]);

  const handleSelectPipeline = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const selected = await apiClient.selectPipeline(id);
      const flow = graphToFlowState(selected.graph);
      setActivePipelineId(selected.id);
      setPipelineName(selected.name);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      setSelectedNodeId(flow.nodes[0]?.id ?? null);
      setSelectedEdgeId(null);
      setValidation(null);
      onStatusUpdated(selected.status);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to switch pipeline.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNewPipeline = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const def = createDefaultPipelineGraph();
      def.id = undefined;
      def.name = `Pipeline ${pipelines.length + 1}`;
      const res = await apiClient.createPipeline(def);
      const created = res.pipeline;
      const flow = graphToFlowState(created.graph);
      setActivePipelineId(created.id);
      setPipelineName(created.name);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      setSelectedNodeId(flow.nodes[0]?.id ?? null);
      setValidation(res.validation);
      onStatusUpdated(created.status);
      await refreshPipelineList();
      setFeedback({ type: 'success', text: `Created new pipeline "${created.name}".` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to create pipeline.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSavePipeline = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const graph = serializePipelineGraph(pipelineName, nodes, edges);
      if (activePipelineId) {
        graph.id = activePipelineId;
        const res = await apiClient.updatePipeline(activePipelineId, graph);
        onStatusUpdated(res.pipeline.status);
        if (res.validation) setValidation(res.validation);
        await refreshPipelineList();
        setFeedback({ type: 'success', text: `Saved "${res.pipeline.name}".` });
      } else {
        const res = await apiClient.createPipeline(graph);
        setActivePipelineId(res.pipeline.id);
        onStatusUpdated(res.pipeline.status);
        setValidation(res.validation);
        await refreshPipelineList();
        setFeedback({ type: 'success', text: `Saved new pipeline "${res.pipeline.name}".` });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save pipeline.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePipeline = async () => {
    if (!activePipelineId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiClient.deletePipeline(activePipelineId);
      const list = await apiClient.listPipelines();
      onPipelinesChanged?.(list);
      const next = list[0];
      if (next) {
        const flow = graphToFlowState(next.graph);
        setActivePipelineId(next.id);
        setPipelineName(next.name);
        setNodes(flow.nodes);
        setEdges(flow.edges);
        onStatusUpdated(next.status);
      }
      setFeedback({ type: 'info', text: 'Pipeline deleted.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete pipeline.',
      });
    } finally {
      setBusy(false);
    }
  };

  const isValidConnection = useCallback(
    (connection: Connection | Edge) => {
      if (!connection.source || !connection.target) return false;
      if (connection.source === connection.target) return false;
      const srcNode = nodes.find((n) => n.id === connection.source);
      const tgtNode = nodes.find((n) => n.id === connection.target);
      if (!srcNode || !tgtNode) return false;
      const res = arePortsCompatible(
        String(srcNode.type),
        connection.sourceHandle,
        String(tgtNode.type),
        connection.targetHandle
      );
      return res.compatible;
    },
    [nodes]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!isValidConnection(connection)) {
        setFeedback({
          type: 'error',
          text: 'Incompatible node ports or self-loop connection rejected.',
        });
        return;
      }
      setEdges((eds) =>
        addEdge(
          {
            ...connection,
            id: `edge-${connection.source}-${connection.target}-${Date.now()}`,
            animated: true,
          },
          eds
        )
      );
      setValidation(null);
    },
    [isValidConnection, setEdges]
  );

  const handleAddNode = (type: SupportedNodeType) => {
    const def = getNodeDefinition(type);
    if (!def) return;
    const id = `node-${type}-${Date.now().toString(36)}`;
    const offset = (nodes.length % 5) * 32;
    const newNode: Node<FlowNodeData> = {
      id,
      type,
      position: { x: 100 + offset + nodes.length * 40, y: 120 + offset },
      data: {
        label: def.label,
        nodeType: type,
        config: structuredClone(def.defaultConfig),
      },
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(id);
    setValidation(null);
    setFeedback({ type: 'info', text: `Added ${def.label} (${id}) to canvas.` });
  };

  const handleDeleteSelected = () => {
    if (selectedNodeId) {
      setNodes((prev) => prev.filter((n) => n.id !== selectedNodeId));
      setEdges((prev) =>
        prev.filter((e) => e.source !== selectedNodeId && e.target !== selectedNodeId)
      );
      setSelectedNodeId(null);
      setValidation(null);
      return;
    }
    if (selectedEdgeId) {
      setEdges((prev) => prev.filter((e) => e.id !== selectedEdgeId));
      setSelectedEdgeId(null);
      setValidation(null);
    }
  };

  const handleUpdateNodeConfig = (key: string, value: unknown) => {
    if (!selectedNodeId) return;
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== selectedNodeId) return n;
        return {
          ...n,
          data: {
            ...n.data,
            config: {
              ...(n.data?.config ?? {}),
              [key]: value,
            },
          },
        };
      })
    );
    setValidation(null);
  };

  const handleValidate = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const graph = serializePipelineGraph(pipelineName, nodes, edges);
      const res = await apiClient.validatePipeline(graph);
      setValidation(res.validation);
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `Graph validated (${res.validation.topologicalOrder.length} nodes in execution order).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: `Validation failed with ${res.validation.errors.length} error(s).`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to validate graph.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStartPipeline = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const graph = serializePipelineGraph(pipelineName, nodes, edges);
      const res = await apiClient.startPipeline(graph);
      onStatusUpdated(res.status);
      if (res.validation) {
        setValidation(res.validation);
      }
      if (res.ok) {
        setFeedback({
          type: 'success',
          text: `Pipeline compiled and running (${res.status.activeSubscriptionCount} active RxJS branch subscription(s)).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: res.error ?? 'Failed to compile and start pipeline.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Pipeline start failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStopPipeline = async () => {
    setBusy(true);
    try {
      const status = await apiClient.stopPipeline();
      onStatusUpdated(status);
      setFeedback({ type: 'info', text: 'Pipeline execution stopped and RxJS subscriptions disposed.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to stop pipeline.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleClearCanvas = async () => {
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setValidation(null);
    try {
      const emptyGraph: PipelineGraph = {
        version: '1.0.0',
        name: pipelineName,
        nodes: [],
        edges: [],
      };
      const status = await apiClient.resetPipeline(emptyGraph);
      onStatusUpdated(status);
      setFeedback({ type: 'info', text: 'Canvas cleared.' });
    } catch {
      setFeedback({ type: 'info', text: 'Canvas cleared locally.' });
    }
  };

  const handleLoadDefaultTemplate = async () => {
    const defGraph = createDefaultPipelineGraph();
    const flow = graphToFlowState(defGraph);
    setPipelineName(defGraph.name);
    setNodes(flow.nodes);
    setEdges(flow.edges);
    setSelectedNodeId(flow.nodes[0]?.id ?? null);
    setValidation(null);
    try {
      const status = await apiClient.resetPipeline(defGraph);
      onStatusUpdated(status);
      setFeedback({
        type: 'info',
        text: 'Loaded default Sensor → Moving Average → Threshold → SMS Alert pipeline.',
      });
    } catch {
      setFeedback({ type: 'info', text: 'Loaded default pipeline template.' });
    }
  };

  const handleOpenExport = async () => {
    const localGraph = serializePipelineGraph(pipelineName, nodes, edges);
    try {
      const exported = await apiClient.exportPipeline(localGraph);
      setJsonBuffer(JSON.stringify(exported, null, 2));
    } catch {
      setJsonBuffer(JSON.stringify(localGraph, null, 2));
    }
    setShowJsonModal('export');
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonBuffer], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${pipelineName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'nexusflow-pipeline'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonSubmit = async () => {
    setImportError(null);
    const parsed = deserializePipelineGraph(jsonBuffer);
    if (!parsed.ok || !parsed.graph || !parsed.nodes || !parsed.edges) {
      setImportError(parsed.error ?? 'Failed to parse pipeline JSON.');
      return;
    }

    try {
      const res = await apiClient.importPipeline(parsed.graph);
      if (res.validation) {
        setValidation(res.validation);
      }
      // Restore nodes and edges even if validation reports missing config so user can fix them visually
      setPipelineName(parsed.graph.name);
      setNodes(parsed.nodes);
      setEdges(parsed.edges);
      setSelectedNodeId(parsed.nodes[0]?.id ?? null);
      if (res.status) {
        onStatusUpdated(res.status);
      }
      setShowJsonModal(null);
      setFeedback({
        type: res.ok ? 'success' : 'error',
        text: res.ok
          ? `Imported "${parsed.graph.name}" (${parsed.nodes.length} nodes, ${parsed.edges.length} edges).`
          : `Graph restored with validation errors: ${res.error ?? 'check validation panel.'}`,
      });
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import request failed.');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setJsonBuffer(String(reader.result ?? ''));
      setImportError(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const isRunning = pipelineStatus.state === 'running';

  return (
    <div className="flex flex-col gap-4">
      {/* Workspace Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {pipelines.length > 0 && (
            <select
              aria-label="Select Pipeline"
              value={activePipelineId ?? pipelines[0]?.id ?? ''}
              onChange={(e) => void handleSelectPipeline(e.target.value)}
              className="max-w-[200px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-600 focus:outline-none"
            >
              {pipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.status.state})
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={pipelineName}
            onChange={(e) => setPipelineName(e.target.value)}
            aria-label="Pipeline Name"
            className="w-52 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
          />
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {nodes.length} nodes · {edges.length} edges
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCreateNewPipeline()}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>

          <button
            type="button"
            onClick={() => void handleSavePipeline()}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5 text-emerald-600" />
            Save
          </button>

          {pipelines.length > 1 && (
            <button
              type="button"
              onClick={() => void handleDeletePipeline()}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}

          <button
            type="button"
            onClick={handleValidate}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-600" />
            Validate Graph
          </button>

          {!isRunning ? (
            <button
              type="button"
              onClick={handleStartPipeline}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Compile &amp; Run
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopPipeline}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Execution
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>

          <button
            type="button"
            onClick={() => {
              setJsonBuffer('');
              setImportError(null);
              setShowJsonModal('import');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>

          <button
            type="button"
            onClick={handleLoadDefaultTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Default Template
          </button>

          <button
            type="button"
            onClick={handleClearCanvas}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700 hover:border-red-200 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Reset Canvas
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-lg border px-4 py-2.5 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-slate-200 bg-white text-slate-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main 3-Pane Builder */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Node Library */}
        <aside className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-3">
          <div className="mb-3">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Node Library
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Click a node type to add it to the rule canvas.
            </p>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={nodeSearchQuery}
              onChange={(e) => setNodeSearchQuery(e.target.value)}
              placeholder="Filter node types..."
              aria-label="Filter Node Library"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
            {nodeSearchQuery && (
              <button
                type="button"
                onClick={() => setNodeSearchQuery('')}
                aria-label="Clear node filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-2">
            {filteredNodeDefinitions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                No node types match &ldquo;{nodeSearchQuery.trim()}&rdquo;.
              </div>
            ) : (
              filteredNodeDefinitions.map((def) => (
                <button
                  key={def.type}
                  type="button"
                  onClick={() => handleAddNode(def.type)}
                  className="flex w-full items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3 text-left transition-colors hover:border-sky-300 hover:bg-sky-50/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        {def.label}
                      </span>
                      <span className="text-[11px] text-slate-500 capitalize">
                        · {def.category}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                      {def.description}
                    </p>
                  </div>
                  <Plus className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Center: React Flow Canvas */}
        <div className="h-[560px] overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-6">
          <ReactFlow
            nodes={decoratedNodes}
            edges={edges}
            nodeTypes={CUSTOM_NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_e, edge) => {
              setSelectedEdgeId(edge.id);
              setSelectedNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
            deleteKeyCode={['Backspace', 'Delete']}
            fitView
          >
            <Background gap={20} size={1} color="#e2e8f0" />
            <Controls />
            <MiniMap
              nodeStrokeWidth={2}
              pannable
              zoomable
              className="border border-slate-200 rounded-lg"
            />
          </ReactFlow>
        </div>

        {/* Right: Node Inspector & Validation Diagnostics */}
        <aside className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-3">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Node Configuration
              </h2>
              {(selectedNodeId || selectedEdgeId) && (
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-700 hover:bg-red-100"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              )}
            </div>

            {selectedNode && selectedNodeDef ? (
              <div className="mt-3 space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <div className="font-semibold text-slate-900">
                    {selectedNodeDef.label}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                    ID: {selectedNode.id}
                  </div>
                </div>

                {selectedNodeDef.configSchema.map((field) => {
                  const val = selectedNode.data?.config?.[field.key] ?? '';
                  return (
                    <div key={field.key}>
                      <label className="block text-xs font-medium text-slate-700">
                        {field.label}
                        {field.required ? ' *' : ''}
                      </label>
                      {field.type === 'select' && field.options ? (
                        <select
                          value={String(val)}
                          onChange={(e) => handleUpdateNodeConfig(field.key, e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        >
                          {field.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'number' ? (
                        <input
                          type="number"
                          value={val === '' ? '' : Number(val)}
                          min={field.min}
                          max={field.max}
                          step={field.step ?? 'any'}
                          onChange={(e) => {
                            const raw = e.target.value;
                            handleUpdateNodeConfig(
                              field.key,
                              raw === '' ? '' : Number(raw)
                            );
                          }}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      ) : (
                        <input
                          type="text"
                          value={String(val)}
                          placeholder={field.placeholder}
                          onChange={(e) => handleUpdateNodeConfig(field.key, e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                      )}
                      {field.helpText && (
                        <p className="mt-1 text-[11px] text-slate-500">{field.helpText}</p>
                      )}
                    </div>
                  );
                })}

                {selectedNodeDef.scopeNote && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    {selectedNodeDef.scopeNote}
                  </p>
                )}
              </div>
            ) : selectedEdgeId ? (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                Edge <span className="font-mono">{selectedEdgeId}</span> selected. Click Delete or
                press Backspace to remove this connection.
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-500">
                Select a node on the canvas to inspect or edit its parameters.
              </p>
            )}
          </div>

          {/* Backend Validation Diagnostics */}
          <div className="border-t border-slate-200 pt-3">
            <h3 className="font-display text-xs font-semibold text-slate-900">
              Validation Diagnostics
            </h3>
            {!validation ? (
              <p className="mt-1.5 text-xs text-slate-500">
                Click Validate Graph or Compile &amp; Run to check structure, ports, config, and cycles.
              </p>
            ) : validation.valid ? (
              <div className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                <div className="font-semibold">Graph Valid</div>
                <div className="mt-1 font-mono text-[11px]">
                  Order: {validation.topologicalOrder.join(' → ')}
                </div>
              </div>
            ) : (
              <ul className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                {validation.errors.map((err, idx) => (
                  <li
                    key={`${err.code}-${idx}`}
                    className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-900"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                    <div>
                      <div className="font-semibold">{err.code}</div>
                      <div>{err.message}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* JSON Export / Import Modal */}
      {showJsonModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <FileJson className="h-4 w-4 text-sky-600" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  {showJsonModal === 'export'
                    ? 'Export Pipeline Graph JSON'
                    : 'Import Pipeline Graph JSON'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowJsonModal(null)}
                className="text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>

            {showJsonModal === 'import' && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  Paste exported pipeline JSON below or upload a .json file.
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Choose .json File
                </button>
              </div>
            )}

            <textarea
              value={jsonBuffer}
              onChange={(e) => setJsonBuffer(e.target.value)}
              readOnly={showJsonModal === 'export'}
              rows={14}
              placeholder='{"version":"1.0.0","name":"My Pipeline","nodes":[...],"edges":[...]}'
              className="mt-3 w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
            />

            {importError && (
              <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                {importError}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowJsonModal(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              {showJsonModal === 'export' ? (
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700"
                >
                  Download .json
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleImportJsonSubmit}
                  className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white hover:bg-sky-700"
                >
                  Restore Pipeline Graph
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
