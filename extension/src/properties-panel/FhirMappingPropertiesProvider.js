import { DEFAULT_MAPPING_CONFIG, isMappingTarget } from '../config/mapping-config.js';
import { hasMappings } from '../services/MappingHelper.js';
import { assertCatalog } from '../services/catalog-state.js';
import { resolveFhirMappingPropertiesConfig } from './config.js';
import {
  FHIR_MAPPING_ENTRY_ID,
  FHIR_MAPPING_GROUP_ID,
  FHIR_MAPPING_PACKAGES_ENTRY_ID,
  SHOW_AS_COMMENT_ENTRY_ID,
  SHOW_BADGES_ENTRY_ID
} from './error-contract.js';
import { MappingListEntry } from './entries/MappingListEntry.js';
import { PackagesEntry } from './entries/PackagesEntry.js';
import { ShowAsCommentEntry } from './entries/ShowAsCommentEntry.js';
import { ShowBadgesEntry } from './entries/ShowBadgesEntry.js';

const LOW_PRIORITY = 500;

/**
 * Properties-panel provider that contributes the "FHIR mapping" group: the
 * switches for `FM` badges and generated comments for every element, and the
 * package list and the mapping list for elements that can be annotated under
 * the mapping configuration.
 *
 * The provider registers itself only when the host has a properties panel, so
 * the module is safe in a modeler without one.
 *
 * @param {object} injector - The injector; `propertiesPanel`, `fhirMappingServices`
 *   and `fhirMappingPropertiesConfig` are optional.
 * @param {Function} translate - The `translate` service.
 * @throws {TypeError} When the catalog of the services does not follow the `FhirCatalog` contract.
 */
export default function FhirMappingPropertiesProvider(injector, translate) {
  this._translate = translate;
  this._services = injector.get('fhirMappingServices', false);
  // An application may provide the services itself; then this is where it hands its catalog over.
  assertCatalog(this._services?.catalog);
  this._config = resolveFhirMappingPropertiesConfig(
    injector.get('fhirMappingPropertiesConfig', false) || {}
  );

  injector.get('propertiesPanel', false)?.registerProvider(LOW_PRIORITY, this);
}

FhirMappingPropertiesProvider.$inject = [ 'injector', 'translate' ];

FhirMappingPropertiesProvider.prototype.getGroups = function(element) {
  const translate = this._translate;
  const config = this._config;
  const mappingConfig = this._services?.config || DEFAULT_MAPPING_CONFIG;

  return function(groups) {
    const entries = [
      { id: SHOW_BADGES_ENTRY_ID, component: ShowBadgesEntry },
      { id: SHOW_AS_COMMENT_ENTRY_ID, component: ShowAsCommentEntry }
    ];

    if (isMappingTarget(element, mappingConfig)) {
      if (config.showPackages) {
        entries.push({ id: FHIR_MAPPING_PACKAGES_ENTRY_ID, component: PackagesEntry });
      }
      if (config.showMappings) {
        entries.push({
          id: FHIR_MAPPING_ENTRY_ID,
          component: MappingListEntry,
          displayConfig: config,
          isEdited: () => hasMappings(element)
        });
      }
    }

    groups.push({
      id: FHIR_MAPPING_GROUP_ID,
      label: translate('FHIR mapping'),
      entries
    });

    return groups;
  };
};
