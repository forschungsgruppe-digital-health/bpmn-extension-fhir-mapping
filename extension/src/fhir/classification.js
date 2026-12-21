/**
 * Classification of FHIR resource types: specification module and module
 * level (1–5), and the pattern of the Workflow module (definition, request,
 * event).
 *
 * ## Level 1–5
 *
 * "Level" means the five **module levels of the FHIR specification front
 * page** (for example <https://hl7.org/fhir/R4/index.html>). The front page
 * arranges *modules* into levels, not resources; a resource type gets the level
 * of its module. The module of a resource type comes from the curated table in
 * `data/fhir-modules.json`, which records for R4, R4B and R5 which resource
 * types each module page lists in its index and which ones the front page
 * names. `levelSource` is `module` for these.
 *
 * Some resource types are listed by no module (38 of 146 in R4, for example
 * `Communication` or `ResearchStudy`). For them the level is derived from the
 * resource-list category that every resource StructureDefinition carries in
 * the `structuredefinition-category` extension (the rows of `resourcelist.html`):
 *
 * | Category | Level |
 * |---|---|
 * | `Foundation.Conformance`, `Foundation.Terminology`, `Foundation.Security` | 2 |
 * | other `Foundation.*` | 1 |
 * | `Base.Workflow` | 4 |
 * | other `Base.*` | 3 |
 * | `Clinical.*`, `Financial.*` | 4 |
 * | `Specialized.*` | 5 |
 *
 * This fallback is a derivation of this project, not an HL7 classification;
 * such results have no `module` and carry `levelSource: 'category-fallback'`.
 *
 * ## Workflow pattern
 *
 * The pattern is read from the StructureDefinition itself: the mapping with
 * identity `workflow` on the root element (`snapshot.element[0]`) names
 * `Definition`, `Request` or `Event`. `Task` (and `Transport` in R5) follow
 * both the request and the event pattern. The list on `workflow.html` differs
 * in two places, which {@link WORKFLOW_PATTERN_OVERRIDES} adds.
 *
 * @module fhir/classification
 */

import table from './data/fhir-modules.json' with { type: 'json' };
import { getFhirReleaseLabel } from './versions.js';

/** @typedef {'definition'|'request'|'event'} FhirWorkflowPattern */

/**
 * Result of classifying a resource type.
 *
 * @typedef {object} FhirResourceClassification - Module and level of a resource type.
 * @property {1|2|3|4|5} [level] - Module level of the specification front page.
 * @property {string} [module] - Module title, for example `Workflow`. Absent for a fallback result.
 * @property {string} [moduleId] - Module identifier, for example `workflow`.
 * @property {'module'|'category-fallback'} [levelSource] - How `level` was determined.
 * @category FHIR catalog
 */

const PATTERN_ORDER = ['definition', 'request', 'event'];

/**
 * The five levels of the FHIR specification front page with the sentence the
 * page uses to describe each.
 *
 * @type {ReadonlyArray<Readonly<{ level: 1|2|3|4|5, description: string }>>}
 * @category FHIR catalog
 */
export const FHIR_LEVELS = Object.freeze([1, 2, 3, 4, 5].map(level => Object.freeze({
  level: /** @type {1|2|3|4|5} */ (level),
  description: table.levels[level]
})));

/**
 * Workflow patterns that the list on `workflow.html` assigns but the
 * StructureDefinition of the resource does not map on its root element:
 * `MeasureReport` (all releases) and `Condition` (R5) are events. Applied only
 * when the package itself names no pattern.
 *
 * @type {Readonly<Record<string, ReadonlyArray<FhirWorkflowPattern>>>}
 * @category FHIR catalog
 */
export const WORKFLOW_PATTERN_OVERRIDES = Object.freeze({
  MeasureReport: Object.freeze(/** @type {FhirWorkflowPattern[]} */ (['event'])),
  Condition: Object.freeze(/** @type {FhirWorkflowPattern[]} */ (['event']))
});

const membership = new Map();

function getRelease(fhirVersion) {
  const label = getFhirReleaseLabel(fhirVersion);
  return label ? table.releases[label] : undefined;
}

function getMembership(fhirVersion) {
  const label = getFhirReleaseLabel(fhirVersion);
  const release = label && table.releases[label];
  if (!release) return undefined;
  if (!membership.has(label)) {
    const byType = new Map();
    for (const source of [release.modules, release.frontPage]) {
      for (const [moduleId, types] of Object.entries(source)) {
        for (const type of types) {
          if (!byType.has(type)) byType.set(type, []);
          if (!byType.get(type).includes(moduleId)) byType.get(type).push(moduleId);
        }
      }
    }
    membership.set(label, byType);
  }
  return membership.get(label);
}

function unescapeCategory(category) {
  return typeof category === 'string'
    ? category.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim()
    : undefined;
}

/**
 * List the modules of the FHIR specification with their level, in front-page
 * order. Use it to label or group a level filter.
 *
 * @param {string} [fhirVersion] - FHIR version; `4.0.1` when omitted. The
 *   `Medication Definition` module exists from R4B on.
 * @returns {Array<{ id: string, title: string, level: 1|2|3|4|5, url: string }>} The modules.
 * @category FHIR catalog
 */
export function listFhirModules(fhirVersion = '4.0.1') {
  const release = getRelease(fhirVersion) || table.releases.R4;
  return Object.entries(table.modules)
    .filter(([, module]) => !module.since || release.fhirVersion >= module.since)
    .map(([id, module]) => ({
      id,
      title: module.title,
      level: /** @type {1|2|3|4|5} */ (module.level),
      url: `${release.baseUrl}${module.page}`
    }));
}

/**
 * All modules that list a resource type, in front-page order. A type can be
 * listed by several modules (`PlanDefinition`: Workflow and Clinical
 * Reasoning); {@link classifyResourceType} picks one.
 *
 * @param {string} resourceType - FHIR resource type name.
 * @param {string} [fhirVersion] - FHIR version; `4.0.1` when omitted.
 * @returns {string[]} Module identifiers; empty when no module lists the type.
 * @category FHIR catalog
 */
export function getModulesOfResourceType(resourceType, fhirVersion = '4.0.1') {
  const order = Object.keys(table.modules);
  const modules = getMembership(fhirVersion)?.get(resourceType) || [];
  return [...modules].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/**
 * Classify a resource type by specification module and module level.
 *
 * @param {string} resourceType - FHIR resource type name, for example `Observation`.
 * @param {string} [fhirVersion] - FHIR version of the resource type; `4.0.1` when omitted.
 * @param {object} [options] - Additional facts.
 * @param {string} [options.category] - Value of the `structuredefinition-category`
 *   extension of the resource's StructureDefinition; used when no module lists the type.
 * @returns {FhirResourceClassification} Module and level; an empty object when
 *   neither a module nor a category is known.
 * @example
 * ```js
 * classifyResourceType('ServiceRequest', '4.0.1');
 * // { level: 4, module: 'Workflow', moduleId: 'workflow', levelSource: 'module' }
 * classifyResourceType('Communication', '4.0.1', { category: 'Clinical.Request & Response' });
 * // { level: 4, levelSource: 'category-fallback' }
 * ```
 * @category FHIR catalog
 */
export function classifyResourceType(resourceType, fhirVersion = '4.0.1', { category } = {}) {
  const release = getRelease(fhirVersion);
  const modules = getModulesOfResourceType(resourceType, fhirVersion);
  const moduleId = modules.length > 1 ? release.primary[resourceType] || modules[0] : modules[0];
  if (moduleId) {
    const module = table.modules[moduleId];
    return {
      level: /** @type {1|2|3|4|5} */ (module.level),
      module: module.title,
      moduleId,
      levelSource: 'module'
    };
  }

  const resolved = unescapeCategory(category) || release?.categoryCorrections?.[resourceType];
  if (!resolved) return {};
  const level = table.categoryFallback[resolved] ?? table.categoryFallback[resolved.split('.')[0]];
  return level ? { level: /** @type {1|2|3|4|5} */ (level), levelSource: 'category-fallback' } : {};
}

/**
 * Normalise workflow patterns to the order definition, request, event and add
 * the documented overrides for a resource type.
 *
 * @param {string} resourceType - FHIR resource type name.
 * @param {ReadonlyArray<string>} [patterns] - Patterns named by the package, in any case.
 * @returns {FhirWorkflowPattern[]} The patterns the resource type follows; empty for none.
 * @category FHIR catalog
 */
export function resolveWorkflowPatterns(resourceType, patterns = []) {
  const named = new Set(patterns.map(pattern => String(pattern).trim().toLowerCase()));
  const result = /** @type {FhirWorkflowPattern[]} */ (PATTERN_ORDER.filter(pattern => named.has(pattern)));
  return result.length ? result : [...(WORKFLOW_PATTERN_OVERRIDES[resourceType] || [])];
}

export { unescapeCategory as normalizeResourceCategory };
