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
  const indexes: import('../fhir/index.js').FhirPackageIndex[];
  export default indexes;
}
