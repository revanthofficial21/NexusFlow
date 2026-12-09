import type { Edge, Node } from '@xyflow/react';
import { getNodeDefinition } from '../../shared/nodeRegistry.ts';
import type {
  PipelineGraph,
  SerializedEdge,
  SerializedNode,
  SupportedNodeType,
} from '../../shared/types.ts';

export interface FlowNodeData extends Record<string, unknown> {
  label: string;
  nodeType: SupportedNodeType;
  config: Record<string, unknown>;
}

export function serializePipelineGraph(
  name: string,
  nodes: Node<FlowNodeData>[],
  edges: Edge[]
): PipelineGraph {
  const serializedNodes: SerializedNode[] = nodes.map((node) => ({
    id: node.id,
    type: String(node.type ?? node.data?.nodeType ?? 'sensor'),
    position: {
      x: Math.round(node.position.x * 100) / 100,
      y: Math.round(node.position.y * 100) / 100,
    },
    data: {
      label: node.data?.label,
      nodeType: node.data?.nodeType,
      config: structuredClone(node.data?.config ?? {}),
    },
  }));

  const serializedEdges: SerializedEdge[] = edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    sourceHandle: edge.sourceHandle ?? 'out',
    targetHandle: edge.targetHandle ?? 'in',
  }));

  return {
    version: '1.0.0',
    name: name.trim() || 'Untitled Pipeline',
    exportedAt: new Date().toISOString(),
    nodes: serializedNodes,
    edges: serializedEdges,
  };
}

export function deserializePipelineGraph(rawJson: string | unknown): {
  ok: boolean;
  graph?: PipelineGraph;
  nodes?: Node<FlowNodeData>[];
  edges?: Edge[];
  error?: string;
} {
  let parsed: unknown = rawJson;
  if (typeof rawJson === 'string') {
    try {
      parsed = JSON.parse(rawJson);
    } catch (err) {
      return {
        ok: false,
        error: `Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Imported JSON must be an object with "nodes" and "edges" arrays.',
    };
  }

  const candidate = parsed as Partial<PipelineGraph>;
  if (!Array.isArray(candidate.nodes) || !Array.isArray(candidate.edges)) {
    return {
      ok: false,
      error: 'Imported graph JSON is missing required "nodes" or "edges" arrays.',
    };
  }

  const nodes: Node<FlowNodeData>[] = [];
  for (let i = 0; i < candidate.nodes.length; i++) {
    const n = candidate.nodes[i];
    if (!n || typeof n !== 'object' || typeof n.id !== 'string' || !n.id.trim()) {
      return { ok: false, error: `Node at index ${i} is missing a valid "id".` };
    }
    const def = getNodeDefinition(n.type);
    const position =
      n.position &&
      typeof n.position.x === 'number' &&
      typeof n.position.y === 'number'
        ? { x: n.position.x, y: n.position.y }
        : { x: 80 + i * 260, y: 140 };

    nodes.push({
      id: n.id,
      type: n.type,
      position,
      data: {
        label: n.data?.label ?? def?.label ?? n.type,
        nodeType: (n.data?.nodeType ?? n.type) as SupportedNodeType,
        config: structuredClone(
          n.data?.config ?? def?.defaultConfig ?? {}
        ),
      },
    });
  }

  const edges: Edge[] = [];
  for (let i = 0; i < candidate.edges.length; i++) {
    const e = candidate.edges[i];
    if (
      !e ||
      typeof e !== 'object' ||
      typeof e.id !== 'string' ||
      typeof e.source !== 'string' ||
      typeof e.target !== 'string'
    ) {
      return { ok: false, error: `Edge at index ${i} is missing id, source, or target.` };
    }
    edges.push({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? 'out',
      targetHandle: e.targetHandle ?? 'in',
      animated: true,
    });
  }

  const graph: PipelineGraph = {
    version: typeof candidate.version === 'string' ? candidate.version : '1.0.0',
    name: typeof candidate.name === 'string' ? candidate.name : 'Imported Pipeline',
    exportedAt: candidate.exportedAt,
    nodes: nodes.map((n) => ({
      id: n.id,
      type: String(n.type),
      position: n.position,
      data: n.data,
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? 'out',
      targetHandle: e.targetHandle ?? 'in',
    })),
  };

  return { ok: true, graph, nodes, edges };
}
