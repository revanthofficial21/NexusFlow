import {
  arePortsCompatible,
  getNodeDefinition,
  validateNodeConfig,
} from '../../shared/nodeRegistry.ts';
import type {
  GraphValidationResult,
  PipelineGraph,
  SerializedEdge,
  SerializedNode,
  ValidationIssue,
} from '../../shared/types.ts';

function findCycleNodes(
  nodeIds: string[],
  adjacency: Map<string, string[]>
): string[] | null {
  const state = new Map<string, 'unvisited' | 'visiting' | 'visited'>();
  for (const id of nodeIds) {
    state.set(id, 'unvisited');
  }

  const stack: string[] = [];

  function dfs(current: string): string[] | null {
    state.set(current, 'visiting');
    stack.push(current);

    const neighbors = adjacency.get(current) ?? [];
    for (const next of neighbors) {
      const nextState = state.get(next);
      if (nextState === 'visiting') {
        const cycleStart = stack.indexOf(next);
        return [...stack.slice(cycleStart), next];
      }
      if (nextState === 'unvisited') {
        const found = dfs(next);
        if (found) {
          return found;
        }
      }
    }

    stack.pop();
    state.set(current, 'visited');
    return null;
  }

  for (const id of nodeIds) {
    if (state.get(id) === 'unvisited') {
      const cycle = dfs(id);
      if (cycle) {
        return cycle;
      }
    }
  }
  return null;
}

export function validatePipelineGraph(input: unknown): GraphValidationResult {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      valid: false,
      errors: [
        {
          code: 'INVALID_GRAPH_OBJECT',
          severity: 'error',
          message: 'Pipeline graph must be a JSON object containing nodes and edges arrays.',
        },
      ],
      warnings: [],
      topologicalOrder: [],
      sourceNodeIds: [],
      sinkNodeIds: [],
    };
  }

  const rawGraph = input as Partial<PipelineGraph>;

  if (!Array.isArray(rawGraph.nodes)) {
    errors.push({
      code: 'MISSING_NODES_ARRAY',
      severity: 'error',
      message: 'Graph must define a "nodes" array.',
    });
  }
  if (!Array.isArray(rawGraph.edges)) {
    errors.push({
      code: 'MISSING_EDGES_ARRAY',
      severity: 'error',
      message: 'Graph must define an "edges" array.',
    });
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      warnings,
      topologicalOrder: [],
      sourceNodeIds: [],
      sinkNodeIds: [],
    };
  }

  const nodes = rawGraph.nodes as SerializedNode[];
  const edges = rawGraph.edges as SerializedEdge[];

  if (nodes.length === 0) {
    errors.push({
      code: 'EMPTY_GRAPH',
      severity: 'error',
      message: 'Pipeline graph is empty. Add at least one Data Source / Sensor node.',
    });
    return {
      valid: false,
      errors,
      warnings,
      topologicalOrder: [],
      sourceNodeIds: [],
      sinkNodeIds: [],
    };
  }

  const nodeMap = new Map<string, SerializedNode>();
  const sourceNodeIds: string[] = [];
  const sinkNodeIds: string[] = [];

  for (let idx = 0; idx < nodes.length; idx++) {
    const node = nodes[idx];
    if (!node || typeof node !== 'object') {
      errors.push({
        code: 'INVALID_NODE_ENTRY',
        severity: 'error',
        message: `Node at index ${idx} is not a valid object.`,
      });
      continue;
    }

    if (typeof node.id !== 'string' || node.id.trim().length === 0) {
      errors.push({
        code: 'INVALID_NODE_ID',
        severity: 'error',
        message: `Node at index ${idx} is missing a valid string "id".`,
      });
      continue;
    }

    if (nodeMap.has(node.id)) {
      errors.push({
        code: 'DUPLICATE_NODE_ID',
        severity: 'error',
        nodeId: node.id,
        message: `Duplicate node ID "${node.id}" found.`,
      });
      continue;
    }

    if (
      !node.position ||
      typeof node.position.x !== 'number' ||
      typeof node.position.y !== 'number' ||
      !Number.isFinite(node.position.x) ||
      !Number.isFinite(node.position.y)
    ) {
      errors.push({
        code: 'INVALID_NODE_POSITION',
        severity: 'error',
        nodeId: node.id,
        message: `Node "${node.id}" must have numeric position { x, y }.`,
      });
    }

    const def = getNodeDefinition(node.type);
    if (!def) {
      errors.push({
        code: 'UNSUPPORTED_NODE_TYPE',
        severity: 'error',
        nodeId: node.id,
        message: `Unsupported node type "${String(node.type)}" on node "${node.id}".`,
      });
      continue;
    }

    nodeMap.set(node.id, node);

    if (def.category === 'source') {
      sourceNodeIds.push(node.id);
    } else if (def.category === 'sink') {
      sinkNodeIds.push(node.id);
    }

    const configErrors = validateNodeConfig(node.id, node.type, node.data?.config);
    errors.push(...configErrors);
  }

  if (sourceNodeIds.length === 0) {
    errors.push({
      code: 'MISSING_SOURCE_NODE',
      severity: 'error',
      message: 'Pipeline must include at least one Data Source / Sensor node.',
    });
  }

  const edgeIds = new Set<string>();
  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  const edgeSignatures = new Set<string>();

  for (const id of nodeMap.keys()) {
    adjacency.set(id, []);
    inDegree.set(id, 0);
    outDegree.set(id, 0);
  }

  for (let idx = 0; idx < edges.length; idx++) {
    const edge = edges[idx];
    if (!edge || typeof edge !== 'object') {
      errors.push({
        code: 'INVALID_EDGE_ENTRY',
        severity: 'error',
        message: `Edge at index ${idx} is not a valid object.`,
      });
      continue;
    }

    if (typeof edge.id !== 'string' || edge.id.trim().length === 0) {
      errors.push({
        code: 'INVALID_EDGE_ID',
        severity: 'error',
        message: `Edge at index ${idx} is missing a valid string "id".`,
      });
      continue;
    }

    if (edgeIds.has(edge.id)) {
      errors.push({
        code: 'DUPLICATE_EDGE_ID',
        severity: 'error',
        edgeId: edge.id,
        message: `Duplicate edge ID "${edge.id}" found.`,
      });
      continue;
    }
    edgeIds.add(edge.id);

    const sourceNode = nodeMap.get(edge.source);
    const targetNode = nodeMap.get(edge.target);

    if (!sourceNode) {
      errors.push({
        code: 'MISSING_EDGE_SOURCE',
        severity: 'error',
        edgeId: edge.id,
        message: `Edge "${edge.id}" references missing source node "${String(edge.source)}".`,
      });
      continue;
    }

    if (!targetNode) {
      errors.push({
        code: 'MISSING_EDGE_TARGET',
        severity: 'error',
        edgeId: edge.id,
        message: `Edge "${edge.id}" references missing target node "${String(edge.target)}".`,
      });
      continue;
    }

    if (edge.source === edge.target) {
      errors.push({
        code: 'SELF_LOOP_EDGE',
        severity: 'error',
        edgeId: edge.id,
        nodeId: edge.source,
        message: `Edge "${edge.id}" creates a self-loop on node "${edge.source}". Cycles are not allowed.`,
      });
      continue;
    }

    const compatibility = arePortsCompatible(
      sourceNode.type,
      edge.sourceHandle,
      targetNode.type,
      edge.targetHandle
    );

    if (!compatibility.compatible) {
      errors.push({
        code: 'INCOMPATIBLE_CONNECTION',
        severity: 'error',
        edgeId: edge.id,
        message: compatibility.reason ?? `Edge "${edge.id}" connects incompatible ports.`,
      });
      continue;
    }

    const sig = `${edge.source}:${edge.sourceHandle ?? 'out'}->${edge.target}:${edge.targetHandle ?? 'in'}`;
    if (edgeSignatures.has(sig)) {
      warnings.push({
        code: 'DUPLICATE_CONNECTION',
        severity: 'warning',
        edgeId: edge.id,
        message: `Duplicate connection between "${edge.source}" and "${edge.target}".`,
      });
    } else {
      edgeSignatures.add(sig);
    }

    adjacency.get(edge.source)!.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    outDegree.set(edge.source, (outDegree.get(edge.source) ?? 0) + 1);
  }

  // Topological sort (Kahn's algorithm) & Cycle detection
  const queue: string[] = [];
  const tempInDegree = new Map(inDegree);
  for (const [id, deg] of tempInDegree.entries()) {
    if (deg === 0) {
      queue.push(id);
    }
  }

  const topologicalOrder: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    topologicalOrder.push(current);
    for (const next of adjacency.get(current) ?? []) {
      const updated = (tempInDegree.get(next) ?? 1) - 1;
      tempInDegree.set(next, updated);
      if (updated === 0) {
        queue.push(next);
      }
    }
  }

  const allValidNodeIds = Array.from(nodeMap.keys());
  if (topologicalOrder.length < allValidNodeIds.length) {
    const cyclePath = findCycleNodes(allValidNodeIds, adjacency);
    errors.push({
      code: 'CYCLIC_DEPENDENCY',
      severity: 'error',
      message: cyclePath
        ? `Cyclic dependency detected: ${cyclePath.join(' -> ')}. RxJS execution requires a DAG.`
        : 'Cyclic dependency detected in pipeline graph.',
    });
  }

  // Check disconnected non-source nodes and reachability from sources
  const reachableFromSource = new Set<string>();
  const bfsQueue = [...sourceNodeIds];
  for (const srcId of sourceNodeIds) {
    reachableFromSource.add(srcId);
  }
  while (bfsQueue.length > 0) {
    const cur = bfsQueue.shift()!;
    for (const next of adjacency.get(cur) ?? []) {
      if (!reachableFromSource.has(next)) {
        reachableFromSource.add(next);
        bfsQueue.push(next);
      }
    }
  }

  for (const [id, node] of nodeMap.entries()) {
    const def = getNodeDefinition(node.type);
    if (!def) continue;

    if (def.inputs.length > 0 && (inDegree.get(id) ?? 0) === 0) {
      errors.push({
        code: 'DISCONNECTED_INPUT_NODE',
        severity: 'error',
        nodeId: id,
        message: `${def.label} (${id}) has no incoming connection from an upstream node.`,
      });
    } else if (!reachableFromSource.has(id)) {
      errors.push({
        code: 'UNREACHABLE_NODE',
        severity: 'error',
        nodeId: id,
        message: `${def.label} (${id}) is not reachable from any Data Source / Sensor node.`,
      });
    }

    if (def.category === 'source' && (outDegree.get(id) ?? 0) === 0 && nodeMap.size > 1) {
      warnings.push({
        code: 'UNUSED_SOURCE_NODE',
        severity: 'warning',
        nodeId: id,
        message: `${def.label} (${id}) has no outgoing connections.`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    topologicalOrder: errors.length === 0 ? topologicalOrder : [],
    sourceNodeIds,
    sinkNodeIds,
  };
}
