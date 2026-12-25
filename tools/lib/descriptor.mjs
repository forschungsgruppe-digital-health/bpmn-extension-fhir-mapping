/**
 * The moddle descriptor of the extension, and how bpmn-moddle writes its types
 * in XML.
 *
 * Which file the descriptor is says `.bpmnlintrc` (read by `config.mjs`). The
 * prefix and the namespace say the descriptor itself, so no tool names them
 * again. The generated XSD and the namespace reference both describe the same
 * XML; `describeXml()` is the one place that derives it from the descriptor.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadDescriptors } from './config.mjs';

/** Path of the descriptor, relative to the repository root. */
export const DESCRIPTOR_PATH = loadDescriptors().find(({ own }) => own).path;

/**
 * @param {string} [root] - Another checkout of this repository.
 * @returns {{ name: string, uri: string, prefix: string, version?: string, xml?: object, types?: object[] }}
 */
export function readDescriptor(root = ROOT) {
  return JSON.parse(readFileSync(join(root, DESCRIPTOR_PATH), 'utf8'));
}

/** Types of moddle that are written as text. */
const PRIMITIVES = new Set(['String', 'Boolean', 'Integer', 'Real']);

/**
 * How the types of a descriptor are written.
 *
 * - A type is an element with the name of the type, or its name in lower camel
 *   case when the descriptor says so (`xml.tagAlias`).
 * - A property is an attribute (`isAttr`), the text of the element (`isBody`)
 *   or a child element. A child is named after its type, a primitive value
 *   after its property.
 * - A type below `Element` may stand directly in `bpmn:extensionElements`.
 *
 * Names have no prefix; it is that of the descriptor.
 *
 * @param {object} descriptor - Moddle descriptor.
 * @returns {Array<{
 *   type: object, tag: string, isExtensionElement: boolean, attributes: object[], body: object | undefined,
 *   children: Array<{ property: object, tag: string, isPrimitive: boolean, isDeclared: boolean }>
 * }>} One item per type, in the order of the descriptor; `isDeclared` tells
 *   whether the descriptor has the type of a child.
 */
export function describeXml({ types = [], xml = {} }) {
  const getTag = name => (xml.tagAlias === 'lowerCase' ? name.charAt(0).toLowerCase() + name.slice(1) : name);
  const declared = new Set(types.map(({ name }) => name));
  return types.map(type => {
    const properties = type.properties || [];
    return {
      type,
      tag: getTag(type.name),
      isExtensionElement: (type.superClass || []).includes('Element'),
      attributes: properties.filter(({ isAttr }) => isAttr),
      body: properties.find(({ isBody }) => isBody),
      children: properties.filter(({ isAttr, isBody }) => !isAttr && !isBody).map(property => ({
        property,
        tag: PRIMITIVES.has(property.type) ? property.name : getTag(property.type),
        isPrimitive: PRIMITIVES.has(property.type),
        isDeclared: declared.has(property.type)
      }))
    };
  });
}
