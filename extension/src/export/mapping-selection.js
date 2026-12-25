/**
 * Which mappings of an element the export uses, and what they point to.
 *
 * One export writes one FHIR release, but an element can be mapped for several
 * releases. The export uses the mappings of its own release and those that name
 * none. A mapping of another release only stands in when there is nothing else.
 *
 * @module export/mapping-selection
 */

import { clean } from './bpmn-reader.js';
import { WARNING_CODES } from './warning-codes.js';
import { getFhirReleaseKey, getFhirReleaseLabel, isSameFhirRelease, normalizeFhirVersion } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('./release-profile.js').ReleaseProfile} ReleaseProfile */
/** @typedef {import('./warning-codes.js').ExportWarningCode} ExportWarningCode */
/** @typedef {'definition'|'request'|'event'|null} WorkflowPattern */
/** @typedef {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} Warn */

/** The patterns the export has rules for; any other pattern is treated as none. */
const PATTERNS = new Set(['definition', 'request', 'event']);

/**
 * Find out what the mappings point to.
 *
 * The type comes from the mapping, else from the profile in the catalog. The
 * pattern comes from `getWorkflowPattern`, else from the profile, else from the
 * resource type; the last two as stated in the packages of the release written.
 * For a type that is the core package, or another loaded package that defines it.
 *
 * @param {object} options - Collaborators.
 * @param {Pick<FhirCatalog, 'get' | 'getTypeFacts'>} options.catalog - FHIR catalog.
 * @param {(type: string, mapping: object) => (WorkflowPattern | undefined | Promise<WorkflowPattern | undefined>)} [options.getWorkflowPattern]
 *   Lookup of the caller; `undefined` means "no answer".
 * @param {Readonly<ReleaseProfile>} options.release - The release written.
 * @param {Warn} options.warn - Warning sink.
 * @returns {{
 *   typeOf: (mapping: FhirMappingData, elementId?: string) => Promise<string | undefined>,
 *   describe: (type: string, elementId?: string) => Promise<FhirTypeFacts | undefined>,
 *   patternOf: (mapping: FhirMappingData, type: string, elementId?: string) => Promise<WorkflowPattern>
 * }} The three lookups; `describe` finds a type of any loaded package of the release.
 * @internal
 */
export function createTargetLookup({ catalog, getWorkflowPattern, release, warn }) {
  /** @type {Map<string, Promise<any>>} */
  const answers = new Map();

  /** Ask the catalog once; a failure is reported and counts as "not known". */
  function ask(key, what, elementId, question) {
    if (!answers.has(key)) {
      answers.set(key, Promise.resolve().then(question).catch(error => {
        warn({
          code: WARNING_CODES.CATALOG_LOOKUP_FAILED,
          elementId,
          message: `The FHIR catalog could not look up the ${what}: ${error?.message || error}. The export uses only what the mapping itself states.`
        });
        return undefined;
      }));
    }
    return answers.get(key);
  }

  /** @returns {Promise<FhirCatalogEntry | undefined>} The definition of a profile in a FHIR version. */
  async function profileEntry(url, fhirVersion, elementId) {
    if (!url || !fhirVersion || typeof catalog.get !== 'function') return undefined;
    return ask(`${fhirVersion} ${url}`, `profile ${url}`, elementId,
      () => catalog.get(url, { fhirVersions: [fhirVersion] }));
  }

  async function describe(type, elementId) {
    const known = release.getType(type);
    if (known || typeof catalog.getTypeFacts !== 'function') return known;
    return ask(type, `type ${type}`, elementId, () => catalog.getTypeFacts?.(type, { fhirVersion: release.fhirVersion }));
  }

  return {
    describe,

    async typeOf(mapping, elementId) {
      if (mapping.resourceType) return mapping.resourceType;
      const entry = await profileEntry(mapping.profile, release.fhirVersion, elementId)
        || await profileEntry(mapping.profile, normalizeFhirVersion(mapping.fhirVersion), elementId);
      return entry?.type;
    },

    async patternOf(mapping, type, elementId) {
      const answer = await getWorkflowPattern?.(type, mapping);
      if (answer === null || PATTERNS.has(/** @type {any} */ (answer))) return /** @type {WorkflowPattern} */ (answer);
      const entry = await profileEntry(mapping.profile, release.fhirVersion, elementId);
      const stated = entry?.type === type && entry.workflowPattern !== undefined
        ? entry.workflowPattern
        : (await describe(type, elementId))?.workflowPattern;
      return PATTERNS.has(/** @type {any} */ (stated)) ? /** @type {WorkflowPattern} */ (stated) : null;
    }
  };
}

/** What a mapping says about its target beyond type and role, for a comparison. */
function contentOf({ label, profile, extensions = [], elements = [] }) {
  return JSON.stringify([
    clean(label), clean(profile), extensions.map(({ url }) => clean(url)),
    elements.map(({ path, system, value, valueType, annotationRef }) => [path, system, value, valueType, annotationRef].map(clean))
  ]);
}

/**
 * Choose the mappings of one element that are exported.
 *
 * - The element has mappings for the release, or without `fhirVersion`: all of
 *   these are used, and only these. One whose type the core package does not
 *   define is reported: it may come from another package, but FHIR allows only
 *   its own types where the export writes one. A mapping of another release is
 *   reported, unless one with the same type and role is exported.
 * - It has only mappings of other releases: these are used if the core package
 *   defines their type, else they are left out and reported. Of mappings with the
 *   same type and role for different releases, only the first release counts; one
 *   that says something else than the mapping exported is reported.
 *
 * A mapping whose type is unknown is kept; the builders report it.
 *
 * @param {FhirMappingData[]} mappings - All mappings of the element.
 * @param {object} options - Collaborators.
 * @param {(mapping: FhirMappingData) => string | undefined} options.typeOf - Type of a mapping target.
 * @param {(type: string) => boolean} options.isDefined - Whether any loaded package of the release defines a type.
 * @param {boolean} options.hasRole - Whether the mappings of the element have a role.
 * @param {Readonly<ReleaseProfile>} options.release - The release written.
 * @param {string} [options.elementId] - Id of the element, for the warnings.
 * @param {Warn} options.warn - Warning sink.
 * @returns {FhirMappingData[]} The mappings to export, in document order.
 * @internal
 */
export function selectMappings(mappings, { typeOf, isDefined, hasRole, release, elementId, warn }) {
  const label = mapping => `Mapping ${mapping.id || '(no id)'}`;
  const versionOf = ({ fhirVersion = '' }) => getFhirReleaseLabel(fhirVersion) || fhirVersion;
  // An activity or event without role is exported as output, so the two are the same.
  const targetOf = mapping => JSON.stringify([typeOf(mapping), hasRole && (clean(mapping.role) || 'output')]);
  const own = mappings.filter(mapping => isForRelease(mapping, release));

  /** The first mapping exported for a target. @type {Map<string, FhirMappingData>} */
  const exported = new Map();
  /** Mappings of other releases that make way for another one. */
  const leftOut = own.length ? mappings.filter(mapping => !own.includes(mapping)) : [];
  const selected = (own.length ? own : mappings).filter(mapping => {
    const type = typeOf(mapping);
    if (!type) return true;
    if (!release.getType(type)) {
      if (!own.length) {
        warn({
          code: WARNING_CODES.TYPE_NOT_IN_RELEASE,
          elementId,
          message: `${label(mapping)} (FHIR ${versionOf(mapping)}) is not exported: the core package of FHIR ${release.release} does not define the type ${type}.`
        });
        return false;
      }
      warn({
        code: WARNING_CODES.TYPE_NOT_IN_CORE_PACKAGE,
        elementId,
        message: `${label(mapping)}: the core package of FHIR ${release.release} does not define the type ${type}; ${isDefined(type) ? 'another loaded package does' : 'no other loaded package does either'}. The mapping is exported, but a FHIR validator accepts only the types of FHIR ${release.release} in DataRequirement.type.`
      });
    }
    const target = targetOf(mapping);
    const first = exported.get(target) || mapping;
    exported.set(target, first);
    if (own.length || getFhirReleaseKey(first.fhirVersion) === getFhirReleaseKey(mapping.fhirVersion)) return true;
    leftOut.push(mapping);
    return false;
  });

  for (const mapping of leftOut) {
    const counterpart = exported.get(targetOf(mapping));
    let reason;
    if (own.length) {
      if (counterpart) continue;
      reason = `the element has other mappings for FHIR ${release.release}, and none of them has the same type and role`;
    } else {
      const same = selected.some(other => targetOf(other) === targetOf(mapping) && contentOf(other) === contentOf(mapping));
      if (same || !counterpart) continue;
      reason = `the element has no mapping for FHIR ${release.release}, and ${label(counterpart)} (FHIR ${versionOf(counterpart)}) with the same type and role is exported instead. The two differ in label, profile, extensions or element mappings`;
    }
    warn({
      code: WARNING_CODES.OTHER_VERSION_NOT_EXPORTED,
      elementId,
      message: `${label(mapping)} (${typeOf(mapping) || mapping.profile}, FHIR ${versionOf(mapping)}) is not exported: ${reason}.`
    });
  }
  return selected;
}

/**
 * Whether a mapping is meant for a release: it names the release or none.
 *
 * @param {FhirMappingData} mapping - Mapping data.
 * @param {Readonly<ReleaseProfile>} release - The release written.
 * @returns {boolean} `false` for a mapping of another release.
 * @internal
 */
export function isForRelease(mapping, release) {
  return !clean(mapping.fhirVersion) || isSameFhirRelease(mapping.fhirVersion, release.fhirVersion);
}
