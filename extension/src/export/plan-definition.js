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
 * - mappings → `definitionCanonical`, `ActivityDefinition`, `input` or
 *   `output`, by workflow pattern and role.
 *
 * Everything the rules do not cover is reported as a warning.
 *
 * The control-flow structure of a scope (order, loops, gateway branches) is
 * worked out by `scope-analysis.js`; this module turns that structure, the
 * lanes, the events and the mappings into FHIR.
 *
 * @module export/plan-definition
 */

import {
  clean,
  getDocumentation,
  is,
  isAny,
  readTerminologyAnnotations
} from './bpmn-reader.js';
import {
  EXPORT_EXTENSION_URLS,
  buildActivityDefinition,
  buildDataRequirement,
  isCanonical,
  isFhirDateTime,
  reportRest,
  toCanonical
} from './mapping-translation.js';
import { createIdRegistry } from './ids.js';
import { UNSUPPORTED_GATEWAYS, analyseScope, getGatewayRule } from './scope-analysis.js';
import { WARNING_CODES } from './warning-codes.js';
import { MAPPING_ROLES, isMappingRole } from '../core/roles.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('./scope-analysis.js').ScopeStructure} ScopeStructure */
/** @typedef {import('./warning-codes.js').ExportWarningCode} ExportWarningCode */

/**
 * What an export reads: the checked options, the facts of the release and the
 * mappings it uses. Settled before the first resource is built, and frozen.
 *
 * @typedef {object} ExportSettings - Settings of one export.
 * @property {string} status - `status` of the generated resources.
 * @property {string} [date] - `date` of the generated resources.
 * @property {(type: string, id: string) => string} canonical - Canonical URL of a resource.
 * @property {(value: string) => object} identifier - `Identifier` with an original BPMN id.
 * @property {object} facts - Release facts, for the XML serialiser.
 * @property {ReturnType<typeof import('./release-profile.js').createReleaseProfile>} release - What
 *   the release to write can carry.
 * @property {string} expressionLanguage - Language of a condition that names no media type.
 * @property {boolean} includeTerminology - Whether `mt:` annotations are written to `action.code`.
 * @property {ReadonlyArray<ModdleElement>} mappedElements - The elements with a mapping this
 *   export uses, in document order.
 * @property {(element: ModdleElement) => FhirMappingData[]} mappingsOf - The mappings of an
 *   element that this export uses.
 * @property {(mapping: FhirMappingData) => { type: string | undefined, typeFacts?: FhirTypeFacts, pattern: string | null }} targetOf
 *   Resource type and workflow pattern of one of these mappings.
 */

/**
 * What an export collects while it runs.
 *
 * @typedef {object} ExportRun - State of one export.
 * @property {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} warn -
 *   Report something, once.
 * @property {object[]} warnings - What was reported, in this order.
 * @property {(type: string, sourceId: string) => string} resourceId - A FHIR id that no other
 *   resource of the type has.
 * @property {(element: ModdleElement) => string} sourceId - Id of a BPMN element; one made from
 *   type and position, and reported, when it has none.
 * @property {(mapping: FhirMappingData, element: ModdleElement) => void} checkVersion - Report a
 *   mapping of another release that is exported.
 * @property {Set<ModdleElement>} consumed - The elements whose mappings a builder dealt with.
 * @property {Map<string, string>} processUrls - Canonical URL by id of the process.
 * @property {Map<ModdleElement, string>} participantNames - Name of the pool by process.
 */

/**
 * What the builders of one `PlanDefinition` share.
 *
 * @typedef {object} PlanContext - State of one `buildPlanDefinition` call.
 * @property {ExportSettings} settings - What the export reads.
 * @property {ExportRun} run - What the export collects.
 * @property {ModdleElement} process - The `bpmn:Process` being exported.
 * @property {(sourceId: string) => string} actionId - Ids that are unique
 *   within the `PlanDefinition` (actions and actors).
 * @property {object[]} activityDefinitions - Collects the generated
 *   `ActivityDefinition` resources.
 * @property {Map<ModdleElement, object[]>} participantsByNode - Participants
 *   of the flow nodes, from the lanes.
 * @property {Set<object[]>} usedParticipants - The lists of `participantsByNode`
 *   that an action has got.
 */

/**
 * @typedef {object} MappedLane - A lane that is mapped to a participant type.
 * @property {ModdleElement} lane - `bpmn:Lane`.
 * @property {object[]} participants - What its flow nodes get.
 * @property {object[]} mappings - Its mappings to participant types.
 */

const PLAN_DEFINITION_TYPE = Object.freeze({
  system: 'http://terminology.hl7.org/CodeSystem/plan-definition-type',
  code: 'workflow-definition',
  display: 'Workflow Definition'
});

/** `A, B or C` */
function listTypes(types) {
  return [...types].join(', ').replace(/, ([^,]*)$/, ' or $1');
}

// ── lanes ────────────────────────────────────────────────

/** What a warning calls a lane. */
function laneName(lane) {
  return clean(lane.name) || clean(lane.id) || '(no id)';
}

/**
 * Read one lane and its child lanes: participants of its flow nodes and, in
 * releases that have them, an actor.
 *
 * @param {ModdleElement} lane - `bpmn:Lane`.
 * @param {object[]} inherited - Participants of the enclosing lane.
 * @param {{ settings: ExportSettings, run: ExportRun, actionId: Function, actors: object[], participantsByNode: Map<ModdleElement, object[]>, mappedLanes: MappedLane[] }} lanes
 *   Settings and state of the export, id registry and the collections the lanes are read into.
 * @returns {void}
 */
function readLane(lane, inherited, lanes) {
  const { settings, run, actionId, actors, participantsByNode, mappedLanes } = lanes;
  const { release } = settings;
  const { warn } = run;
  const name = clean(lane.name);
  const types = [];
  const mappings = [];
  for (const mapping of settings.mappingsOf(lane)) {
    const resolved = settings.targetOf(mapping);
    const code = release.participantTypes.get(resolved.type);
    if (code) {
      types.push(code);
      mappings.push(mapping);
    } else {
      warn({
        code: WARNING_CODES.MAPPING_NOT_EXPORTED,
        elementId: lane.id,
        message: `Lane mapping ${mapping.id || '(no id)'} (${resolved.type || 'no type'}) is not a participant type of FHIR ${release.release} and is not exported.`
      });
    }
  }
  run.consumed.add(lane);

  let participants;
  if (release.hasActors) {
    const actorId = actionId(run.sourceId(lane));
    const option = types.length
      ? types.map(type => ({ type, role: name ? { text: name } : undefined }))
      : [{ role: { text: name || clean(lane.id) || actorId } }];
    actors.push({ id: actorId, title: name, option });
    participants = [{ actorId }];
  } else if (types.length) {
    participants = types.map(type => ({ type, role: name ? { text: name } : undefined }));
  } else {
    // A nested lane without a participant type of its own keeps the
    // participants of the enclosing lane.
    const enclosing = inherited.length ? ' The participant of the enclosing lane applies instead.' : '';
    warn({
      code: WARNING_CODES.LANE_NOT_EXPORTED,
      elementId: lane.id,
      message: `Lane "${laneName(lane)}" is not exported: in FHIR ${release.release} action.participant requires a type.${enclosing} Map the lane to ${listTypes(release.participantTypes.keys())}, or export as R5.`
    });
    participants = inherited;
  }
  if (mappings.length) mappedLanes.push({ lane, participants, mappings });

  // The innermost lane that lists a flow node decides; child lanes are read
  // after their parent and overwrite its entry.
  for (const node of lane.flowNodeRef || []) {
    participantsByNode.set(node, participants);
  }
  for (const child of lane.childLaneSet?.lanes || []) readLane(child, participants, lanes);
}

/**
 * Read the lanes of a process.
 *
 * @param {ModdleElement} process - `bpmn:Process`.
 * @param {{ settings: ExportSettings, run: ExportRun, actionId: Function }} context - Settings and
 *   state of the export, and the id registry.
 * @returns {{ actors: object[], participantsByNode: Map<ModdleElement, object[]>, mappedLanes: MappedLane[] }}
 *   `PlanDefinition.actor`, the participants of every flow node a lane lists, and
 *   the lanes with a participant type.
 */
function readLanes(process, { settings, run, actionId }) {
  const lanes = { settings, run, actionId, actors: [], participantsByNode: new Map(), mappedLanes: [] };
  for (const laneSet of process.laneSets || []) {
    for (const lane of laneSet.lanes || []) readLane(lane, [], lanes);
  }
  return { actors: lanes.actors, participantsByNode: lanes.participantsByNode, mappedLanes: lanes.mappedLanes };
}

/**
 * Report what of the mapped lanes is not exported. Where a lane is no actor it
 * exists only as the participant of actions, so this is known when they are built.
 *
 * @param {MappedLane[]} mappedLanes - Lanes with a participant type.
 * @param {PlanContext} ctx - Shared state, after the actions are built.
 * @returns {void}
 */
function reportLanes(mappedLanes, { settings, run, usedParticipants }) {
  const { release, targetOf } = settings;
  const { checkVersion, warn } = run;
  for (const { lane, participants, mappings } of mappedLanes) {
    if (!release.hasActors && !usedParticipants.has(participants)) {
      warn({
        code: WARNING_CODES.LANE_NOT_EXPORTED,
        elementId: lane.id,
        message: `Lane "${laneName(lane)}" and its mappings (${mappings.map(({ id }) => id || 'no id').join(', ')}) are not exported: in FHIR ${release.release} a lane is the participant of its actions, and no action gets its participant. The lane has no element that is exported as an action with participants, or another lane, such as a nested one, lists its elements as well.`
      });
      continue;
    }
    for (const mapping of mappings) {
      checkVersion(mapping, lane);
      reportRest(mapping, {
        subject: `Lane mapping ${mapping.id || '(no id)'}`,
        written: `the participant type "${release.participantTypes.get(targetOf(mapping).type)}" is exported`,
        elementId: lane.id,
        warn
      });
    }
  }
}

// ── shared helpers ───────────────────────────────────────

function traceExtensions(element, release) {
  const extension = [];
  if (!release.hasLinkId && clean(element.id)) {
    extension.push({ url: release.xver.linkId, valueString: element.id });
  }
  extension.push({ url: EXPORT_EXTENSION_URLS.elementType, valueCode: element.$type });
  return extension;
}

function newAction(element, { settings: { release }, run, actionId }) {
  return {
    id: actionId(run.sourceId(element)),
    extension: traceExtensions(element, release),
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

function wrapRequirement(requirement, direction, label, release) {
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
 * An uninterpreted condition. In releases that list the codes of
 * `Expression.language`, any other media type is written as an extension on
 * the (value-less) `language` element.
 */
function expressionOf(release, language, text, description) {
  if (release.acceptsExpressionLanguage(language)) {
    return { description, language, expression: text };
  }
  return {
    description,
    _language: { extension: [{ url: EXPORT_EXTENSION_URLS.expressionLanguage, valueCode: language }] },
    expression: text
  };
}

// ── events and conditions ────────────────────────────────

function conditionOf(flow, source, { settings, run }) {
  const { release } = settings;
  const expression = flow.conditionExpression;
  const body = clean(expression?.body);
  const name = clean(flow.name);
  if (body) {
    const language = clean(expression.language);
    const isMediaType = Boolean(language) && /^[a-z]+\/[A-Za-z0-9.+-]+$/.test(language);
    if (language && !isMediaType) {
      run.warn({
        code: WARNING_CODES.EXPRESSION_LANGUAGE_NOT_EXPORTED,
        elementId: flow.id,
        message: `The condition expression names the language "${language}", which is not a media type. It is not exported; the expression is written with the language ${settings.expressionLanguage} (option expressionLanguage).`
      });
    }
    const mediaType = isMediaType ? language : settings.expressionLanguage;
    return { kind: 'applicability', expression: expressionOf(release, mediaType, body, name) };
  }
  if (name && getGatewayRule(source)?.labelIsCondition) {
    return { kind: 'applicability', expression: expressionOf(release, 'text/plain', name) };
  }
  return undefined;
}

function triggersOf(event, warn) {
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
          code: WARNING_CODES.TIMER_WITHOUT_EXPRESSION,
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
        code: WARNING_CODES.UNSUPPORTED_EVENT_DEFINITION,
        elementId: event.id,
        message: `${definition.$type} on ${event.$type} has no PlanDefinition counterpart and is not exported.`
      });
    }
  }
  return triggers;
}

function warnThrowDefinitions(event, warn) {
  for (const definition of event.eventDefinitions || []) {
    warn({
      code: WARNING_CODES.UNSUPPORTED_EVENT_DEFINITION,
      elementId: event.id,
      message: `${definition.$type} on ${event.$type} has no PlanDefinition counterpart and is not exported.`
    });
  }
}

// ── mappings ─────────────────────────────────────────────

/** Whether a flow node uses the resource of a mapping, rather than creating or changing it. */
function readsResource(node, mapping, label, warn) {
  // A gateway decides on data; it has no output, and a mapping of it no role.
  if (is(node, 'bpmn:Gateway')) return true;
  const role = clean(mapping.role);
  if (!role) {
    warn({
      code: WARNING_CODES.ROLE_DEFAULTED,
      elementId: node.id,
      message: `Mapping ${label} has no role and is exported as "output". Set the role, for example "input" when the activity only reads the resource.`
    });
  } else if (!isMappingRole(role)) {
    warn({
      code: WARNING_CODES.UNKNOWN_ROLE,
      elementId: node.id,
      message: `Mapping ${label}: the role "${role}" is not one of ${MAPPING_ROLES.join(', ')} and is treated like "output".`
    });
  }
  return role === 'input';
}

function applyMappings(node, action, { settings, run, process, activityDefinitions }) {
  const { release } = settings;
  const { warn } = run;
  const mappings = settings.mappingsOf(node);
  if (!mappings.length) return;
  run.consumed.add(node);
  const annotations = readTerminologyAnnotations(node);

  for (const mapping of mappings) {
    const label = mapping.id || '(no id)';
    const { type, typeFacts, pattern } = settings.targetOf(mapping);
    if (!type) {
      warn({
        code: WARNING_CODES.MAPPING_WITHOUT_TYPE,
        elementId: node.id,
        message: `Mapping ${label} has no resourceType and its profile is not in the catalog; it is not exported.`
      });
      continue;
    }
    run.checkVersion(mapping, node);

    const isInput = readsResource(node, mapping, `${label} (${type})`, warn);

    if (!isInput && pattern === 'definition') {
      const urls = (mapping.elements || []).filter(({ path, value }) => path === `${type}.url` && clean(value));
      const reference = urls.find(({ value }) => isCanonical(clean(value)));
      if (!release.definitionTargets.includes(type)) {
        warn({
          code: WARNING_CODES.DEFINITION_NOT_REFERENCEABLE,
          elementId: node.id,
          message: `Mapping ${label}: action.definitionCanonical of FHIR ${release.release} cannot reference a ${type}; the target is exported as an output requirement.`
        });
      } else if (!reference) {
        warn({
          code: WARNING_CODES.DEFINITION_WITHOUT_CANONICAL,
          elementId: node.id,
          message: urls.length
            ? `Mapping ${label}: the canonical URL "${clean(urls[0].value)}" of the ${type} contains white space, which FHIR does not allow. The target is exported as an output requirement.`
            : `Mapping ${label}: to reference the ${type} from the action, add an element mapping for ${type}.url with the canonical URL as value. The target is exported as an output requirement.`
        });
      } else if (action.definitionCanonical) {
        warn({
          code: WARNING_CODES.MULTIPLE_DEFINITIONS,
          elementId: node.id,
          message: `Mapping ${label}: the action already has a definition; ${type} is exported as an output requirement.`
        });
      } else {
        const canonical = clean(reference.value);
        action.definitionCanonical = canonical;
        reportRest({
          ...mapping,
          elements: mapping.elements.flatMap(element => {
            const { path, value, annotationRef, system } = element;
            if (path !== reference.path || clean(value) !== canonical) return [element];
            return annotationRef || system ? [{ path, annotationRef, system }] : [];
          })
        }, {
          subject: `Mapping ${label}`,
          written: 'the canonical URL is exported (action.definitionCanonical)',
          elementId: node.id,
          warn
        });
        continue;
      }
    }

    if (!isInput && pattern === 'request') {
      if (action.definitionCanonical) {
        warn({
          code: WARNING_CODES.MULTIPLE_DEFINITIONS,
          elementId: node.id,
          message: `Mapping ${label}: the action already has a definition; ${type} is exported as an output requirement.`
        });
      } else {
        const resourceId = run.resourceId(
          'ActivityDefinition',
          `${run.sourceId(process)}-${run.sourceId(node)}-${mapping.id || type}`
        );
        const url = settings.canonical('ActivityDefinition', resourceId);
        activityDefinitions.push(buildActivityDefinition({
          mapping,
          type,
          typeFacts,
          annotations,
          elementId: node.id,
          id: resourceId,
          url,
          identifier: clean(process.id) && clean(node.id)
            ? settings.identifier(`${process.id}/${node.id}/${mapping.id || type}`)
            : undefined,
          title: clean(mapping.label) || clean(node.name),
          status: settings.status,
          date: settings.date,
          release,
          warn
        }));
        action.definitionCanonical = url;
        continue;
      }
    }

    const requirement = buildDataRequirement({
      mapping, type, typeFacts, annotations, elementId: node.id, release, warn
    });
    const slot = isInput ? 'input' : 'output';
    action[slot].push(wrapRequirement(requirement, slot, clean(mapping.label), release));
  }
}

function applyDataAssociations(node, action, { settings, run }) {
  const { release } = settings;
  const { warn } = run;
  function add(reference, direction) {
    if (!reference || typeof reference !== 'object') return;
    const mappings = settings.mappingsOf(reference);
    if (!mappings.length) return;
    run.consumed.add(reference);
    const annotations = readTerminologyAnnotations(reference);
    for (const mapping of mappings) {
      const { type, typeFacts } = settings.targetOf(mapping);
      if (!type) {
        warn({
          code: WARNING_CODES.MAPPING_WITHOUT_TYPE,
          elementId: reference.id,
          message: `Mapping ${mapping.id || '(no id)'} has no resourceType and its profile is not in the catalog; it is not exported.`
        });
        continue;
      }
      run.checkVersion(mapping, reference);
      const requirement = buildDataRequirement({
        mapping, type, typeFacts, annotations, elementId: reference.id, sourceElementId: reference.id, release, warn
      });
      const label = clean(mapping.label) || clean(reference.name);
      action[direction].push(wrapRequirement(requirement, direction, label, release));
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

function buildNodeAction(node, isGroup, ctx) {
  const { settings, run, participantsByNode, usedParticipants } = ctx;
  const { release } = settings;
  const { warn } = run;
  const action = newAction(node, ctx);
  action.description = getDocumentation(node);

  if (settings.includeTerminology) {
    const concepts = readTerminologyAnnotations(node)
      .filter(annotation => annotation.codings.length)
      .map(annotation => ({ coding: annotation.codings.map(coding => ({ ...coding })), text: annotation.text }));
    if (release.actionCodeRepeats) {
      action.code = concepts;
    } else if (concepts.length) {
      action.code = concepts[0];
      if (concepts.length > 1) {
        warn({
          code: WARNING_CODES.TERMINOLOGY_ANNOTATION_NOT_EXPORTED,
          elementId: node.id,
          message: `action.code does not repeat in FHIR ${release.release}; only the first mt:Annotation is exported.`
        });
      }
    }
  }

  if (is(node, 'bpmn:CatchEvent')) {
    action.trigger.push(...triggersOf(node, warn));
  } else if (is(node, 'bpmn:ThrowEvent')) {
    warnThrowDefinitions(node, warn);
  }

  const gatewayRule = getGatewayRule(node);
  if (isGroup) {
    action.groupingBehavior = 'logical-group';
    action.selectionBehavior = gatewayRule.selectionBehavior;
  } else if (gatewayRule && !gatewayRule.selectionBehavior) {
    const reason = isAny(node, UNSUPPORTED_GATEWAYS)
      ? `${node.$type} has no agreed PlanDefinition encoding`
      : `The export does not know the gateway type ${node.$type}`;
    warn({
      code: WARNING_CODES.UNSUPPORTED_GATEWAY,
      elementId: node.id,
      message: `${reason}; it is exported as a plain action without selection behaviour.`
    });
  }

  if (is(node, 'bpmn:Activity')) {
    const loop = node.loopCharacteristics;
    if (loop) {
      const multi = is(loop, 'bpmn:MultiInstanceLoopCharacteristics');
      warn({
        code: multi ? WARNING_CODES.MULTI_INSTANCE_NOT_EXPORTED : WARNING_CODES.LOOP_NOT_EXPORTED,
        elementId: node.id,
        message: `The ${multi ? 'multi-instance' : 'loop'} marker of the activity is not exported; the action appears once.`
      });
    }
    if (node.isForCompensation) {
      warn({
        code: WARNING_CODES.COMPENSATION_NOT_EXPORTED,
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
        code: WARNING_CODES.UNSUPPORTED_SUBPROCESS,
        elementId: node.id,
        message: `The semantics of the ${special} are not exported; its content appears as nested actions.`
      });
    }
    action.action = buildScope(node, ctx);
  }

  if (is(node, 'bpmn:CallActivity')) {
    const called = typeof node.calledElement === 'string' ? node.calledElement : node.calledElement?.id;
    const url = called && run.processUrls.get(called);
    if (url) {
      action.definitionCanonical = url;
    } else {
      warn({
        code: WARNING_CODES.CALLED_ELEMENT_NOT_RESOLVED,
        elementId: node.id,
        message: called
          ? `The called element "${called}" is not a process of this model; the call activity is exported without a definition.`
          : 'The call activity has no called element; it is exported without a definition.'
      });
    }
  }

  const participants = participantsByNode.get(node);
  if (participants && !is(node, 'bpmn:Gateway')) {
    usedParticipants.add(participants);
    action.participant.push(...participants.map(entry => structuredClone(entry)));
  }
  applyMappings(node, action, ctx);
  applyDataAssociations(node, action, ctx);
  return action;
}

// ── one scope (process or sub-process) → actions ─────────

/** Nest the branches of the group gateways in their gateway action. */
function nestBranches(groups, actions, ctx) {
  for (const [gateway, branches] of groups) {
    actions.get(gateway).action = branches.map(branch => {
      if (branch.nodes.length === 1) {
        const child = actions.get(branch.head);
        child.condition.push(...branch.conditions);
        return child;
      }
      const wrapper = newAction(branch.flow, ctx);
      wrapper.condition.push(...branch.conditions);
      wrapper.action = branch.nodes.map(node => actions.get(node));
      return wrapper;
    });
  }
}

/**
 * Ordering constraints and conditions: every edge that nesting does not
 * express becomes a `relatedAction` on its source, lifted to the gateway that
 * shares a container with the target; its conditions go to the target.
 */
function relateActions({ groups, containers, liveEdges }, actions, { settings: { release }, run: { warn } }) {
  const conditionedBy = new Map();
  for (const edge of liveEdges) {
    if (edge.nesting) continue;
    const targetAction = actions.get(edge.to);

    if (!groups.has(edge.from) && edge.conditions.length) {
      targetAction.condition.push(...edge.conditions);
      conditionedBy.set(edge.to, (conditionedBy.get(edge.to) || 0) + 1);
    }

    const targetContainer = containers.get(edge.to);
    let source = edge.from;
    while (containers.get(source) !== targetContainer && containers.get(source).gateway) {
      source = containers.get(source).gateway;
    }
    if (containers.get(source) !== targetContainer) source = edge.from;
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
        code: WARNING_CODES.MULTIPLE_CONDITIONS,
        elementId: node.id,
        message: 'Several conditional sequence flows lead to this element. FHIR combines the applicability conditions of an action with AND, which differs from the BPMN meaning (any one flow suffices).'
      });
    }
  }
}

/**
 * Boundary events: the trigger goes to what follows the event; what only the
 * event leads to is reported, because it reads as an ordinary action.
 */
function carryBoundaryTriggers({ boundaryTargets, exceptional }, actions, warn) {
  for (const [event, targets] of boundaryTargets) {
    const triggers = targets.length ? triggersOf(event, warn) : [];
    for (const target of targets) {
      actions.get(target).trigger.push(...triggers.map(trigger => structuredClone(trigger)));
    }
  }
  for (const node of exceptional) {
    warn({
      code: WARNING_CODES.BOUNDARY_PATH_UNCONDITIONAL,
      elementId: node.id,
      message: 'The element is reached only through a boundary event. It is exported as an ordinary action without a condition: the PlanDefinition does not say that it belongs to an exception path.'
    });
  }
}

/**
 * Implicit start and end events: the trigger of a start event goes to what
 * follows it; event definitions of an end event are reported.
 */
function carryImplicitEvents({ implicit, startTargets }, actions, warn) {
  for (const node of implicit) {
    if (is(node, 'bpmn:StartEvent')) {
      const triggers = triggersOf(node, warn);
      if (!triggers.length) continue;
      const targets = startTargets.get(node);
      if (!targets.length) {
        warn({
          code: WARNING_CODES.TRIGGER_NOT_EXPORTED,
          elementId: node.id,
          message: 'The start event has no following action to carry its trigger; the trigger is not exported.'
        });
      }
      for (const target of targets) {
        actions.get(target).trigger.push(...triggers.map(trigger => structuredClone(trigger)));
      }
    } else {
      warnThrowDefinitions(node, warn);
    }
  }
}

/**
 * Turn the structure of a scope into actions.
 *
 * @param {ScopeStructure} structure - Result of `analyseScope`.
 * @param {PlanContext} ctx - Shared state.
 * @returns {object[]} The top-level actions of the scope, in order.
 */
function emitActions(structure, ctx) {
  const { warn } = ctx.run;
  const { groups } = structure;
  const actions = new Map(
    structure.ordered.map(node => [node, buildNodeAction(node, groups.has(node), ctx)])
  );
  nestBranches(groups, actions, ctx);
  relateActions(structure, actions, ctx);
  carryBoundaryTriggers(structure, actions, warn);
  carryImplicitEvents(structure, actions, warn);
  return structure.roots.map(node => actions.get(node));
}

/**
 * Build the actions of one scope. The structure is analysed right before the
 * actions are built, so that the warnings of a sub-process follow the ones of
 * the enclosing scope in the order they arise.
 *
 * @param {ModdleElement} scope - `bpmn:Process` or `bpmn:SubProcess`.
 * @param {PlanContext} ctx - Shared state.
 * @returns {object[]} The top-level actions of the scope, in order.
 */
function buildScope(scope, ctx) {
  const elements = scope.flowElements || [];
  const structure = analyseScope(
    elements.filter(element => is(element, 'bpmn:FlowNode')),
    elements.filter(element => is(element, 'bpmn:SequenceFlow')),
    {
      isMapped: node => ctx.settings.mappingsOf(node).length > 0,
      conditionOf: (flow, source) => conditionOf(flow, source, ctx),
      warn: ctx.run.warn
    }
  );
  return emitActions(structure, ctx);
}

// ── the resource ─────────────────────────────────────────

/** `meta.profile`: the `PlanDefinition` profiles mapped to the process. */
function profilesOf(process, { settings, run }) {
  let profile = [];
  const processMappings = settings.mappingsOf(process);
  if (processMappings.length) {
    run.consumed.add(process);
    for (const mapping of processMappings) {
      if (settings.targetOf(mapping).type === 'PlanDefinition' && mapping.profile) {
        run.checkVersion(mapping, process);
        const label = mapping.id || '(no id)';
        const canonical = toCanonical(mapping.profile, 'profile', { label, elementId: process.id, warn: run.warn });
        if (canonical) profile.push(canonical);
        reportRest({ ...mapping, profile: undefined }, {
          subject: `Process mapping ${label}`,
          written: `the profile ${canonical ? 'is' : 'can be'} exported (meta.profile)`,
          elementId: process.id,
          warn: run.warn
        });
      } else {
        run.warn({
          code: WARNING_CODES.MAPPING_NOT_EXPORTED,
          elementId: process.id,
          message: `Process mapping ${mapping.id || '(no id)'} is not exported: only a PlanDefinition profile can be applied to the generated PlanDefinition (meta.profile).`
        });
      }
    }
    profile = [...new Set(profile)];
  }
  return profile;
}

/**
 * Build the `PlanDefinition` of one process.
 *
 * @param {ModdleElement} process - `bpmn:Process`.
 * @param {{ settings: ExportSettings, run: ExportRun }} exporting - What the export reads and what
 *   it collects.
 * @returns {{ planDefinition: object, activityDefinitions: object[] }} Generated resources.
 * @internal
 */
export function buildPlanDefinition(process, { settings, run }) {
  const actionId = createIdRegistry();
  const activityDefinitions = [];
  const id = run.resourceId('PlanDefinition', run.sourceId(process));

  const { actors, participantsByNode, mappedLanes } = readLanes(process, { settings, run, actionId });
  /** @type {PlanContext} */
  const ctx = { settings, run, process, actionId, activityDefinitions, participantsByNode, usedParticipants: new Set() };

  const action = buildScope(process, ctx);
  reportLanes(mappedLanes, ctx);
  const profile = profilesOf(process, ctx);

  const planDefinition = {
    resourceType: 'PlanDefinition',
    id,
    meta: { profile },
    url: settings.canonical('PlanDefinition', id),
    identifier: clean(process.id) ? [settings.identifier(process.id)] : [],
    title: clean(process.name) || run.participantNames.get(process),
    type: { coding: [{ ...PLAN_DEFINITION_TYPE }] },
    status: settings.status,
    date: settings.date,
    description: getDocumentation(process),
    actor: actors,
    action
  };

  return { planDefinition, activityDefinitions };
}
