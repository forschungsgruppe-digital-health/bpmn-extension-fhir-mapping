/**
 * The ConceptMap that holds the mappings of one BPMN element.
 *
 * It lies in `bpmn:extensionElements`. Its groups are ordered by the mappings:
 * a run of mappings for one FHIR version shares a group. The source of every
 * group is the BPMN element, stated by its type.
 *
 * A ConceptMap in the model is never changed. Every edit works on a copy that
 * takes the place of the original, so that the command stack can undo it.
 *
 * @module concept-map/concept-map
 */

import { normalizeFhirVersion } from '../fhir/versions.js';
import {
  childrenOf, cloneFhirNode, createFhirNode, extensionValueOf, inOrder, isFhirNode, setChildren, valueOf
} from './fhir-nodes.js';
import { readTarget, toTarget, writeTarget } from './mapping-target.js';
import { BPMN_ELEMENT_TYPE_SYSTEM, EXTENSION_URLS, TARGET_PROPERTIES, getTargetSystem } from './vocabulary.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').Moddle} Moddle */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */

/**
 * Whether an extension element is a ConceptMap of this extension: one that maps
 * BPMN element types. Every other ConceptMap is foreign data.
 *
 * @param {ModdleElement | undefined} node - Entry of `bpmn:extensionElements`.
 * @returns {boolean} `true` for a ConceptMap with BPMN element types as source.
 * @internal
 */
export function isMappingConceptMap(node) {
  return isFhirNode(node, 'ConceptMap') && childrenOf(node, 'group').some(isMappingGroup);
}

function isMappingGroup(group) {
  return valueOf(group, 'source') === BPMN_ELEMENT_TYPE_SYSTEM;
}

/** The mapped elements of a ConceptMap in document order, each with its group. */
function elementsOf(conceptMap) {
  return childrenOf(conceptMap, 'group').filter(isMappingGroup).flatMap(group =>
    childrenOf(group, 'element').map(element => ({ group, element })));
}

/** The targets of a ConceptMap that are mappings, in document order, with what encloses them. */
function targetsOf(conceptMap) {
  return elementsOf(conceptMap).flatMap(({ group, element }) =>
    childrenOf(element, 'target').map(target => ({ group, element, target })));
}

/**
 * Read the mappings of a ConceptMap.
 *
 * @param {ModdleElement} conceptMap - ConceptMap of this extension.
 * @returns {FhirMappingData[]} The mappings in document order.
 * @internal
 */
export function readConceptMap(conceptMap) {
  return targetsOf(conceptMap).map(({ group, target }) => readTarget(target, valueOf(group, 'targetVersion')));
}

/**
 * Create a ConceptMap with mappings.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {string} bpmnType - Type of the BPMN element, for example `bpmn:UserTask`.
 * @param {FhirMappingData[]} mappings - Normalised mapping data.
 * @returns {ModdleElement} The ConceptMap, without parent.
 * @internal
 */
export function createConceptMap(moddle, bpmnType, mappings) {
  const conceptMap = createFhirNode(moddle, 'ConceptMap', { status: 'draft' });
  // As its only namespace declaration, on the element itself: the file reads like any FHIR XML.
  conceptMap.xmlns = conceptMap.$descriptor.ns.uri;
  return addTargets(moddle, conceptMap, bpmnType, mappings);
}

/**
 * Add mappings at the end of a ConceptMap.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} conceptMap - ConceptMap of the model.
 * @param {string} bpmnType - Type of the BPMN element.
 * @param {FhirMappingData[]} mappings - Normalised mapping data.
 * @returns {ModdleElement} The changed copy.
 * @internal
 */
export function addMappings(moddle, conceptMap, bpmnType, mappings) {
  return addTargets(moddle, cloneFhirNode(moddle, conceptMap), bpmnType, mappings);
}

/**
 * Change a mapping of a ConceptMap. The FHIR version belongs to the group: a
 * mapping that gets another one moves to the end, unless it is alone in its
 * group.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} conceptMap - ConceptMap of the model.
 * @param {string} bpmnType - Type of the BPMN element.
 * @param {number} index - Position of the mapping, as in {@link readConceptMap}.
 * @param {FhirMappingData} data - The complete mapping after the change, normalised.
 * @returns {{ conceptMap: ModdleElement, index: number }} The changed copy and
 *   the position of the mapping in it.
 * @internal
 */
export function replaceMapping(moddle, conceptMap, bpmnType, index, data) {
  const copy = cloneFhirNode(moddle, conceptMap);
  const { group, element, target } = targetsOf(copy)[index];
  writeTarget(moddle, target, data);
  // The file can spell a version in a shorter way than the mapping data.
  const inFull = version => normalizeFhirVersion(version) ?? version;
  if (inFull(valueOf(group, 'targetVersion')) !== inFull(data.fhirVersion)) {
    if (targetsOf(copy).filter(other => other.group === group).length === 1) {
      setVersion(moddle, group, data.fhirVersion);
    } else {
      dropTarget(copy, { group, element, target });
      placeTarget(moddle, copy, bpmnType, target, data.fhirVersion);
    }
  }
  declareProperties(moddle, copy);
  return { conceptMap: copy, index: targetsOf(copy).findIndex(other => other.target === target) };
}

/**
 * Remove a mapping from a ConceptMap.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} conceptMap - ConceptMap of the model.
 * @param {number} index - Position of the mapping, as in {@link readConceptMap}.
 * @returns {ModdleElement | undefined} The changed copy; `undefined` when
 *   nothing is left to map.
 * @internal
 */
export function dropMapping(moddle, conceptMap, index) {
  const copy = cloneFhirNode(moddle, conceptMap);
  dropTarget(copy, targetsOf(copy)[index]);
  return childrenOf(copy, 'group').length ? declareProperties(moddle, copy) : undefined;
}

/**
 * Copy a ConceptMap for another BPMN element.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} conceptMap - ConceptMap of this extension.
 * @param {string | undefined} bpmnType - Type of the other element.
 * @returns {ModdleElement} The copy, without parent.
 * @internal
 */
export function copyConceptMap(moddle, conceptMap, bpmnType) {
  const copy = cloneFhirNode(moddle, conceptMap);
  for (const { element } of elementsOf(copy)) {
    const [code] = childrenOf(element, 'code');
    if (code && bpmnType) code.value = bpmnType;
  }
  return copy;
}

/** Children of a group in the order of FHIR R4, up to the mapped elements. */
const GROUP_CHILDREN = ['extension', 'modifierExtension', 'source', 'sourceVersion', 'target', 'targetVersion'];
/** Those that `describeGroup()` writes. */
const DESCRIPTION = ['source', 'target', 'targetVersion'];
/** Children of a resource in the order of FHIR R4, up to its extensions. */
const RESOURCE_CHILDREN = ['id', 'meta', 'implicitRules', 'language', 'text', 'contained', 'extension'];

// ── parts of a map; these change the element they are given ─

function addTargets(moddle, conceptMap, bpmnType, mappings) {
  for (const mapping of mappings) {
    placeTarget(moddle, conceptMap, bpmnType, createFhirNode(moddle, 'target', toTarget(mapping)), mapping.fhirVersion);
  }
  return declareProperties(moddle, conceptMap);
}

/** Append a target: to the last group if it has the FHIR version, else in a new one. */
function placeTarget(moddle, conceptMap, bpmnType, target, fhirVersion) {
  const last = childrenOf(conceptMap, 'group').at(-1);
  const element = childrenOf(last, 'element').at(-1);
  if (element && isMappingGroup(last) && valueOf(last, 'targetVersion') === fhirVersion) {
    setChildren(element, [...childrenOf(element), target]);
    return;
  }
  const group = createFhirNode(moddle, 'group', { ...describeGroup(fhirVersion), element: { code: bpmnType } });
  const [source] = childrenOf(group, 'element');
  setChildren(source, [...childrenOf(source), target]);
  setChildren(conceptMap, [...childrenOf(conceptMap), group]);
}

/**
 * Beginning of a group in the order of FHIR R4: source and target system with version.
 *
 * @param {string} [fhirVersion] - FHIR version of the targets.
 * @returns {object} JSON form.
 * @internal
 */
export function describeGroup(fhirVersion) {
  return { source: BPMN_ELEMENT_TYPE_SYSTEM, target: getTargetSystem(fhirVersion), targetVersion: fhirVersion };
}

function setVersion(moddle, group, fhirVersion) {
  const written = childrenOf(createFhirNode(moddle, 'group', describeGroup(fhirVersion)));
  const kept = childrenOf(group).filter(child => !DESCRIPTION.some(name => childrenOf(group, name).includes(child)));
  setChildren(group, inOrder([...written, ...kept], GROUP_CHILDREN));
}

/** Remove a target, and what is empty without it. */
function dropTarget(conceptMap, { group, element, target }) {
  const without = (parent, child) => setChildren(parent, childrenOf(parent).filter(candidate => candidate !== child));
  without(element, target);
  if (childrenOf(element, 'target').length) return;
  without(group, element);
  if (childrenOf(group, 'element').length) return;
  without(conceptMap, group);
}

/**
 * Declare the target properties that the mappings use, as FHIR requires, and
 * remove the declaration of one that is no longer used. Declarations of other
 * properties stay.
 */
function declareProperties(moddle, conceptMap) {
  const isDeclaration = node => node.url === EXTENSION_URLS.property;
  const codeOf = node => extensionValueOf(node, 'code')?.text;
  const propertiesOf = targets => new Set(targets
    .flatMap(target => childrenOf(target, 'extension'))
    .filter(node => node.url === EXTENSION_URLS.targetProperty)
    .map(codeOf));
  const used = propertiesOf(targetsOf(conceptMap).map(({ target }) => target));
  // A group with another source can use a property of the same name.
  const usedAnywhere = propertiesOf(childrenOf(conceptMap, 'group')
    .flatMap(group => childrenOf(group, 'element'))
    .flatMap(element => childrenOf(element, 'target')));

  const children = childrenOf(conceptMap)
    .filter(node => !isDeclaration(node) || !Object.hasOwn(TARGET_PROPERTIES, codeOf(node) ?? '') || usedAnywhere.has(codeOf(node)));
  const declared = new Set(children.filter(isDeclaration).map(codeOf));
  const missing = Object.keys(TARGET_PROPERTIES)
    .filter(code => used.has(code) && !declared.has(code))
    .map(code => createFhirNode(moddle, 'extension', toDeclaration(code)));

  return setChildren(conceptMap, inOrder([...children, ...missing], RESOURCE_CHILDREN));
}

/**
 * Declaration of a target property.
 *
 * @param {string} code - Key of `TARGET_PROPERTIES`.
 * @returns {object} FHIR extension in JSON form.
 * @internal
 */
export function toDeclaration(code) {
  const { uri, type } = TARGET_PROPERTIES[code];
  return {
    url: EXTENSION_URLS.property,
    extension: [
      { url: 'code', valueCode: code },
      ...(uri ? [{ url: 'uri', valueUri: uri }] : []),
      { url: 'type', valueCode: type }
    ]
  };
}
