/**
 * Control-flow structure of one BPMN scope (a process or a sub-process).
 *
 * The analysis works on BPMN and on graphs and builds no FHIR. It decides
 * which flow nodes stand for themselves, contracts converging gateways,
 * removes the sequence flows that close a loop, orders the nodes and finds
 * the gateways whose branches can be nested. `plan-definition.js` turns the
 * result into `PlanDefinition.action`.
 *
 * It is nevertheless a step of the export and not a general BPMN analysis:
 * what it contracts, removes and leaves out is the export's decision about
 * what a `PlanDefinition` can carry. That is why the table of the gateway
 * types is here, and why the warnings it sends are worded for the reader of an
 * export ("PlanDefinition cannot express loops"). The emitter reads the same
 * table and reports `unsupported-gateway` as well: here for a converging
 * gateway that is contracted, there for a diverging one that becomes a plain
 * action.
 *
 * Of a flow node it reads the type and the `id`, of a sequence flow
 * `sourceRef`, `targetRef` and the `id`. Everything else comes in through the
 * options, so the analysis also runs on literal graphs.
 *
 * @module export/scope-analysis
 */

import { is, isAny } from './bpmn-reader.js';
import { WARNING_CODES } from './warning-codes.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('./warning-codes.js').ExportWarningCode} ExportWarningCode */

/**
 * How the export treats a type of gateway.
 *
 * @typedef {object} GatewayRule - Row of the gateway table.
 * @property {'exactly-one' | 'all'} [selectionBehavior] - A diverging gateway becomes a group
 *   with this `selectionBehavior`, its branches nested. Without it the export has no encoding for
 *   the type: a converging gateway is contracted like any other join and reported by the
 *   analysis, a diverging one is exported as a plain action and reported by the emitter.
 * @property {boolean} [labelIsCondition] - Whether the label of an outgoing flow without an
 *   expression is a condition.
 */

/**
 * The gateway types of BPMN 2.0.
 *
 * @type {Readonly<Record<string, GatewayRule>>}
 */
const GATEWAYS = Object.freeze({
  'bpmn:ExclusiveGateway': { selectionBehavior: 'exactly-one', labelIsCondition: true },
  'bpmn:ParallelGateway': { selectionBehavior: 'all' },
  'bpmn:InclusiveGateway': { labelIsCondition: true },
  'bpmn:ComplexGateway': {},
  'bpmn:EventBasedGateway': {}
});

/**
 * What applies to a gateway of a type that is not in the table, for example one
 * of another moddle extension.
 *
 * @type {Readonly<GatewayRule>}
 */
const UNKNOWN_GATEWAY = Object.freeze({});

/**
 * Gateway types of BPMN 2.0 the export has no encoding for.
 *
 * @internal
 */
export const UNSUPPORTED_GATEWAYS = Object.freeze(
  Object.keys(GATEWAYS).filter(type => !GATEWAYS[type].selectionBehavior)
);

/**
 * How the export treats a gateway.
 *
 * @param {ModdleElement} node - Any BPMN element.
 * @returns {GatewayRule | undefined} The rule of its type, one that allows nothing when the type
 *   is not known; `undefined` when the element is no gateway.
 * @internal
 */
export function getGatewayRule(node) {
  const type = Object.keys(GATEWAYS).find(candidate => is(node, candidate));
  if (type) return GATEWAYS[type];
  return is(node, 'bpmn:Gateway') ? UNKNOWN_GATEWAY : undefined;
}

/** Virtual dominator of the nodes nothing leads to. */
const ROOT = Symbol('root');

/**
 * An ordering constraint between two action nodes: a sequence flow, or a path
 * through converging gateways that starts with it.
 *
 * @typedef {object} ScopeEdge - Edge of the contracted graph.
 * @property {ModdleElement} from - Source node.
 * @property {ModdleElement} to - Target node.
 * @property {ModdleElement} flow - The sequence flow that leaves `from`.
 * @property {unknown[]} conditions - Conditions of the flows on the path, in order.
 * @property {boolean} direct - `true` when `flow` leads to `to` without a gateway in between.
 * @property {boolean} removed - `true` when the edge closes a loop. Such an
 *   edge is reported as `loop-not-exported` and is not part of the result.
 * @property {boolean} nesting - `true` when the edge is expressed by nesting
 *   `to` in a branch of the gateway `from`.
 */

/**
 * One outgoing sequence flow of a group gateway.
 *
 * @typedef {object} ScopeBranch - Branch of a group gateway.
 * @property {ModdleElement} gateway - The diverging gateway.
 * @property {ModdleElement} flow - The sequence flow that opens the branch.
 * @property {ModdleElement} [head] - First node of the branch, when the flow
 *   leads to exactly one node that nothing else leads to.
 * @property {unknown[]} conditions - Condition of `flow`, if any.
 * @property {ModdleElement[]} nodes - Nodes of the branch, in order.
 */

/**
 * Result of {@link analyseScope}.
 *
 * @typedef {object} ScopeStructure - Structure of one scope.
 * @property {ModdleElement[]} ordered - Action nodes in topological order;
 *   document order breaks ties.
 * @property {ModdleElement[]} roots - The nodes outside every branch, in order.
 * @property {Map<ModdleElement, ScopeBranch[]>} groups - Branches by group gateway.
 * @property {Map<ModdleElement, { nodes: ModdleElement[], gateway?: ModdleElement }>} containers
 *   The container of every action node: a branch, or the top level (which has
 *   no `gateway`).
 * @property {ScopeEdge[]} liveEdges - Edges that do not close a loop.
 * @property {ModdleElement[]} exceptional - Nodes reached only through a boundary event.
 * @property {Map<ModdleElement, ModdleElement[]>} boundaryTargets - What
 *   follows each boundary event.
 * @property {ModdleElement[]} implicit - Start and end events that do not
 *   become a node of their own, in document order.
 * @property {Map<ModdleElement, ModdleElement[]>} startTargets - What follows
 *   each implicit start event.
 */

/**
 * Collaborators of {@link analyseScope}.
 *
 * @typedef {object} ScopeAnalysisOptions - Options of the analysis.
 * @property {(node: ModdleElement) => boolean} [isMapped] - Whether a node
 *   carries a mapping. Mapped start events, end events and converging gateways
 *   stay nodes of their own. Defaults to "never".
 * @property {(flow: ModdleElement, source: ModdleElement) => unknown} [conditionOf]
 *   Condition of a sequence flow, or `undefined`. The analysis only passes the
 *   values on. Defaults to "no condition".
 * @property {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} [warn]
 *   Receives what the structure cannot keep, in the order it is found.
 *   Defaults to dropping the warnings, for a caller that wants the structure
 *   only; the export always passes its own, so that nothing is left out
 *   without a warning.
 */

/** Outgoing sequence flows of every node; flows that leave the scope are reported. */
function indexFlows(nodes, flows, warn) {
  const nodeSet = new Set(nodes);
  /** @type {Map<ModdleElement, ModdleElement[]>} */
  const outFlows = new Map(nodes.map(node => [node, []]));
  for (const flow of flows) {
    if (!nodeSet.has(flow.sourceRef) || !nodeSet.has(flow.targetRef)) {
      warn({
        code: WARNING_CODES.DANGLING_SEQUENCE_FLOW,
        elementId: flow.id,
        message: 'The sequence flow has no source or target within its scope and is not exported.'
      });
      continue;
    }
    outFlows.get(flow.sourceRef).push(flow);
  }
  return outFlows;
}

/**
 * Sort the nodes into `action` (a node of its own), `implicit` (unmapped start
 * and end events), `join` (unmapped gateways with at most one exit) and
 * `excluded` (boundary events).
 */
function classify(nodes, outFlows, isMapped, warn) {
  const kind = new Map();
  for (const node of nodes) {
    const mapped = isMapped(node);
    if (is(node, 'bpmn:BoundaryEvent')) {
      kind.set(node, 'excluded');
      warn({
        code: WARNING_CODES.BOUNDARY_EVENT_NOT_EXPORTED,
        elementId: node.id,
        message: 'Boundary events have no PlanDefinition counterpart; the event, its attachment to the activity and its outgoing flows are not exported.'
      });
    } else if (isAny(node, ['bpmn:StartEvent', 'bpmn:EndEvent']) && !mapped) {
      kind.set(node, 'implicit');
    } else if (is(node, 'bpmn:Gateway') && outFlows.get(node).length <= 1 && !mapped) {
      kind.set(node, 'join');
      if (!getGatewayRule(node).selectionBehavior) {
        warn({
          code: WARNING_CODES.UNSUPPORTED_GATEWAY,
          elementId: node.id,
          message: `The converging ${node.$type} is not exported; its synchronisation semantics are lost.`
        });
      }
    } else {
      kind.set(node, 'action');
    }
  }
  return kind;
}

/**
 * Create the function that follows a sequence flow through converging
 * gateways to the action nodes it leads to, collecting the conditions on the
 * way.
 */
function createTargetResolver(kind, outFlows, conditionOf) {
  return function resolveTargets(flow, seen = new Set()) {
    const target = flow.targetRef;
    const condition = conditionOf(flow, flow.sourceRef);
    const own = condition ? [condition] : [];
    if (kind.get(target) === 'action') return [{ node: target, conditions: own }];
    if (kind.get(target) !== 'join' || seen.has(target)) return [];
    seen.add(target);
    return outFlows.get(target).flatMap(next => resolveTargets(next, seen).map(result => ({
      node: result.node,
      conditions: [...own, ...result.conditions]
    })));
  };
}

/** Edges between action nodes (converging gateways contracted). */
function contractEdges(actionNodes, outFlows, resolveTargets) {
  /** @type {ScopeEdge[]} */
  const edges = [];
  for (const source of actionNodes) {
    for (const flow of outFlows.get(source)) {
      for (const target of resolveTargets(flow)) {
        edges.push({
          from: source,
          to: target.node,
          flow,
          conditions: target.conditions,
          direct: flow.targetRef === target.node,
          removed: false,
          nesting: false
        });
      }
    }
  }
  return edges;
}

/**
 * Where the control flow of the scope starts: first what follows the start
 * events, then the nodes without incoming flow. What only a boundary event
 * leads to (`handlerHeads`) is not an entry point.
 */
function findEntryPoints({ nodes, actionNodes, kind, edges, flowTargets }) {
  const boundaryEvents = nodes.filter(node => is(node, 'bpmn:BoundaryEvent'));
  const boundaryTargets = new Map(boundaryEvents.map(event => [event, flowTargets(event)]));
  const handlerHeads = new Set([...boundaryTargets.values()].flat());
  const inDegree = node => edges.filter(edge => edge.to === node).length;
  const startTargets = new Map();
  const entries = [];
  for (const node of nodes) {
    if (!is(node, 'bpmn:StartEvent')) continue;
    if (kind.get(node) === 'action') {
      entries.push(node);
    } else if (kind.get(node) === 'implicit') {
      const targets = flowTargets(node);
      startTargets.set(node, targets);
      entries.push(...targets);
    }
  }
  entries.push(...actionNodes.filter(node => inDegree(node) === 0 && !handlerHeads.has(node)));
  return { entries, handlerHeads, boundaryTargets, startTargets };
}

/**
 * Loops: mark the edges that close one as `removed` and report them.
 *
 * The search starts at the entry points of the scope, so that the flow that
 * closes a loop is found by the control flow and not by the order of the
 * elements in the file: first the entry points, then what only a boundary
 * event leads to, then the rest.
 *
 * @returns {ModdleElement[]} The nodes reached only through a boundary event.
 */
function removeBackEdges({ actionNodes, outEdges, entries, handlerHeads, warn }) {
  const state = new Map();
  function visit(node) {
    state.set(node, 'open');
    for (const edge of outEdges.get(node)) {
      const targetState = state.get(edge.to);
      if (targetState === 'open') {
        edge.removed = true;
        warn({
          code: WARNING_CODES.LOOP_NOT_EXPORTED,
          elementId: edge.flow.id,
          message: `The sequence flow closes a loop (back to ${edge.to.id}). PlanDefinition cannot express loops; the ordering constraint of this flow is not exported.`
        });
      } else if (!targetState) {
        visit(edge.to);
      }
    }
    state.set(node, 'done');
  }

  for (const node of entries) if (!state.has(node)) visit(node);
  const regular = new Set(state.keys());
  // without any entry point (a cycle and nothing else) every node is regular
  const hasEntries = entries.length > 0;
  for (const node of handlerHeads) if (!state.has(node)) visit(node);
  const exceptional = hasEntries ? actionNodes.filter(node => state.has(node) && !regular.has(node)) : [];
  for (const node of actionNodes) if (!state.has(node)) visit(node);
  return exceptional;
}

/** Topological order of the (now acyclic) graph, document order as tie-breaker. */
function topologicalOrder(actionNodes, inEdges, outEdges, position) {
  const remaining = new Map(actionNodes.map(node => [node, inEdges.get(node).length]));
  const ordered = [];
  const ready = actionNodes.filter(node => remaining.get(node) === 0);
  while (ready.length) {
    ready.sort((a, b) => position.get(a) - position.get(b));
    const node = ready.shift();
    ordered.push(node);
    for (const edge of outEdges.get(node)) {
      if (edge.removed) continue;
      remaining.set(edge.to, remaining.get(edge.to) - 1);
      if (remaining.get(edge.to) === 0) ready.push(edge.to);
    }
  }
  return ordered;
}

/** Immediate dominator of every node of an acyclic graph, given in topological order. */
function immediateDominators(ordered, inEdges) {
  const idom = new Map();
  const depth = new Map([[ROOT, 0]]);
  function commonDominator(a, b) {
    let x = a;
    let y = b;
    while (x !== y) {
      if (depth.get(x) >= depth.get(y)) x = idom.get(x);
      else y = idom.get(y);
    }
    return x;
  }
  for (const node of ordered) {
    const predecessors = inEdges.get(node).map(edge => edge.from);
    const dominator = predecessors.length ? predecessors.reduce(commonDominator) : ROOT;
    idom.set(node, dominator);
    depth.set(node, depth.get(dominator) + 1);
  }
  return idom;
}

/**
 * Group gateways and their branches. A branch has a head when its flow leads
 * directly to one node that nothing else leads to; the edge to the head is
 * then marked as `nesting`.
 */
function groupGateways({ ordered, outFlows, outEdges, inEdges, conditionOf }) {
  /** @type {Map<ModdleElement, ScopeBranch[]>} */
  const groups = new Map();
  /** @type {Map<ModdleElement, ScopeBranch>} */
  const branchOfHead = new Map();
  for (const node of ordered) {
    if (!getGatewayRule(node)?.selectionBehavior) continue;
    if (outFlows.get(node).length < 2) continue;
    const branches = outFlows.get(node).map(flow => {
      const flowEdges = outEdges.get(node).filter(edge => edge.flow === flow && !edge.removed);
      const only = flowEdges.length === 1 ? flowEdges[0] : undefined;
      const head = only && only.direct && inEdges.get(only.to).length === 1 ? only.to : undefined;
      const condition = conditionOf(flow, node);
      const branch = { gateway: node, flow, head, conditions: condition ? [condition] : [], nodes: [] };
      if (head) {
        only.nesting = true;
        branchOfHead.set(head, branch);
      }
      return branch;
    });
    groups.set(node, branches);
  }
  return { groups, branchOfHead };
}

/**
 * Put every node into the container of its dominator: the branch it heads,
 * else the container its dominator is in, else the top level.
 */
function assignContainers({ ordered, idom, groups, branchOfHead }) {
  const top = { nodes: [] };
  const containers = new Map();
  for (const node of ordered) {
    const dominator = idom.get(node);
    let target;
    if (dominator === ROOT) {
      target = top;
    } else if (groups.has(dominator) && branchOfHead.get(node)?.gateway === dominator) {
      target = branchOfHead.get(node);
    } else {
      target = containers.get(dominator);
    }
    containers.set(node, target);
    target.nodes.push(node);
  }
  return { top, containers };
}

/** Report the group gateways whose branches continue in more than one place. */
function reportUnstructuredGateways({ ordered, idom, groups, branchOfHead, warn }) {
  for (const gateway of groups.keys()) {
    const continuations = ordered.filter(
      node => idom.get(node) === gateway && branchOfHead.get(node)?.gateway !== gateway
    );
    if (continuations.length > 1) {
      warn({
        code: WARNING_CODES.UNSTRUCTURED_GATEWAY,
        elementId: gateway.id,
        message: `The branches of the gateway do not rejoin in one place (${continuations.map(node => node.id).join(', ')}). The export keeps all ordering constraints, but the group does not enclose the whole branching region.`
      });
    }
  }
}

/**
 * Analyse the control flow of one scope.
 *
 * The steps, in order: index the sequence flows, classify the nodes, contract
 * the converging gateways, remove the flows that close a loop, sort
 * topologically, compute the immediate dominators, group the diverging
 * gateways with their branches, and assign every node to its container.
 * Warnings are sent to `options.warn` as the steps find them.
 *
 * @param {ModdleElement[]} nodes - The flow nodes of the scope, in document order.
 * @param {ModdleElement[]} flows - The sequence flows of the scope, in document order.
 * @param {ScopeAnalysisOptions} [options] - Collaborators.
 * @returns {ScopeStructure} The structure of the scope.
 * @internal
 */
export function analyseScope(nodes, flows, options = {}) {
  const {
    isMapped = () => false,
    conditionOf = () => undefined,
    warn = () => {}
  } = options;
  const position = new Map(nodes.map((node, index) => [node, index]));

  const outFlows = indexFlows(nodes, flows, warn);
  const kind = classify(nodes, outFlows, isMapped, warn);
  const actionNodes = nodes.filter(node => kind.get(node) === 'action');

  const resolveTargets = createTargetResolver(kind, outFlows, conditionOf);
  const flowTargets = node => [...new Set(
    outFlows.get(node).flatMap(flow => resolveTargets(flow)).map(result => result.node)
  )];

  const edges = contractEdges(actionNodes, outFlows, resolveTargets);
  const outEdges = new Map(actionNodes.map(node => [node, []]));
  for (const edge of edges) outEdges.get(edge.from).push(edge);

  const { entries, handlerHeads, boundaryTargets, startTargets } = findEntryPoints({
    nodes, actionNodes, kind, edges, flowTargets
  });
  const exceptional = removeBackEdges({ actionNodes, outEdges, entries, handlerHeads, warn });

  const liveEdges = edges.filter(edge => !edge.removed);
  const inEdges = new Map(actionNodes.map(node => [node, []]));
  for (const edge of liveEdges) inEdges.get(edge.to).push(edge);

  const ordered = topologicalOrder(actionNodes, inEdges, outEdges, position);
  const idom = immediateDominators(ordered, inEdges);
  const { groups, branchOfHead } = groupGateways({ ordered, outFlows, outEdges, inEdges, conditionOf });
  const { top, containers } = assignContainers({ ordered, idom, groups, branchOfHead });
  reportUnstructuredGateways({ ordered, idom, groups, branchOfHead, warn });

  return {
    ordered,
    roots: top.nodes,
    groups,
    containers,
    liveEdges,
    exceptional,
    boundaryTargets,
    implicit: nodes.filter(node => kind.get(node) === 'implicit'),
    startTargets
  };
}
