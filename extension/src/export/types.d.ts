/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export`.
 */
export type {
  BpmnXmlReader,
  ExportWarning,
  ExportWarningCode,
  FhirExportOptions,
  FhirExportResult,
  FhirResource,
  FhirXmlExportResult,
  WorkflowPattern
} from '../types.d.ts';

// Values, not types: TypeScript finds `types.d.ts` under this name and rejects the `.d.ts` name here.
export {
  exportConceptMap,
  exportFhir,
  exportFhirXml,
  exportFhirXmlFromBpmnXml,
  toFhirXml
} from '../types.js';

/** Canonical URLs of the extensions the export writes; each resolves to its StructureDefinition. */
export declare const EXPORT_EXTENSION_URLS: Readonly<{
  elementId: string;
  elementType: string;
  targetExtension: string;
  expressionLanguage: string;
}>;

/** Code system of the BPMN element types: the source of every ConceptMap, in the BPMN file and exported. */
export declare const BPMN_ELEMENT_TYPE_SYSTEM: string;

/** Rewrite a string into a valid FHIR id. */
export declare function toFhirId(value: string): string;
