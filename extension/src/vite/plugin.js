/**
 * Vite plugin (`…/vite`): indexes the FHIR packages installed in the project
 * at build time and exposes them as the virtual module
 * `virtual:fdh-fhir-packages`.
 *
 * @module vite
 */

import { buildFhirPackageIndexes } from '../fhir/node.js';

const VIRTUAL_MODULE_ID = 'virtual:fdh-fhir-packages';
const RESOLVED_VIRTUAL_MODULE_ID = `\0${VIRTUAL_MODULE_ID}`;

/**
 * @typedef {object} FhirMappingVitePluginOptions
 * @property {string[]} [packages] - Package names to index; every installed FHIR package when omitted.
 * @property {string[]} [exclude] - Package names to leave out.
 * @property {Array<'resource'|'profile'|'extension'>} [kinds] - Kinds to keep; all three when omitted.
 * @property {string} [root] - Project root; Vite's `root` when omitted.
 */

/**
 * Create the Vite plugin. The default export of `virtual:fdh-fhir-packages`
 * is an array of package indexes:
 *
 * ```js
 * // vite.config.js
 * import { fhirMappingVitePlugin } from '@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite';
 * export default { plugins: [fhirMappingVitePlugin({ packages: ['de.basisprofil.r4'] })] };
 *
 * // application code
 * import indexes from 'virtual:fdh-fhir-packages';
 * const catalog = createFhirCatalog({ config: { kinds: ['resource', 'profile'] }, indexes });
 * ```
 *
 * TypeScript: declare the virtual module once with
 * `/// <reference types="@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite/client" />`.
 *
 * @param {FhirMappingVitePluginOptions} [options] - Plugin options.
 * @returns {object} A Vite plugin.
 */
export function fhirMappingVitePlugin(options = {}) {
  let root = options.root;

  return {
    name: 'fdh-fhir-packages',

    configResolved(config) {
      root ||= config.root;
    },

    resolveId(id) {
      return id === VIRTUAL_MODULE_ID ? RESOLVED_VIRTUAL_MODULE_ID : undefined;
    },

    load(id) {
      if (id !== RESOLVED_VIRTUAL_MODULE_ID) return undefined;
      const indexes = buildFhirPackageIndexes({
        root,
        packages: options.packages,
        exclude: options.exclude,
        kinds: options.kinds
      });
      if (!indexes.length) {
        const message = `No FHIR package is installed for ${root || process.cwd()}; ${VIRTUAL_MODULE_ID} is empty.`;
        if (typeof this?.warn === 'function') this.warn(message);
        else console.warn(message);
      }
      return `export default ${JSON.stringify(indexes)};\n`;
    }
  };
}

export default fhirMappingVitePlugin;
