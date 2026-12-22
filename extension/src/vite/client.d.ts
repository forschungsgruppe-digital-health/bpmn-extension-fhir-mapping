/**
 * Ambient declaration of the virtual module of the Vite plugin. Reference it
 * once in the application, for example in `src/vite-env.d.ts`:
 *
 *   /// <reference types="@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/vite/client" />
 *
 * This file must stay a script (no top-level `import` or `export`): inside a
 * module, `declare module` augments an existing module instead of declaring one.
 */
declare module 'virtual:fdh-fhir-packages' {
  /** Pass them to `createFhirCatalog({ indexes })`; each index is loaded when it is needed. */
  const indexes: import('../fhir/index.js').FhirPackageIndexReference[];
  export default indexes;
}
