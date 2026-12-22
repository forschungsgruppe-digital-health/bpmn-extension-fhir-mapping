/**
 * Read-only access to the annotations of bpmn-extension-medical-terminology
 * (`mt:Annotations`) on a BPMN element.
 *
 * That package is not a dependency. The annotations are detected by their
 * moddle type, and also when the `mt:` descriptor is not registered and
 * bpmn-moddle keeps them as generic elements. Nothing here modifies them.
 *
 * @module terminology-annotations
 */

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */

const ANNOTATIONS_TYPE = 'mt:annotations';
const ANNOTATION_TYPE = 'mt:annotation';
const CODING_TYPE = 'mt:coding';

function typeOf(node) {
  return typeof node?.$type === 'string' ? node.$type.toLowerCase() : '';
}

function children(node, typed) {
  const list = node?.[typed] || node?.$children || [];
  return Array.isArray(list) ? list : [];
}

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
  const containers = (bo?.extensionElements?.values || [])
    .filter(value => typeOf(value) === ANNOTATIONS_TYPE);

  return containers
    .flatMap(container => children(container, 'values'))
    .filter(annotation => typeOf(annotation) === ANNOTATION_TYPE && typeof annotation.id === 'string' && annotation.id)
    .map(annotation => {
      const coding = children(annotation, 'codings').find(child => typeOf(child) === CODING_TYPE);
      return {
        id: annotation.id,
        text: annotation.text || coding?.display || coding?.code || ''
      };
    });
}
