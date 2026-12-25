/**
 * Options of the diagram module: what it shows when a diagram is opened.
 *
 * @module diagram/config
 */

/**
 * Options of {@link createFhirMappingDiagramModule}.
 *
 * @typedef {object} FhirMappingDiagramOptions - What the diagram shows at first.
 * @property {boolean} [showBadges=true] - Draw `FM` badges initially.
 * @property {boolean} [showComments=false] - Generate BPMN comments after import when the diagram has none.
 */

const DEFAULTS = Object.freeze({ showBadges: true, showComments: false });

/**
 * Check the options of the diagram module.
 *
 * @param {FhirMappingDiagramOptions} [options] - What the host gave.
 * @returns {FhirMappingDiagramOptions} The options that were given; those left out are not filled in.
 * @throws {TypeError} When a value is no boolean or a key is unknown.
 * @internal
 */
export function checkDiagramOptions(options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('The options of the FHIR mapping diagram module must be an object.');
  }
  const given = Object.entries(options).filter(([ , value ]) => value !== undefined);
  const unknown = Object.keys(options).filter(key => !Object.hasOwn(DEFAULTS, key));
  if (unknown.length) {
    throw new TypeError(`Unknown option(s) of the FHIR mapping diagram module: ${unknown.join(', ')}.`);
  }
  for (const [ key, value ] of given) {
    if (typeof value !== 'boolean') throw new TypeError(`${key} must be a boolean.`);
  }
  return Object.fromEntries(given);
}

/**
 * Read an option in a modeler: from `fhirMappingDiagramConfig`, the options of
 * the diagram module, or else from `fhirMappingPropertiesConfig`, those of the
 * properties panel. The diagram module had no options of its own before; the
 * second name stays for one minor release.
 *
 * @param {{ get: (name: string, strict?: boolean) => any } | undefined} injector - The injector.
 * @param {'showBadges' | 'showComments'} key - Name of the option.
 * @returns {boolean} Its value.
 * @internal
 */
export function readDiagramOption(injector, key) {
  return Boolean(injector?.get('fhirMappingDiagramConfig', false)?.[key]
    ?? injector?.get('fhirMappingPropertiesConfig', false)?.[key]
    ?? DEFAULTS[key]);
}
