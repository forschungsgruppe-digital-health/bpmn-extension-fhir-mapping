/**
 * One mapping as a `ConceptMap.group.element.target` and back.
 *
 * | Mapping | Target |
 * |---|---|
 * | `id` | `id` |
 * | `resourceType` | `code` |
 * | `profile` | first `product`, property `<Type>.meta.profile` |
 * | `extensions` | `product`, property `<Type>.extension.url`, label as `display` |
 * | `elements` | `product`: path, `system`, `value` |
 * | `elements[].valueType` | `ofType(<type>)` at the end of the path |
 * | `elements[].annotationRef` | extension `elementSource` on the value, `#<id>` |
 * | `role`, `label`, package | target property |
 *
 * The FHIR version of the target belongs to the group; see `concept-map.js`.
 * The BPMN file and the export use the same functions, so that there is one
 * form.
 *
 * @module concept-map/mapping-target
 */

import { fromRoleCode, isMappingRole, toRoleCode } from '../core/roles.js';
import { localName } from '../core/terminology.js';
import { normalizeFhirVersion } from '../fhir/versions.js';
import {
  childrenOf, createFhirNode, extensionValueOf, inOrder, setChildren, textOf, valueOf
} from './fhir-nodes.js';
import { EXTENSION_URLS, ROLE_SYSTEM, TARGET_PROPERTIES } from './vocabulary.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').Moddle} Moddle */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('../core/types.js').ElementMappingData} ElementMappingData */

/** Children of a target in the order of FHIR R4. */
const TARGET_CHILDREN = [
  'extension', 'modifierExtension', 'code', 'display', 'equivalence', 'comment', 'dependsOn', 'product'
];

/** A BPMN element and a FHIR type are never equivalent. */
const RELATED_TO = 'relatedto';

/** What a row about the profile, and about an extension, has after the type. */
const PROFILE_PATH = '.meta.profile';
const EXTENSION_PATH = '.extension.url';
/** A path that ends with the type of its value. */
const TYPED_PATH = /^(.+)\.ofType\(([A-Za-z][\w.]*)\)$/;
const DATA_TYPE = /^[A-Za-z][\w.]*$/;
const RESOURCE_TYPE = /^[A-Za-z]\w*$/;

// ── mapping data ─────────────────────────────────────────

/**
 * Bring mapping data into the one form it is stored in: texts trimmed, empty
 * values left out, element paths without `[x]`, FHIR versions in full.
 *
 * @param {Partial<FhirMappingData>} data - Mapping data.
 * @returns {FhirMappingData} The normalised copy; `extensions` and `elements` are always arrays.
 * @throws {TypeError} When an item of a list is incomplete.
 * @internal
 */
export function normalizeMappingData(data) {
  return /** @type {FhirMappingData} */ (withoutEmpty({
    id: textOf(data.id),
    resourceType: textOf(data.resourceType),
    profile: textOf(data.profile),
    fhirVersion: normalizeFhirVersion(data.fhirVersion) ?? textOf(data.fhirVersion),
    packageName: textOf(data.packageName),
    packageVersion: textOf(data.packageVersion),
    label: textOf(data.label),
    role: textOf(data.role),
    extensions: listOf(data.extensions, 'extensions').map(normalizeExtension),
    elements: listOf(data.elements, 'elements').map(normalizeStatement)
  }));
}

function listOf(value, name) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError(`"${name}" of a mapping must be an array.`);
  return value;
}

function normalizeExtension(extension) {
  const url = textOf(extension?.url);
  if (!url) throw new TypeError('A FHIR extension of a mapping needs a "url".');
  return withoutEmpty({
    url,
    label: textOf(extension.label),
    packageName: textOf(extension.packageName),
    packageVersion: textOf(extension.packageVersion)
  });
}

/** @returns {ElementMappingData} */
function normalizeStatement(statement) {
  const text = textOf(statement?.path)?.replaceAll('[x]', '');
  if (!text) throw new TypeError('An element mapping needs a "path".');
  const { path, valueType } = splitTypedPath(text);
  return /** @type {ElementMappingData} */ (withoutEmpty({
    path,
    system: textOf(statement.system),
    value: textOf(statement.value),
    valueType: textOf(statement.valueType) ?? valueType,
    annotationRef: textOf(statement.annotationRef)
  }));
}

/**
 * Mapping data after a change, in the form it is stored in.
 *
 * What the change says is normalised and checked. What is stored already stays
 * as it is, also the unchanged items of a list the change contains. So a file
 * with content that this extension would not write stays editable; the lint
 * rules report it.
 *
 * @param {Partial<FhirMappingData>} change - The keys to change. A key without
 *   a value removes it; `extensions` and `elements` are the complete lists.
 * @param {FhirMappingData} [stored] - The mapping as it was read; none for a new one.
 * @returns {FhirMappingData} The complete mapping; `extensions` and `elements` are always arrays.
 * @throws {TypeError} When something new is incomplete or cannot be stored.
 * @internal
 */
export function changeMappingData(change, stored = { extensions: [], elements: [] }) {
  const { extensions, elements, ...values } = change;
  const normalized = normalizeMappingData(values);
  const changed = { ...stored };
  for (const key of Object.keys(values)) changed[key] = normalized[key];
  // The type is the beginning of the path of the profile and of an extension.
  const { resourceType } = changed;
  if (resourceType && resourceType !== stored.resourceType && !isUriReference(resourceType)) {
    throw new TypeError(`"${resourceType}" is not the name of a FHIR type.`);
  }
  const { profile = '' } = normalized;
  if (/\s/.test(profile) && profile !== textOf(stored.profile)) {
    throw new TypeError(`The profile URL "${profile}" must not contain spaces.`);
  }

  const storedExtensions = stored.extensions || [];
  if (Object.hasOwn(change, 'extensions')) {
    const { items, added } = mergeList(listOf(extensions, 'extensions'), storedExtensions, normalizeExtension);
    const countIn = (list, url) => list.filter(extension => extension.url === url).length;
    for (const extension of added) {
      assertExtension(extension);
      const count = countIn(items, extension.url);
      if (count > 1 && count > countIn(storedExtensions, extension.url)) {
        throw new TypeError(`The extension "${extension.url}" is listed more than once.`);
      }
    }
    changed.extensions = items;
  }
  if (Object.hasOwn(change, 'elements')) {
    const { items, added } = mergeList(listOf(elements, 'elements'), stored.elements || [], normalizeStatement);
    for (const statement of added) assertStatement(statement, changed.resourceType);
    changed.elements = items;
  }
  return /** @type {FhirMappingData} */ (withoutEmpty(changed));
}

/** A changed list: items that are stored already as they are, new ones normalised and also in `added`. */
function mergeList(list, stored, normalize) {
  const contentOf = item => JSON.stringify(Object.entries(item ?? {}).filter(([, value]) => value !== undefined).sort());
  const left = [...stored];
  const added = [];
  const items = list.map(item => {
    const index = left.findIndex(candidate => contentOf(candidate) === contentOf(item));
    if (index >= 0) return left.splice(index, 1)[0];
    added.push(normalize(item));
    return added.at(-1);
  });
  return { items, added };
}

function assertExtension({ url, packageName = '', packageVersion = '' }) {
  if (/\s/.test(url)) throw new TypeError(`The extension URL "${url}" must not contain spaces.`);
  if (/\s/.test(packageName + packageVersion)) {
    throw new TypeError(`The package of the extension "${url}" must not contain spaces.`);
  }
}

/** FHIR stores the path, the code system and the reference to an annotation as URIs. */
function assertStatement({ path, system, value, valueType, annotationRef }, type) {
  if (!isUriReference(path)) {
    throw new TypeError(`The element path "${path}" must not contain spaces, square brackets, "%", or ":" other than before a slice name.`);
  }
  if (path.endsWith('.')) {
    throw new TypeError(`The element path "${path}" must not end with a dot: it names no element.`);
  }
  if (valueType && !DATA_TYPE.test(valueType)) {
    throw new TypeError(`"${valueType}" is not the name of a FHIR data type.`);
  }
  if (system && !isUriReference(system)) {
    throw new TypeError(`The code system "${system}" is not a valid URI.`);
  }
  if (annotationRef && !isUriReference(`#${annotationRef}`)) {
    throw new TypeError(`The annotation id "${annotationRef}" must not contain spaces, square brackets, "#" or "%".`);
  }
  // Such a row is read as the profile, or as an extension, of the mapping.
  if (value === undefined || valueType || annotationRef) return;
  if (isAbout(path, PROFILE_PATH, type)) {
    throw new TypeError(`State the value of "${path}" as the profile of the mapping ("profile").`);
  }
  if (isAbout(path, EXTENSION_PATH, type)) {
    throw new TypeError(`State the value of "${path}" as an extension of the mapping ("extensions").`);
  }
}

/**
 * Whether a text can be the value of a FHIR `uri`: a URI reference by RFC 3986,
 * as far as the XML Schema of FHIR checks it. A colon ends the scheme, or comes
 * after the first "/", "?" or "#".
 *
 * @param {string} text - Text without surrounding spaces.
 * @returns {boolean} `true` for a valid URI reference.
 * @internal
 */
export function isUriReference(text) {
  return !/[\s[\]]|%(?![0-9a-f]{2})|#.*#/i.test(text) && /^(?:[a-z][a-z0-9+.-]*:|[^:/?#]*(?:[/?#]|$))/i.test(text);
}

function splitTypedPath(property) {
  const [, path = property, valueType] = TYPED_PATH.exec(property) || [];
  return { path, valueType };
}

function withoutEmpty(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

// ── writing ──────────────────────────────────────────────

/**
 * The FHIR form of a mapping.
 *
 * @param {FhirMappingData} data - Normalised mapping data. A statement may have a
 *   `display` for its value; only the export states one.
 * @returns {object} `ConceptMap.group.element.target` in JSON form, keys in FHIR order.
 * @internal
 */
export function toTarget(data) {
  const { id, resourceType, profile, extensions = [], elements = [] } = data;
  return withoutEmpty({
    id,
    extension: toProperties(data),
    code: resourceType,
    equivalence: RELATED_TO,
    product: [
      ...(profile ? [{ property: `${resourceType || 'Resource'}${PROFILE_PATH}`, value: profile }] : []),
      ...extensions.map(({ url, label }) => withoutEmpty({
        property: `${resourceType || 'DomainResource'}${EXTENSION_PATH}`, value: url, display: label
      })),
      ...elements.map(toProduct)
    ]
  });
}

function toProperties({ role, label, packageName, packageVersion, extensions = [] }) {
  const property = (code, value) => ({
    url: EXTENSION_URLS.targetProperty,
    extension: [{ url: 'code', valueCode: code }, { url: 'value', ...value }]
  });
  const origin = joinPackage(packageName, packageVersion);
  return [
    ...(role ? [property('role', {
      valueCoding: { system: ROLE_SYSTEM, code: isMappingRole(role) ? toRoleCode(role) : role }
    })] : []),
    ...(label ? [property('label', { valueString: label })] : []),
    ...(origin ? [property('package', { valueString: origin })] : []),
    ...extensions.flatMap(extension => {
      const source = joinPackage(extension.packageName, extension.packageVersion);
      return source ? [property('extension-package', { valueString: `${extension.url} ${source}` })] : [];
    })
  ];
}

function toProduct({ path, system, value, valueType, annotationRef, display }) {
  const extension = [];
  if (annotationRef) extension.push({ url: EXTENSION_URLS.elementSource, valueUri: `#${annotationRef}` });
  // FHIR requires a value. A mapping can name an element without one.
  else if (value === undefined) extension.push({ url: EXTENSION_URLS.dataAbsentReason, valueCode: 'unknown' });
  return withoutEmpty({
    property: valueType ? `${path}.ofType(${valueType})` : path,
    system,
    value,
    _value: extension.length ? { extension } : undefined,
    display
  });
}

/** Package and version as the FHIR package tools write them: `name#version`. */
function joinPackage(name, version) {
  return name || version ? `${name ?? ''}${version ? `#${version}` : ''}` : undefined;
}

function splitPackage(text = '') {
  const [name, ...version] = text.split('#');
  return withoutEmpty({ packageName: textOf(name), packageVersion: textOf(version.join('#')) });
}

// ── reading ──────────────────────────────────────────────

/**
 * Read a mapping from the target of a ConceptMap.
 *
 * @param {ModdleElement} target - `target` element of the model.
 * @param {string} [fhirVersion] - `targetVersion` of its group.
 * @returns {FhirMappingData} The mapping; it shares nothing with the model.
 * @internal
 */
export function readTarget(target, fhirVersion) {
  const properties = childrenOf(target, 'extension').map(readProperty).filter(Boolean);
  const property = name => properties.find(({ code }) => code === name)?.value;
  const type = valueOf(target, 'code');
  const extensionPackages = properties
    .filter(({ code, value }) => code === 'extension-package' && value)
    .map(({ value }) => ({ url: value.split(' ', 1)[0], origin: splitPackage(value.slice(value.indexOf(' ') + 1)) }));
  /** In a file that lists an extension twice, the packages are in the order of the extensions. */
  const takePackage = url => {
    const index = extensionPackages.findIndex(candidate => candidate.url === url);
    return index < 0 ? {} : extensionPackages.splice(index, 1)[0].origin;
  };

  let profile;
  const extensions = [];
  const elements = [];
  for (const row of childrenOf(target, 'product').map(product => readProduct(product, type))) {
    if (!row) continue;
    if (row.profile && !profile) profile = row.profile;
    else if (row.extension) extensions.push({ ...row.extension, ...takePackage(row.extension.url) });
    else elements.push(row.statement);
  }

  return /** @type {FhirMappingData} */ (withoutEmpty({
    id: target.id === undefined || target.id === '' ? undefined : String(target.id),
    resourceType: type,
    profile,
    fhirVersion,
    ...splitPackage(property('package')),
    label: property('label'),
    role: fromRoleCode(property('role')),
    extensions,
    elements
  }));
}

/** A target property of this extension; `undefined` for any other extension of the target. */
function readProperty(node) {
  if (node.url !== EXTENSION_URLS.targetProperty) return undefined;
  const code = extensionValueOf(node, 'code')?.text;
  if (!code || !Object.hasOwn(TARGET_PROPERTIES, code)) return undefined;
  const value = extensionValueOf(node, 'value');
  return { code, value: value?.text ?? valueOf(value?.node, 'code') };
}

/**
 * Read a `product`. A row says one of three things: the profile of the target,
 * an extension it uses, or something about one of its elements.
 *
 * @param {ModdleElement} node - `product` element of the model.
 * @param {string} [type] - FHIR type of the target.
 * @returns {{ profile?: string, extension?: { url: string, label?: string }, statement: ElementMappingData } | undefined}
 *   `undefined` for a row without a property, which says nothing.
 */
function readProduct(node, type) {
  const property = valueOf(node, 'property');
  if (!property) return undefined;
  const value = valueOf(node, 'value');
  const source = extensionValueOf(childrenOf(node, 'value')[0], EXTENSION_URLS.elementSource)?.text;
  const annotationRef = source?.startsWith('#') ? textOf(source.slice(1)) : undefined;
  const statement = /** @type {ElementMappingData} */ (withoutEmpty({
    ...splitTypedPath(property), system: valueOf(node, 'system'), value, annotationRef
  }));
  const isPlain = value !== undefined && annotationRef === undefined && statement.valueType === undefined;
  return {
    statement,
    ...(isPlain && isAbout(property, PROFILE_PATH, type) ? { profile: value } : {}),
    ...(isPlain && isAbout(property, EXTENSION_PATH, type)
      ? { extension: withoutEmpty({ url: value, label: valueOf(node, 'display') }) }
      : {})
  };
}

/** Whether a property is a path below the target itself: below its type, or a type it is based on. */
function isAbout(property, path, type) {
  if (!property.endsWith(path)) return false;
  const start = property.slice(0, -path.length);
  return start === type || RESOURCE_TYPE.test(start);
}

// ── changing ─────────────────────────────────────────────

/**
 * Write changed mapping data into a target and keep everything in it that this
 * extension does not write: other extensions, `display`, `comment`,
 * `dependsOn`, another `equivalence`, and what an unchanged row carries besides
 * its statement.
 *
 * @param {Moddle} moddle - The `moddle` service.
 * @param {ModdleElement} target - `target` element; it must not be part of the model yet.
 * @param {FhirMappingData} data - Normalised mapping data.
 * @returns {ModdleElement} The changed target.
 * @internal
 */
export function writeTarget(moddle, target, data) {
  const written = createFhirNode(moddle, 'target', toTarget(data));
  const type = valueOf(target, 'code');
  const isSameType = type === data.resourceType;
  const before = new Map();
  const kept = [];
  for (const child of childrenOf(target)) {
    const key = keyOf(child, type);
    if (key === undefined) kept.push(child);
    else before.set(key, [...(before.get(key) || []), child]);
  }
  const children = childrenOf(written).map(child => {
    const present = before.get(keyOf(child, data.resourceType))?.shift();
    // The path of the profile and of an extension begins with the type.
    if (present && !isSameType) copyProperty(child, present);
    return present ?? child;
  });

  if (written.id === undefined) delete target.id;
  else target.id = written.id;
  return setChildren(target, inOrder([...children, ...kept], TARGET_CHILDREN));
}

/** Give a row the property of another one; other children have none. */
function copyProperty(from, to) {
  const [source] = childrenOf(from, 'property');
  const [property] = childrenOf(to, 'property');
  if (source && property) property.value = source.value;
}

/**
 * What a child of a target says, as text: children with equal keys are
 * interchangeable. `undefined` for what this extension does not write.
 *
 * What a file can say in another way is not part of the key: the code system of
 * a role, and the type in the path of the profile or of an extension.
 */
function keyOf(child, type) {
  switch (localName(child.$type)) {
  case 'extension': {
    const property = readProperty(child);
    if (!property) return undefined;
    const { code, value } = property;
    // As the mapping data has it, so that a role with a code of another system counts as unchanged.
    return JSON.stringify(['property', code, code === 'role' ? fromRoleCode(value) : value]);
  }
  case 'code':
    return JSON.stringify(['code', textOf(child.value)]);
  case 'equivalence':
    return 'equivalence';
  case 'product': {
    const row = readProduct(child, type);
    if (!row) return undefined;
    const { profile, extension, statement } = row;
    return JSON.stringify(profile ? { profile } : extension ? { extension } : { statement });
  }
  default:
    return undefined;
  }
}
