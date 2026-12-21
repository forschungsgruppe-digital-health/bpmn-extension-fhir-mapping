/**
 * TypeScript declarations for
 * `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`.
 *
 * The package is authored in JavaScript with JSDoc; this file mirrors the
 * public surface of `src/index.js` for TypeScript consumers.
 */

/** A bpmn-moddle extension descriptor (package definition). */
export interface ModdleDescriptor {
  name: string;
  uri: string;
  prefix: string;
  version?: string;
  xml?: { tagAlias?: string };
  types: Array<Record<string, unknown>>;
}

/** The `fm:` moddle descriptor. Register as `moddleExtensions: { fm: fhirMappingModdle }`. */
export declare const fhirMappingModdle: ModdleDescriptor;

/** Package version. */
export declare const version: string;
