/**
 * Vite plugin (`…/vite`): indexes FHIR packages at build time and exposes them
 * as the virtual module `virtual:fdh-fhir-packages`.
 *
 * @module vite
 */

import { loadFhirPackageIndexes, toIndexModule, toReferenceModule } from '../fhir/node.js';

const VIRTUAL_MODULE_ID = 'virtual:fdh-fhir-packages';
/** Prefix of the modules with one index each. */
const INDEX_PREFIX = `${VIRTUAL_MODULE_ID}/`;

/**
 * @typedef {object} FhirMappingVitePluginOptions - Options of the Vite plugin: which FHIR packages it indexes at build time.
 * @property {string[]} [packages] - Installed packages to index, by name; every
 *   installed FHIR package when omitted, `[]` for none.
 * @property {string[]} [exclude] - Installed packages to leave out.
 * @property {string[]} [fetchPackages] - Packages to fetch from the registry at build time, as `name@version`.
 * @property {string} [registry] - Registry base URL; `https://packages2.fhir.org/packages` when omitted.
 * @property {string} [cacheDirectory] - Where fetched indexes are kept;
 *   `node_modules/.cache/fdh-fhir-packages` when omitted.
 * @property {typeof fetch} [fetch] - Fetch implementation, for example one that signs in to a private registry.
 * @property {number} [retries] - How often to repeat a failed download. Default 3.
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Kinds to keep; all three when omitted.
 * @property {string} [root] - Project root; Vite's `root` when omitted.
 */

/**
 * Create the Vite plugin. The default export of `virtual:fdh-fhir-packages`
 * is an array of references for `createFhirCatalog({ indexes })`. Each index
 * is a chunk of its own that the catalog loads when it needs the package, so
 * nothing of it ends up in the main chunk:
 *
 * ```js
 * // vite.config.js
 * import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
 * export default {
 *   plugins: [fhirMappingVitePlugin({ fetchPackages: ['hl7.fhir.r4.core@4.0.1'] })]
 * };
 *
 * // application code
 * import indexes from 'virtual:fdh-fhir-packages';
 * const catalog = createFhirCatalog({ indexes });
 * ```
 *
 * Packages installed in `node_modules` are found without being named. A
 * package that cannot be fetched fails the build with a message that says why.
 *
 * TypeScript: declare the virtual module once with
 * `/// <reference types="@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite/client" />`.
 *
 * The function is the default export of the entry point as well.
 *
 * @param {FhirMappingVitePluginOptions} [options] - Plugin options.
 * @returns {object} A Vite plugin.
 * @category Vite plugin
 */
export function fhirMappingVitePlugin(options = {}) {
  let root = options.root;
  /** @type {Promise<import('../fhir/package.js').FhirPackageIndex[]> | undefined} */
  let indexes;

  // One scan serves the list and all index modules of a build. A failed one is
  // not kept, so that reloading the page of a dev server tries again.
  const getIndexes = () => (indexes ||= loadFhirPackageIndexes({ ...options, root }).catch(error => {
    indexes = undefined;
    throw error;
  }));
  const specifierOf = index => `${INDEX_PREFIX}${index.name}@${index.version}.js`;

  return {
    name: 'fdh-fhir-packages',

    configResolved(config) {
      root ||= config.root;
    },

    buildStart() {
      indexes = undefined; // a rebuild in watch mode scans again
    },

    resolveId(id) {
      return id === VIRTUAL_MODULE_ID || id.startsWith(INDEX_PREFIX) ? `\0${id}` : undefined;
    },

    async load(id) {
      if (id === `\0${VIRTUAL_MODULE_ID}`) {
        const found = await getIndexes();
        if (!found.length) {
          const message = `No FHIR package is installed for ${root || process.cwd()} and none is fetched; ${VIRTUAL_MODULE_ID} is empty.`;
          if (typeof this?.warn === 'function') this.warn(message);
          else console.warn(message);
        }
        return toReferenceModule(found, specifierOf);
      }
      if (id.startsWith(`\0${INDEX_PREFIX}`)) {
        const index = (await getIndexes()).find(candidate => `\0${specifierOf(candidate)}` === id);
        return index && toIndexModule(index);
      }
      return undefined;
    }
  };
}

export default fhirMappingVitePlugin;
