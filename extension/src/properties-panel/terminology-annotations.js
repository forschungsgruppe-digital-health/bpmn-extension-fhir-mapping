/**
 * Read-only access to the annotations of bpmn-extension-medical-terminology
 * (`mt:Annotations`) on a BPMN element.
 *
 * That package is not a dependency. The annotations are detected the way the
 * FHIR export detects them (`core/terminology.js`): by the namespace URI,
 * whatever prefix the diagram uses, and also when the `mt:` descriptor is not
 * registered and bpmn-moddle keeps them as generic elements. Nothing here
 * modifies them.
 *
 * @module terminology-annotations
 */

import { getTerminologyAnnotationElements, terminologyChildren } from '../core/terminology.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */


/**
 * List the terminology annotations of a BPMN element.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @returns {Array<{ id: string, text: string }>} Annotations that have an id,
 *   in document order. `text` is the annotation's free text, else the display
 *   or code of its first coding, else empty.
 * @category Properties panel
 */
export function getTerminologyAnnotations(element) {
  const bo = element?.businessObject || element;
  return getTerminologyAnnotationElements(bo)
    .filter(annotation => typeof annotation.id === 'string' && annotation.id)
    .map(annotation => {
      const [ coding ] = terminologyChildren(annotation, 'codings', 'coding');
      return {
        id: annotation.id,
        text: annotation.text || coding?.display || coding?.code || ''
      };
    });
}
