import { describeGroup } from '../../src/concept-map/concept-map.js';
import { writeOrderedFhirXml } from '../../src/concept-map/fhir-nodes.js';
import { normalizeMappingData, toTarget } from '../../src/concept-map/mapping-target.js';
import { createFixtureCatalog } from '../helpers/fhir-fixtures.js';
import { createModdle, FM_NS, MT_NS } from '../helpers/moddle.js';

/** The real core packages of R4 (the default), R4B and R5. Shared: do not change it. */
export const catalog = createFixtureCatalog({ config: { fhirVersions: ['R4', 'R4B', 'R5'] } });

/**
 * Wrap process-level BPMN XML in a `bpmn:definitions` element (no diagram
 * interchange; the export does not read it).
 */
export function bpmn(body, { id = 'Definitions_test', targetNamespace = 'https://example.invalid/bpmn/test' } = {}) {
  const namespace = targetNamespace ? ` targetNamespace="${targetNamespace}"` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
                  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
                  xmlns:mt="${MT_NS}"
                  xmlns:fm="${FM_NS}"
                  id="${id}"${namespace}>
${body}
</bpmn:definitions>`;
}

/** One process around the given flow elements. */
export function processXml(content, attributes = 'id="Process_1"') {
  return `<bpmn:process ${attributes}>${content}</bpmn:process>`;
}

/**
 * Extension elements with a ConceptMap that holds the given mapping, or list of
 * mappings, in the form in which the package stores them.
 */
export function mappings(data, extra = '') {
  const group = [].concat(data).map(normalizeMappingData).map(mapping => ({
    ...describeGroup(mapping.fhirVersion), element: { code: 'bpmn:Task', target: toTarget(mapping) }
  }));
  const conceptMap = writeOrderedFhirXml({ resourceType: 'ConceptMap', status: 'draft', group }).replace(/^<\?xml.*\n/, '');
  return `<bpmn:extensionElements>${extra}${conceptMap}</bpmn:extensionElements>`;
}

/** Parse BPMN XML into `bpmn:Definitions`. */
export async function parse(xml, options) {
  const { rootElement } = await createModdle(options).fromXML(xml);
  return rootElement;
}

/** Find an action by its element id anywhere in a PlanDefinition. */
export function findAction(planDefinition, id) {
  const stack = [...(planDefinition.action || [])];
  while (stack.length) {
    const action = stack.shift();
    if (action.id === id) return action;
    stack.push(...(action.action || []));
  }
  return undefined;
}

export function codes(warnings) {
  return warnings.map(warning => warning.code);
}
