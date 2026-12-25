/**
 * Default configuration of the FHIR mapping extension and the function that
 * merges user configuration into it.
 *
 * The defaults live in `mapping-config.json`: FHIR R4 (`4.0.1`), whose core
 * package `hl7.fhir.r4.core` follows from the release table, the registry,
 * resource types and profiles, and the list of BPMN element types that can be
 * annotated. Which resource types and profiles there are is not configured
 * anywhere; they are read from the packages.
 *
 * ## Default target types
 *
 * The list starts from the default annotation targets of
 * bpmn-extension-medical-terminology (tasks, sub-process, gateways, data
 * object and data store references, events, sequence flow), so that an element
 * that can carry `mt:` annotations can also carry FHIR mappings. It adds
 * types that are natural FHIR mapping targets and that bpmn-js renders as a
 * selectable diagram element:
 *
 * - `bpmn:Process` — the canvas root of a diagram without pools; the place for
 *   a process-level target such as a `PlanDefinition`.
 * - `bpmn:Participant`, `bpmn:Lane` — pools and lanes; typical targets are
 *   actors such as `Organization`, `PractitionerRole` or `CareTeam`.
 * - `bpmn:CallActivity` — a reusable activity, for example an
 *   `ActivityDefinition`.
 * - `bpmn:BoundaryEvent` — rendered as a shape like the other events.
 * - `bpmn:DataInput`, `bpmn:DataOutput` — rendered as shapes when a diagram
 *   contains them; they are the process's data interface.
 *
 * `bpmn:Message` is deliberately **not** a default: a message is a root
 * element without a shape of its own in bpmn-js, so there is nothing to select
 * in the diagram. Applications that edit messages elsewhere can add it with
 * `includeTypes`.
 *
 * @module mapping-config
 */

import { CATALOG_KINDS, isKindSelection } from '../core/kinds.js';
import {
  FHIR_RELEASES,
  getFhirRelease,
  getFhirVersionOfCorePackage,
  isFhirCorePackageName,
  isSameFhirRelease,
  normalizeFhirVersion,
  normalizeFhirVersions
} from '../fhir/versions.js';
import { isPackageName, readPackageReference, readRegistryUrl } from '../fhir/package-reference.js';
import defaults from './mapping-config.json' with { type: 'json' };

/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageRef} FhirPackageRef */
/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */

/**
 * FHIR core packages by FHIR version, from the release table
 * (`FHIR_RELEASES`). Every active FHIR version loads its core package.
 *
 * @type {Readonly<Record<string, string>>}
 * @category Configuration
 */
export const FHIR_CORE_PACKAGES = Object.freeze(Object.fromEntries(
  FHIR_RELEASES.map(release => [release.fhirVersion, release.corePackage])
));

const MODDLE_QNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z][A-Za-z0-9]*$/;

/**
 * A copy of plain data, frozen at every depth.
 *
 * @template T
 * @param {T} value
 * @returns {T}
 */
function copyFrozen(value) {
  if (value === null || typeof value !== 'object') return value;
  const copy = Array.isArray(value)
    ? value.map(copyFrozen)
    : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyFrozen(item)]));
  return /** @type {T} */ (Object.freeze(copy));
}

function unique(values) {
  return [...new Set(values)];
}

/**
 * The FHIR version of a listed core package; `undefined` for any other package.
 *
 * A release that is not in the table is read from the reference: the version of
 * a core package is the FHIR version it defines. When the reference does not
 * say it (`latest`, a wildcard), the default must not take its place: every
 * mapping and every export would state a wrong version.
 */
function readCoreVersion({ name, version }) {
  const known = getFhirVersionOfCorePackage(name);
  if (known || !isFhirCorePackageName(name)) return known;
  const stated = normalizeFhirVersion(version);
  if (!stated || getFhirRelease(stated)) {
    throw new TypeError(
      `The FHIR version of the core package ${name}@${version} is not known. `
        + 'Name it in fhirVersions, for example fhirVersions: ["6.0.0-ballot3"], or give the package the full version of its release.'
    );
  }
  return stated;
}

/** The active FHIR versions: as configured, else those of the listed core packages, else the default. */
function resolveFhirVersions({ fhirVersions, fhirVersion }, packages) {
  if (fhirVersions === undefined && fhirVersion === undefined) {
    const listed = packages.map(readCoreVersion).filter(Boolean);
    return listed.length ? normalizeFhirVersions(listed) : defaults.fhirVersions;
  }
  const single = fhirVersion === undefined ? undefined : normalizeFhirVersions([fhirVersion], 'fhirVersion')[0];
  if (fhirVersions === undefined) return [single];
  const versions = normalizeFhirVersions(fhirVersions);
  if (single !== undefined && !isSameFhirRelease(single, versions[0])) {
    throw new TypeError(`fhirVersion "${fhirVersion}" is not the first of fhirVersions (${versions.join(', ')}); give one of the two.`);
  }
  return versions;
}

/** The packages to load: the core package of every active version, then what is configured. */
function addCorePackages(packages, fhirVersions) {
  const missing = fhirVersions.map(getFhirRelease)
    .filter(release => release && !packages.some(pkg => pkg.name === release.corePackage))
    .map(release => ({ name: release.corePackage, version: release.fhirVersion }));
  return [...missing, ...packages];
}

function resolvePackage(entry) {
  const { name, version } = readPackageReference(entry);
  if (!isPackageName(name) || typeof version !== 'string' || !version) {
    throw new TypeError(
      'packages must contain { name, version } objects or "name@version" strings, for example "hl7.fhir.r4.core@4.0.1".'
    );
  }
  return { name, version };
}

function resolvePackages(value) {
  if (!Array.isArray(value)) throw new TypeError('packages must be an array.');
  const packages = value.map(resolvePackage);
  const names = packages.map(pkg => pkg.name);
  if (unique(names).length !== names.length) {
    throw new TypeError('packages must not list the same package twice.');
  }
  return packages;
}

function resolveRegistry(value) {
  const { url, problem } = readRegistryUrl(value);
  if (url === undefined) throw new TypeError(problem);
  return url;
}

function resolveKinds(value) {
  if (!isKindSelection(value)) {
    throw new TypeError(`kinds must be a non-empty array of ${CATALOG_KINDS.join(', ')}.`);
  }
  return unique(value);
}

function resolveTypes(name, value) {
  if (!Array.isArray(value)
    || value.some(type => typeof type !== 'string' || !MODDLE_QNAME_PATTERN.test(type))) {
    throw new TypeError(
      `${name} must be an array of qualified moddle type names (for example bpmn:Task or custom:Element).`
    );
  }
  return unique(value);
}

/**
 * Fill in the defaults and validate the values. What is returned here is the
 * one list of the fields of a configuration; `KNOWN_KEYS` is read from it.
 *
 * @param {FhirMappingConfigOverrides} overrides - User configuration.
 * @returns {Readonly<FhirMappingConfig>} The resolved, frozen configuration.
 */
function resolveConfig({ packages: listed = [], ...given }) {
  const packages = resolvePackages(listed);
  const fhirVersions = resolveFhirVersions(given, packages);
  const unsupported = fhirVersions.find(fhirVersion => !getFhirRelease(fhirVersion));
  if (unsupported && !packages.length) {
    throw new TypeError(`No FHIR core package is known for fhirVersion "${unsupported}"; configure "packages" explicitly.`);
  }
  const excludeTypes = resolveTypes('excludeTypes', given.excludeTypes ?? []);
  const targetTypes = unique([
    ...resolveTypes('targetTypes', given.targetTypes ?? defaults.targetTypes),
    ...resolveTypes('includeTypes', given.includeTypes ?? [])
  ]).filter(type => !excludeTypes.includes(type));

  return copyFrozen({
    fhirVersions,
    fhirVersion: fhirVersions[0],
    packages: addCorePackages(packages, fhirVersions),
    registry: resolveRegistry(given.registry ?? defaults.registry),
    kinds: resolveKinds(given.kinds ?? defaults.kinds),
    targetTypes,
    excludeTypes
  });
}

/**
 * The default configuration: FHIR R4 with its core package, resource types and
 * profiles, and the default annotatable BPMN element types. Deeply frozen.
 *
 * @type {Readonly<FhirMappingConfig>}
 * @category Configuration
 */
export const DEFAULT_MAPPING_CONFIG = resolveConfig({});

/** What can be configured: every field of the result, and `includeTypes`, which goes into `targetTypes`. */
const KNOWN_KEYS = new Set([...Object.keys(DEFAULT_MAPPING_CONFIG), 'includeTypes']);

/**
 * Merge user configuration into the defaults and validate the result.
 *
 * - `fhirVersions` names the active FHIR versions. The first one is the default
 *   for new mappings and for the export. `fhirVersion` is the short form for a
 *   single one. Every spelling is accepted (`R4`, `4.0`, `4.0.1`); the result
 *   has the full version.
 * - Every active version loads its core package (see {@link FHIR_CORE_PACKAGES});
 *   it does not have to be listed. For a version without a known core package,
 *   `packages` is required.
 * - `packages` lists what is loaded besides, for example implementation
 *   guides. A core package may be listed to fix its place in the order or its
 *   version. When no FHIR version is given, the listed core packages decide
 *   which versions are active. The core package of a release that is not in
 *   {@link FHIR_CORE_PACKAGES} needs its full version for that
 *   (`hl7.fhir.r6.core@6.0.0-ballot3`): it is the FHIR version.
 * - `registry` is trimmed and normalised to a base URL without trailing
 *   slash; a query string, fragment or credentials are rejected.
 * - `targetTypes` replaces the default annotatable types; `includeTypes` adds
 *   to them and `excludeTypes` removes from them.
 *
 * A resolved configuration can be passed again and comes out the same.
 *
 * @param {FhirMappingConfigOverrides | FhirMappingConfig} [overrides] - User configuration.
 * @returns {Readonly<FhirMappingConfig>} The resolved, frozen configuration.
 * @throws {TypeError} When a value is malformed or a key is unknown.
 * @example
 * ```js
 * import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * const config = createMappingConfig({
 *   fhirVersions: ['R4', 'R5'],
 *   packages: ['de.basisprofil.r4@1.5.0'],
 *   includeTypes: ['bpmn:MessageFlow'],
 *   excludeTypes: ['bpmn:SequenceFlow']
 * });
 * config.fhirVersion;   // '4.0.1'
 * config.packages;      // the core packages of R4 and R5, then the implementation guide
 * ```
 * @category Configuration
 */
export function createMappingConfig(overrides = {}) {
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new TypeError('The mapping configuration must be an object.');
  }
  const unknown = Object.keys(overrides).filter(key => !KNOWN_KEYS.has(key));
  if (unknown.length) {
    throw new TypeError(`Unknown mapping configuration key(s): ${unknown.join(', ')}.`);
  }
  return resolveConfig(/** @type {FhirMappingConfigOverrides} */ (overrides));
}

/**
 * The same configuration with other active FHIR versions, for switching at
 * runtime. The core packages follow the versions; every other package and
 * setting stays.
 *
 * @param {FhirMappingConfig} config - Resolved configuration.
 * @param {ReadonlyArray<string>} fhirVersions - Active versions in any spelling, the default first.
 * @returns {Readonly<FhirMappingConfig>} A new resolved configuration.
 * @throws {TypeError} When `fhirVersions` is not a list of FHIR versions.
 */
export function withFhirVersions(config, fhirVersions) {
  const versions = normalizeFhirVersions(fhirVersions);
  const kept = config.packages.filter(pkg => {
    const version = getFhirVersionOfCorePackage(pkg.name);
    return !version || versions.includes(version);
  });
  return copyFrozen({
    ...config,
    fhirVersions: versions,
    fhirVersion: versions[0],
    packages: addCorePackages(kept, versions)
  });
}

/**
 * Test whether a BPMN element can be annotated under a configuration.
 *
 * An element matches when its type is listed in `targetTypes`, or when it is a
 * specialisation of a listed type (for example `bpmn:Transaction` of
 * `bpmn:SubProcess`) and its own type is not listed in `excludeTypes`.
 *
 * @param {DiagramElement | ModdleElement} element - Diagram element or business object.
 * @param {FhirMappingConfig} [config] - Configuration; the defaults when omitted.
 * @returns {boolean} `true` when the element is a mapping target.
 * @category Configuration
 */
export function isMappingTarget(element, config = DEFAULT_MAPPING_CONFIG) {
  const bo = element?.businessObject || element;
  const type = bo?.$type;
  if (typeof type !== 'string') return false;
  if (config.targetTypes.includes(type)) return true;
  if (config.excludeTypes.includes(type) || typeof bo.$instanceOf !== 'function') return false;
  return config.targetTypes.some(target => {
    try {
      return bo.$instanceOf(target);
    } catch {
      return false; // a type of a moddle package that is not registered
    }
  });
}
