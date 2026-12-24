/**
 * What `tools/fhir-server-smoke.mjs` does with FHIR XML before and after it
 * talks to a server: take the resources out of a Bundle, turn the Bundle into
 * a transaction, and compare what was sent with what came back. No network
 * and no file access here, so the tests can use it.
 */
import { FHIR_NAMESPACE } from '../../extension/src/concept-map/vocabulary.js';
import { extractElement, readElements } from './xml-elements.mjs';

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/** The value of an attribute as the characters it stands for. */
function decode(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== '#') return ENTITIES[name] ?? entity;
    return String.fromCodePoint(name[1].toLowerCase() === 'x' ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1)));
  });
}

/** The elements of a document, each with its children, in document order. */
function readTree(xml) {
  const elements = readElements(xml).map(element => ({ ...element, children: [] }));
  const open = [];
  for (const element of elements) {
    while (open.length && open.at(-1).end <= element.start) open.pop();
    open.at(-1)?.children.push(element);
    open.push(element);
  }
  return elements[0];
}

const valueOf = (element, name) => element.children.find(child => child.name === name)?.attributes.value;

/**
 * The resource of a document: its type and id, and for a canonical resource
 * its `url`.
 *
 * @param {string} xml - A FHIR resource as XML.
 * @returns {{ type: string, id: string | undefined, url: string | undefined, xml: string }}
 */
export function readResource(xml) {
  const root = readTree(xml);
  if (!root || root.namespace !== FHIR_NAMESPACE) throw new Error(`not a FHIR resource: the root element is not in the namespace ${FHIR_NAMESPACE}`);
  return { type: root.name, id: valueOf(root, 'id'), url: valueOf(root, 'url'), xml };
}

/**
 * The codes to search a ConceptMap by: that of its first source element and
 * that of the first target of this element.
 *
 * @param {string} xml - A ConceptMap as XML.
 * @returns {{ source: string | undefined, target: string | undefined }}
 */
export function conceptMapCodes(xml) {
  const element = readTree(xml).children
    .filter(child => child.name === 'group')
    .flatMap(group => group.children.filter(child => child.name === 'element'))[0];
  const target = element?.children.find(child => child.name === 'target');
  return { source: element && valueOf(element, 'code'), target: target && valueOf(target, 'code') };
}

/**
 * The resources in the entries of a Bundle, each as a document of its own.
 *
 * @param {string} xml - A Bundle as XML.
 * @returns {ReturnType<typeof readResource>[]}
 */
export function bundleResources(xml) {
  const bundle = readTree(xml);
  return bundle.children
    .filter(child => child.name === 'entry')
    .flatMap(entry => entry.children.filter(child => child.name === 'resource'))
    .flatMap(resource => resource.children.slice(0, 1))
    .map(element => readResource(extractElement(xml, element)));
}

/**
 * The Bundle as a transaction that creates or replaces each resource under
 * its own id: `type` becomes `transaction`, and every entry gets a `request`
 * with `PUT <type>/<id>`. The text is otherwise unchanged.
 *
 * @param {string} xml - A Bundle of type `collection` as XML.
 * @returns {string} XML.
 */
export function asTransaction(xml) {
  const bundle = readTree(xml);
  const type = bundle.children.find(child => child.name === 'type');
  if (bundle.name !== 'Bundle' || !type) throw new Error('not a Bundle with a type');
  const changes = [ { start: type.start, end: type.end, text: `<${type.tag} value="transaction"/>` } ];
  for (const entry of bundle.children.filter(child => child.name === 'entry')) {
    const wrapper = entry.children.find(child => child.name === 'resource');
    const resource = wrapper?.children[0];
    const id = resource && valueOf(resource, 'id');
    if (!id) throw new Error('an entry has no resource with an id');
    const tag = name => wrapper.tag.replace(/[^:]+$/, name);
    changes.push({
      start: wrapper.end,
      end: wrapper.end,
      text: `<${tag('request')}><${tag('method')} value="PUT"/><${tag('url')} value="${resource.name}/${id}"/></${tag('request')}>`
    });
  }
  return changes.sort((a, b) => b.start - a.start)
    .reduce((text, change) => text.slice(0, change.start) + change.text + text.slice(change.end), xml);
}

/**
 * A resource as lines, one for each element that has an attribute: the path
 * with the position among the siblings of the same name, and the attributes.
 * Namespace declarations and prefixes are left out, they are not content.
 *
 * @param {string} xml - A FHIR resource as XML.
 * @param {object} [options]
 * @param {string[]} [options.ignore] - Children of the root to leave out.
 * @returns {string[]}
 */
export function contentLines(xml, { ignore = [] } = {}) {
  const lines = [];
  const visit = (element, path) => {
    const attributes = Object.entries(element.attributes)
      .filter(([ name ]) => !/^xmlns(:|$)/.test(name))
      .sort(([ a ], [ b ]) => (a < b ? -1 : 1))
      .map(([ name, value ]) => `@${name}=${JSON.stringify(decode(value))}`);
    if (attributes.length) lines.push(`${path} ${attributes.join(' ')}`);
    const seen = new Map();
    for (const child of element.children) {
      const position = (seen.get(child.name) ?? 0) + 1;
      seen.set(child.name, position);
      visit(child, `${path}.${child.name}[${position}]`);
    }
  };
  const root = readTree(xml);
  visit({ ...root, children: root.children.filter(child => !ignore.includes(child.name)) }, root.name);
  return lines;
}

/**
 * What differs between the resource that was sent and the one read back.
 * `meta` is the server's: it adds the version and the time of the change.
 *
 * @param {string} sent - XML.
 * @param {string} received - XML.
 * @returns {{ lost: string[], added: string[] }} Lines only in `sent`, lines only in `received`.
 */
export function compareResources(sent, received) {
  const before = contentLines(sent, { ignore: [ 'meta' ] });
  const after = contentLines(received, { ignore: [ 'meta' ] });
  const inBefore = new Set(before);
  const inAfter = new Set(after);
  return { lost: before.filter(line => !inAfter.has(line)), added: after.filter(line => !inBefore.has(line)) };
}
