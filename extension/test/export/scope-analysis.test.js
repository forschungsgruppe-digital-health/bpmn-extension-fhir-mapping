import { BpmnModdle } from '../helpers/bpmn-moddle.js';
import { describe, expect, it } from 'vitest';
import { UNSUPPORTED_GATEWAYS, analyseScope, getGatewayRule } from '../../src/export/scope-analysis.js';

/**
 * The structuring algorithm on literal graphs: no XML, no moddle, no FHIR.
 * What the export makes of the structure is tested in `export.test.js`.
 */

/** A flow node. Gateways answer to `bpmn:Gateway` like moddle elements do. */
function node(id, type = 'bpmn:Task') {
  const types = [type, 'bpmn:FlowNode'];
  if (type.endsWith('Gateway')) types.push('bpmn:Gateway');
  return { id, $type: type, $instanceOf: candidate => types.includes(candidate) };
}

/**
 * Build a graph from `[id, type]` pairs (document order) and `'A>B'` flows
 * (named `A>B`).
 */
function graph(nodeSpecs, flowSpecs) {
  const byId = new Map(nodeSpecs.map(spec => {
    const [id, type] = [].concat(spec);
    return [id, node(id, type)];
  }));
  const flows = flowSpecs.map(spec => {
    const [source, target] = spec.split('>');
    return { id: spec, $type: 'bpmn:SequenceFlow', sourceRef: byId.get(source), targetRef: byId.get(target) };
  });
  return { nodes: [...byId.values()], flows, byId };
}

const ids = list => list.map(entry => entry.id);
const edgeNames = edges => edges.map(edge => `${edge.from.id}>${edge.to.id}`);

function analyse(nodeSpecs, flowSpecs, options = {}) {
  const { nodes, flows, byId } = graph(nodeSpecs, flowSpecs);
  const warnings = [];
  const structure = analyseScope(nodes, flows, { warn: warning => warnings.push(warning), ...options });
  return { structure, warnings, byId, flows };
}

const START = 'bpmn:StartEvent';
const END = 'bpmn:EndEvent';
const XOR = 'bpmn:ExclusiveGateway';
const AND = 'bpmn:ParallelGateway';
const OR = 'bpmn:InclusiveGateway';
const BOUNDARY = 'bpmn:BoundaryEvent';

describe('analyseScope – nodes and order', () => {
  it('runs without options and returns an empty structure for an empty scope', () => {
    const structure = analyseScope([], []);
    expect(structure.ordered).toEqual([]);
    expect(structure.roots).toEqual([]);
    expect(structure.liveEdges).toEqual([]);
    expect(structure.exceptional).toEqual([]);
    expect(structure.implicit).toEqual([]);
    expect(structure.groups.size).toBe(0);
    expect(structure.boundaryTargets.size).toBe(0);
    expect(structure.startTargets.size).toBe(0);
  });

  it('needs no collaborators: nothing is mapped, no flow has a condition, warnings are dropped', () => {
    const { nodes, flows } = graph([['S', START], 'A', 'B'], ['S>A', 'A>B', 'B>A']);
    const structure = analyseScope(nodes, flows);
    expect(ids(structure.implicit)).toEqual(['S']);
    expect(ids(structure.ordered)).toEqual(['A', 'B']);
    expect(structure.liveEdges.map(edge => edge.conditions)).toEqual([[]]);
    expect(edgeNames(structure.liveEdges)).toEqual(['A>B']); // without the flow that closes the loop
  });

  it('keeps unmapped start and end events implicit and records what follows a start event', () => {
    const { structure, warnings, byId } = analyse(
      [['S', START], 'A', 'B', ['E', END]],
      ['S>A', 'A>B', 'B>E']
    );
    expect(ids(structure.ordered)).toEqual(['A', 'B']);
    expect(ids(structure.roots)).toEqual(['A', 'B']);
    expect(ids(structure.implicit)).toEqual(['S', 'E']);
    expect(ids(structure.startTargets.get(byId.get('S')))).toEqual(['A']);
    expect(structure.startTargets.has(byId.get('E'))).toBe(false);
    expect(edgeNames(structure.liveEdges)).toEqual(['A>B']);
    expect(structure.containers.get(byId.get('A')).gateway).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it('keeps mapped start events, end events and converging gateways as nodes (injected isMapped)', () => {
    const asked = [];
    const { structure } = analyse(
      [['S', START], 'A', ['J', XOR], ['E', END]],
      ['S>A', 'A>J', 'J>E'],
      { isMapped: candidate => { asked.push(candidate.id); return candidate.id !== 'A'; } }
    );
    expect(asked).toEqual(['S', 'A', 'J', 'E']);
    expect(ids(structure.ordered)).toEqual(['S', 'A', 'J', 'E']);
    expect(structure.implicit).toEqual([]);
    expect(structure.startTargets.size).toBe(0);
    expect(structure.groups.size).toBe(0);
  });

  it('orders topologically and breaks ties by document order', () => {
    const { structure } = analyse(['D', 'C', 'B', 'A'], ['A>B', 'A>C', 'B>D', 'C>D']);
    expect(ids(structure.ordered)).toEqual(['A', 'C', 'B', 'D']);
    expect(ids(structure.roots)).toEqual(['A', 'C', 'B', 'D']);
  });

  it('reports sequence flows that leave the scope and ignores them', () => {
    const { nodes, flows } = graph(['A', 'B'], ['A>B']);
    const outside = node('X');
    const warnings = [];
    const structure = analyseScope(nodes, [
      { id: 'out', sourceRef: nodes[0], targetRef: outside },
      { id: 'in', sourceRef: outside, targetRef: nodes[1] },
      { id: 'open', sourceRef: nodes[0], targetRef: undefined },
      ...flows
    ], { warn: warning => warnings.push(warning) });
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([
      ['dangling-sequence-flow', 'out'],
      ['dangling-sequence-flow', 'in'],
      ['dangling-sequence-flow', 'open']
    ]);
    expect(edgeNames(structure.liveEdges)).toEqual(['A>B']);
  });
});

describe('analyseScope – converging gateways', () => {
  it('contracts a converging gateway and passes the conditions of the path on (injected conditionOf)', () => {
    const calls = [];
    const { structure, byId } = analyse(
      ['A', 'B', ['J', XOR], 'C'],
      ['A>J', 'B>J', 'J>C'],
      {
        conditionOf(flow, source) {
          calls.push([flow.id, source.id]);
          return flow.id === 'B>J' ? undefined : `if ${flow.id}`;
        }
      }
    );
    expect(ids(structure.ordered)).toEqual(['A', 'B', 'C']);
    expect(structure.liveEdges.map(edge => [`${edge.from.id}>${edge.to.id}`, edge.flow.id, edge.conditions, edge.direct])).toEqual([
      ['A>C', 'A>J', ['if A>J', 'if J>C'], false],
      ['B>C', 'B>J', ['if J>C'], false]
    ]);
    // the source handed to conditionOf is always the source of the flow
    for (const [flowId, sourceId] of calls) expect(flowId.split('>')[0]).toBe(sourceId);
    expect(structure.containers.get(byId.get('C')).gateway).toBeUndefined();
  });

  it('reports converging gateways of an unsupported type', () => {
    const { structure, warnings } = analyse(['A', ['J', OR], 'B'], ['A>J', 'J>B']);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['unsupported-gateway', 'J']]);
    expect(warnings[0].message).toContain('bpmn:InclusiveGateway');
    expect(edgeNames(structure.liveEdges)).toEqual(['A>B']);
    expect(UNSUPPORTED_GATEWAYS).toContain(OR);
  });

  it('ends at a cycle of converging gateways', () => {
    const { structure, warnings } = analyse(['A', ['J1', XOR], ['J2', XOR]], ['A>J1', 'J1>J2', 'J2>J1']);
    expect(ids(structure.ordered)).toEqual(['A']);
    expect(structure.liveEdges).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe('gateway table', () => {
  it('has a rule for every gateway type of BPMN', () => {
    const moddle = new BpmnModdle();
    const types = Object.values(moddle.registry.typeMap)
      .filter(({ isAbstract, superClass = [] }) => !isAbstract && superClass.includes('Gateway'))
      .map(({ name }) => name);
    const behaviors = Object.fromEntries(types.map(type => [
      type, getGatewayRule(moddle.create(type)).selectionBehavior || UNSUPPORTED_GATEWAYS.includes(type)
    ]));
    expect(behaviors).toEqual({ [XOR]: 'exactly-one', [AND]: 'all', [OR]: true, 'bpmn:ComplexGateway': true, 'bpmn:EventBasedGateway': true });
  });

  it('allows nothing for a gateway of another type, and has no rule for other elements', () => {
    expect(getGatewayRule(node('G', 'acme:VotingGateway'))).toEqual({});
    expect(getGatewayRule(node('A'))).toBeUndefined();
  });
});

describe('analyseScope – gateways and branches', () => {
  it('groups a diverging gateway, nests the branch heads and keeps the continuation outside', () => {
    const { structure, byId, warnings } = analyse(
      ['A', ['G', XOR], 'B', 'C', ['J', XOR], 'D'],
      ['A>G', 'G>B', 'G>C', 'B>J', 'C>J', 'J>D'],
      { conditionOf: flow => (flow.sourceRef.id === 'G' ? flow.id : undefined) }
    );
    const gateway = byId.get('G');
    expect([...structure.groups.keys()]).toEqual([gateway]);
    const branches = structure.groups.get(gateway);
    expect(branches.map(branch => [branch.flow.id, branch.head.id, ids(branch.nodes), branch.conditions])).toEqual([
      ['G>B', 'B', ['B'], ['G>B']],
      ['G>C', 'C', ['C'], ['G>C']]
    ]);
    expect(branches.every(branch => branch.gateway === gateway)).toBe(true);
    expect(ids(structure.roots)).toEqual(['A', 'G', 'D']);
    expect(structure.containers.get(byId.get('B'))).toBe(branches[0]);
    expect(structure.containers.get(byId.get('D'))).toBe(structure.containers.get(gateway));
    expect(structure.liveEdges.filter(edge => edge.nesting).map(edge => `${edge.from.id}>${edge.to.id}`)).toEqual(['G>B', 'G>C']);
    expect(warnings).toEqual([]);
  });

  it('puts what follows a branch head into the branch and nests gateways', () => {
    const { structure, byId } = analyse(
      [['G', AND], 'A', 'A2', ['H', XOR], 'X', 'Y', 'B'],
      ['G>A', 'A>A2', 'G>H', 'H>X', 'H>Y', 'G>B']
    );
    const [first, second, third] = structure.groups.get(byId.get('G'));
    expect(ids(first.nodes)).toEqual(['A', 'A2']);
    expect(ids(second.nodes)).toEqual(['H']);
    expect(ids(third.nodes)).toEqual(['B']);
    expect(structure.groups.get(byId.get('H')).map(branch => ids(branch.nodes))).toEqual([['X'], ['Y']]);
    expect(structure.containers.get(byId.get('X')).gateway).toBe(byId.get('H'));
    expect(ids(structure.roots)).toEqual(['G']);
  });

  it('leaves a branch without head when its flow leads to a shared node', () => {
    const { structure, byId } = analyse(
      [['G', XOR], 'A', 'B'],
      ['G>A', 'G>B', 'A>B']
    );
    const [toA, toB] = structure.groups.get(byId.get('G'));
    expect(toA.head).toBe(byId.get('A'));
    expect(toB.head).toBeUndefined();
    expect(toB.nodes).toEqual([]);
    expect(ids(structure.roots)).toEqual(['G', 'B']);
  });

  it('does not group gateways with one exit or of another type', () => {
    const { structure } = analyse(
      [['G', OR], 'A', 'B', ['P', AND], 'C'],
      ['G>A', 'G>B', 'A>P', 'B>P', 'P>C'],
      { isMapped: candidate => candidate.id === 'P' }
    );
    expect(structure.groups.size).toBe(0);
    expect(ids(structure.ordered)).toEqual(['G', 'A', 'B', 'P', 'C']);
  });

  it('reports gateways whose branches do not rejoin in one place', () => {
    const { structure, warnings, byId } = analyse(
      [['G', XOR], 'A', 'B', 'C', 'D'],
      ['G>A', 'G>B', 'A>C', 'B>C', 'A>D', 'B>D']
    );
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['unstructured-gateway', 'G']]);
    expect(warnings[0].message).toContain('(C, D)');
    expect(structure.containers.get(byId.get('C'))).toBe(structure.containers.get(byId.get('G')));
  });
});

describe('analyseScope – loops', () => {
  it('removes the flow that closes a loop and reports it', () => {
    const { structure, warnings } = analyse(
      [['S', START], 'A', 'B'],
      ['S>A', 'A>B', 'B>A']
    );
    // the structure holds the edges that are left; the removed one is in the warning
    expect(edgeNames(structure.liveEdges)).toEqual(['A>B']);
    expect(structure.liveEdges.every(edge => !edge.removed)).toBe(true);
    expect(ids(structure.ordered)).toEqual(['A', 'B']);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['loop-not-exported', 'B>A']]);
    expect(warnings[0].message).toContain('back to A');
  });

  it.each([
    ['flow order', ['S', 'Do', 'G', 'Done', 'Rework']],
    ['rework first', ['Rework', 'G', 'Done', 'Do', 'S']],
    ['reversed', ['Rework', 'Done', 'G', 'Do', 'S']]
  ])('finds the closing flow from the start event, not from the document order (%s)', (_, sequence) => {
    const types = { S: START, G: XOR };
    const { structure, warnings, byId } = analyse(
      sequence.map(id => [id, types[id] || 'bpmn:Task']),
      ['S>Do', 'Do>G', 'G>Done', 'G>Rework', 'Rework>Do']
    );
    expect(warnings.map(warning => warning.elementId)).toEqual(['Rework>Do']);
    expect(ids(structure.roots)).toEqual(['Do', 'G']);
    expect(structure.groups.get(byId.get('G')).map(branch => branch.head.id)).toEqual(['Done', 'Rework']);
  });

  it('starts at the nodes without incoming flow when there is no start event', () => {
    const { structure, warnings } = analyse(['C', 'B', 'A'], ['A>B', 'B>C', 'C>B']);
    expect(warnings.map(warning => warning.elementId)).toEqual(['C>B']);
    expect(ids(structure.ordered)).toEqual(['A', 'B', 'C']);
  });

  it('falls back to document order for a cycle without entry point', () => {
    const { structure, warnings } = analyse(['A', 'B'], ['A>B', 'B>A']);
    expect(warnings.map(warning => warning.elementId)).toEqual(['B>A']);
    expect(ids(structure.ordered)).toEqual(['A', 'B']);
    expect(structure.exceptional).toEqual([]);
  });

  it('removes a self loop', () => {
    const { structure, warnings } = analyse(['A'], ['A>A']);
    expect(structure.liveEdges).toEqual([]);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['loop-not-exported', 'A>A']]);
  });
});

describe('analyseScope – boundary events', () => {
  it('excludes boundary events, records what follows them and what only they lead to', () => {
    const { structure, warnings, byId } = analyse(
      [['S', START], 'A', 'B', ['BE', BOUNDARY], 'H', 'H2'],
      ['S>A', 'A>B', 'BE>H', 'H>H2', 'H2>B']
    );
    expect(ids(structure.ordered)).toEqual(['A', 'H', 'H2', 'B']);
    expect([...structure.boundaryTargets].map(([event, targets]) => [event.id, ids(targets)])).toEqual([['BE', ['H']]]);
    expect(ids(structure.exceptional)).toEqual(['H', 'H2']);
    expect(structure.containers.has(byId.get('BE'))).toBe(false);
    expect(warnings.map(warning => [warning.code, warning.elementId])).toEqual([['boundary-event-not-exported', 'BE']]);
  });

  it('does not call a node exceptional that the regular flow reaches too', () => {
    const { structure } = analyse(
      [['S', START], 'A', ['BE', BOUNDARY], 'H'],
      ['S>A', 'A>H', 'BE>H']
    );
    expect(ids(structure.exceptional)).toEqual([]);
  });

  it('follows a boundary event through a converging gateway and keeps a boundary event without flow', () => {
    const { structure, byId } = analyse(
      ['A', ['BE', BOUNDARY], ['BE2', BOUNDARY], ['J', XOR], 'H'],
      ['A>J', 'BE>J', 'J>H']
    );
    expect(ids(structure.boundaryTargets.get(byId.get('BE')))).toEqual(['H']);
    expect(structure.boundaryTargets.get(byId.get('BE2'))).toEqual([]);
    expect(ids(structure.exceptional)).toEqual([]);
  });
});

describe('analyseScope – warning order', () => {
  it('sends the warnings in the order of the steps', () => {
    const { nodes, flows } = graph(
      [['S', START], ['BE', BOUNDARY], 'A', ['G', XOR], 'B', 'C', 'D', 'E', ['J', OR]],
      ['S>A', 'A>G', 'G>B', 'G>C', 'B>D', 'C>D', 'B>E', 'C>E', 'B>J', 'C>J', 'J>A']
    );
    const log = [];
    analyseScope(nodes, [{ id: 'lost', sourceRef: nodes[2], targetRef: undefined }, ...flows], {
      warn: warning => log.push(`${warning.code}:${warning.elementId}`),
      conditionOf: flow => { log.push(`condition:${flow.id}`); return undefined; }
    });
    const structural = log.filter(entry => !entry.startsWith('condition:'));
    expect(structural).toEqual([
      'dangling-sequence-flow:lost',
      'boundary-event-not-exported:BE',
      'unsupported-gateway:J',
      'loop-not-exported:B>J',
      'loop-not-exported:C>J',
      'unstructured-gateway:G'
    ]);
    // conditions are asked for while the edges are built, before loops are searched
    expect(log.indexOf('condition:A>G')).toBeLessThan(log.indexOf('loop-not-exported:B>J'));
    expect(log.indexOf('condition:S>A')).toBeLessThan(log.indexOf('loop-not-exported:B>J'));
    expect(log.lastIndexOf('condition:G>B')).toBeGreaterThan(log.indexOf('loop-not-exported:C>J'));
  });
});
