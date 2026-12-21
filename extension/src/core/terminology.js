/**
 * Detection of the annotations of bpmn-extension-medical-terminology (`mt:`)
 * on a BPMN element, shared by the properties panel and the FHIR export so
 * that both see the same annotations.
 *
 * That package is not a dependency. Its data is recognised by the namespace
 * URI, whatever prefix a diagram binds it to, both when the `mt` moddle is
 * registered (typed elements) and when it is not (generic any-elements with
 * `$children`). Nothing here modifies the model.
 *
 * @module core/terminology
 */

/** @typedef {import('./types.js').ModdleElement} ModdleElement */

const MT_NAMESPACE_HINT = 'bpmn-extension-medical-terminology';
const MT_DEFAULT_PREFIX = 'mt';

/**
 * Local name of a namespaced type: `annotations` for `mt:annotations`.
 *
 * @param {unknown} type - Namespaced type name.
 * @returns {string} The part after the prefix.
 * @internal
 */
export function localName(type) {
  const text = typeof type === 'string' ? type : '';
  return text.includes(':') ? text.slice(text.indexOf(':') + 1) : text;
}

function prefixOf(type) {
  const text = typeof type === 'string' ? type : '';
  return text.includes(':') ? text.slice(0, text.indexOf(':')) : '';
}

/**
 * Whether an extension element is the `annotations` container of the
 * terminology extension: by namespace URI where the element states one, by
 * the default prefix `mt` otherwise.
 *
 * @param {ModdleElement | undefined} value - Entry of `bpmn:extensionElements`.
 * @returns {boolean} `true` for a terminology annotations container.
 * @internal
 */
export function isTerminologyContainer(value) {
  if (localName(value?.$type).toLowerCase() !== 'annotations') return false;
  const uri = value.$descriptor?.ns?.uri || value.$model?.getPackage?.(prefixOf(value.$type))?.uri;
  if (typeof uri === 'string') return uri.includes(MT_NAMESPACE_HINT);
  return prefixOf(value.$type).toLowerCase() === MT_DEFAULT_PREFIX;
}

/**
 * Children of a terminology element with a given local name, from the typed
 * property when the moddle is registered, else from `$children`.
 *
 * @param {ModdleElement | undefined} element - Container or annotation.
 * @param {string} typedProperty - Property of the typed element (`values`, `codings`).
 * @param {string} childLocalName - Local name of the children, lower case.
 * @returns {ModdleElement[]} The children in document order.
 * @internal
 */
export function terminologyChildren(element, typedProperty, childLocalName) {
  const typed = element?.[typedProperty];
  const children = Array.isArray(typed) ? typed : element?.$children || [];
  return children.filter(child => localName(child?.$type).toLowerCase() === childLocalName);
}

/**
 * The terminology annotation elements of a BPMN business object.
 *
 * @param {ModdleElement | undefined} businessObject - BPMN business object.
 * @returns {ModdleElement[]} `annotation` elements in document order.
 * @internal
 */
export function getTerminologyAnnotationElements(businessObject) {
  return (businessObject?.extensionElements?.values || [])
    .filter(isTerminologyContainer)
    .flatMap(container => terminologyChildren(container, 'values', 'annotation'));
}
