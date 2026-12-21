/**
 * FHIR XML serialiser for the resources the export writes.
 *
 * Input is a FHIR resource in its JSON form (a plain object with
 * `resourceType`); output is FHIR XML as described at
 * https://hl7.org/fhir/R4/xml.html:
 *
 * - the root element is named after the resource type and carries the default
 *   namespace `http://hl7.org/fhir`;
 * - primitive values are `value` attributes, never text content;
 * - elements are written in the order of the StructureDefinition, taken from
 *   the tables `element-order-*.json` (JSON key order is ignored);
 * - repeating elements are repeated siblings;
 * - extensions on primitives (JSON `_name`) are merged into the element;
 * - an inline resource (`Bundle.entry.resource`, `contained`) is wrapped in
 *   its element;
 * - empty values are left out.
 *
 * The serialiser knows the resources and datatypes listed in the order tables
 * (Bundle, PlanDefinition, ActivityDefinition, ConceptMap and the datatypes
 * they use). It throws on anything else instead of guessing an order. It has
 * no DOM dependency and its output is deterministic.
 *
 * @module export/xml/serialize
 */

import orderR4 from './element-order-r4.json' with { type: 'json' };
import orderR4B from './element-order-r4b.json' with { type: 'json' };
import orderR5 from './element-order-r5.json' with { type: 'json' };
import { getReleaseProfile } from '../fhir-version.js';

const FHIR_NAMESPACE = 'http://hl7.org/fhir';
const ORDER_TABLES = { R4: orderR4.types, R4B: orderR4B.types, R5: orderR5.types };

const ATTRIBUTE = '@';
const INLINE_RESOURCE = 'Resource';

/**
 * Escape a string for use as an XML attribute value. Line breaks and tabs
 * are written as character references, because XML attribute-value
 * normalisation would otherwise turn them into spaces. Characters that XML 1.0
 * cannot represent are removed.
 *
 * @param {string} value - Raw value.
 * @returns {string} Escaped value.
 * @internal
 */
export function escapeXmlAttribute(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\t/g, '&#9;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;');
}

function isEmpty(value) {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.every(isEmpty);
  if (typeof value === 'object') return Object.values(value).every(isEmpty);
  return false;
}

function isPrimitiveType(type) {
  return /^[a-z]/.test(type);
}

function primitiveText(value, path) {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new TypeError(`FHIR XML: ${path} must be a string, number or boolean.`);
}

/**
 * Serialise a FHIR resource to FHIR XML.
 *
 * @param {object} resource - FHIR resource in JSON form; `resourceType` is required.
 * @param {object} [options] - Options.
 * @param {string} [options.fhirVersion='4.0.1'] - FHIR version or release
 *   (`4.0.1`, `4.3.0`, `5.0.0`, `R4`, `R4B`, `R5`); selects the order table.
 * @param {boolean} [options.xmlDeclaration=true] - Whether to start with `<?xml …?>`.
 * @param {string} [options.indent='  '] - Indentation per level.
 * @returns {string} FHIR XML, ending with a line break.
 * @throws {TypeError} When the resource or one of its elements is not covered
 *   by the order tables, or a value has the wrong JSON type.
 * @example
 * ```js
 * import { toFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * toFhirXml({ resourceType: 'Bundle', type: 'collection' });
 * // <?xml version="1.0" encoding="UTF-8"?>
 * // <Bundle xmlns="http://hl7.org/fhir">
 * //   <type value="collection"/>
 * // </Bundle>
 * ```
 * @category FHIR export
 */
export function toFhirXml(resource, options = {}) {
  const { fhirVersion = '4.0.1', xmlDeclaration = true, indent = '  ' } = options;
  const types = ORDER_TABLES[getReleaseProfile(fhirVersion).release];
  const lines = [];

  function writeResource(value, depth, path, namespace) {
    const type = value?.resourceType;
    if (typeof type !== 'string' || !type) {
      throw new TypeError(`FHIR XML: ${path} is not a resource (resourceType is missing).`);
    }
    if (!Object.hasOwn(types, type) || type.includes('.')) {
      throw new TypeError(`FHIR XML: resource type "${type}" is not supported by this serialiser.`);
    }
    writeComplex(type, type, value, depth, type, namespace);
  }

  function writeComplex(name, type, value, depth, path, namespace) {
    const order = types[type];
    if (!order) {
      throw new TypeError(`FHIR XML: type "${type}" (at ${path}) is not supported by this serialiser.`);
    }
    if (typeof value !== 'object' || Array.isArray(value)) {
      throw new TypeError(`FHIR XML: ${path} must be an object.`);
    }

    for (const key of Object.keys(value)) {
      if (key === 'resourceType') continue;
      const elementName = key.startsWith('_') ? key.slice(1) : key;
      if (!Object.hasOwn(order, elementName)) {
        throw new TypeError(`FHIR XML: unknown element "${key}" at ${path} (type ${type}).`);
      }
      if (key.startsWith('_') && !isPrimitiveType(order[elementName])) {
        throw new TypeError(`FHIR XML: "${key}" at ${path} is only allowed for primitive elements.`);
      }
    }

    let attributes = namespace ? ` xmlns="${namespace}"` : '';
    for (const [elementName, elementType] of Object.entries(order)) {
      if (elementType === ATTRIBUTE && !isEmpty(value[elementName])) {
        const text = primitiveText(value[elementName], `${path}.${elementName}`);
        attributes += ` ${elementName}="${escapeXmlAttribute(text)}"`;
      }
    }

    const pad = indent.repeat(depth);
    const mark = lines.length;
    lines.push(`${pad}<${name}${attributes}>`);

    for (const [elementName, elementType] of Object.entries(order)) {
      if (elementType === ATTRIBUTE) continue;
      writeElement(elementName, elementType, value[elementName], value[`_${elementName}`], depth + 1, `${path}.${elementName}`);
    }

    if (lines.length === mark + 1) {
      lines[mark] = `${pad}<${name}${attributes}/>`;
    } else {
      lines.push(`${pad}</${name}>`);
    }
  }

  function writePrimitive(name, value, extension, depth, path) {
    const pad = indent.repeat(depth);
    const hasValue = !isEmpty(value);
    const hasExtension = !isEmpty(extension);
    if (!hasValue && !hasExtension) return;

    let attributes = '';
    if (hasExtension && !isEmpty(extension.id)) {
      attributes += ` id="${escapeXmlAttribute(primitiveText(extension.id, `${path}.id`))}"`;
    }
    if (hasValue) {
      attributes += ` value="${escapeXmlAttribute(primitiveText(value, path))}"`;
    }

    const children = hasExtension ? (extension.extension || []).filter(item => !isEmpty(item)) : [];
    if (!children.length) {
      lines.push(`${pad}<${name}${attributes}/>`);
      return;
    }
    lines.push(`${pad}<${name}${attributes}>`);
    children.forEach((child, index) => {
      writeComplex('extension', 'Extension', child, depth + 1, `${path}.extension[${index}]`);
    });
    lines.push(`${pad}</${name}>`);
  }

  function writeElement(name, type, value, primitiveExtension, depth, path) {
    if (isEmpty(value) && isEmpty(primitiveExtension)) return;

    if (type === 'xhtml') {
      throw new TypeError(`FHIR XML: XHTML content (${path}) is not supported by this serialiser.`);
    }

    if (isPrimitiveType(type)) {
      if (Array.isArray(value) || Array.isArray(primitiveExtension)) {
        const values = Array.isArray(value) ? value : [];
        const extensions = Array.isArray(primitiveExtension) ? primitiveExtension : [];
        const length = Math.max(values.length, extensions.length);
        for (let index = 0; index < length; index += 1) {
          writePrimitive(name, values[index], extensions[index], depth, `${path}[${index}]`);
        }
      } else {
        writePrimitive(name, value, primitiveExtension, depth, path);
      }
      return;
    }

    const items = Array.isArray(value) ? value : [value];
    items.forEach((item, index) => {
      if (isEmpty(item)) return;
      const itemPath = Array.isArray(value) ? `${path}[${index}]` : path;
      if (type === INLINE_RESOURCE) {
        const pad = indent.repeat(depth);
        lines.push(`${pad}<${name}>`);
        writeResource(item, depth + 1, itemPath);
        lines.push(`${pad}</${name}>`);
      } else {
        writeComplex(name, type, item, depth, itemPath);
      }
    });
  }

  if (xmlDeclaration) lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  writeResource(resource, 0, 'resource', FHIR_NAMESPACE);
  return `${lines.join('\n')}\n`;
}
