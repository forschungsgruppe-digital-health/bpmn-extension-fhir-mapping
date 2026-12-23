import { FM_NS } from '../../helpers/moddle.js';

/**
 * Add a generated comment to a BPMN document, as the diagram module writes it.
 * The examples have mappings only, so this is where the checks meet `fm:`.
 *
 * @param {string} xml - BPMN document without `fm:` namespace.
 * @param {{ marker?: string, uri?: string }} [options] - Content of the extension elements,
 *   and the namespace `fm:` is bound to; empty for no declaration.
 */
export function withGeneratedComment(xml, { marker = '<fm:generatedComment />', uri = FM_NS } = {}) {
  return xml
    .replace('<bpmn:definitions ', `<bpmn:definitions ${uri && `xmlns:fm="${uri}" `}`)
    .replace('</bpmn:process>', `  <bpmn:textAnnotation id="Comment_1">
      <bpmn:extensionElements>${marker}</bpmn:extensionElements>
      <bpmn:text>FHIR: Observation</bpmn:text>
    </bpmn:textAnnotation>
  </bpmn:process>`);
}
