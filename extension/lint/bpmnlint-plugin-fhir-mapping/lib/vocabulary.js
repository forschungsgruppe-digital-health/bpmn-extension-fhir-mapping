/**
 * The names of the storage format (ADR-0009) and the rule for a mapping id. The
 * same as in `extension/src/concept-map/vocabulary.js`,
 * `extension/src/core/roles.js` and `extension/src/services/MappingHelper.js`,
 * which a CommonJS module cannot load in every supported environment; a test
 * compares them.
 */

const FHIR_NAMESPACE = 'http://hl7.org/fhir';

/** Source of a group that holds mappings. A ConceptMap without such a group is foreign data. */
const BPMN_ELEMENT_TYPE_SYSTEM =
  'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/CodeSystem/bpmn-element-types';

/** Extension that states a property of a target, for example its role. */
const TARGET_PROPERTY_URL =
  'http://hl7.org/fhir/5.0/StructureDefinition/extension-ConceptMap.group.element.target.property';

/** Extension on a value that says where it comes from: `#` and the id of a terminology annotation. */
const ELEMENT_SOURCE_URL = 'http://hl7.org/fhir/StructureDefinition/elementSource';

const ROLE_SYSTEM = 'http://hl7.org/fhir/operation-parameter-use';
/** Role codes and what they are called in the properties panel. */
const ROLES = { in: 'input', out: 'output' };

/** What a mapping id consists of. Surrounding whitespace is not part of an id, so it is not accepted. */
const MAPPING_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Code system of the FHIR types: another one since FHIR R5.
 *
 * @param {string} version - `targetVersion` of a group; empty when it states none.
 * @returns {string} URI of the code system.
 */
function getTargetSystem(version) {
  const major = Number.parseInt(version.replace(/^R/i, ''), 10);
  return major >= 5 ? 'http://hl7.org/fhir/fhir-types' : 'http://hl7.org/fhir/resource-types';
}

/**
 * Whether a text can be the value of a FHIR `uri`: a URI reference by RFC 3986,
 * as far as the XML Schema of FHIR checks it. A colon ends the scheme, or comes
 * after the first "/", "?" or "#".
 *
 * @param {string} value - Text without surrounding spaces.
 * @returns {boolean} `true` for a valid URI reference.
 */
function isUriReference(value) {
  return !/[\s[\]]|%(?![0-9a-f]{2})|#.*#/i.test(value) && /^(?:[a-z][a-z0-9+.-]*:|[^:/?#]*(?:[/?#]|$))/i.test(value);
}

/** What a row about the profile of a target, and about an extension it uses, has after the type. */
const PROFILE_PATH = '.meta.profile';
const EXTENSION_PATH = '.extension.url';

/** The properties of a target that this extension writes once at most. */
const SINGLE_PROPERTIES = ['role', 'label', 'package'];

const ROW = {
  elements: ['extension', 'modifierExtension', 'property', 'system', 'value', 'display'],
  repeatable: ['extension', 'modifierExtension'],
  required: ['property', 'value']
};

/**
 * The ConceptMap of FHIR R4: the elements of every level that leads to a
 * mapping, in their order. `group.unmapped` is not one of these levels.
 */
const CONCEPT_MAP = {
  ConceptMap: {
    elements: [
      'id', 'meta', 'implicitRules', 'language', 'text', 'contained', 'extension', 'modifierExtension',
      'url', 'identifier', 'version', 'name', 'title', 'status', 'experimental', 'date', 'publisher', 'contact',
      'description', 'useContext', 'jurisdiction', 'purpose', 'copyright',
      'sourceUri', 'sourceCanonical', 'targetUri', 'targetCanonical', 'group'
    ],
    repeatable: ['contained', 'extension', 'modifierExtension', 'contact', 'useContext', 'jurisdiction', 'group'],
    required: ['status']
  },
  group: {
    elements: [
      'extension', 'modifierExtension', 'source', 'sourceVersion', 'target', 'targetVersion', 'element', 'unmapped'
    ],
    repeatable: ['extension', 'modifierExtension', 'element'],
    required: ['element']
  },
  element: {
    elements: ['extension', 'modifierExtension', 'code', 'display', 'target'],
    repeatable: ['extension', 'modifierExtension', 'target'],
    required: []
  },
  target: {
    elements: [
      'extension', 'modifierExtension', 'code', 'display', 'equivalence', 'comment', 'dependsOn', 'product'
    ],
    repeatable: ['extension', 'modifierExtension', 'dependsOn', 'product'],
    required: ['equivalence']
  },
  dependsOn: ROW,
  product: ROW
};

module.exports = {
  FHIR_NAMESPACE,
  BPMN_ELEMENT_TYPE_SYSTEM,
  TARGET_PROPERTY_URL,
  ELEMENT_SOURCE_URL,
  ROLE_SYSTEM,
  ROLES,
  MAPPING_ID_PATTERN,
  PROFILE_PATH,
  EXTENSION_PATH,
  SINGLE_PROPERTIES,
  CONCEPT_MAP,
  getTargetSystem,
  isUriReference
};
