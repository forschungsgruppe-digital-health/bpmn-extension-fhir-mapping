/**
 * The `fhirMappingServices` service: the FHIR catalog and the mapping
 * configuration of one modeler, and the methods that change them at runtime.
 * `createFhirMappingModule()` in `properties-panel/module.js` bundles it with
 * the user interface.
 *
 * The catalog is injected. This module does not load FHIR packages itself, so
 * any object that implements the `FhirCatalog` contract can be used.
 *
 * @module FhirMappingServices
 */

import { createMappingConfig, withFhirVersions } from '../config/mapping-config.js';
import { assertCatalog, getActiveFhirVersions, getLoadState } from './catalog-state.js';
import { FHIR_MAPPING_PACKAGES_CHANGED_EVENT } from './events.js';

/** @typedef {import('../core/types.js').FhirCatalog} FhirCatalog */
/** @typedef {import('../core/types.js').FhirCatalogLoadState} FhirCatalogLoadState */
/** @typedef {import('../core/types.js').FhirMappingConfig} FhirMappingConfig */
/** @typedef {import('../core/types.js').FhirMappingConfigOverrides} FhirMappingConfigOverrides */

/**
 * Optional capabilities of a catalog that the properties panel detects at
 * runtime in addition to the `FhirCatalog` contract. The catalog of
 * `createFhirCatalog()` has all of them.
 *
 * @typedef {object} FhirCatalogLoading - Optional package loading of a catalog.
 * @property {(ref: { name: string, version?: string }) => Promise<unknown>} [loadPackage]
 *   Loads a FHIR package into the catalog. When present, the panel offers a
 *   "load package" form; `version` is `latest` when the user gives none. A
 *   result with `name`, `version`, `fhirVersion` and `entries` is reported to the user.
 * @property {ReadonlyArray<'resource'|'profile'|'extension'>} [kinds] - Entry
 *   kinds the catalog holds; the search offers only these, as far as the
 *   configuration includes them.
 */

/**
 * The value of the bpmn-js service `fhirMappingServices`: the current
 * configuration and catalog, and the methods that change them at runtime.
 *
 * @typedef {object} FhirMappingServices - Runtime services of the FHIR mapping UI.
 * @property {Readonly<FhirMappingConfig>} config - Current mapping
 *   configuration. Its FHIR versions are always those the catalog offers.
 * @property {(FhirCatalog & FhirCatalogLoading) | undefined} catalog - Current FHIR catalog;
 *   without one, existing mappings can be edited but none can be searched.
 * @property {() => Promise<FhirCatalogLoadState>} ready - Resolves with the
 *   load state when nothing is loading any more, also when loading failed. For
 *   what needs the packages, such as an export button.
 * @property {(fhirVersions: ReadonlyArray<string>) => Promise<FhirCatalogLoadState>} setFhirVersions
 *   Makes these FHIR versions the active ones, the first one the default for
 *   new mappings and the export; `R5`, `5.0` and `5.0.0` mean the same. Takes
 *   effect at once; the promise resolves with the load state when the core
 *   packages of the versions are loaded or have failed. Packages already loaded
 *   stay, and mappings in the diagram do not change. Rejects with a `TypeError`,
 *   and changes nothing, for a version that cannot be activated.
 * @property {(fhirVersion: string) => Promise<FhirCatalogLoadState>} setFhirVersion - Short form of
 *   `setFhirVersions()` for a single version.
 * @property {(config: FhirMappingConfigOverrides | FhirMappingConfig, options?: { catalog?: FhirCatalog & FhirCatalogLoading }) => Promise<FhirCatalogLoadState>} setConfig
 *   Replaces the whole configuration. The catalog for it is the given one,
 *   else a new one from `createCatalog`, else the current one with the FHIR
 *   versions of the configuration. Resolves like `setFhirVersions()`.
 */

const sameItems = (a, b) => a.length === b.length && a.every((item, position) => item === b[position]);

/**
 * Create the services the FHIR mapping UI reads through bpmn-js dependency
 * injection.
 *
 * With an `eventBus`, every change of the catalog, the load state or the
 * active FHIR versions is reported as `fhirMapping.packages.changed`, until
 * the modeler is destroyed.
 *
 * @param {object} [options] - Catalog and configuration.
 * @param {FhirCatalog & FhirCatalogLoading} [options.catalog] - FHIR catalog.
 * @param {(config: Readonly<FhirMappingConfig>) => FhirCatalog & FhirCatalogLoading} [options.createCatalog] -
 *   Creates the catalog for a configuration.
 * @param {FhirMappingConfigOverrides | FhirMappingConfig} [options.config] - Mapping configuration.
 * @param {{ on: Function, fire: Function }} [options.eventBus] - The bpmn-js `eventBus` service.
 * @returns {FhirMappingServices} The services object.
 * @throws {TypeError} When the catalog has no `search` function or the configuration is malformed.
 * @category Services
 */
export function createFhirMappingServices({ catalog: supplied, createCatalog, config: overrides, eventBus } = {}) {
  let config = createMappingConfig(overrides ?? {});
  let catalog = assertCatalog(supplied ?? createCatalog?.(config));
  let destroyed = false;
  let stopListening;

  /** The catalog decides which FHIR versions are active; the configuration follows. */
  function getConfig() {
    const versions = catalog?.fhirVersions;
    if (versions?.length && !sameItems(versions, config.fhirVersions)) {
      config = withFhirVersions(config, versions);
    }
    return config;
  }

  function notify() {
    if (!eventBus || destroyed) return;
    eventBus.fire(FHIR_MAPPING_PACKAGES_CHANGED_EVENT, {
      fhirVersions: getConfig().fhirVersions,
      loadState: getLoadState(catalog)
    });
  }

  function listen() {
    stopListening?.();
    stopListening = eventBus && !destroyed ? catalog?.subscribe?.(notify) : undefined;
  }

  async function ready() {
    let waitedFor;
    do {
      waitedFor = catalog;
      await waitedFor?.ready?.();
    } while (waitedFor !== catalog); // replaced meanwhile
    return getLoadState(catalog);
  }

  async function setFhirVersions(fhirVersions) {
    if (typeof catalog?.setFhirVersions === 'function') {
      await catalog.setFhirVersions(fhirVersions);
      return ready();
    }
    // The catalog offers what it has. The versions decide about the export only.
    config = withFhirVersions(config, fhirVersions);
    notify();
    return ready();
  }

  listen();
  eventBus?.on('diagram.destroy', () => {
    // Packages under way are still loaded, into the cache; nobody is told.
    destroyed = true;
    listen();
  });

  return {
    get config() {
      return getConfig();
    },

    get catalog() {
      return catalog;
    },

    ready,
    setFhirVersions,
    setFhirVersion: fhirVersion => setFhirVersions([ fhirVersion ]),

    async setConfig(nextConfig, options = {}) {
      const next = createMappingConfig(nextConfig ?? {});
      const replacement = assertCatalog(options?.catalog ?? createCatalog?.(next));
      if (replacement) {
        catalog = replacement;
        listen();
      } else if (typeof catalog?.setFhirVersions === 'function') {
        const switched = catalog.setFhirVersions(next.fhirVersions);
        // It takes effect at once, or the promise rejects and nothing changes.
        if (!sameItems(getActiveFhirVersions(catalog), next.fhirVersions)) return switched;
      }
      config = next;
      notify();
      // Other element types may be annotatable now.
      if (!destroyed) eventBus?.fire('propertiesPanel.providersChanged');
      return ready();
    }
  };
}
