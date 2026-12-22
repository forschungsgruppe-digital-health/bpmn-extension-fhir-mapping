/**
 * BPMN process → FHIR `PlanDefinition` (plus generated `ActivityDefinition`s).
 *
 * The correspondence rules and their sources are documented in
 * `docs/export.md`. In short:
 *
 * - process → `PlanDefinition` of type `workflow-definition`;
 * - flow node → `action`; none start and end events are implicit;
 * - sequence flow → `relatedAction` with relationship `before-start` on the
 *   source action;
 * - diverging exclusive / parallel gateway → group action with
 *   `selectionBehavior` `exactly-one` / `all`, its branches nested;
 * - converging gateway → implicit;
 * - sub-process → nested actions;
 * - `fm:` mappings → `definitionCanonical`, `ActivityDefinition`, `input` or
 *   `output`, by workflow pattern and role.
 *
 * Everything the rules do not cover is reported as a warning.
 *
 * @module export/plan-definition
 */

import {
  clean,
  getDocumentation,
  is,
  isAny,
  readMappings,
  readTerminologyAnnotations
} from './bpmn-reader.js';
import {
  EXPORT_EXTENSION_URLS,
  buildActivityDefinition,
  buildDataRequirement,
  isFhirDateTime
} from './mapping-translation.js';
import { createIdRegistry } from './ids.js';
import { getRoleDirection } from '../core/roles.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */

const PLAN_DEFINITION_TYPE = Object.freeze({
  system: 'http://terminology.hl7.org/CodeSystem/plan-definition-type',
  code: 'workflow-definition',
  display: 'Workflow Definition'
});

const ROOT = Symbol('root');

const UNSUPPORTED_GATEWAYS = ['bpmn:InclusiveGateway', 'bpmn:ComplexGateway', 'bpmn:EventBasedGateway'];

function shortType(element) {
  return element.$type;
}

/**
 * Build the `PlanDefinition` of one process.
 *
 * @param {ModdleElement} process - `bpmn:Process`.
 * @param {object} env - Export environment (see `export/index.js`).
 * @returns {{ planDefinition: object, activityDefinitions: object[] }} Generated resources.
 * @internal
 */
export function buildPlanDefinition(process, env) {
  const { release, warn } = env;
  const actionId = createIdRegistry();
  const activityDefinitions = [];
  const actors = [];
  const id = env.resourceId('PlanDefinition', env.sourceId(process));

  // ── lanes ────────────────────────────────────────────────

  /** @type {Map<ModdleElement, object[]>} */
  const participantsByNode = new Map();

  function readLane(lane, inherited = []) {
    const name = clean(lane.name);
    const types = [];
    for (const mapping of readMappings(lane)) {
      const resolved = env.patternOf(mapping);
      const code = resolved.type && release.participantTypes[resolved.type];
      if (code) {
        types.push(code);
      } else {
        warn({
          code: 'mapping-not-exported',
          elementId: lane.id,
          message: `Lane mapping ${mapping.id || '(no id)'} (${resolved.type || 'no type'}) is not a participant type of FHIR ${release.release} and is not exported.`
        });
      }
    }
    env.consumed.add(lane);

    let participants;
    if (release.hasActors) {
      const actorId = actionId(env.sourceId(lane));
      const option = types.length
        ? types.map(type => ({ type, role: name ? { text: name } : undefined }))
        : [{ role: { text: name || lane.id } }];
      actors.push({ id: actorId, title: name, option });
      participants = [{ actorId }];
    } else if (types.length) {
      participants = types.map(type => ({ type, role: name ? { text: name } : undefined }));
    } else {
      // A nested lane without a participant type of its own keeps the
      // participants of the enclosing lane.
      warn({
        code: 'lane-not-exported',
        elementId: lane.id,
        message: inherited.length
          ? `Lane "${name || lane.id}" is not exported: in FHIR ${release.release} action.participant requires a type. Its flow nodes get the participant of the enclosing lane. Map the lane to Patient, Practitioner, RelatedPerson or Device, or export as R5.`
          : `Lane "${name || lane.id}" is not exported: in FHIR ${release.release} action.participant requires a type. Map the lane to Patient, Practitioner, RelatedPerson or Device, or export as R5.`
      });
      participants = inherited;
    }

    // The innermost lane that lists a flow node decides; child lanes are read
    // after their parent and overwrite its entry.
    for (const node of lane.flowNodeRef || []) {
      participantsByNode.set(node, participants);
    }
    for (const child of lane.childLaneSet?.lanes || []) readLane(child, participants);
  }

  for (const laneSet of process.laneSets || []) {
    for (const lane of laneSet.lanes || []) readLane(lane);
  }

  // ── shared helpers ───────────────────────────────────────

  function traceExtensions(element) {
    const extension = [];
    if (!release.hasLinkId && clean(element.id)) {
      extension.push({ url: release.xver.linkId, valueString: element.id });
    }
    extension.push({ url: EXPORT_EXTENSION_URLS.elementType, valueCode: shortType(element) });
    return extension;
  }

  function newAction(element) {
    return {
      id: actionId(env.sourceId(element)),
      extension: traceExtensions(element),
      linkId: release.hasLinkId ? clean(element.id) : undefined,
      title: clean(element.name),
      description: undefined,
      code: undefined,
      trigger: [],
      condition: [],
      input: [],
      output: [],
      relatedAction: [],
      participant: [],
      groupingBehavior: undefined,
      selectionBehavior: undefined,
      definitionCanonical: undefined,
      action: []
    };
  }

  function wrapRequirement(requirement, direction, label) {
    if (release.wrapsDataRequirement) {
      return { title: label, requirement };
    }
    if (label) {
      const url = direction === 'input' ? release.xver.inputTitle : release.xver.outputTitle;
      requirement.extension.push({ url, valueString: label });
    }
    return requirement;
  }

  /**
   * An uninterpreted condition. In releases whose XML schema enumerates
   * `Expression.language`, any other media type is written as an extension on
   * the (value-less) `language` element.
   */
  function expressionOf(language, text, description) {
    const allowed = release.expressionLanguages;
    if (!allowed || allowed.includes(language)) {
      return { description, language, expression: text };
    }
    return {
      description,
      _language: { extension: [{ url: EXPORT_EXTENSION_URLS.expressionLanguage, valueCode: language }] },
      expression: text
    };
  }

  function conditionOf(flow, source) {
    const expression = flow.conditionExpression;
    const body = clean(expression?.body);
    const name = clean(flow.name);
    if (body) {
      const language = clean(expression.language);
      const isMediaType = Boolean(language) && /^[a-z]+\/[A-Za-z0-9.+-]+$/.test(language);
      if (language && !isMediaType) {
        warn({
          code: 'expression-language-not-exported',
          elementId: flow.id,
          message: `The condition expression names the language "${language}", which is not a media type. It is not exported; the expression is written with the language ${env.expressionLanguage} (option expressionLanguage).`
        });
      }
      const mediaType = isMediaType ? language : env.expressionLanguage;
      return { kind: 'applicability', expression: expressionOf(mediaType, body, name) };
    }
    if (name && isAny(source, ['bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway'])) {
      return { kind: 'applicability', expression: expressionOf('text/plain', name) };
    }
    return undefined;
  }

  function triggersOf(event) {
    const triggers = [];
    for (const definition of event.eventDefinitions || []) {
      const name = clean(event.name);
      if (is(definition, 'bpmn:TimerEventDefinition')) {
        const text = clean(definition.timeDate?.body)
          || clean(definition.timeCycle?.body)
          || clean(definition.timeDuration?.body)
          || name;
        if (!text) {
          warn({
            code: 'timer-without-expression',
            elementId: event.id,
            message: 'The timer event has neither an expression nor a name; no trigger is exported.'
          });
        } else if (clean(definition.timeDate?.body) && isFhirDateTime(text)) {
          triggers.push({ type: 'periodic', timingDateTime: text });
        } else {
          triggers.push({ type: 'periodic', timingTiming: { code: { text } } });
        }
      } else if (is(definition, 'bpmn:MessageEventDefinition')) {
        triggers.push({ type: 'named-event', name: clean(definition.messageRef?.name) || name || event.id });
      } else if (is(definition, 'bpmn:SignalEventDefinition')) {
        triggers.push({ type: 'named-event', name: clean(definition.signalRef?.name) || name || event.id });
      } else if (is(definition, 'bpmn:ConditionalEventDefinition')) {
        triggers.push({ type: 'named-event', name: name || clean(definition.condition?.body) || event.id });
      } else {
        warn({
          code: 'unsupported-event-definition',
          elementId: event.id,
          message: `${definition.$type} on ${event.$type} has no PlanDefinition counterpart and is not exported.`
        });
      }
    }
    return triggers;
  }

  function warnThrowDefinitions(event) {
    for (const definition of event.eventDefinitions || []) {
      warn({
        code: 'unsupported-event-definition',
        elementId: event.id,
        message: `${definition.$type} on ${event.$type} has no PlanDefinition counterpart and is not exported.`
      });
    }
  }

  // ── mappings ─────────────────────────────────────────────

  function applyMappings(node, action) {
    const mappings = readMappings(node);
    if (!mappings.length) return;
    env.consumed.add(node);
    const annotations = readTerminologyAnnotations(node);

    for (const mapping of mappings) {
      const label = mapping.id || '(no id)';
      const { type, pattern } = env.patternOf(mapping);
      if (!type) {
        warn({
          code: 'mapping-without-type',
          elementId: node.id,
          message: `Mapping ${label} has no resourceType and its profile is not in the catalog; it is not exported.`
        });
        continue;
      }
      env.checkVersion(mapping, node);

      const role = clean(mapping.role);
      const direction = getRoleDirection(role);
      if (role && !direction) {
        warn({
          code: 'unknown-role',
          elementId: node.id,
          message: `Mapping ${label}: role "${role}" is not known to the export and is treated like "output".`
        });
      }
      const isInput = direction === 'input';

      if (!isInput && pattern === 'definition') {
        const canonical = (mapping.elements || [])
          .filter(element => element.path === `${type}.url`)
          .map(element => clean(element.value))
          .find(Boolean);
        if (!release.definitionTargets.includes(type)) {
          warn({
            code: 'definition-not-referenceable',
            elementId: node.id,
            message: `Mapping ${label}: action.definitionCanonical of FHIR ${release.release} cannot reference a ${type}; the target is exported as an output requirement.`
          });
        } else if (!canonical) {
          warn({
            code: 'definition-without-canonical',
            elementId: node.id,
            message: `Mapping ${label}: to reference the ${type} from the action, add an element mapping for ${type}.url with the canonical URL as value. The target is exported as an output requirement.`
          });
        } else if (action.definitionCanonical) {
          warn({
            code: 'multiple-definitions',
            elementId: node.id,
            message: `Mapping ${label}: the action already has a definition; ${type} is exported as an output requirement.`
          });
        } else {
          action.definitionCanonical = canonical;
          continue;
        }
      }

      if (!isInput && pattern === 'request') {
        if (action.definitionCanonical) {
          warn({
            code: 'multiple-definitions',
            elementId: node.id,
            message: `Mapping ${label}: the action already has a definition; ${type} is exported as an output requirement.`
          });
        } else {
          const resourceId = env.resourceId(
            'ActivityDefinition',
            `${env.sourceId(process)}-${env.sourceId(node)}-${mapping.id || type}`
          );
          const url = env.canonical('ActivityDefinition', resourceId);
          activityDefinitions.push(buildActivityDefinition({
            mapping,
            type,
            annotations,
            elementId: node.id,
            id: resourceId,
            url,
            identifier: clean(process.id) && clean(node.id)
              ? env.identifier(`${process.id}/${node.id}/${mapping.id || type}`)
              : undefined,
            title: clean(mapping.label) || clean(node.name),
            status: env.status,
            date: env.date,
            release,
            warn
          }));
          action.definitionCanonical = url;
          continue;
        }
      }

      const requirement = buildDataRequirement({ mapping, type, annotations, elementId: node.id, warn });
      const slot = isInput ? 'input' : 'output';
      action[slot].push(wrapRequirement(requirement, slot, clean(mapping.label)));
    }
  }

  function applyDataAssociations(node, action) {
    function add(reference, direction) {
      if (!reference || typeof reference !== 'object') return;
      const mappings = readMappings(reference);
      if (!mappings.length) return;
      env.consumed.add(reference);
      const annotations = readTerminologyAnnotations(reference);
      for (const mapping of mappings) {
        const { type } = env.patternOf(mapping);
        if (!type) {
          warn({
            code: 'mapping-without-type',
            elementId: reference.id,
            message: `Mapping ${mapping.id || '(no id)'} has no resourceType and its profile is not in the catalog; it is not exported.`
          });
          continue;
        }
        env.checkVersion(mapping, reference);
        const requirement = buildDataRequirement({
          mapping, type, annotations, elementId: reference.id, sourceElementId: reference.id, warn
        });
        const label = clean(mapping.label) || clean(reference.name);
        action[direction].push(wrapRequirement(requirement, direction, label));
      }
    }

    for (const association of node.dataInputAssociations || []) {
      for (const source of [].concat(association.sourceRef || [])) add(source, 'input');
    }
    for (const association of node.dataOutputAssociations || []) {
      add(association.targetRef, 'output');
    }
  }

  // ── one flow node → one action ───────────────────────────

  function buildNodeAction(node, isGroup) {
    const action = newAction(node);
    action.description = getDocumentation(node);

    if (env.includeTerminology) {
      const concepts = readTerminologyAnnotations(node)
        .filter(annotation => annotation.codings.length)
        .map(annotation => ({ coding: annotation.codings.map(coding => ({ ...coding })), text: annotation.text }));
      if (release.actionCodeRepeats) {
        action.code = concepts;
      } else if (concepts.length) {
        action.code = concepts[0];
        if (concepts.length > 1) {
          warn({
            code: 'terminology-annotation-not-exported',
            elementId: node.id,
            message: `action.code does not repeat in FHIR ${release.release}; only the first mt:Annotation is exported.`
          });
        }
      }
    }

    if (is(node, 'bpmn:CatchEvent')) {
      action.trigger.push(...triggersOf(node));
    } else if (is(node, 'bpmn:ThrowEvent')) {
      warnThrowDefinitions(node);
    }

    if (is(node, 'bpmn:Gateway')) {
      if (isGroup) {
        action.groupingBehavior = 'logical-group';
        action.selectionBehavior = is(node, 'bpmn:ExclusiveGateway') ? 'exactly-one' : 'all';
      } else if (isAny(node, UNSUPPORTED_GATEWAYS)) {
        warn({
          code: 'unsupported-gateway',
          elementId: node.id,
          message: `${node.$type} has no agreed PlanDefinition encoding; it is exported as a plain action without selection behaviour.`
        });
      }
    }

    if (is(node, 'bpmn:Activity')) {
      const loop = node.loopCharacteristics;
      if (loop) {
        const multi = is(loop, 'bpmn:MultiInstanceLoopCharacteristics');
        warn({
          code: multi ? 'multi-instance-not-exported' : 'loop-not-exported',
          elementId: node.id,
          message: `The ${multi ? 'multi-instance' : 'loop'} marker of the activity is not exported; the action appears once.`
        });
      }
      if (node.isForCompensation) {
        warn({
          code: 'compensation-not-exported',
          elementId: node.id,
          message: 'Compensation semantics are not exported; the activity appears as an ordinary action.'
        });
      }
    }

    if (is(node, 'bpmn:SubProcess')) {
      const special = node.triggeredByEvent
        ? 'event sub-process'
        : is(node, 'bpmn:AdHocSubProcess')
          ? 'ad-hoc sub-process'
          : is(node, 'bpmn:Transaction') ? 'transaction' : undefined;
      if (special) {
        warn({
          code: 'unsupported-subprocess',
          elementId: node.id,
          message: `The semantics of the ${special} are not exported; its content appears as nested actions.`
        });
      }
      action.action = buildScope(node);
    }

    if (is(node, 'bpmn:CallActivity')) {
      const called = typeof node.calledElement === 'string' ? node.calledElement : node.calledElement?.id;
      const url = called && env.processUrls.get(called);
      if (url) {
        action.definitionCanonical = url;
      } else {
        warn({
          code: 'called-element-not-resolved',
          elementId: node.id,
          message: called
            ? `The called element "${called}" is not a process of this model; the call activity is exported without a definition.`
            : 'The call activity has no called element; it is exported without a definition.'
        });
      }
    }

    if (!is(node, 'bpmn:Gateway')) {
      action.participant.push(...(participantsByNode.get(node) || []).map(entry => structuredClone(entry)));
    }
    applyMappings(node, action);
    applyDataAssociations(node, action);
    return action;
  }

  // ── one scope (process or sub-process) → actions ─────────

  function buildScope(scope) {
    const elements = scope.flowElements || [];
    const nodes = elements.filter(element => is(element, 'bpmn:FlowNode'));
    const nodeSet = new Set(nodes);
    const position = new Map(nodes.map((node, index) => [node, index]));

    /** @type {Map<ModdleElement, ModdleElement[]>} */
    const outFlows = new Map(nodes.map(node => [node, []]));
    for (const flow of elements.filter(element => is(element, 'bpmn:SequenceFlow'))) {
      if (!nodeSet.has(flow.sourceRef) || !nodeSet.has(flow.targetRef)) {
        warn({
          code: 'dangling-sequence-flow',
          elementId: flow.id,
          message: 'The sequence flow has no source or target within its scope and is not exported.'
        });
        continue;
      }
      outFlows.get(flow.sourceRef).push(flow);
    }

    // classify
    const kind = new Map();
    for (const node of nodes) {
      const mapped = readMappings(node).length > 0;
      if (is(node, 'bpmn:BoundaryEvent')) {
        kind.set(node, 'excluded');
        warn({
          code: 'boundary-event-not-exported',
          elementId: node.id,
          message: 'Boundary events have no PlanDefinition counterpart; the event, its attachment to the activity and its outgoing flows are not exported.'
        });
      } else if (isAny(node, ['bpmn:StartEvent', 'bpmn:EndEvent']) && !mapped) {
        kind.set(node, 'implicit');
      } else if (is(node, 'bpmn:Gateway') && outFlows.get(node).length <= 1 && !mapped) {
        kind.set(node, 'join');
        if (isAny(node, UNSUPPORTED_GATEWAYS)) {
          warn({
            code: 'unsupported-gateway',
            elementId: node.id,
            message: `The converging ${node.$type} is not exported; its synchronisation semantics are lost.`
          });
        }
      } else {
        kind.set(node, 'action');
      }
    }
    const actionNodes = nodes.filter(node => kind.get(node) === 'action');

    function resolveTargets(flow, seen = new Set()) {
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
    }

    // edges between action nodes (converging gateways contracted)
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
    const outEdges = new Map(actionNodes.map(node => [node, []]));
    for (const edge of edges) outEdges.get(edge.from).push(edge);

    // loops: remove back edges, report them
    const state = new Map();
    function visit(node) {
      state.set(node, 'open');
      for (const edge of outEdges.get(node)) {
        const targetState = state.get(edge.to);
        if (targetState === 'open') {
          edge.removed = true;
          warn({
            code: 'loop-not-exported',
            elementId: edge.flow.id,
            message: `The sequence flow closes a loop (back to ${edge.to.id}). PlanDefinition cannot express loops; the ordering constraint of this flow is not exported.`
          });
        } else if (!targetState) {
          visit(edge.to);
        }
      }
      state.set(node, 'done');
    }
    // The search starts at the entry points of the scope, so that the flow
    // that closes a loop is found by the control flow and not by the order of
    // the elements in the file: first what follows the start events, then
    // nodes without incoming flow, then what only a boundary event leads to.
    const flowTargets = node => [...new Set(
      outFlows.get(node).flatMap(flow => resolveTargets(flow)).map(result => result.node)
    )];
    const boundaryEvents = nodes.filter(node => is(node, 'bpmn:BoundaryEvent'));
    const boundaryTargets = new Map(boundaryEvents.map(event => [event, flowTargets(event)]));
    const handlerHeads = new Set([...boundaryTargets.values()].flat());
    const inDegree = node => edges.filter(edge => edge.to === node).length;
    const entries = [];
    for (const node of nodes) {
      if (!is(node, 'bpmn:StartEvent')) continue;
      if (kind.get(node) === 'action') entries.push(node);
      else if (kind.get(node) === 'implicit') entries.push(...flowTargets(node));
    }
    entries.push(...actionNodes.filter(node => inDegree(node) === 0 && !handlerHeads.has(node)));
    for (const node of entries) if (!state.has(node)) visit(node);
    const regular = new Set(state.keys());
    // without any entry point (a cycle and nothing else) every node is regular
    const hasEntries = entries.length > 0;
    for (const node of handlerHeads) if (!state.has(node)) visit(node);
    const exceptional = hasEntries ? actionNodes.filter(node => state.has(node) && !regular.has(node)) : [];
    for (const node of actionNodes) if (!state.has(node)) visit(node);

    const live = edges.filter(edge => !edge.removed);
    const inEdges = new Map(actionNodes.map(node => [node, []]));
    for (const edge of live) inEdges.get(edge.to).push(edge);

    // topological order, document order as tie-breaker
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

    // immediate dominators (the graph is acyclic now)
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

    // group gateways and their branches
    const groups = new Map();
    const branchOfHead = new Map();
    for (const node of ordered) {
      if (!isAny(node, ['bpmn:ExclusiveGateway', 'bpmn:ParallelGateway'])) continue;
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

    // containers
    const top = { nodes: [] };
    const container = new Map();
    for (const node of ordered) {
      const dominator = idom.get(node);
      let target;
      if (dominator === ROOT) {
        target = top;
      } else if (groups.has(dominator) && branchOfHead.get(node)?.gateway === dominator) {
        target = branchOfHead.get(node);
      } else {
        target = container.get(dominator);
      }
      container.set(node, target);
      target.nodes.push(node);
    }

    for (const gateway of groups.keys()) {
      const continuations = ordered.filter(
        node => idom.get(node) === gateway && branchOfHead.get(node)?.gateway !== gateway
      );
      if (continuations.length > 1) {
        warn({
          code: 'unstructured-gateway',
          elementId: gateway.id,
          message: `The branches of the gateway do not rejoin in one place (${continuations.map(node => node.id).join(', ')}). The export keeps all ordering constraints, but the group does not enclose the whole branching region.`
        });
      }
    }

    // actions
    const actions = new Map(ordered.map(node => [node, buildNodeAction(node, groups.has(node))]));

    for (const [gateway, branches] of groups) {
      actions.get(gateway).action = branches.map(branch => {
        if (branch.nodes.length === 1) {
          const child = actions.get(branch.head);
          child.condition.push(...branch.conditions);
          return child;
        }
        const wrapper = newAction(branch.flow);
        wrapper.condition.push(...branch.conditions);
        wrapper.action = branch.nodes.map(node => actions.get(node));
        return wrapper;
      });
    }

    // ordering constraints and conditions
    const conditionedBy = new Map();
    for (const edge of live) {
      if (edge.nesting) continue;
      const targetAction = actions.get(edge.to);

      if (!groups.has(edge.from) && edge.conditions.length) {
        targetAction.condition.push(...edge.conditions);
        conditionedBy.set(edge.to, (conditionedBy.get(edge.to) || 0) + 1);
      }

      const targetContainer = container.get(edge.to);
      let source = edge.from;
      while (container.get(source) !== targetContainer && container.get(source).gateway) {
        source = container.get(source).gateway;
      }
      if (container.get(source) !== targetContainer) source = edge.from;
      if (source === edge.to) continue;

      const related = actions.get(source).relatedAction;
      const targetId = targetAction.id;
      if (!related.some(entry => entry[release.relatedActionKey] === targetId)) {
        related.push({ [release.relatedActionKey]: targetId, relationship: 'before-start' });
      }
    }
    for (const [node, count] of conditionedBy) {
      if (count > 1) {
        warn({
          code: 'multiple-conditions',
          elementId: node.id,
          message: 'Several conditional sequence flows lead to this element. FHIR combines the applicability conditions of an action with AND, which differs from the BPMN meaning (any one flow suffices).'
        });
      }
    }

    // boundary events: the trigger goes to what follows the event; what only
    // the event leads to is reported, because it reads as an ordinary action
    for (const [event, targets] of boundaryTargets) {
      const triggers = targets.length ? triggersOf(event) : [];
      for (const target of targets) {
        actions.get(target).trigger.push(...triggers.map(trigger => structuredClone(trigger)));
      }
    }
    for (const node of exceptional) {
      warn({
        code: 'boundary-path-unconditional',
        elementId: node.id,
        message: 'The element is reached only through a boundary event. It is exported as an ordinary action without a condition: the PlanDefinition does not say that it belongs to an exception path.'
      });
    }

    // implicit start and end events
    for (const node of nodes) {
      if (kind.get(node) !== 'implicit') continue;
      if (is(node, 'bpmn:StartEvent')) {
        const triggers = triggersOf(node);
        if (!triggers.length) continue;
        const targets = [...new Set(outFlows.get(node).flatMap(flow => resolveTargets(flow)).map(result => result.node))];
        if (!targets.length) {
          warn({
            code: 'trigger-not-exported',
            elementId: node.id,
            message: 'The start event has no following action to carry its trigger; the trigger is not exported.'
          });
        }
        for (const target of targets) {
          actions.get(target).trigger.push(...triggers.map(trigger => structuredClone(trigger)));
        }
      } else {
        warnThrowDefinitions(node);
      }
    }

    return top.nodes.map(node => actions.get(node));
  }

  // ── the resource ─────────────────────────────────────────

  const action = buildScope(process);

  let profile = [];
  const processMappings = readMappings(process);
  if (processMappings.length) {
    env.consumed.add(process);
    for (const mapping of processMappings) {
      if (env.patternOf(mapping).type === 'PlanDefinition' && mapping.profile) {
        profile.push(mapping.profile);
      } else {
        warn({
          code: 'mapping-not-exported',
          elementId: process.id,
          message: `Process mapping ${mapping.id || '(no id)'} is not exported: only a PlanDefinition profile can be applied to the generated PlanDefinition (meta.profile).`
        });
      }
    }
    profile = [...new Set(profile)];
  }

  const planDefinition = {
    resourceType: 'PlanDefinition',
    id,
    meta: { profile },
    url: env.canonical('PlanDefinition', id),
    identifier: clean(process.id) ? [env.identifier(process.id)] : [],
    title: clean(process.name) || env.participantNames.get(process),
    type: { coding: [{ ...PLAN_DEFINITION_TYPE }] },
    status: env.status,
    date: env.date,
    description: getDocumentation(process),
    actor: actors,
    action
  };

  return { planDefinition, activityDefinitions };
}
