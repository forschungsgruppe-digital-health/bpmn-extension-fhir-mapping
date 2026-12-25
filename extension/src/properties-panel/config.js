/**
 * Display options of the FHIR mapping properties-panel group. This is UI
 * configuration; what can be annotated and which FHIR packages are used is part
 * of the mapping configuration (`createMappingConfig()`).
 *
 * @module properties-config
 */

/**
 * @typedef {object} FhirMappingPropertiesConfig - Resolved display options.
 * @property {boolean} showMappings - Show the mapping list of the selected element.
 * @property {boolean} showPackages - Show the FHIR versions and packages of the catalog.
 * @property {boolean} showBadges - Draw `FM` badges initially. An option of the diagram module, which
 *   reads it here for one more minor release when it has none of its own.
 * @property {boolean} showComments - Generate BPMN comments after import when the diagram has none.
 *   An option of the diagram module, like `showBadges`.
 * @property {number} searchDebounceMs - Milliseconds the catalog search waits after the last keystroke.
 * @property {number} searchLimit - Maximum number of search results requested.
 */

/**
 * Default display options.
 *
 * @type {Readonly<FhirMappingPropertiesConfig>}
 * @category Properties panel
 */
export const DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG = Object.freeze({
  showMappings: true,
  showPackages: true,
  showBadges: true,
  showComments: false,
  searchDebounceMs: 200,
  searchLimit: 50
});

const BOOLEAN_KEYS = [ 'showMappings', 'showPackages', 'showBadges', 'showComments' ];
const INTEGER_KEYS = { searchDebounceMs: 0, searchLimit: 1 };

/**
 * Merge display options into the defaults and validate them.
 *
 * @param {Partial<FhirMappingPropertiesConfig>} [config] - Overrides; `undefined` values fall back to the defaults.
 * @returns {FhirMappingPropertiesConfig} The resolved options.
 * @throws {TypeError} When a value has the wrong type or a key is unknown.
 * @category Properties panel
 */
export function resolveFhirMappingPropertiesConfig(config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('The FHIR mapping properties configuration must be an object.');
  }
  const unknown = Object.keys(config)
    .filter(key => !Object.hasOwn(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG, key));
  if (unknown.length) {
    throw new TypeError(`Unknown FHIR mapping properties configuration key(s): ${unknown.join(', ')}.`);
  }

  const resolved = { ...DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG };
  for (const key of BOOLEAN_KEYS) {
    if (config[key] === undefined) continue;
    if (typeof config[key] !== 'boolean') {
      throw new TypeError(`${key} must be a boolean.`);
    }
    resolved[key] = config[key];
  }
  for (const [ key, minimum ] of Object.entries(INTEGER_KEYS)) {
    if (config[key] === undefined) continue;
    if (!Number.isSafeInteger(config[key]) || config[key] < minimum) {
      throw new TypeError(`${key} must be an integer of at least ${minimum}.`);
    }
    resolved[key] = config[key];
  }
  return resolved;
}
