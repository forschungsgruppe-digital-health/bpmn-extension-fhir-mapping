/**
 * Default configuration of the FHIR mapping extension and the function that
 * merges user configuration into it.
 *
 * The defaults live in `mapping-config.json`: FHIR R4 (`4.0.1`) with the core
 * package `hl7.fhir.r4.core`, resource types and profiles, and the list of BPMN
 * element types that can be annotated. Which resource types and profiles there
 * are is not configured anywhere; they are read from the packages.
 *
 * ## Default target types
 *
 * The list starts from the default annotation targets of
 * bpmn-extension-medical-terminology (tasks, sub-process, gateways, data
 * object and data store references, events, sequence flow), so that an element
 * that can carry `mt:` annotations can also carry `fm:` mappings. It adds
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

import defaults from './mapping-config.json' with { type: 'json' };

/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */
/** @typedef {import('../core/types.js').FhirPackageRef} FhirPackageRef */
/** @typedef {import('../core/types.js').ModdleElement} ModdleElement */
/** @typedef {import('../core/types.js').DiagramElement} DiagramElement */

/**
 * FHIR core packages by FHIR version. Used to pick the package when only
 * `fhirVersion` is configured.
 *
 * @type {Readonly<Record<string, string>>}
 * @category Configuration
 */
export const FHIR_CORE_PACKAGES = Object.freeze({
  '3.0.2': 'hl7.fhir.r3.core',
  '4.0.1': 'hl7.fhir.r4.core',
  '4.3.0': 'hl7.fhir.r4b.core',
  '5.0.0': 'hl7.fhir.r5.core'
});

/** FHIR version by core package name (reverse of {@link FHIR_CORE_PACKAGES}). */
const CORE_PACKAGE_VERSIONS = Object.freeze(Object.fromEntries(
  Object.entries(FHIR_CORE_PACKAGES).map(([fhirVersion, name]) => [name, fhirVersion])
));

const CATALOG_KINDS = ['resource', 'profile', 'extension'];
const FHIR_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const PACKAGE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const MODDLE_QNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*:[A-Za-z][A-Za-z0-9]*$/;
const KNOWN_KEYS = new Set([
  'fhirVersion', 'packages', 'registry', 'kinds', 'targetTypes', 'includeTypes', 'excludeTypes'
]);

function freezeConfig(config) {
  return Object.freeze({
    fhirVersion: config.fhirVersion,
    packages: Object.freeze(config.packages.map(pkg => Object.freeze({ ...pkg }))),
    registry: config.registry,
    kinds: Object.freeze([...config.kinds]),
    targetTypes: Object.freeze([...config.targetTypes]),
    excludeTypes: Object.freeze([...config.excludeTypes])
  });
}

/**
 * The default configuration: FHIR R4, `hl7.fhir.r4.core`, resource types and
 * profiles, and the default annotatable BPMN element types. Deeply frozen.
 *
 * @type {Readonly<FhirMappingConfig>}
 * @category Configuration
 */
export const DEFAULT_MAPPING_CONFIG = freezeConfig({ ...defaults, excludeTypes: [] });

function unique(values) {
  return [...new Set(values)];
}

function resolveFhirVersion(value) {
  if (typeof value !== 'string' || !FHIR_VERSION_PATTERN.test(value)) {
    throw new TypeError('fhirVersion must be a FHIR version such as "4.0.1".');
  }
  return value;
}

function resolvePackage(entry) {
  let name;
  let version;
  if (typeof entry === 'string') {
    const at = entry.lastIndexOf('@');
    name = at > 0 ? entry.slice(0, at) : entry;
    version = at > 0 ? entry.slice(at + 1) : '';
  } else if (entry && typeof entry === 'object') {
    ({ name, version } = entry);
  }
  if (typeof name !== 'string' || !PACKAGE_NAME_PATTERN.test(name)
    || typeof version !== 'string' || !version.trim()) {
    throw new TypeError(
      'packages must contain { name, version } objects or "name@version" strings, for example "hl7.fhir.r4.core@4.0.1".'
    );
  }
  return { name, version: version.trim() };
}

function resolvePackages(value) {
  if (!Array.isArray(value) || !value.length) {
    throw new TypeError('packages must be a non-empty array.');
  }
  const packages = value.map(resolvePackage);
  const names = packages.map(pkg => pkg.name);
  if (unique(names).length !== names.length) {
    throw new TypeError('packages must not list the same package twice.');
  }
  return packages;
}

function resolveRegistry(value) {
  let url = null;
  if (typeof value === 'string') {
    try {
      url = new URL(value.trim());
    } catch {
      url = null;
    }
  }
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new TypeError('registry must be an http(s) URL.');
  }
  if (url.search || url.hash || url.username || url.password
    || /[?#]/.test(value)) {
    throw new TypeError(
      'registry must be a base URL without query string, fragment or credentials.'
    );
  }
  // Normalised base URL: package paths are appended as `${registry}/<name>/<version>`.
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

function resolveKinds(value) {
  if (!Array.isArray(value) || !value.length || value.some(kind => !CATALOG_KINDS.includes(kind))) {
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
 * Merge user configuration into the defaults and validate the result.
 *
 * - `fhirVersion` without `packages` selects the matching FHIR core package
 *   (see {@link FHIR_CORE_PACKAGES}); for a version without a known core
 *   package, `packages` is required.
 * - `packages` replaces the default list, including the core package. List the
 *   core package as well, unless the catalog needs neither base resources nor
 *   the level and workflow pattern of profiles, and nothing is exported.
 * - `packages` without `fhirVersion` takes the FHIR version from a listed
 *   core package (for example `hl7.fhir.r5.core` gives `5.0.0`), and falls
 *   back to the default version when no core package is listed. A
 *   `fhirVersion` that contradicts a listed core package is rejected.
 * - `registry` is trimmed and normalised to a base URL without trailing
 *   slash; a query string, fragment or credentials are rejected.
 * - `targetTypes` replaces the default annotatable types; `includeTypes` adds
 *   to them and `excludeTypes` removes from them.
 *
 * @param {FhirMappingConfigOverrides} [overrides] - User configuration.
 * @returns {Readonly<FhirMappingConfig>} The resolved, frozen configuration.
 * @throws {TypeError} When a value is malformed or a key is unknown.
 * @example
 * ```js
 * import { createMappingConfig } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping';
 *
 * const config = createMappingConfig({
 *   fhirVersion: '5.0.0',
 *   kinds: ['resource', 'profile', 'extension'],
 *   includeTypes: ['bpmn:MessageFlow'],
 *   excludeTypes: ['bpmn:SequenceFlow']
 * });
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

  let fhirVersion;
  let packages;
  if (overrides.packages !== undefined) {
    packages = resolvePackages(overrides.packages);
    // A listed FHIR core package fixes the FHIR version of the configuration.
    const coreVersions = unique(
      packages.map(pkg => CORE_PACKAGE_VERSIONS[pkg.name]).filter(Boolean)
    );
    if (coreVersions.length > 1) {
      throw new TypeError('packages must not list FHIR core packages of different FHIR versions.');
    }
    if (overrides.fhirVersion === undefined) {
      fhirVersion = coreVersions[0] ?? DEFAULT_MAPPING_CONFIG.fhirVersion;
    } else {
      fhirVersion = resolveFhirVersion(overrides.fhirVersion);
      if (coreVersions.length && coreVersions[0] !== fhirVersion) {
        throw new TypeError(
          `fhirVersion "${fhirVersion}" contradicts the configured FHIR core package for ${coreVersions[0]}.`
        );
      }
    }
  } else {
    fhirVersion = resolveFhirVersion(overrides.fhirVersion ?? DEFAULT_MAPPING_CONFIG.fhirVersion);
    if (!FHIR_CORE_PACKAGES[fhirVersion]) {
      throw new TypeError(
        `No FHIR core package is known for fhirVersion "${fhirVersion}"; configure "packages" explicitly.`
      );
    }
    packages = [{ name: FHIR_CORE_PACKAGES[fhirVersion], version: fhirVersion }];
  }

  const excludeTypes = resolveTypes('excludeTypes', overrides.excludeTypes ?? []);
  const targetTypes = unique([
    ...resolveTypes('targetTypes', overrides.targetTypes ?? DEFAULT_MAPPING_CONFIG.targetTypes),
    ...resolveTypes('includeTypes', overrides.includeTypes ?? [])
  ]).filter(type => !excludeTypes.includes(type));

  return freezeConfig({
    fhirVersion,
    packages,
    registry: resolveRegistry(overrides.registry ?? DEFAULT_MAPPING_CONFIG.registry),
    kinds: resolveKinds(overrides.kinds ?? DEFAULT_MAPPING_CONFIG.kinds),
    targetTypes,
    excludeTypes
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
