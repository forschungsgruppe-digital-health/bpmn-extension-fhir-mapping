/**
 * FHIR export entry point (`…/export`).
 *
 * Applies the `fm:` mappings of a BPMN model and produces FHIR
 * definition-level resources: a `Bundle` of type `collection` with one
 * `PlanDefinition` per BPMN process and one `ActivityDefinition` per
 * Request-pattern mapping. The result is available as plain objects (FHIR
 * JSON form) or as FHIR XML.
 *
 * The export is one-way and lossy by design. Every BPMN construct it cannot
 * represent is reported as a structured warning; nothing is dropped silently.
 * The correspondence rules, their sources and the limits are documented in
 * `docs/export.md`.
 *
 * The module has no DOM dependency and no runtime dependency, and its output
 * is deterministic: the same model and options always yield the same bytes.
 *
 * @module export
 *
 * @categoryDescription FHIR export
 * Export of annotated BPMN models as FHIR `PlanDefinition` / `ActivityDefinition`
 * resources, as objects or FHIR XML.
 */

import { clean, is, isAny, readMappings, walkBpmn } from './bpmn-reader.js';
import { BPMN_ELEMENT_TYPE_SYSTEM, buildConceptMap } from './concept-map.js';
import { FHIR_RELEASES, getReleaseProfile, resolveFhirRelease } from './fhir-version.js';
import { createIdRegistry, toFhirId } from './ids.js';
import { EXPORT_EXTENSION_URLS, isFhirDateTime } from './mapping-translation.js';
import { buildPlanDefinition } from './plan-definition.js';
import { DEFAULT_WORKFLOW_PATTERNS, createPatternResolver } from './workflow-patterns.js';
import { toFhirXml } from './xml/serialize.js';

/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */

/**
 * A construct the export could not represent, or a decision it took that the
 * user should know about.
 *
 * @typedef {object} ExportWarning - Structured export warning.
 * @property {string} code - Stable machine-readable code, for example
 *   `loop-not-exported`. The codes are listed in `docs/export.md`.
 * @property {string} [elementId] - Id of the BPMN element the warning is about.
 * @property {string} message - Human-readable explanation (English).
 * @category FHIR export
 */

/**
 * Options of the FHIR export.
 *
 * @typedef {object} FhirExportOptions - Options accepted by the export functions.
 * @property {string} [fhirVersion] - FHIR version or release to write: `4.0.1`
 *   (default), `4.3.0`, `5.0.0`, or `R4`, `R4B`, `R5`. When omitted, the
 *   version of the first mapping that names a supported version is used, else
 *   R4. R5 support is experimental.
 * @property {Pick<FhirCatalog, 'get'>} [catalog] - FHIR catalog used to look
 *   up the workflow pattern (and, for mappings without `resourceType`, the
 *   type) of a mapping target.
 * @property {(type: string, mapping: object) => ('definition'|'request'|'event'|null|undefined|Promise<'definition'|'request'|'event'|null|undefined>)} [getWorkflowPattern]
 *   Workflow pattern lookup; takes precedence over `catalog`. Return
 *   `undefined` to fall through to the catalog and the built-in table.
 * @property {string} [canonicalBase] - Base of the canonical URLs of the
 *   generated resources (`<base>/PlanDefinition/<id>`). Defaults to the
 *   `targetNamespace` of the BPMN definitions when that is an http(s) URL.
 * @property {string} [identifierSystem] - `Identifier.system` for the
 *   identifiers that carry the original BPMN ids. Defaults to the
 *   `targetNamespace`.
 * @property {'draft'|'active'|'retired'|'unknown'} [status='draft'] - Publication status of the generated resources.
 * @property {string} [date] - FHIR `dateTime` written to `date`. Omitted by
 *   default, so that the output does not depend on the time of the export.
 * @property {string} [expressionLanguage='text/plain'] - `Expression.language`
 *   for condition expressions whose BPMN `language` is not a media type.
 * @property {boolean} [includeTerminology=false] - Also write the `mt:`
 *   annotations of a flow node to `action.code`.
 * @category FHIR export
 */

/**
 * Result of {@link exportFhir}.
 *
 * @typedef {object} FhirExportResult - Generated resources and warnings.
 * @property {string} fhirVersion - FHIR version of the output, for example `4.0.1`.
 * @property {object} bundle - `Bundle` of type `collection` containing all resources.
 * @property {object[]} resources - The resources of the bundle, in order.
 * @property {ExportWarning[]} warnings - Warnings in the order they arose.
 * @category FHIR export
 */

const DEFAULT_CANONICAL_BASE = 'http://example.org/fhir';
const BPMN_IO_NAMESPACE = 'http://bpmn.io/schema/bpmn';
const STATUSES = ['draft', 'active', 'retired', 'unknown'];
const DATA_TYPES = ['bpmn:DataObjectReference', 'bpmn:DataStoreReference', 'bpmn:DataInput', 'bpmn:DataOutput', 'bpmn:DataObject'];

/** Remove `undefined`, `null`, empty strings, empty arrays and empty objects, recursively. */
function prune(value) {
  if (Array.isArray(value)) {
    const items = value.map(prune).filter(item => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, entry] of Object.entries(value)) {
      const pruned = prune(entry);
      if (pruned !== undefined) result[key] = pruned;
    }
    return Object.keys(result).length ? result : undefined;
  }
  if (value === undefined || value === null || value === '') return undefined;
  return value;
}

function assertDefinitions(definitions) {
  if (!definitions || typeof definitions !== 'object' || !Array.isArray(definitions.rootElements)) {
    throw new TypeError(
      'The FHIR export expects a bpmn:Definitions element (modeler.getDefinitions() or the rootElement of BpmnModdle#fromXML).'
    );
  }
}

/** Shared set-up of the two exporters. */
async function prepare(definitions, options) {
  assertDefinitions(definitions);

  const { status = 'draft', date } = options;
  if (!STATUSES.includes(status)) {
    throw new TypeError(`Invalid status "${status}". Expected one of ${STATUSES.join(', ')}.`);
  }
  if (date !== undefined && !isFhirDateTime(date)) {
    throw new TypeError(`Invalid date "${date}". Expected a FHIR dateTime, for example 2026-01-31.`);
  }

  const warnings = [];
  const seenWarnings = new Set();
  function warn(warning) {
    const entry = { code: warning.code };
    if (warning.elementId) entry.elementId = warning.elementId;
    entry.message = warning.message;
    const key = JSON.stringify(entry);
    if (!seenWarnings.has(key)) {
      seenWarnings.add(key);
      warnings.push(entry);
    }
  }

  // mappings of the whole model
  const mapped = [];
  walkBpmn(definitions, element => {
    const mappings = readMappings(element);
    if (mappings.length) mapped.push({ element, mappings });
  });

  // FHIR release
  let release;
  if (options.fhirVersion !== undefined) {
    release = getReleaseProfile(options.fhirVersion);
  } else {
    const found = mapped
      .flatMap(entry => entry.mappings)
      .map(mapping => resolveFhirRelease(mapping.fhirVersion))
      .find(Boolean);
    release = FHIR_RELEASES[found || 'R4'];
  }
  if (release.experimental) {
    warn({
      code: 'experimental-fhir-release',
      message: `Export to FHIR ${release.release} is experimental.`
    });
  }

  // Workflow patterns, resolved up front so that the builders stay synchronous,
  // and per mapping: `getWorkflowPattern` may decide on any of its fields.
  const resolvePattern = createPatternResolver(options, warn);
  const patterns = new Map();
  for (const { element, mappings } of mapped) {
    for (const mapping of mappings) {
      patterns.set(mapping, await resolvePattern(mapping, element.id));
    }
  }
  const mappingsByElement = new Map(mapped.map(({ element, mappings }) => [ element, mappings ]));

  const namespace = clean(definitions.targetNamespace);
  let canonicalBase = clean(options.canonicalBase);
  if (!canonicalBase) {
    if (namespace && /^https?:\/\//.test(namespace) && namespace !== BPMN_IO_NAMESPACE) {
      canonicalBase = namespace;
    } else {
      canonicalBase = DEFAULT_CANONICAL_BASE;
      warn({
        code: 'canonical-base-defaulted',
        message: `No canonicalBase option and no usable targetNamespace; canonical URLs start with ${DEFAULT_CANONICAL_BASE}.`
      });
    }
  }
  canonicalBase = canonicalBase.replace(/\/+$/, '');

  const identifierSystem = clean(options.identifierSystem) || namespace;
  const registries = new Map();
  const mismatched = new Set();

  // Elements without an id (the attribute is optional in BPMN) get a key from
  // their type and position in the document, so that they stay apart.
  const syntheticIds = new Map();
  const typeCounts = new Map();
  walkBpmn(definitions, element => {
    if (clean(element.id) || typeof element.$type !== 'string') return;
    const type = element.$type.slice(element.$type.indexOf(':') + 1);
    const count = (typeCounts.get(type) || 0) + 1;
    typeCounts.set(type, count);
    // '#' cannot occur in a BPMN id, so the key never equals a real id
    syntheticIds.set(element, `${type}#${count}`);
  });
  const reportedWithoutId = new Set();

  const env = {
    release,
    warn,
    warnings,
    mapped,
    status,
    date,
    expressionLanguage: clean(options.expressionLanguage) || 'text/plain',
    includeTerminology: options.includeTerminology === true,
    consumed: new Set(),
    processUrls: new Map(),
    participantNames: new Map(),
    // The one source of an element's mappings during a run, so that a mapping
    // keeps its identity. `walkBpmn` does not reach every element a data
    // association can point to (a bpmn:Property, for example).
    mappingsOf: element => mappingsByElement.get(element) || readMappings(element),
    patternOf: mapping => patterns.get(mapping) || { type: mapping.resourceType, pattern: null },
    sourceId(element) {
      const id = clean(element.id);
      if (id) return id;
      const synthetic = syntheticIds.get(element) || `${element.$type}#`;
      if (!reportedWithoutId.has(element)) {
        reportedWithoutId.add(element);
        warn({
          code: 'element-without-id',
          message: `A ${element.$type}${clean(element.name) ? ` ("${clean(element.name)}")` : ''} has no id. The export derives the FHIR id from its type and position (${synthetic}); the id is not stable when the model changes, and no original id is written.`
        });
      }
      return synthetic;
    },
    resourceId(type, sourceId) {
      if (!registries.has(type)) registries.set(type, createIdRegistry());
      return registries.get(type)(sourceId);
    },
    canonical: (type, id) => `${canonicalBase}/${type}/${id}`,
    identifier: value => ({ system: identifierSystem, value }),
    checkVersion(mapping, element) {
      const mappingRelease = resolveFhirRelease(mapping.fhirVersion);
      if (!mapping.fhirVersion || mappingRelease === release.release || mismatched.has(mapping)) return;
      mismatched.add(mapping);
      warn({
        code: 'fhir-version-mismatch',
        elementId: element.id,
        message: `Mapping ${mapping.id || '(no id)'} targets FHIR ${mapping.fhirVersion}, the export writes FHIR ${release.release}. The mapping is exported unchanged.`
      });
    }
  };
  return env;
}

/**
 * Export the annotated BPMN model as FHIR resources (plain objects in FHIR
 * JSON form).
 *
 * Produces a `Bundle` (type `collection`) with one `PlanDefinition` (type
 * `workflow-definition`) per `bpmn:Process`, each followed by the
 * `ActivityDefinition` resources generated for its Request-pattern mappings.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model:
 *   `modeler.getDefinitions()` in bpmn-js, or the `rootElement` returned by
 *   `BpmnModdle#fromXML`. The model is not changed.
 * @param {FhirExportOptions} [options] - Export options.
 * @returns {Promise<FhirExportResult>} Generated resources and warnings.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` is not supported.
 * @example
 * ```js
 * import { exportFhir } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const { bundle, warnings } = await exportFhir(modeler.getDefinitions(), {
 *   canonicalBase: 'https://example.org/fhir'
 * });
 * for (const warning of warnings) {
 *   console.warn(`${warning.code} (${warning.elementId}): ${warning.message}`);
 * }
 * ```
 * @category FHIR export
 */
export async function exportFhir(definitions, options = {}) {
  const env = await prepare(definitions, options);
  const { warn } = env;

  const processes = [];
  for (const root of definitions.rootElements) {
    if (is(root, 'bpmn:Process')) {
      processes.push(root);
    } else if (isAny(root, ['bpmn:Choreography', 'bpmn:GlobalTask'])) {
      warn({
        code: 'unsupported-root-element',
        elementId: root.id,
        message: `${root.$type} is not exported.`
      });
    } else if (is(root, 'bpmn:Collaboration')) {
      for (const participant of root.participants || []) {
        if (participant.processRef) {
          const name = clean(participant.name);
          if (name) env.participantNames.set(participant.processRef, name);
        } else {
          warn({
            code: 'participant-without-process',
            elementId: participant.id,
            message: 'The participant has no process (collapsed pool) and is not exported.'
          });
        }
      }
      for (const messageFlow of root.messageFlows || []) {
        warn({
          code: 'message-flow-not-exported',
          elementId: messageFlow.id,
          message: 'Message flows between participants have no PlanDefinition counterpart and are not exported.'
        });
      }
    }
  }

  for (const process of processes) {
    const id = env.resourceId('PlanDefinition', env.sourceId(process));
    if (clean(process.id)) env.processUrls.set(process.id, env.canonical('PlanDefinition', id));
  }

  const resources = [];
  for (const process of processes) {
    const { planDefinition, activityDefinitions } = buildPlanDefinition(process, env);
    resources.push(planDefinition, ...activityDefinitions);
  }

  for (const { element } of env.mapped) {
    if (env.consumed.has(element)) continue;
    const isData = isAny(element, DATA_TYPES);
    warn({
      code: isData ? 'data-mapping-not-connected' : 'mapping-not-exported',
      elementId: element.id,
      message: isData
        ? `The mappings of ${element.$type} are not exported: no exported activity reads or writes it through a data association.`
        : `The mappings of ${element.$type} are not exported: the export has no rule for mappings on this element.`
    });
  }

  const pruned = resources.map(prune);
  const bundle = prune({
    resourceType: 'Bundle',
    id: definitions.id ? toFhirId(definitions.id) : undefined,
    identifier: definitions.id ? env.identifier(definitions.id) : undefined,
    type: 'collection',
    entry: pruned.map(resource => ({
      fullUrl: resource.url,
      resource
    }))
  });

  return {
    fhirVersion: env.release.fhirVersion,
    bundle,
    resources: pruned,
    warnings: env.warnings
  };
}

/**
 * Export the annotated BPMN model as FHIR XML.
 *
 * Same content as {@link exportFhir}, serialised as one FHIR XML `Bundle`.
 * The XML follows the FHIR XML rules (namespace `http://hl7.org/fhir`,
 * primitive values in `value` attributes, element order of the
 * StructureDefinitions). It is checked against the FHIR XML schema in this
 * repository's tests; schema validity is not the same as conformance to FHIR
 * invariants, terminology bindings or profiles.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model.
 * @param {FhirExportOptions} [options] - Export options.
 * @returns {Promise<{ xml: string, warnings: ExportWarning[], fhirVersion: string }>}
 *   The XML document, the warnings and the FHIR version written.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` is not supported.
 * @example
 * ```js
 * import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const { xml, warnings } = await exportFhirXml(modeler.getDefinitions());
 * ```
 * @category FHIR export
 */
export async function exportFhirXml(definitions, options = {}) {
  const { bundle, warnings, fhirVersion } = await exportFhir(definitions, options);
  return { xml: toFhirXml(bundle, { fhirVersion }), warnings, fhirVersion };
}

/**
 * Parse BPMN 2.0 XML and export it as FHIR XML. Convenience for Node.js
 * scripts and command-line use.
 *
 * The package has no runtime dependency on bpmn-moddle, so the caller passes
 * a moddle instance that has the `fm` descriptor registered.
 *
 * @param {string} bpmnXml - BPMN 2.0 XML.
 * @param {FhirExportOptions & { moddle: { fromXML: (xml: string) => Promise<{ rootElement: ModdleElement, warnings?: Array<{ message?: string }> }> } }} options
 *   Export options plus `moddle`, a `BpmnModdle` instance created with
 *   `{ fm: fhirMappingModdle }`.
 * @returns {Promise<{ xml: string, warnings: ExportWarning[], fhirVersion: string }>}
 *   The XML document, the warnings (parse warnings first, code
 *   `bpmn-parse-warning`) and the FHIR version written.
 * @throws {TypeError} When `options.moddle` is missing.
 * @example
 * ```js
 * import { readFileSync } from 'node:fs';
 * import { BpmnModdle } from 'bpmn-moddle';
 * import { fhirMappingModdle } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 * import { exportFhirXmlFromBpmnXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const moddle = new BpmnModdle({ fm: fhirMappingModdle });
 * const { xml } = await exportFhirXmlFromBpmnXml(readFileSync('diagram.bpmn', 'utf8'), { moddle });
 * ```
 * @category FHIR export
 */
export async function exportFhirXmlFromBpmnXml(bpmnXml, options) {
  const { moddle, ...exportOptions } = options || {};
  if (!moddle || typeof moddle.fromXML !== 'function') {
    throw new TypeError(
      'exportFhirXmlFromBpmnXml() needs options.moddle: a BpmnModdle instance created with { fm: fhirMappingModdle }.'
    );
  }
  const { rootElement, warnings: parseWarnings = [] } = await moddle.fromXML(bpmnXml);
  const result = await exportFhirXml(rootElement, exportOptions);
  return {
    ...result,
    warnings: [
      ...parseWarnings.map(warning => ({
        code: 'bpmn-parse-warning',
        message: String(warning?.message || warning)
      })),
      ...result.warnings
    ]
  };
}

/**
 * Experimental: export a FHIR `ConceptMap` that documents which BPMN element
 * types of the diagram are mapped to which FHIR resource types.
 *
 * Source codes are BPMN element types (`bpmn:UserTask`) in the code system
 * {@link BPMN_ELEMENT_TYPE_SYSTEM}; target codes are FHIR resource types. The
 * relationship is always "related to". Profiles cannot be ConceptMap targets;
 * they are listed in the target's `comment`. The shape follows the FHIR
 * release (R4/R4B: `equivalence`; R5: `relationship`).
 *
 * The ConceptMap is documentation. The extension does not read it back, and
 * it does not replace the `fm:` data in the BPMN file. This function may
 * change in a minor release.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model.
 * @param {FhirExportOptions} [options] - Export options (`fhirVersion`,
 *   `catalog`, `canonicalBase`, `identifierSystem`, `status`, `date`).
 * @returns {Promise<{ conceptMap: object, warnings: ExportWarning[], fhirVersion: string }>}
 *   The ConceptMap (FHIR JSON form; pass it to {@link toFhirXml} for XML),
 *   warnings and the FHIR version written.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` is not supported.
 * @experimental
 * @category FHIR export
 */
export async function exportConceptMap(definitions, options = {}) {
  const env = await prepare(definitions, options);

  const rows = [];
  for (const { element, mappings } of env.mapped) {
    for (const mapping of mappings) {
      const { type } = env.patternOf(mapping);
      if (!type) {
        env.warn({
          code: 'mapping-without-type',
          elementId: element.id,
          message: `Mapping ${mapping.id || '(no id)'} has no resourceType and its profile is not in the catalog; it is not part of the ConceptMap.`
        });
        continue;
      }
      rows.push({ elementType: element.$type, elementId: element.id, resourceType: type, profile: mapping.profile });
    }
  }

  const sourceId = `${definitions.id || 'bpmn'}-fhir-mapping`;
  const id = env.resourceId('ConceptMap', sourceId);
  const name = clean(definitions.name) || definitions.id;
  const conceptMap = prune(buildConceptMap({
    rows,
    release: env.release,
    id,
    url: env.canonical('ConceptMap', id),
    identifier: definitions.id ? env.identifier(definitions.id) : undefined,
    title: `BPMN element types to FHIR resource types${name ? ` (${name})` : ''}`,
    status: env.status,
    date: env.date
  }));

  return { conceptMap, warnings: env.warnings, fhirVersion: env.release.fhirVersion };
}

export {
  toFhirXml,
  toFhirId,
  resolveFhirRelease,
  FHIR_RELEASES,
  DEFAULT_WORKFLOW_PATTERNS,
  EXPORT_EXTENSION_URLS,
  BPMN_ELEMENT_TYPE_SYSTEM
};
