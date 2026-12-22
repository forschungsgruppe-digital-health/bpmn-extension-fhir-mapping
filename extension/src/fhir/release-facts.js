/**
 * What a FHIR package says about the types it defines, in a form that is
 * convenient to ask. For a whole FHIR release that is its core package.
 *
 * The export writes FHIR resources and must know how the target release builds
 * them: whether an element exists, in which order elements are written, which
 * codes a binding allows, what a canonical may point to, which workflow
 * pattern a resource type follows. All of this is in the index of the core
 * package; this module only makes it accessible. It does not know any type by
 * name and answers `undefined` for what the package does not state.
 *
 * @module fhir/release-facts
 */

import { FhirPackageError } from './FhirPackageError.js';
import { assertFhirPackageIndex } from './package.js';
import { getFhirVersionOfCorePackage, normalizeFhirVersion } from './versions.js';

/** @typedef {import('../core/types.js').FhirReleaseFacts} FhirReleaseFacts */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('../core/types.js').FhirElementFacts} FhirElementFacts */
/** @typedef {import('./package.js').FhirPackageIndex} FhirPackageIndex */
/** @typedef {import('./structures.js').FhirElementRow} FhirElementRow */

/** Types whose children are defined in place, below the element. */
const INLINE_TYPES = ['BackboneElement', 'Element'];
const NO_TARGETS = Object.freeze(/** @type {string[]} */ ([]));

/**
 * Test whether an index holds what {@link createFhirReleaseFacts} needs: the
 * definitions of resource types and their structures. The index of an
 * implementation guide does not, and neither does an index of a core package
 * that was built without the kind `resource`.
 *
 * @param {FhirPackageIndex} index - Package index.
 * @returns {boolean} `true` when the index describes a FHIR release.
 */
export function describesFhirRelease(index) {
  return index.structures.length > 0 && index.definitions.some(definition => definition.kind === 'resource');
}

/**
 * Test whether an index is that of a FHIR core package, whatever its name.
 * Other packages can define resource types, too, but only the core package
 * defines the type that all of them are based on.
 *
 * @param {FhirPackageIndex} index - Package index.
 * @returns {boolean} `true` for a FHIR core package.
 */
export function isFhirCoreIndex(index) {
  return describesFhirRelease(index)
    && index.structures.some(({ type, kind }) => type === 'Resource' && kind === 'resource');
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** @returns {FhirElementFacts} */
function decodeRow(type, /** @type {FhirElementRow} */ row, bindings) {
  const [path, types, flags = '', valueSet, strength] = row;
  /** @type {any} */
  const element = {
    path: `${type}.${path}`,
    types: Object.freeze(typeof types === 'string' ? [] : types.map(entry => {
      const [code, ...targets] = typeof entry === 'string' ? [entry] : entry;
      return Object.freeze({ code, targets: targets.length ? Object.freeze(targets) : NO_TARGETS });
    })),
    repeats: flags.includes('*'),
    attribute: flags.includes('@')
  };
  if (typeof types === 'string') element.contentReference = types.slice(1);
  if (valueSet) element.binding = Object.freeze({ valueSet, strength, ...bindings.get(valueSet) });
  return Object.freeze(element);
}

function refuseChange() {
  throw new TypeError('What a FHIR package states is read-only.');
}

/** `Object.freeze()` alone does not protect the entries of a Map. */
function freezeMap(map) {
  return Object.freeze(Object.assign(map, { set: refuseChange, delete: refuseChange, clear: refuseChange }));
}

/** The children of `parent` as FHIR XML writes them, from elements in snapshot order. */
function toXmlElements(parent, elements) {
  const prefix = `${parent}.`;
  const children = new Map();
  for (const element of elements) {
    if (!element.path.startsWith(prefix)) continue;
    const name = element.path.slice(prefix.length);
    if (name.includes('.')) continue;
    if (element.contentReference) {
      children.set(name, element.contentReference);
      continue;
    }
    for (const { code } of element.types) {
      const key = name.endsWith('[x]') ? name.slice(0, -3) + capitalise(code) : name;
      children.set(key, element.attribute ? '@' : INLINE_TYPES.includes(code) ? element.path : code);
    }
  }
  return children.size ? freezeMap(children) : undefined;
}

/**
 * The types of a package index, decoded on first use.
 *
 * @typedef {object} PackageTypes
 * @property {ReadonlyArray<string>} resourceTypes - Names of the resource types, sorted.
 * @property {(name: string) => FhirTypeFacts | undefined} getType - A type the package defines.
 */

/** @type {WeakMap<FhirPackageIndex, PackageTypes>} */
const packageTypes = new WeakMap();

/** @returns {PackageTypes} The types of an index, decoded once for all that ask. */
function readTypes(/** @type {FhirPackageIndex} */ index) {
  let known = packageTypes.get(index);
  if (known) return known;

  const structures = new Map(index.structures.map(structure => [structure.type, structure]));
  const definitions = new Map(index.definitions
    .filter(definition => definition.kind === 'resource')
    .map(definition => [definition.type, definition]));
  const bindings = new Map(index.valueSets.map(({ url, systems }) => [url, {
    codes: Object.freeze([...new Set(systems.flatMap(([, codes]) => codes))]),
    systems: Object.freeze(systems.map(([system, codes]) => Object.freeze({ system, codes: Object.freeze([...codes]) })))
  }]));
  /** @type {Map<string, FhirTypeFacts>} */
  const types = new Map();

  known = {
    resourceTypes: Object.freeze([...definitions.keys()].sort()),
    getType(name) {
      const structure = structures.get(name);
      const definition = definitions.get(name);
      if (!types.has(name) && (structure || definition)) {
        types.set(name, Object.freeze({
          name,
          kind: structure?.kind ?? 'resource',
          abstract: structure?.abstract === true,
          // a definition without snapshot has no structure
          elements: Object.freeze((structure?.elements || []).map(row => decodeRow(name, row, bindings))),
          workflowPattern: definition?.workflowPatterns?.[0] ?? null,
          workflowPatterns: Object.freeze([...(definition?.workflowPatterns || [])]),
          ...(definition?.category ? { category: definition.category } : {})
        }));
      }
      return types.get(name);
    }
  };
  packageTypes.set(index, known);
  return known;
}

/**
 * What any package says about a type it defines.
 *
 * @param {FhirPackageIndex} index - Package index.
 * @param {string} name - Type name.
 * @returns {FhirTypeFacts | undefined} The facts; `undefined` when the package does not define the type.
 */
export function getPackageType(index, name) {
  return readTypes(index).getType(name);
}

/**
 * Make the facts of a FHIR core package accessible.
 *
 * A catalog does this in `getReleaseFacts()`. Call the function yourself to
 * use a package index without a catalog.
 *
 * @param {FhirPackageIndex} index - Index of a FHIR core package.
 * @returns {FhirReleaseFacts} The facts. Everything it returns is frozen and
 *   decoded on first use.
 * @throws {FhirPackageError} `format` when the value is not a usable index,
 *   `missing-package` when the index does not describe a FHIR release.
 * @example
 * ```js
 * const facts = createFhirReleaseFacts(await loadFhirPackage({ name: 'hl7.fhir.r4.core', version: '4.0.1' }));
 * facts.getElement('PlanDefinition.action.relatedAction.targetId');       // undefined in R4
 * facts.getElement('ActivityDefinition.kind').binding.codes;              // ['Appointment', …]
 * [...facts.getXmlElements('Coding').keys()];                             // ['id', 'extension', 'system', …]
 * ```
 * @category FHIR packages
 */
export function createFhirReleaseFacts(index) {
  assertFhirPackageIndex(index);
  if (!describesFhirRelease(index)) {
    throw new FhirPackageError(
      `${index.name}@${index.version} does not describe the resource types of a FHIR release; the index of a FHIR core package is needed.`,
      { kind: 'missing-package', packageName: index.name, packageVersion: index.version }
    );
  }
  const { resourceTypes, getType } = readTypes(index);
  /** @type {Map<string, Map<string, FhirElementFacts>>} */
  const elementsByPath = new Map();
  const xmlElements = new Map();

  const typeOf = path => (typeof path === 'string' ? getType(path.split('.')[0]) : undefined);

  return Object.freeze({
    fhirVersion: normalizeFhirVersion(index.fhirVersion) || getFhirVersionOfCorePackage(index.name) || '',
    package: Object.freeze({ name: index.name, version: index.version }),
    resourceTypes,
    getType,
    getElement(path) {
      const type = typeOf(path);
      if (!type) return undefined;
      let byPath = elementsByPath.get(type.name);
      if (!byPath) {
        byPath = new Map(type.elements.map(element => [element.path, element]));
        elementsByPath.set(type.name, byPath);
      }
      return byPath.get(path);
    },
    getXmlElements(parent) {
      const type = typeOf(parent);
      if (!type) return undefined;
      if (!xmlElements.has(parent)) xmlElements.set(parent, toXmlElements(parent, type.elements));
      return xmlElements.get(parent);
    }
  });
}
