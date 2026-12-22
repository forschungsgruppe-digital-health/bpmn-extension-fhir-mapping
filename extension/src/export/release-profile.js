/**
 * What the export has to know about the FHIR release it writes.
 *
 * FHIR releases build the resources of the export differently: the related
 * action has another name, `action.input` is a data requirement or wraps one,
 * other types can be a participant. None of this is written down here. The
 * module asks the core package of the release, through the release facts of the
 * catalog, whether an element exists, which codes its binding allows and what
 * it may reference. What the package does not state is an error, not a guess.
 *
 * @module export/release-profile
 */

import { FhirPackageError } from '../fhir/FhirPackageError.js';
import { FHIR_RELEASES, getFhirRelease, getFhirReleaseLabel, normalizeFhirVersion } from '../fhir/versions.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirReleaseFacts} FhirReleaseFacts */
/** @typedef {import('../core/types.js').FhirElementFacts} FhirElementFacts */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */

/** Releases whose export is considered stable; that of any other release is experimental. */
const STABLE_RELEASES = ['R4', 'R4B'];

/** Base URL of HL7's cross-version extensions that make R5 elements usable in R4 and R4B. */
const XVER_R5 = 'http://hl7.org/fhir/5.0/StructureDefinition/extension-';

/** Cross-version extensions written where the release lacks the R5 element. */
const XVER_EXTENSIONS = Object.freeze({
  linkId: `${XVER_R5}PlanDefinition.action.linkId`,
  inputTitle: `${XVER_R5}PlanDefinition.action.input.title`,
  outputTitle: `${XVER_R5}PlanDefinition.action.output.title`
});

/** Code system of all media types; a binding that draws from it is not a closed list. */
const MEDIA_TYPES = 'urn:ietf:bcp:13';

/**
 * The FHIR release the export writes.
 *
 * @typedef {object} ReleaseProfile - Release-specific facts used by the export.
 * @property {string} release - Release label, for example `R4`; the version for a release without label.
 * @property {string} fhirVersion - Version number of the release, for example `4.0.1`.
 * @property {boolean} experimental - `true` when export support for the release is experimental.
 * @property {(type: string) => FhirTypeFacts | undefined} getType - A resource or data type the release defines.
 * @property {string} relatedActionKey - Element of `relatedAction` that identifies the other action.
 * @property {boolean} wrapsDataRequirement - `true` when `action.input`/`output` wrap the
 *   `DataRequirement` in a backbone element (`requirement`).
 * @property {boolean} hasLinkId - Whether `action.linkId` exists.
 * @property {boolean} hasActors - Whether `PlanDefinition.actor` exists.
 * @property {boolean} actionCodeRepeats - Whether `action.code` repeats.
 * @property {ReadonlyArray<string>} activityKinds - Codes `ActivityDefinition.kind` allows.
 * @property {ReadonlyMap<string, string>} participantTypes - Resource type → `action.participant.type`
 *   code, in the order of the codes.
 * @property {ReadonlyArray<string>} definitionTargets - Types `action.definitionCanonical` may reference.
 * @property {(language: string) => boolean} acceptsExpressionLanguage - Whether
 *   `Expression.language` can hold a code.
 * @property {typeof XVER_EXTENSIONS} xver - Cross-version extension URLs.
 * @property {{ relationKey: string, relatedTo: string, identifierRepeats: boolean, systemOf: (type: string) => string | undefined }} conceptMap
 *   The element and code for "related to", and the code system of a type.
 */

/** Names are compared without case and hyphens: `related-person` and `RelatedPerson` are the same. */
function simplify(name) {
  return name.toLowerCase().replaceAll('-', '');
}

/**
 * Get the facts of the release to write from the catalog.
 *
 * @param {Pick<FhirCatalog, 'getReleaseFacts'> | undefined} catalog - The catalog of the export options.
 * @param {string} [fhirVersion] - Version or release label; the default release of the catalog when omitted.
 * @returns {Promise<FhirReleaseFacts>} The facts of the core package.
 * @throws {RangeError} When the value names no FHIR version.
 * @throws {FhirPackageError} `missing-package` when there is no catalog or it
 *   does not hold the core package of the release.
 * @internal
 */
export async function getExportFacts(catalog, fhirVersion) {
  const requested = normalizeFhirVersion(fhirVersion);
  if (fhirVersion !== undefined && !requested) {
    const known = FHIR_RELEASES.map(({ release, fhirVersion: version }) => `${release} (${version})`).join(', ');
    throw new RangeError(`"${fhirVersion}" is not a FHIR version. Expected ${known} or the full version of another release.`);
  }

  if (typeof catalog?.getReleaseFacts !== 'function') {
    const { release = requested, fhirVersion: version, corePackage } =
      /** @type {Partial<import('../fhir/versions.js').FhirRelease>} */ (requested ? getFhirRelease(requested) || {} : FHIR_RELEASES[0]);
    throw new FhirPackageError(
      `The FHIR export reads the structure of FHIR ${release} from ${corePackage ? `the core package ${corePackage}@${version}` : 'its core package'}. `
        + 'Pass a catalog that holds it as options.catalog, for example the one of createFhirCatalog().',
      { kind: 'missing-package', packageName: corePackage, packageVersion: version }
    );
  }
  return catalog.getReleaseFacts(requested);
}

/**
 * Derive the release profile from the facts of a core package. Nothing depends
 * on which release it is: a new one can be exported as soon as its core package
 * states what is asked for here.
 *
 * @param {FhirReleaseFacts} facts - Facts of the core package.
 * @returns {Readonly<ReleaseProfile>} The profile.
 * @throws {FhirPackageError} `format` when the package does not state something the export needs.
 * @internal
 */
export function createReleaseProfile(facts) {
  if (!facts.fhirVersion) throw incomplete('the FHIR version');
  const release = getFhirReleaseLabel(facts.fhirVersion) ?? facts.fhirVersion;

  const has = path => facts.getElement(path) !== undefined;

  /** @returns {FhirElementFacts} The first of the elements that exists. */
  function need(...paths) {
    const path = paths.find(has);
    if (path) return /** @type {FhirElementFacts} */ (facts.getElement(path));
    throw incomplete(paths.join(' or '));
  }

  /** The codes an element may hold, by code system. */
  function needBinding(...paths) {
    const { path, binding } = need(...paths);
    if (!binding?.codes || !binding.systems) throw incomplete(`the codes of ${path}`);
    return { path, codes: binding.codes, systems: binding.systems };
  }

  function incomplete(what) {
    const { name, version } = facts.package;
    return new FhirPackageError(
      `The FHIR export needs ${what}, which ${name}@${version} does not state.`,
      { kind: 'format', packageName: name, packageVersion: version }
    );
  }

  const nameOf = path => path.slice(path.lastIndexOf('.') + 1);

  const participantTypes = new Map();
  for (const code of needBinding('PlanDefinition.action.participant.type').codes) {
    const type = facts.resourceTypes.find(name => simplify(name) === simplify(code));
    if (type) participantTypes.set(type, code);
  }

  const languages = needBinding('Expression.language');
  const anyMediaType = languages.systems.some(({ system }) => system === MEDIA_TYPES);

  const relation = needBinding('ConceptMap.group.element.target.relationship', 'ConceptMap.group.element.target.equivalence');
  const relatedTo = relation.codes.find(code => simplify(code) === 'relatedto');
  if (!relatedTo) throw incomplete(`a code for "related to" in ${relation.path}`);
  const typeSystems = needBinding('DataRequirement.type').systems;

  return Object.freeze({
    release,
    fhirVersion: facts.fhirVersion,
    experimental: !STABLE_RELEASES.includes(release),
    getType: facts.getType,
    relatedActionKey: nameOf(need('PlanDefinition.action.relatedAction.targetId', 'PlanDefinition.action.relatedAction.actionId').path),
    wrapsDataRequirement: has('PlanDefinition.action.input.requirement'),
    hasLinkId: has('PlanDefinition.action.linkId'),
    hasActors: has('PlanDefinition.actor'),
    actionCodeRepeats: need('PlanDefinition.action.code').repeats,
    activityKinds: needBinding('ActivityDefinition.kind').codes,
    participantTypes,
    definitionTargets: need('PlanDefinition.action.definition[x]').types.flatMap(({ targets }) => targets),
    acceptsExpressionLanguage: language => anyMediaType || languages.codes.includes(language),
    xver: XVER_EXTENSIONS,
    conceptMap: Object.freeze({
      relationKey: nameOf(relation.path),
      relatedTo,
      identifierRepeats: need('ConceptMap.identifier').repeats,
      systemOf: type => typeSystems.find(({ codes }) => codes.includes(type))?.system
    })
  });
}
