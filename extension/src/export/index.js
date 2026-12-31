/**
 * FHIR export entry point (`…/export`).
 *
 * Applies the FHIR mappings of a BPMN model and produces FHIR
 * definition-level resources: a `Bundle` of type `collection` with one
 * `PlanDefinition` per BPMN process and one `ActivityDefinition` per
 * Request-pattern mapping. The result is available as plain objects (FHIR
 * JSON form) or as FHIR XML.
 *
 * The export is one-way and lossy by design. BPMN constructs and parts of
 * mappings it cannot represent are reported as structured warnings. The
 * correspondence rules, their sources, the limits and what is left out without
 * a warning are documented in `docs/export.md`.
 *
 * What a FHIR release looks like — element order, codes, reference targets,
 * workflow patterns — is read from its core package through `options.catalog`.
 * One call writes one release.
 *
 * `exportConceptMap()` is separate: it writes the mappings themselves, as one
 * ConceptMap.
 *
 * The module has no DOM dependency and no runtime dependency, and its output
 * is deterministic: the same model, options and packages always yield the same
 * bytes.
 *
 * @module export
 *
 * @categoryDescription FHIR export
 * Export of annotated BPMN models as FHIR `PlanDefinition` / `ActivityDefinition`
 * resources, as objects or FHIR XML.
 */

import { writeOrderedFhirXml } from '../concept-map/fhir-nodes.js';
import { BPMN_ELEMENT_TYPE_SYSTEM, CONCEPT_MAP_FHIR_VERSION } from '../concept-map/vocabulary.js';
import { hasMappingRole } from '../core/roles.js';
import { getMappings } from '../services/MappingHelper.js';
import { clean, findPlainElements, is, isAny, passesOverElements, walkBpmn } from './bpmn-reader.js';
import { buildConceptMap } from './concept-map.js';
import { createIdRegistry, toFhirId } from './ids.js';
import { createTargetLookup, isForRelease, selectMappings } from './mapping-selection.js';
import { EXPORT_EXTENSION_URLS, isFhirDateTime } from './mapping-translation.js';
import { buildPlanDefinition } from './plan-definition.js';
import { createReleaseProfile, getExportFacts } from './release-profile.js';
import { WARNING_CODES } from './warning-codes.js';
import { toFhirXml } from './xml/serialize.js';

// Imported, not passed on: they belong to the main entry point.
/** @import { ModdleElement, FhirCatalog, FhirMappingData, FhirTypeFacts } from '../core/types.js' */

/**
 * A pattern of the FHIR Workflow module; `null` for a type that follows none.
 *
 * @typedef {import('../types.d.ts').WorkflowPattern} WorkflowPattern
 */

/**
 * @typedef {object} FhirXmlExportResult - Result of `exportFhirXml()`: the bundle as FHIR XML, and the warnings.
 * @property {string} xml - The bundle as FHIR XML.
 * @property {ExportWarning[]} warnings - Warnings in the order they arose.
 * @property {string} fhirVersion - FHIR version of the output, for example `4.0.1`.
 */

/**
 * The part of `BpmnModdle` that `exportFhirXmlFromBpmnXml()` uses.
 *
 * @typedef {import('../types.d.ts').BpmnXmlReader} BpmnXmlReader
 */

/** @typedef {import('./warning-codes.js').ExportWarningCode} ExportWarningCode */

/**
 * A construct the export could not represent, or a decision it took that the
 * user should know about.
 *
 * @typedef {object} ExportWarning - Structured export warning.
 * @property {ExportWarningCode} code - Stable machine-readable code, for example
 *   `loop-not-exported`. The codes are listed in `docs/export.md`.
 * @property {string} [elementId] - Id of the BPMN element the warning is about.
 * @property {string} message - Human-readable explanation (English).
 * @category FHIR export
 */

/**
 * Options of the FHIR export.
 *
 * @typedef {object} FhirExportOptions - Options accepted by the export functions.
 * @property {Pick<FhirCatalog, 'get' | 'getReleaseFacts' | 'getTypeFacts'>} catalog - FHIR
 *   catalog that holds the core package of the release to write. The export
 *   waits for a package that is still loading.
 * @property {string} [fhirVersion] - FHIR release to write, in any spelling:
 *   `R4` or `4.0.1`, `R4B` or `4.3.0`, `R5` or `5.0.0`; for another release its
 *   full version. The default version of the catalog when omitted. The export to
 *   R5 and to any release outside `FHIR_RELEASES` is experimental.
 * @property {(type: string, mapping: FhirMappingData) => ('definition'|'request'|'event'|null|undefined|Promise<'definition'|'request'|'event'|null|undefined>)} [getWorkflowPattern]
 *   Workflow pattern lookup; takes precedence over what the FHIR packages
 *   state. Return `undefined` to use the pattern of the packages.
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
 * A FHIR resource in JSON form: `resourceType` and the elements of that type.
 *
 * @typedef {{ resourceType: string, [element: string]: unknown }} FhirResource - Resource the export creates.
 * @category FHIR export
 */

/**
 * Result of {@link exportFhir}.
 *
 * @typedef {object} FhirExportResult - Generated resources and warnings.
 * @property {string} fhirVersion - FHIR version of the output, for example `4.0.1`.
 * @property {FhirResource} bundle - `Bundle` of type `collection` containing all resources.
 * @property {FhirResource[]} resources - The resources of the bundle, in order.
 * @property {ExportWarning[]} warnings - Warnings in the order they arose.
 * @category FHIR export
 */

const DEFAULT_CANONICAL_BASE = 'http://example.org/fhir';
const BPMN_IO_NAMESPACE = 'http://bpmn.io/schema/bpmn';
const STATUSES = ['draft', 'active', 'retired', 'unknown'];
const DATA_TYPES = [
  'bpmn:DataObjectReference', 'bpmn:DataStoreReference', 'bpmn:DataInput', 'bpmn:DataOutput', 'bpmn:DataObject', 'bpmn:Property'
];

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

/** The BPMN elements with mappings, in document order. */
function findMappings(definitions) {
  const annotated = [];
  walkBpmn(definitions, element => {
    const mappings = getMappings(element);
    if (mappings.length) annotated.push({ element, mappings });
  });
  return annotated;
}

/**
 * The mappings this export uses and what they point to. Resolved up front, so
 * that the builders stay synchronous, and per mapping: `getWorkflowPattern`
 * may decide on any of its fields.
 */
async function chooseMappings(annotated, { catalog, getWorkflowPattern, release, warn }) {
  const lookup = createTargetLookup({ catalog, getWorkflowPattern, release, warn });
  /** @type {Map<ModdleElement, FhirMappingData[]>} */
  const mapped = new Map();
  /** @type {Map<FhirMappingData, { type: string | undefined, typeFacts?: FhirTypeFacts, pattern: string | null }>} */
  const targets = new Map();
  for (const { element, mappings } of annotated) {
    const elementId = element.id;
    const types = new Map();
    /** @type {Map<string, FhirTypeFacts>} */
    const defined = new Map();
    for (const mapping of mappings) {
      const type = await lookup.typeOf(mapping, elementId);
      types.set(mapping, type);
      const facts = type && await lookup.describe(type, elementId);
      if (type && facts) defined.set(type, facts);
    }
    const selected = selectMappings(mappings, {
      typeOf: mapping => types.get(mapping),
      isDefined: type => defined.has(type),
      hasRole: hasMappingRole(element),
      release,
      elementId,
      warn
    });
    if (selected.length) mapped.set(element, selected);
    for (const mapping of selected) {
      const type = types.get(mapping);
      targets.set(mapping, {
        type,
        typeFacts: defined.get(type),
        pattern: type ? await lookup.patternOf(mapping, type, elementId) : null
      });
    }
  }
  return { mapped, targets };
}

/**
 * What every exporter needs. `settings` are the checked options, canonical URLs
 * and identifiers; `run` collects the warnings and the ids in use.
 */
function createOutput(definitions, options = {}) {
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

  const namespace = clean(definitions.targetNamespace);
  let canonicalBase = clean(options.canonicalBase);
  if (!canonicalBase) {
    if (namespace && /^https?:\/\//.test(namespace) && namespace !== BPMN_IO_NAMESPACE) {
      canonicalBase = namespace;
    } else {
      canonicalBase = DEFAULT_CANONICAL_BASE;
      warn({
        code: WARNING_CODES.CANONICAL_BASE_DEFAULTED,
        message: `No canonicalBase option and no usable targetNamespace; canonical URLs start with ${DEFAULT_CANONICAL_BASE}.`
      });
    }
  }
  canonicalBase = canonicalBase.replace(/\/+$/, '');

  const identifierSystem = clean(options.identifierSystem) || namespace;
  const registries = new Map();
  return {
    settings: {
      status,
      date,
      canonical: (type, id) => `${canonicalBase}/${type}/${id}`,
      identifier: value => ({ system: identifierSystem, value })
    },
    run: {
      warn,
      warnings,
      resourceId(type, sourceId) {
        if (!registries.has(type)) registries.set(type, createIdRegistry());
        return registries.get(type)(sourceId);
      }
    }
  };
}

/**
 * Set-up of the export to one FHIR release.
 *
 * @returns {Promise<{ settings: import('./plan-definition.js').ExportSettings, run: import('./plan-definition.js').ExportRun }>}
 *   What the export reads, frozen, and what it collects.
 */
async function prepare(definitions, options = {}) {
  const output = createOutput(definitions, options);
  const { warn } = output.run;

  if (passesOverElements(definitions)) {
    const [firstPlain, ...morePlain] = findPlainElements(definitions);
    warn({
      code: WARNING_CODES.NOT_A_MODDLE_ELEMENT,
      elementId: firstPlain.id,
      message: `${1 + morePlain.length} element(s) of the model were not created by bpmn-moddle; this is the first. The export cannot tell what their types inherit from, so activities, events and gateways among them are missing in the output. Pass modeler.getDefinitions() or the rootElement of BpmnModdle#fromXML, not a copy.`
    });
  }

  const facts = await getExportFacts(options.catalog, options.fhirVersion);
  const release = createReleaseProfile(facts);
  if (release.experimental) {
    warn({
      code: WARNING_CODES.EXPERIMENTAL_FHIR_RELEASE,
      message: `Export to FHIR ${release.release} is experimental.`
    });
  }

  const { mapped, targets } = await chooseMappings(findMappings(definitions), { ...options, release, warn });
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

  const settings = Object.freeze({
    ...output.settings,
    facts,
    release,
    expressionLanguage: clean(options.expressionLanguage) || 'text/plain',
    includeTerminology: options.includeTerminology === true,
    mappedElements: Object.freeze([...mapped.keys()]),
    mappingsOf: element => mapped.get(element) || [],
    targetOf: mapping => targets.get(mapping)
  });
  const run = {
    ...output.run,
    consumed: new Set(),
    processUrls: new Map(),
    participantNames: new Map(),
    sourceId(element) {
      const id = clean(element.id);
      if (id) return id;
      const synthetic = syntheticIds.get(element) || `${element.$type}#`;
      if (!reportedWithoutId.has(element)) {
        reportedWithoutId.add(element);
        warn({
          code: WARNING_CODES.ELEMENT_WITHOUT_ID,
          message: `A ${element.$type}${clean(element.name) ? ` ("${clean(element.name)}")` : ''} has no id. The export derives the FHIR id from its type and position (${synthetic}); the id is not stable when the model changes, and no original id is written.`
        });
      }
      return synthetic;
    },
    checkVersion(mapping, element) {
      if (isForRelease(mapping, release) || mismatched.has(mapping)) return;
      mismatched.add(mapping);
      warn({
        code: WARNING_CODES.FHIR_VERSION_MISMATCH,
        elementId: element.id,
        message: `Mapping ${mapping.id || '(no id)'} targets FHIR ${mapping.fhirVersion}, the export writes FHIR ${release.release}. The mapping is exported without conversion.`
      });
    }
  };
  return { settings, run };
}

/**
 * Export the annotated BPMN model as FHIR resources (plain objects in FHIR
 * JSON form).
 *
 * Produces a `Bundle` (type `collection`) with one `PlanDefinition` (type
 * `workflow-definition`) per `bpmn:Process`, each followed by the
 * `ActivityDefinition` resources generated for its Request-pattern mappings.
 *
 * One call writes one FHIR release. It uses the mappings of that release and
 * those without `fhirVersion`; an element that has only mappings of other
 * releases is exported with these and a warning.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model:
 *   `modeler.getDefinitions()` in bpmn-js, or the `rootElement` returned by
 *   `BpmnModdle#fromXML`. The model is not changed. Activities, events
 *   and gateways that are copies without the methods of bpmn-moddle are missing
 *   in the output, with the warning `not-a-moddle-element`.
 * @param {FhirExportOptions} options - Export options; `catalog` is required.
 * @returns {Promise<FhirExportResult>} Generated resources and warnings.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {import('../fhir/index.js').FhirPackageError} Of kind `missing-package`
 *   when the catalog does not hold the core package of the release;
 *   `packageName` and `packageVersion` say which one is needed.
 * @example
 * ```js
 * import { exportFhir } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const { bundle, warnings } = await exportFhir(modeler.getDefinitions(), {
 *   catalog: modeler.get('fhirMappingServices').catalog,
 *   fhirVersion: 'R4',
 *   canonicalBase: 'https://example.org/fhir'
 * });
 * for (const warning of warnings) {
 *   console.warn(`${warning.code} (${warning.elementId}): ${warning.message}`);
 * }
 * ```
 * @category FHIR export
 */
export async function exportFhir(definitions, options) {
  return (await runExport(definitions, options)).result;
}

/** The export with the facts it used, which the XML serialiser needs as well. */
async function runExport(definitions, options) {
  const { settings, run } = await prepare(definitions, options);
  const { warn } = run;

  const processes = [];
  for (const root of definitions.rootElements) {
    if (is(root, 'bpmn:Process')) {
      processes.push(root);
    } else if (isAny(root, ['bpmn:Choreography', 'bpmn:GlobalTask'])) {
      warn({
        code: WARNING_CODES.UNSUPPORTED_ROOT_ELEMENT,
        elementId: root.id,
        message: `${root.$type} is not exported.`
      });
    } else if (is(root, 'bpmn:Collaboration')) {
      for (const participant of root.participants || []) {
        if (participant.processRef) {
          const name = clean(participant.name);
          if (name) run.participantNames.set(participant.processRef, name);
        } else {
          warn({
            code: WARNING_CODES.PARTICIPANT_WITHOUT_PROCESS,
            elementId: participant.id,
            message: 'The participant has no process (collapsed pool) and is not exported.'
          });
        }
      }
      for (const messageFlow of root.messageFlows || []) {
        warn({
          code: WARNING_CODES.MESSAGE_FLOW_NOT_EXPORTED,
          elementId: messageFlow.id,
          message: 'Message flows between participants have no PlanDefinition counterpart and are not exported.'
        });
      }
    }
  }

  for (const process of processes) {
    const id = run.resourceId('PlanDefinition', run.sourceId(process));
    if (clean(process.id)) run.processUrls.set(process.id, settings.canonical('PlanDefinition', id));
  }

  const resources = [];
  for (const process of processes) {
    const { planDefinition, activityDefinitions } = buildPlanDefinition(process, { settings, run });
    resources.push(planDefinition, ...activityDefinitions);
  }

  for (const element of settings.mappedElements) {
    if (run.consumed.has(element)) continue;
    const isData = isAny(element, DATA_TYPES);
    warn({
      code: isData ? WARNING_CODES.DATA_MAPPING_NOT_CONNECTED : WARNING_CODES.MAPPING_NOT_EXPORTED,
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
    identifier: definitions.id ? settings.identifier(definitions.id) : undefined,
    type: 'collection',
    entry: pruned.map(resource => ({
      fullUrl: resource.url,
      resource
    }))
  });

  return {
    facts: settings.facts,
    result: {
      fhirVersion: settings.release.fhirVersion,
      bundle,
      resources: pruned,
      warnings: run.warnings
    }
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
 * @param {FhirExportOptions} options - Export options; `catalog` is required.
 * @returns {Promise<{ xml: string, warnings: ExportWarning[], fhirVersion: string }>}
 *   The XML document, the warnings and the FHIR version written.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {import('../fhir/index.js').FhirPackageError} Of kind `missing-package`
 *   when the catalog does not hold the core package of the release.
 * @example
 * ```js
 * import { exportFhirXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const { catalog } = modeler.get('fhirMappingServices');
 * const { xml, warnings } = await exportFhirXml(modeler.getDefinitions(), { catalog });
 * ```
 * @category FHIR export
 */
export async function exportFhirXml(definitions, options) {
  const { facts, result: { bundle, warnings, fhirVersion } } = await runExport(definitions, options);
  return { xml: toFhirXml(bundle, { facts }), warnings, fhirVersion };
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
 *   Export options (`catalog` is required) plus `moddle`, a `BpmnModdle`
 *   instance created with `{ fm: FhirMappingModdleDescriptor }`.
 * @returns {Promise<{ xml: string, warnings: ExportWarning[], fhirVersion: string }>}
 *   The XML document, the warnings (parse warnings first, code
 *   `bpmn-parse-warning`) and the FHIR version written.
 * @throws {TypeError} When `options.moddle` is missing or another option is
 *   invalid, for example `status: 'nope'`.
 * @throws {RangeError} When `options.fhirVersion` names no FHIR version.
 * @throws {import('../fhir/index.js').FhirPackageError} Of kind `missing-package`
 *   when the catalog does not hold the core package of the release.
 * @example
 * ```js
 * import { readFileSync } from 'node:fs';
 * import { BpmnModdle } from 'bpmn-moddle';
 * import { createFhirCatalog, FhirMappingModdleDescriptor } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 * import { exportFhirXmlFromBpmnXml } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export';
 *
 * const moddle = new BpmnModdle({ fm: FhirMappingModdleDescriptor });
 * const catalog = createFhirCatalog({ config: { fhirVersion: 'R4' } }); // loads the core package
 * const { xml } = await exportFhirXmlFromBpmnXml(readFileSync('diagram.bpmn', 'utf8'), { moddle, catalog });
 * ```
 * @category FHIR export
 */
export async function exportFhirXmlFromBpmnXml(bpmnXml, options) {
  const { moddle, ...exportOptions } = options || {};
  if (!moddle || typeof moddle.fromXML !== 'function') {
    throw new TypeError(
      'exportFhirXmlFromBpmnXml() needs options.moddle: a BpmnModdle instance created with { fm: FhirMappingModdleDescriptor }.'
    );
  }
  const { rootElement, warnings: parseWarnings = [] } = await moddle.fromXML(bpmnXml);
  const result = await exportFhirXml(rootElement, exportOptions);
  return {
    ...result,
    warnings: [
      ...parseWarnings.map(warning => ({
        code: WARNING_CODES.BPMN_PARSE_WARNING,
        message: String(warning?.message || warning)
      })),
      ...result.warnings
    ]
  };
}

/**
 * Experimental: export the mappings of the whole diagram as one FHIR
 * `ConceptMap`.
 *
 * Each BPMN element with mappings is an element of the map: its type in the
 * code system `BPMN_ELEMENT_TYPE_SYSTEM`, and its id in the extension
 * `EXPORT_EXTENSION_URLS.elementId`. Its mappings are the
 * targets, in the form in which the BPMN file stores them. Codes of terminology
 * annotations are written out.
 *
 * The resource has the form of FHIR R4, whatever version the mappings point to:
 * all of them are exported, with one group per FHIR version. No FHIR package is
 * needed. This function may change in a minor release.
 *
 * @param {ModdleElement} definitions - The `bpmn:Definitions` of the model.
 * @param {Pick<FhirExportOptions, 'canonicalBase' | 'identifierSystem' | 'status' | 'date'>} [options] - Export options.
 * @returns {Promise<{ conceptMap: object, xml: string, warnings: ExportWarning[], fhirVersion: string }>}
 *   The ConceptMap in FHIR JSON form and as FHIR XML, the warnings and the FHIR
 *   version of its form, `4.0.1`.
 * @throws {TypeError} When `definitions` is not a `bpmn:Definitions` element
 *   or an option is invalid.
 * @example
 * ```js
 * const { xml } = await exportConceptMap(modeler.getDefinitions(), { canonicalBase: 'https://example.org/fhir' });
 * ```
 * @experimental
 * @category FHIR export
 */
export async function exportConceptMap(definitions, options) {
  const { settings, run } = createOutput(definitions, options);
  const id = run.resourceId('ConceptMap', `${definitions.id || 'bpmn'}-fhir-mapping`);
  const name = clean(definitions.name) || definitions.id;
  const conceptMap = /** @type {{ resourceType: string }} */ (prune(buildConceptMap(findMappings(definitions), {
    id,
    url: settings.canonical('ConceptMap', id),
    identifier: definitions.id ? settings.identifier(definitions.id) : undefined,
    title: `BPMN elements to FHIR resource types${name ? ` (${name})` : ''}`,
    status: settings.status,
    date: settings.date
  }, run.warn)));
  return { conceptMap, xml: writeOrderedFhirXml(conceptMap), warnings: run.warnings, fhirVersion: CONCEPT_MAP_FHIR_VERSION };
}

export {
  toFhirXml,
  toFhirId,
  EXPORT_EXTENSION_URLS,
  BPMN_ELEMENT_TYPE_SYSTEM
};
