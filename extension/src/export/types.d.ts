/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/export`.
 */
export type {
  BpmnXmlReader,
  ExportWarning,
  FhirExportOptions,
  FhirExportResult,
  FhirResource,
  FhirXmlExportResult,
  WorkflowPattern
} from '../types.d.ts';

export {
  exportConceptMap,
  exportFhir,
  exportFhirXml,
  exportFhirXmlFromBpmnXml,
  toFhirXml
} from '../types.d.ts';

/** What the export needs to know about one FHIR release. */
export interface FhirReleaseProfile {
  release: 'R4' | 'R4B' | 'R5';
  /** Version number of the release, for example `4.0.1`. */
  fhirVersion: string;
  /** `true` when export support for the release is experimental. */
  experimental: boolean;
  relatedActionKey: 'actionId' | 'targetId';
  wrapsDataRequirement: boolean;
  hasLinkId: boolean;
  hasActors: boolean;
  actionCodeRepeats: boolean;
  activityKinds: readonly string[];
  /** Resource type → participant type code. */
  participantTypes: Readonly<Record<string, string>>;
  /** Types `action.definitionCanonical` may reference. */
  definitionTargets: readonly string[];
  /** `Expression.language` codes the XML schema accepts; `undefined` for any code. */
  expressionLanguages: readonly string[] | undefined;
  /** Cross-version extension URLs in use. */
  xver: Readonly<Record<string, string>>;
  conceptMap: { shape: 'r4' | 'r5'; resourceTypeSystem: string; relatedTo: string };
}

/** Release profiles by release name. */
export declare const FHIR_RELEASES: Readonly<Record<'R4' | 'R4B' | 'R5', FhirReleaseProfile>>;

/** Map a FHIR version number or release name to a release name; `undefined` when the export does not support it. */
export declare function resolveFhirRelease(version: string | undefined): 'R4' | 'R4B' | 'R5' | undefined;

/** Built-in workflow patterns of FHIR core resource types. */
export declare const DEFAULT_WORKFLOW_PATTERNS: Readonly<Record<string, 'definition' | 'request' | 'event'>>;

/** Canonical URLs of the extensions the export writes. */
export declare const EXPORT_EXTENSION_URLS: Readonly<{
  elementId: string;
  elementType: string;
  targetExtension: string;
  expressionLanguage: string;
}>;

/** Code system URI used for BPMN element types in the experimental ConceptMap. */
export declare const BPMN_ELEMENT_TYPE_SYSTEM: string;

/** Rewrite a string into a valid FHIR id. */
export declare function toFhirId(value: string): string;
