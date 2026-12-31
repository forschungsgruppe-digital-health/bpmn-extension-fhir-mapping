/**
 * Translation of one mapping into FHIR definition-level content: a
 * `DataRequirement` (input or output of an action) or an `ActivityDefinition`.
 *
 * @module export/mapping-translation
 */

import { clean } from './bpmn-reader.js';
import { WARNING_CODES } from './warning-codes.js';
import { CODING_TYPES, getElementTypes, withoutSlices } from '../fhir/element-types.js';

/** @typedef {import('../core/types.js').FhirMappingData} FhirMappingData */
/** @typedef {import('../core/types.js').FhirTypeFacts} FhirTypeFacts */
/** @typedef {import('./bpmn-reader.js').TerminologyAnnotation} TerminologyAnnotation */
/** @typedef {import('./release-profile.js').ReleaseProfile} ReleaseProfile */
/** @typedef {import('./warning-codes.js').ExportWarningCode} ExportWarningCode */

const EXTENSION_BASE =
  'https://forschungsgruppe-digital-health.github.io/bpmn-extension-fhir-mapping/StructureDefinition/';

/**
 * Canonical URLs of the extensions the export writes to keep BPMN information
 * that FHIR has no element for.
 *
 * - `elementId` (`valueString`): id of the BPMN element a FHIR element was generated from.
 * - `elementType` (`valueCode`): BPMN type of that element, for example `bpmn:UserTask`.
 * - `targetExtension` (`valueCanonical`): canonical URL of a FHIR extension that
 *   applies to the mapping target.
 * - `expressionLanguage` (`valueCode`): media type of a condition expression,
 *   written on `Expression.language` in R4 and R4B when the media type is not
 *   one of the codes these releases list.
 *
 * Each URL resolves to the published StructureDefinition
 * (`docs-site/public/StructureDefinition/`).
 *
 * @type {Readonly<{ elementId: string, elementType: string, targetExtension: string, expressionLanguage: string }>}
 * @category FHIR export
 */
export const EXPORT_EXTENSION_URLS = Object.freeze({
  elementId: `${EXTENSION_BASE}bpmn-element-id`,
  elementType: `${EXTENSION_BASE}bpmn-element-type`,
  targetExtension: `${EXTENSION_BASE}mapping-target-extension`,
  expressionLanguage: `${EXTENSION_BASE}expression-language`
});

const TOKEN_TYPES = new Set(CODING_TYPES);
const CODED_TYPES = new Set(['code', ...TOKEN_TYPES]);
const DATE_TYPES = new Set(['date', 'dateTime', 'instant']);
const INTEGER_TYPES = new Set(['integer', 'integer64', 'positiveInt', 'unsignedInt']);

// FHIR dateTime: year, optionally month, day and time with time zone.
const DATE_TIME = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?(Z|[+-]((0\d|1[0-3]):[0-5]\d|14:00)))?)?)?$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?$/;

/**
 * Test whether a string is a valid FHIR `dateTime`.
 *
 * @param {string} value - Candidate value.
 * @returns {boolean} `true` when the value matches the FHIR dateTime format.
 * @internal
 */
export function isFhirDateTime(value) {
  return typeof value === 'string' && DATE_TIME.test(value);
}

/**
 * Whether a text can be a canonical URL. FHIR allows no white space in one.
 *
 * @param {string} text - Text without surrounding spaces.
 * @returns {boolean} `true` for a text without white space.
 * @internal
 */
export function isCanonical(text) {
  return !/\s/.test(text);
}

/**
 * The canonical URL of a profile or an extension a mapping names. One that is
 * not valid is reported and left out.
 *
 * @param {string | undefined} url - The URL as the mapping has it.
 * @param {string} subject - What it belongs to, for the warning.
 * @param {object} context - Where it belongs.
 * @param {string} context.label - Id of the mapping, for the warning.
 * @param {string} context.elementId - Id of the BPMN element.
 * @param {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} context.warn - Warning sink.
 * @returns {string | undefined} The URL, or `undefined` without a valid one.
 * @internal
 */
export function toCanonical(url, subject, { label, elementId, warn }) {
  const text = clean(url);
  if (!text || isCanonical(text)) return text;
  warn({
    code: WARNING_CODES.INVALID_CANONICAL,
    elementId,
    message: `Mapping ${label}: the ${subject} "${text}" contains white space, which FHIR does not allow in a canonical URL; it is not exported.`
  });
  return undefined;
}

/**
 * Write the FHIR extensions a mapping names as FHIR extensions.
 *
 * The mapping names an extension definition that applies to the mapping
 * target; it has no value for it. A FHIR `Extension` without a value is
 * invalid (invariant `ext-1`), so each entry becomes an extension with the
 * fixed URL {@link EXPORT_EXTENSION_URLS}`.targetExtension` and the named
 * extension's canonical URL as `valueCanonical`.
 *
 * @param {FhirMappingData} mapping - Mapping data.
 * @param {Parameters<typeof toCanonical>[2]} context - Where it belongs, for the warnings.
 * @returns {object[]} FHIR `Extension` elements.
 * @internal
 */
export function targetExtensions(mapping, context) {
  return (mapping.extensions || [])
    .map(extension => toCanonical(extension.url, 'FHIR extension', context))
    .filter(Boolean)
    .map(url => ({ url: EXPORT_EXTENSION_URLS.targetExtension, valueCanonical: url }));
}

/** What a statement says about its element, for a warning: ` (value "…")`, or nothing. */
function describeContent({ value, valueType, system, annotationRef }) {
  const content = [
    clean(valueType) && `type ${clean(valueType)}`,
    clean(annotationRef) && `annotation "${clean(annotationRef)}"`,
    clean(value) && `value "${clean(value)}"`,
    clean(system) && `code system ${clean(system)}`
  ].filter(Boolean);
  return content.length ? ` (${content.join(', ')})` : '';
}

/**
 * Report, in one warning, the parts of a mapping that have no place in what it
 * is exported as. Nothing is reported when everything is written.
 *
 * @param {FhirMappingData} rest - The mapping without the parts that are written.
 * @param {object} context - Where it belongs.
 * @param {string} context.subject - The mapping, for the message.
 * @param {string} context.written - What is written, for the message.
 * @param {string} context.elementId - Id of the BPMN element.
 * @param {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} context.warn - Warning sink.
 * @returns {void}
 * @internal
 */
export function reportRest({ resourceType, label, profile, extensions = [], elements = [] }, { subject, written, elementId, warn }) {
  const parts = [
    // A label that repeats the type, as the panel hides it as well, says nothing more.
    clean(label) && clean(label) !== resourceType && `label "${clean(label)}"`,
    clean(profile) && `profile ${clean(profile)}`,
    ...extensions.map(({ url }) => clean(url) && `FHIR extension ${clean(url)}`),
    ...elements.map(statement => `${clean(statement.path) || 'a statement without path'}${describeContent(statement)}`)
  ].filter(Boolean);
  if (!parts.length) return;
  warn({
    code: WARNING_CODES.MAPPING_PARTLY_EXPORTED,
    elementId,
    message: `${subject}: only ${written}. Not exported: ${parts.join('; ')}.`
  });
}

/**
 * The coding a statement names. Its code system can carry a version
 * (`system|version`). Without a code system, the value of a type that holds a
 * coding can be a FHIR token, `system|code`.
 */
function toCoding({ system, value, valueType }) {
  const separator = !system && TOKEN_TYPES.has(valueType) ? value.lastIndexOf('|') : -1;
  const code = clean(value.slice(separator + 1));
  if (!code) return { code: value };
  const [url, version] = (system || value.slice(0, Math.max(separator, 0))).split('|').map(clean);
  return { system: url, version, code };
}

/**
 * Prepare an element statement for the export.
 *
 * The path becomes what `DataRequirement` and `ActivityDefinition` take: it is
 * relative to the type and consists of element names. FHIR names a choice of
 * types without `[x]` and has no place for `ofType()` or for the name of a
 * slice in these paths. A slice that is left out is reported.
 *
 * The mapping states the data type of a value only where the element has a
 * choice; otherwise it comes from the packages of the FHIR release written.
 *
 * A path without a name after the dot of the type is reported and comes back empty.
 *
 * @param {import('../core/types.js').ElementMappingData} element - Statement of a mapping.
 * @param {object} context - Where it belongs.
 * @param {string} context.type - Resolved FHIR resource type.
 * @param {FhirTypeFacts} [context.typeFacts] - What the package that defines the type says about it.
 * @param {ReleaseProfile} context.release - Release profile.
 * @param {string} context.label - Id of the mapping, for the warning.
 * @param {string} context.elementId - Id of the BPMN element.
 * @param {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} context.warn - Warning sink.
 * @returns {{ path: string, value?: string, system?: string, valueType?: string }} The prepared
 *   statement; without `valueType` when the type is not known.
 */
function prepareStatement(element, { type, typeFacts, release, label, elementId, warn }) {
  // The release knows the types of the core package, the facts are those of any package.
  const getType = name => (name === type && typeFacts) || release.getType(name);
  const stated = clean(element.path) || '';
  const typedPath = stated.startsWith(`${type}.`) ? stated.slice(type.length + 1) : stated;
  const path = withoutSlices(typedPath).replace(/\[x\]|\.ofType\([\w.]+\)/g, '');
  if (!path) {
    warn({
      code: WARNING_CODES.ELEMENT_MAPPING_NOT_EXPORTED,
      elementId,
      message: `Mapping ${label}: the path "${stated}" names no element of ${type}; the statement${describeContent(element)} is not exported.`
    });
    return { path };
  }
  const slices = [...typedPath.matchAll(/:([^.]*)/g)].map(([, name]) => `"${name}"`);
  if (slices.length) {
    warn({
      code: WARNING_CODES.SLICE_NOT_EXPORTED,
      elementId,
      message: `Mapping ${label}: the path ${stated} names the slice${slices.length > 1 ? 's' : ''} ${slices.join(', ')}, which the exported path has no place for; the export uses the path "${path}".`
    });
  }
  const value = clean(element.value);
  const system = clean(element.system);
  const types = element.valueType ? [element.valueType] : getElementTypes(getType, `${type}.${typedPath}`);
  if (types.length > 1 && value && !system && !element.annotationRef) {
    warn({
      code: WARNING_CODES.VALUE_TYPE_AMBIGUOUS,
      elementId,
      message: `Mapping ${label}: ${element.path} can be ${types.join(', ')}. The mapping does not state the type of the value "${value}"; it is exported as a plain code or text.`
    });
  }
  return { path, value, system, valueType: types.length === 1 ? types[0] : undefined };
}

function annotationCodings(annotation) {
  return annotation.codings.map(coding => ({ ...coding }));
}

/**
 * Find the terminology annotation an element statement refers to. The
 * annotation says what the value is, so a value next to the reference is
 * reported. Returns `undefined`, with a warning, when there is no such
 * annotation or it has no coding.
 */
function resolveAnnotation({ annotationRef, path }, { value, system }, { annotations, label, elementId, warn }) {
  const annotation = annotations.find(candidate => candidate.id === annotationRef);
  const isCoded = Boolean(annotation?.codings.length);
  if (!annotation) {
    warn({
      code: WARNING_CODES.ANNOTATION_NOT_FOUND,
      elementId,
      message: `Mapping ${label}: no mt:Annotation with id "${annotationRef}" on the same BPMN element (path ${path}).`
    });
  } else if (!isCoded) {
    warn({
      code: WARNING_CODES.ANNOTATION_WITHOUT_CODING,
      elementId,
      message: `Mapping ${label}: mt:Annotation "${annotationRef}" has no coding with a code (path ${path}).`
    });
  }
  if (value) {
    warn({
      code: WARNING_CODES.ELEMENT_VALUE_NOT_EXPORTED,
      elementId,
      message: `Mapping ${label}: ${path} has both annotationRef and value; the value "${value}"${system ? ` (code system ${system})` : ''} is not exported.`
    });
  }
  return isCoded ? annotation : undefined;
}

/**
 * Build a `DataRequirement` from a mapping.
 *
 * Element mappings are translated as follows:
 *
 * | Element mapping | DataRequirement |
 * |---|---|
 * | `annotationRef` | `codeFilter` with the codings of the `mt:Annotation` |
 * | `value` of a type that holds a code, or of an unknown type | `codeFilter` with one code, and its `system` |
 * | `value`, type `date`, `dateTime`, `instant` | `dateFilter.valueDateTime` |
 * | `value` of another type | `mustSupport` and a warning: the value has no slot |
 * | path only | `mustSupport` |
 *
 * @param {object} input - Input.
 * @param {FhirMappingData} input.mapping - Mapping data.
 * @param {string} input.type - Resolved FHIR resource type.
 * @param {FhirTypeFacts} [input.typeFacts] - What the package that defines the type says about it.
 * @param {TerminologyAnnotation[]} input.annotations - `mt:` annotations of the same BPMN element.
 * @param {string} input.elementId - Id of the BPMN element that carries the mapping.
 * @param {string} [input.sourceElementId] - Id to record in the `bpmn-element-id`
 *   extension (set for data objects and data stores).
 * @param {ReleaseProfile} input.release - Release profile.
 * @param {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} input.warn - Warning sink.
 * @returns {object} FHIR `DataRequirement`.
 * @internal
 */
export function buildDataRequirement({ mapping, type, typeFacts, annotations, elementId, sourceElementId, release, warn }) {
  const label = mapping.id || '(no id)';
  const mustSupport = [];
  const codeFilter = [];
  const dateFilter = [];

  for (const element of mapping.elements || []) {
    const { path, value, system, valueType } = prepareStatement(element, { type, typeFacts, release, label, elementId, warn });
    if (!path) continue;
    // FHIR filters by a code, Coding or CodeableConcept; a CodeableReference (since R4B) has it in `concept`.
    const codePath = valueType === 'CodeableReference' ? `${path}.concept` : path;

    if (element.annotationRef) {
      const annotation = resolveAnnotation(element, { value, system }, { annotations, label, elementId, warn });
      if (annotation) {
        codeFilter.push({ path: codePath, code: annotationCodings(annotation) });
      } else {
        mustSupport.push(path);
      }
    } else if (!value) {
      mustSupport.push(path);
    } else if (!valueType || CODED_TYPES.has(valueType)) {
      codeFilter.push({ path: codePath, code: [toCoding({ system, value, valueType })] });
    } else if (DATE_TYPES.has(valueType) && isFhirDateTime(value)) {
      dateFilter.push({ path, valueDateTime: value });
      if (system) {
        warn({
          code: WARNING_CODES.ELEMENT_VALUE_NOT_EXPORTED,
          elementId,
          message: `Mapping ${label}: ${element.path} is of type ${valueType}; its code system ${system} has no place in a dateFilter and is not exported.`
        });
      }
    } else {
      warn({
        code: WARNING_CODES.ELEMENT_VALUE_NOT_EXPORTED,
        elementId,
        message: `Mapping ${label}: the value "${value}" of ${element.path} (type ${valueType}${system ? `, code system ${system}` : ''}) has no place in a DataRequirement; only the path is exported (mustSupport).`
      });
      mustSupport.push(path);
    }
  }

  const extension = targetExtensions(mapping, { label, elementId, warn });
  if (sourceElementId) {
    extension.unshift({ url: EXPORT_EXTENSION_URLS.elementId, valueString: sourceElementId });
  }

  const profile = toCanonical(mapping.profile, 'profile', { label, elementId, warn });
  return {
    extension,
    type,
    profile: profile ? [profile] : [],
    mustSupport: [...new Set(mustSupport)],
    codeFilter,
    dateFilter
  };
}

/** Write a fixed value as a FHIRPath literal. Returns `undefined` when the type has no literal form. */
function fhirPathLiteral(value, valueType) {
  if (valueType === 'boolean') return /^(true|false)$/.test(value) ? value : undefined;
  if (INTEGER_TYPES.has(valueType)) return /^[+-]?\d+$/.test(value) ? value : undefined;
  if (valueType === 'decimal') return /^[+-]?\d+(\.\d+)?$/.test(value) ? value : undefined;
  if (valueType === 'date' || valueType === 'dateTime' || valueType === 'instant') {
    return isFhirDateTime(value) ? `@${value}` : undefined;
  }
  if (valueType === 'time') return TIME.test(value) ? `@T${value}` : undefined;
  if (valueType && /^[A-Z]/.test(valueType)) return undefined;
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `'${escaped}'`;
}

/**
 * Build an `ActivityDefinition` for a Request-pattern mapping.
 *
 * `kind` is set only when the release's value set contains the resource type.
 * Element mappings with a fixed primitive value become `dynamicValue` entries
 * with a constant FHIRPath expression. A coding bound to `<Type>.code`
 * (by `annotationRef` or as a value with its code system) becomes
 * `ActivityDefinition.code`. Everything else is reported as a warning.
 *
 * @param {object} input - Input.
 * @param {FhirMappingData} input.mapping - Mapping data.
 * @param {string} input.type - Resolved FHIR resource type.
 * @param {FhirTypeFacts} [input.typeFacts] - What the package that defines the type says about it.
 * @param {TerminologyAnnotation[]} input.annotations - `mt:` annotations of the same BPMN element.
 * @param {string} input.elementId - Id of the BPMN element that carries the mapping.
 * @param {string} input.id - FHIR id of the new resource.
 * @param {string} input.url - Canonical URL of the new resource.
 * @param {object} input.identifier - `Identifier` that records the BPMN origin.
 * @param {string} [input.title] - Title.
 * @param {string} input.status - Publication status.
 * @param {string} [input.date] - Value for `date`.
 * @param {ReleaseProfile} input.release - Release profile.
 * @param {(warning: { code: ExportWarningCode, elementId?: string, message: string }) => void} input.warn - Warning sink.
 * @returns {object} FHIR `ActivityDefinition`.
 * @internal
 */
export function buildActivityDefinition({
  mapping, type, typeFacts, annotations, elementId, id, url, identifier, title, status, date, release, warn
}) {
  const label = mapping.id || '(no id)';
  const dynamicValue = [];
  let code;

  function setCode(concept, element) {
    if (code) {
      warn({
        code: WARNING_CODES.ELEMENT_MAPPING_NOT_EXPORTED,
        elementId,
        message: `Mapping ${label}: ActivityDefinition.code is already set; ${element.path}${describeContent(element)} is not exported.`
      });
    } else {
      code = concept;
    }
  }

  for (const element of mapping.elements || []) {
    const { path, value, system, valueType } = prepareStatement(element, { type, typeFacts, release, label, elementId, warn });
    if (!path) continue;

    if (element.annotationRef) {
      const annotation = resolveAnnotation(element, { value, system }, { annotations, label, elementId, warn });
      if (annotation && path === 'code') {
        setCode({ coding: annotationCodings(annotation), text: annotation.text }, element);
      } else if (annotation) {
        warn({
          code: WARNING_CODES.ELEMENT_MAPPING_NOT_EXPORTED,
          elementId,
          message: `Mapping ${label}: the terminology binding of ${element.path} has no place in an ActivityDefinition (only <Type>.code is supported).`
        });
      }
      continue;
    }

    if (!value) {
      warn({
        code: WARNING_CODES.ELEMENT_MAPPING_NOT_EXPORTED,
        elementId,
        message: `Mapping ${label}: ${element.path} has no value; an ActivityDefinition cannot record a path alone.`
      });
      continue;
    }

    if (path === 'code' && (system || TOKEN_TYPES.has(valueType))) {
      setCode({ coding: [toCoding({ system, value, valueType })] }, element);
      continue;
    }

    // A literal has no code system; that of a `code` follows from the element.
    const literal = system && valueType !== 'code' ? undefined : fhirPathLiteral(value, valueType);
    if (literal === undefined) {
      warn({
        code: WARNING_CODES.ELEMENT_VALUE_NOT_EXPORTED,
        elementId,
        message: `Mapping ${label}: the value "${value}" of ${element.path} (${[valueType && `type ${valueType}`, system && `code system ${system}`].filter(Boolean).join(', ')}) cannot be written as a FHIRPath literal and is not exported.`
      });
      continue;
    }
    dynamicValue.push({ path, expression: { language: 'text/fhirpath', expression: literal } });
  }

  let kind;
  if (release.activityKinds.includes(type)) {
    kind = type;
  } else {
    warn({
      code: WARNING_CODES.ACTIVITY_KIND_NOT_ALLOWED,
      elementId,
      message: `Mapping ${label}: ${type} is not in the ActivityDefinition.kind value set of FHIR ${release.release}; kind is omitted.`
    });
  }

  return {
    resourceType: 'ActivityDefinition',
    id,
    extension: targetExtensions(mapping, { label, elementId, warn }),
    url,
    identifier: [identifier],
    title,
    status,
    date,
    kind,
    profile: toCanonical(mapping.profile, 'profile', { label, elementId, warn }),
    code,
    dynamicValue
  };
}
