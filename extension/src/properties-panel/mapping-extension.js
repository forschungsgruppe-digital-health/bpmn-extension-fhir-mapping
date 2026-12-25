/**
 * Adding a FHIR extension to a mapping: the one rule for the form of the
 * mapping details and for both catalog searches.
 *
 * @module mapping-extension
 */

import { toFhirExtensionData } from '../fhir/extensions.js';
import { getTargetReleases } from './catalog-utils.js';

/** @typedef {import('../core/types.js').FhirCatalogMatch} FhirCatalogMatch */
/** @typedef {import('../core/types.js').FhirExtensionData} FhirExtensionData */
/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('./catalog-utils.js').Translate} Translate */

/**
 * What to change in a mapping, or why it cannot be changed: one of the two.
 *
 * @template Patch
 * @typedef {{ patch: Patch, problem?: undefined } | { patch?: undefined, problem: string }} MappingChange
 */

/**
 * Add an extension to a mapping.
 *
 * @param {FhirMappingData} mapping - The mapping as it is stored now.
 * @param {FhirExtensionData} extension - The extension.
 * @param {Translate} translate - The `translate` service.
 * @returns {MappingChange<{ extensions: FhirExtensionData[] }>} The patch for `updateMapping()`, or the
 *   reason for the user.
 */
export function addExtension(mapping, extension, translate) {
  if (!extension.url) {
    return { problem: translate('Enter the canonical URL of the extension.') };
  }
  if (mapping.extensions.some(existing => existing.url === extension.url)) {
    return { problem: translate('This extension is already part of the mapping.') };
  }
  return { patch: { extensions: [ ...mapping.extensions, extension ] } };
}

/**
 * Add an extension that was found in the catalog to a mapping: the definition
 * written for the FHIR version of the mapping, if there is one.
 *
 * @param {FhirMappingData} mapping - The mapping as it is stored now.
 * @param {FhirCatalogMatch} match - Search result of kind `extension`.
 * @param {Translate} translate - The `translate` service.
 * @returns {MappingChange<{ extensions: FhirExtensionData[] }>} The patch for `updateMapping()`, or the
 *   reason for the user.
 * @throws {TypeError} When the search result is not an extension with a URL.
 */
export function addCatalogExtension(mapping, match, translate) {
  const [ definition ] = getTargetReleases(match, [ mapping.fhirVersion ]);
  return addExtension(mapping, toFhirExtensionData(definition), translate);
}
