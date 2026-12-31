/**
 * Structural facts of the types a FHIR package defines.
 *
 * The catalog needs names; the export needs to know how a type is built: the
 * elements in the order of the snapshot, their types, what a canonical or a
 * reference may point to, and the codes a `code` element accepts. This module
 * reduces StructureDefinitions, ValueSets and CodeSystems to these facts. It
 * treats every type alike and knows none by name.
 *
 * Package content is untrusted. Everything derived here is bounded by
 * {@link STRUCTURE_LIMITS}, and names from a package are never used as object
 * keys.
 *
 * @module fhir/structures
 */

import { getDerivation } from './definitions.js';

/**
 * One element of a type, as a compact row: path below the type, types, flags,
 * value set, binding strength. Trailing parts that say nothing are left out.
 *
 * - The path is relative to the type (`action.definition[x]`).
 * - The types are an array of type names, each a string or an array that
 *   starts with the name and goes on with the targets of a canonical or a
 *   reference. A string that starts with `#` stands for a content reference.
 * - The flags are a string: `*` for an element that repeats, `@` for an
 *   XML attribute.
 * - Value set and strength are present for bound `code` elements only.
 *
 * @typedef {readonly [path: string, types: string | ReadonlyArray<string | ReadonlyArray<string>>, flags?: string, valueSet?: string, strength?: string]} FhirElementRow - One element of a type, as a package index stores it.
 * @category FHIR packages
 */

/**
 * The structure of one resource type or complex data type.
 *
 * @typedef {object} FhirTypeStructure - Structure of a type a package defines.
 * @property {string} type - Type name.
 * @property {'resource'|'complex-type'} kind - What the type is.
 * @property {true} [abstract] - Present for an abstract type.
 * @property {ReadonlyArray<FhirElementRow>} elements - The elements below the type, in snapshot order.
 * @category FHIR packages
 */

/**
 * The codes of a value set that a `code` element is bound to.
 *
 * @typedef {object} FhirValueSetCodes - Enumerated value set.
 * @property {string} url - Canonical URL without version.
 * @property {ReadonlyArray<readonly [system: string, codes: ReadonlyArray<string>]>} systems - Codes by code system, in the order of the value set.
 * @category FHIR packages
 */

/**
 * Bounds for what is derived from untrusted package content. The largest type
 * in the core packages of R4, R4B and R5 has 315 elements, the largest value
 * set kept has 346 codes.
 */
export const STRUCTURE_LIMITS = Object.freeze({
  /** Elements of one type; a type with more is skipped. */
  maxElements: 10000,
  /** Codes of one code system or value set; one with more counts as not enumerable. */
  maxCodes: 5000,
  /** Includes and excludes of one value set and the value sets they name; one with more counts as not enumerable. */
  maxValueSetParts: 500,
  /** Value sets that include value sets, counted from the one an element is bound to. */
  maxValueSetDepth: 8,
  /**
   * Codes and code systems handled in all while the value sets of a package are
   * enumerated. Value sets that include or intersect each other can multiply a
   * few bytes; when this is used up, the remaining ones count as not
   * enumerable. R5 needs about 3,100.
   */
  maxExpansion: 1000000
});

const CORE_DEFINITION = 'http://hl7.org/fhir/StructureDefinition/';
const SYSTEM_TYPE = /^http:\/\/hl7\.org\/fhirpath\/System\.(\w+)$/;
const TYPE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
const STRENGTHS = ['required', 'extensible', 'preferred', 'example'];

/** Resource types the scanner reads. */
export const SCANNED_RESOURCE_TYPES = Object.freeze(['StructureDefinition', 'ValueSet', 'CodeSystem']);

function array(value) {
  return Array.isArray(value) ? value : [];
}

/** A canonical URL without its version. */
function canonical(value) {
  return typeof value === 'string' ? value.split('|')[0].trim() : '';
}

function toTarget(profile) {
  const url = canonical(profile);
  return url.startsWith(CORE_DEFINITION) ? url.slice(CORE_DEFINITION.length) : url;
}

/**
 * FHIRPath system types stand for the value of a primitive. They occur on
 * `Element.id` and `Extension.url`; the id of a resource is of type `id`, which
 * R4 does not say.
 */
function toTypeName(code, isResourceId) {
  const system = SYSTEM_TYPE.exec(code);
  if (!system) return code;
  return isResourceId ? 'id' : system[1].charAt(0).toLowerCase() + system[1].slice(1);
}

function toRow(element, path, isResource) {
  /** @type {string | Array<string | string[]>} */
  let types;
  if (typeof element.contentReference === 'string') {
    types = `#${element.contentReference.replace(/^.*#/, '')}`;
  } else {
    types = array(element.type)
      .filter(type => typeof type?.code === 'string')
      .map(type => {
        const name = toTypeName(type.code, isResource && path === 'id');
        const targets = array(typeof type.targetProfile === 'string' ? [type.targetProfile] : type.targetProfile)
          .map(toTarget).filter(Boolean);
        return targets.length ? [name, ...targets] : name;
      });
  }
  const repeats = element.max !== undefined && element.max !== '0' && element.max !== '1';
  const attribute = array(element.representation).includes('xmlAttr');
  const flags = (repeats ? '*' : '') + (attribute ? '@' : '');
  const valueSet = array(element.type).some(type => type?.code === 'code') ? canonical(element.binding?.valueSet) : '';
  if (valueSet) {
    const strength = STRENGTHS.includes(element.binding.strength) ? element.binding.strength : 'example';
    return /** @type {FhirElementRow} */ ([path, types, flags, valueSet, strength]);
  }
  return /** @type {FhirElementRow} */ (flags ? [path, types, flags] : [path, types]);
}

/**
 * Reduce a StructureDefinition to the structure of the type it defines.
 *
 * @param {any} resource - A parsed StructureDefinition.
 * @returns {FhirTypeStructure | undefined} The structure; `undefined` for a
 *   profile, an extension, a primitive type, a logical model or a definition without snapshot.
 */
export function summarizeTypeStructure(resource) {
  if (resource?.resourceType !== 'StructureDefinition') return undefined;
  const { type, kind } = resource;
  if ((kind !== 'resource' && kind !== 'complex-type') || getDerivation(resource) === 'constraint') return undefined;
  if (typeof type !== 'string' || !TYPE_NAME.test(type)) return undefined;
  const snapshot = resource.snapshot?.element;
  if (!Array.isArray(snapshot) || snapshot.length > STRUCTURE_LIMITS.maxElements) return undefined;

  const elements = [];
  const prefix = `${type}.`;
  for (const element of snapshot) {
    if (typeof element?.path !== 'string' || !element.path.startsWith(prefix)) continue;
    elements.push(toRow(element, element.path.slice(prefix.length), kind === 'resource'));
  }
  if (!elements.length) return undefined;
  return { type, kind, ...(resource.abstract === true ? { abstract: /** @type {const} */ (true) } : {}), elements };
}

/** All codes of a concept hierarchy, or `undefined` when there are too many. Iterative: the nesting is not trusted. */
function listCodes(concepts) {
  const codes = [];
  const stack = [...array(concepts)].reverse();
  while (stack.length) {
    const concept = stack.pop();
    if (typeof concept?.code === 'string') codes.push(concept.code);
    if (codes.length > STRUCTURE_LIMITS.maxCodes) return undefined;
    for (const child of [...array(concept?.concept)].reverse()) stack.push(child);
  }
  return codes;
}

/** A `compose.include` or `compose.exclude`, without what is not needed. */
function toPart(part) {
  return {
    system: typeof part?.system === 'string' ? canonical(part.system) : undefined,
    codes: Array.isArray(part?.concept) && part.concept.length ? listCodes(part.concept) ?? null : undefined,
    valueSets: [...new Set(array(part?.valueSet).map(canonical).filter(Boolean))],
    filtered: array(part?.filter).length > 0
  };
}

/** `a` without (or, with `keep`, restricted to) the codes of `b`. Both are maps from system to codes. */
function select(a, b, keep) {
  const result = new Map();
  for (const [system, codes] of a) {
    const other = new Set(b.get(system));
    const left = codes.filter(code => other.has(code) === keep);
    if (left.length) result.set(system, left);
  }
  return result;
}

function union(parts) {
  const merged = new Map();
  for (const part of parts) {
    for (const [system, codes] of part) {
      if (!merged.has(system)) merged.set(system, new Set());
      for (const code of codes) merged.get(system).add(code);
    }
  }
  return new Map([...merged].map(([system, codes]) => [system, [...codes]]));
}

function count(systems) {
  let total = 0;
  for (const codes of systems.values()) total += codes.length;
  return total;
}

/**
 * The codes of a value set, or `null` when the package does not enumerate them.
 *
 * @typedef {object} Expansion
 * @property {Map<string, string[]> | null} systems - Codes by code system.
 * @property {number} depth - Value sets below this one, on the longest way down; 0 for one that includes none.
 */

/** @type {Readonly<Expansion>} */
const NOT_ENUMERABLE = Object.freeze({ systems: null, depth: 0 });

/**
 * Collects the structural facts of one package while its files are read. Only
 * reduced forms are kept, so the parsed resources can be garbage-collected.
 */
export class StructureCollector {
  constructor() {
    /** @type {Map<string, FhirTypeStructure>} */
    this.structures = new Map();
    /** @type {Map<string, { include: ReturnType<typeof toPart>[], exclude: ReturnType<typeof toPart>[] }>} */
    this.valueSets = new Map();
    /** @type {Map<string, string[]>} */
    this.codeSystems = new Map();
    /** Codes and code systems handled so far, see `STRUCTURE_LIMITS.maxExpansion`. */
    this.expansion = 0;
  }

  /**
   * Take what is of interest from a resource; everything else is ignored.
   *
   * @param {any} resource - A parsed resource of the package.
   * @returns {void}
   */
  add(resource) {
    if (resource?.resourceType === 'StructureDefinition') {
      const structure = summarizeTypeStructure(resource);
      if (structure && !this.structures.has(structure.type)) this.structures.set(structure.type, structure);
      return;
    }
    const url = canonical(resource?.url);
    if (!url) return;
    if (resource.resourceType === 'ValueSet' && resource.compose && !this.valueSets.has(url)) {
      const include = array(resource.compose.include);
      const exclude = array(resource.compose.exclude);
      const size = [...include, ...exclude].reduce((total, part) => total + 1 + array(part?.valueSet).length, 0);
      if (size > STRUCTURE_LIMITS.maxValueSetParts) return;
      this.valueSets.set(url, { include: include.map(toPart), exclude: exclude.map(toPart) });
    } else if (resource.resourceType === 'CodeSystem' && resource.content === 'complete' && !this.codeSystems.has(url)) {
      const codes = listCodes(resource.concept);
      if (codes?.length) this.codeSystems.set(url, codes);
    }
  }

  /**
   * The facts, in a deterministic order: types by name, value sets by URL.
   * Only value sets that an element of the package's own types is bound to are
   * kept, and only when their codes can be enumerated from the package.
   *
   * @returns {{ structures: FhirTypeStructure[], valueSets: FhirValueSetCodes[] }} The facts.
   */
  finish() {
    const structures = [...this.structures.values()].sort((a, b) => (a.type < b.type ? -1 : 1));
    const bound = new Set(structures.flatMap(structure => structure.elements.map(row => row[3]).filter(Boolean)));
    /** @type {Map<string, Expansion>} */
    const expanded = new Map();
    const valueSets = [];
    for (const url of /** @type {string[]} */ ([...bound].sort())) {
      const { systems } = this.#expand(url, expanded, 0) || NOT_ENUMERABLE;
      if (systems?.size) valueSets.push({ url, systems: /** @type {Array<[string, string[]]>} */ ([...systems]) });
    }
    return { structures, valueSets };
  }

  /**
   * Enumerate a value set, once for all that include it.
   *
   * Whether a chain of value sets is too long depends on where it starts, so
   * that answer is not kept: a value set further down can be fine on its own.
   *
   * @param {string} url - Canonical URL of the value set.
   * @param {Map<string, Expansion>} expanded - What is known already.
   * @param {number} depth - Value sets above this one.
   * @returns {Expansion | undefined} The codes; `undefined` when the chain gets too long.
   */
  #expand(url, expanded, depth) {
    const known = expanded.get(url);
    if (known) return depth + known.depth > STRUCTURE_LIMITS.maxValueSetDepth ? undefined : known;
    if (depth > STRUCTURE_LIMITS.maxValueSetDepth) return undefined;
    const definition = this.valueSets.get(url);
    if (!definition?.include.length) return NOT_ENUMERABLE;
    expanded.set(url, NOT_ENUMERABLE); // a value set that includes itself is not enumerable

    let below = 0;
    /** @returns {Map<string, string[]> | null | undefined} */
    const expandAll = parts => {
      const results = [];
      for (const part of parts) {
        const expansion = this.#expandPart(part, expanded, depth);
        if (!expansion?.systems) return expansion?.systems;
        below = Math.max(below, expansion.depth);
        results.push(expansion.systems);
      }
      return union(results);
    };
    const included = expandAll(definition.include);
    const excluded = included && expandAll(definition.exclude);
    if (included === undefined || excluded === undefined) {
      expanded.delete(url);
      return undefined;
    }
    const systems = included && excluded ? select(included, excluded, false) : null;
    const result = systems && count(systems) <= STRUCTURE_LIMITS.maxCodes ? { systems, depth: below } : NOT_ENUMERABLE;
    expanded.set(url, result);
    return result;
  }

  /** @returns {Expansion | undefined} As `#expand`; `depth` counts the value sets the part names. */
  #expandPart(part, expanded, depth) {
    if (part.filtered || part.codes === null) return NOT_ENUMERABLE;
    let systems;
    let below = 0;
    if (part.system) {
      const codes = part.codes ?? this.codeSystems.get(part.system);
      if (!codes) return NOT_ENUMERABLE;
      systems = new Map([[part.system, codes]]);
    }
    for (const url of part.valueSets) {
      const included = this.#expand(url, expanded, depth + 1);
      if (!included?.systems) return included;
      below = Math.max(below, included.depth + 1);
      if (!systems) {
        systems = included.systems;
      } else {
        // Every intersection costs, however few codes are left at the end.
        if (!this.#spend(systems) || !this.#spend(included.systems)) return NOT_ENUMERABLE;
        systems = select(systems, included.systems, true);
      }
    }
    return systems && this.#spend(systems) ? { systems, depth: below } : NOT_ENUMERABLE;
  }

  /** Count what is about to be handled; `false` when the package has used up what it may cause. */
  #spend(systems) {
    this.expansion += systems.size + count(systems);
    return this.expansion <= STRUCTURE_LIMITS.maxExpansion;
  }
}
