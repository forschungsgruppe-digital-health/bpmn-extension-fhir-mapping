/**
 * The elements of an XML document with their namespaces, read from the text.
 *
 * The checks compare a file with what bpmn-moddle makes of it, so they cannot
 * take the elements from bpmn-moddle. A search for a prefix is not enough
 * either: FHIR XML is written with a default namespace or with any prefix.
 *
 * This is not a validator. It expects well-formed XML and leaves entities in
 * attribute values as they are.
 */

const NOT_ELEMENTS = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/g;
const TAG = /<(\/?)([^\s<>/!]+)((?:[^<>"']|"[^"]*"|'[^']*')*)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * @typedef {object} XmlElement
 * @property {string} tag - Name as written, with prefix.
 * @property {string} name - Name without prefix.
 * @property {string | undefined} namespace - Namespace URI; `undefined` when none is declared.
 * @property {Record<string, string>} attributes - Attributes, namespace declarations included.
 * @property {Record<string, string>} namespaces - Namespaces in scope by prefix; the key of the default one is empty.
 * @property {number} start - Position of the element in the document.
 * @property {number} end - Position after it.
 */

/**
 * @param {string} xml - XML document.
 * @returns {XmlElement[]} All elements in document order.
 */
export function readElements(xml) {
  const elements = [];
  const open = [];
  // Blanked and not removed, so that the positions stay those of the document.
  const text = xml.replace(NOT_ELEMENTS, markup => ' '.repeat(markup.length));

  for (const { 0: { length }, 1: slash, 2: tag, 3: rest, index } of text.matchAll(TAG)) {
    if (slash) {
      const element = open.pop();
      if (element) element.end = index + length;
      continue;
    }
    const attributes = Object.fromEntries([...rest.matchAll(ATTRIBUTE)]
      .map(([, name, double, single]) => [name, double ?? single]));
    const declared = Object.entries(attributes)
      .filter(([name]) => /^xmlns(:|$)/.test(name))
      .map(([name, uri]) => [name.slice('xmlns:'.length), uri]);
    const namespaces = { ...open.at(-1)?.namespaces, ...Object.fromEntries(declared) };
    const [name, prefix = ''] = tag.split(':').reverse();
    const element = {
      tag, name, namespace: namespaces[prefix], attributes, namespaces, start: index, end: index + length
    };
    elements.push(element);
    if (!rest.endsWith('/')) open.push(element);
  }
  return elements;
}

/**
 * An element as a document of its own: the text of the element with the
 * namespace declarations it inherits.
 *
 * @param {string} xml - The document.
 * @param {XmlElement} element - One of its elements.
 * @returns {string} XML.
 */
export function extractElement(xml, { tag, attributes, namespaces, start, end }) {
  const inherited = Object.entries(namespaces)
    .map(([prefix, uri]) => [prefix ? `xmlns:${prefix}` : 'xmlns', uri])
    .filter(([name]) => !Object.hasOwn(attributes, name))
    .map(([name, uri]) => ` ${name}="${uri}"`);
  const afterTag = start + 1 + tag.length;
  return `<${tag}${inherited.join('')}${xml.slice(afterTag, end)}`;
}
