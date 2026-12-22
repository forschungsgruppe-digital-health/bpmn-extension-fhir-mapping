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
import { getFhirReleaseKey, getFhirReleaseLabel, isSameFhirRelease, normalizeFhirVersion } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogEntry} FhirCatalogEntry */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('./release-profile.js').ReleaseProfile} ReleaseProfile */
/** @typedef {'definition'|'request'|'event'|null} WorkflowPattern */
/** @typedef {(warning: { code: string, elementId?: string, message: string }) => void} Warn */

/** The patterns the export has rules for; any other pattern is treated as none. */
const PATTERNS = new Set(['definition', 'request', 'event']);

/**
 * Find out what the mappings point to.
 *
 * The type comes from the mapping, else from the profile in the catalog. The
 * pattern comes from `getWorkflowPattern`, else from the profile, else from the
 * resource type; the last two as stated in the packages of the release written.
 *
 * @param {object} options - Collaborators.
 * @param {Pick<FhirCatalog, 'get'>} options.catalog - FHIR catalog.
 * @param {(type: string, mapping: object) => (WorkflowPattern | undefined | Promise<WorkflowPattern | undefined>)} [options.getWorkflowPattern]
 *   Lookup of the caller; `undefined` means "no answer".
 * @param {Readonly<ReleaseProfile>} options.release - The release written.
 * @param {Warn} options.warn - Warning sink.
 * @returns {{ typeOf: (mapping: FhirMappingData, elementId?: string) => Promise<string | undefined>, patternOf: (mapping: FhirMappingData, type: string, elementId?: string) => Promise<WorkflowPattern> }}
 *   The two lookups.
 * @internal
 */
export function createTargetLookup({ catalog, getWorkflowPattern, release, warn }) {
  /** @type {Map<string, Promise<FhirCatalogEntry | undefined>>} */
  const entries = new Map();

  function profileEntry(url, fhirVersion, elementId) {
    if (!url || !fhirVersion || typeof catalog.get !== 'function') return undefined;
    const key = `${fhirVersion} ${url}`;
    if (!entries.has(key)) {
      entries.set(key, Promise.resolve()
        .then(() => catalog.get(url, { fhirVersions: [fhirVersion] }))
        .catch(error => {
          warn({
            code: 'catalog-lookup-failed',
            elementId,
            message: `The FHIR catalog could not look up the profile ${url}: ${error?.message || error}. The export uses only what the mapping itself states.`
          });
          return undefined;
        }));
    }
    return entries.get(key);
  }

  return {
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
        : release.patternOf(type);
      return PATTERNS.has(/** @type {any} */ (stated)) ? /** @type {WorkflowPattern} */ (stated) : null;
    }
  };
}

/**
 * Choose the mappings of one element that are exported.
 *
 * - The element has mappings for the release, or without `fhirVersion`: only
 *   these are used. A mapping of another release is reported, unless one with
 *   the same type and role is exported.
 * - It has only mappings of other releases: these are used. Of mappings with
 *   the same type and role for different releases, only the first release counts.
 *
 * In both cases a mapping whose type the release does not define is left out
 * and reported. A mapping whose type is unknown is kept; the builders report it.
 *
 * @param {FhirMappingData[]} mappings - All mappings of the element.
 * @param {object} options - Collaborators.
 * @param {(mapping: FhirMappingData) => string | undefined} options.typeOf - Type of a mapping target.
 * @param {Readonly<ReleaseProfile>} options.release - The release written.
 * @param {string} [options.elementId] - Id of the element, for the warnings.
 * @param {Warn} options.warn - Warning sink.
 * @returns {FhirMappingData[]} The mappings to export, in document order.
 * @internal
 */
export function selectMappings(mappings, { typeOf, release, elementId, warn }) {
  const label = mapping => `Mapping ${mapping.id || '(no id)'}`;
  // A mapping without role is exported as output, so the two are the same.
  const targetOf = mapping => JSON.stringify([typeOf(mapping), clean(mapping.role) || 'output']);
  const own = mappings.filter(mapping => isForRelease(mapping, release));

  /** Release a target was exported for, by type and role. */
  const exportedFor = new Map();
  const selected = (own.length ? own : mappings).filter(mapping => {
    const type = typeOf(mapping);
    if (!type) return true;
    if (!release.hasType(type)) {
      warn({
        code: 'type-not-in-release',
        elementId,
        message: `${label(mapping)} is not exported: FHIR ${release.release} does not define the type ${type}.`
      });
      return false;
    }
    const target = targetOf(mapping);
    const releaseKey = own.length ? release.release : getFhirReleaseKey(mapping.fhirVersion);
    if (!exportedFor.has(target)) exportedFor.set(target, releaseKey);
    return exportedFor.get(target) === releaseKey;
  });

  if (own.length) {
    for (const mapping of mappings) {
      if (own.includes(mapping) || exportedFor.has(targetOf(mapping))) continue;
      const version = mapping.fhirVersion || '';
      warn({
        code: 'other-version-not-exported',
        elementId,
        message: `${label(mapping)} (${typeOf(mapping) || mapping.profile}, FHIR ${getFhirReleaseLabel(version) || version}) is not exported: the element has other mappings for FHIR ${release.release}, and none of them has the same type and role.`
      });
    }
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
