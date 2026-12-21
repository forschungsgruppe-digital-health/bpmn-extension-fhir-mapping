import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const declarations = file => readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8');

describe('…/fhir entry point', () => {
  it('exports exactly the documented public names', async () => {
    const mod = await import('../../src/fhir/index.js');
    expect(Object.keys(mod).sort()).toEqual([
      'DEFAULT_DESCRIPTION_LENGTH',
      'DEFAULT_FHIR_REGISTRY',
      'DEFAULT_PACKAGE_LIMITS',
      'FHIR_EXTENSION_PACKAGES',
      'FHIR_LEVELS',
      'FHIR_REGISTRIES',
      'FHIR_RELEASES',
      'FhirPackageError',
      'SUPPORTED_FHIR_VERSIONS',
      'WORKFLOW_PATTERN_OVERRIDES',
      'buildCrossVersionExtensionUrl',
      'classifyResourceType',
      'clearFhirPackageCache',
      'compareFhirPackageVersions',
      'createFhirCatalog',
      'createFhirPackageIndex',
      'extensionAppliesTo',
      'getFhirExtensionPackages',
      'getFhirPackageUrl',
      'getFhirRelease',
      'getFhirReleaseLabel',
      'getFhirVersionOfCorePackage',
      'getModulesOfResourceType',
      'getPackageFhirVersion',
      'getStructureDefinitionKind',
      'hasBundledFhirIndex',
      'isCrossVersionExtensionUrl',
      'isFhirPackageError',
      'isFhirPackageIndex',
      'isSupportedFhirVersion',
      'listFhirModules',
      'listFhirPackageVersions',
      'loadBundledFhirIndex',
      'loadFhirPackage',
      'normalizeFhirVersion',
      'parseCrossVersionExtensionUrl',
      'readFhirPackageArchive',
      'resolveFhirPackageVersion',
      'resolveWorkflowPatterns',
      'summarizeStructureDefinition',
      'toFhirExtensionData',
      'toFhirMappingData'
    ]);
  });

  it.each([
    ['fhir/index.js', 'fhir/index.d.ts', () => import('../../src/fhir/index.js')],
    ['fhir/node.js', 'fhir/node.d.ts', () => import('../../src/fhir/node.js')],
    ['vite/plugin.js', 'vite/types.d.ts', () => import('../../src/vite/plugin.js')]
  ])('declares every runtime export of %s in %s', async (_source, types, load) => {
    const mod = await load();
    const text = declarations(types);
    for (const name of Object.keys(mod).filter(key => key !== 'default')) {
      expect(text, name).toMatch(new RegExp(`export (?:declare )?(?:const|function|class) ${name}\\b`));
    }
  });

  it('does not pull Node built-ins into the browser entry point', () => {
    for (const file of ['index.js', 'catalog.js', 'registry.js', 'package.js', 'tar.js', 'definitions.js',
      'classification.js', 'bundled-index.js', 'extensions.js', 'versions.js', 'FhirPackageError.js']) {
      expect(declarations(`fhir/${file}`), file).not.toMatch(/from 'node:|require\(/);
    }
  });

  it('re-exports the main names from the package root', async () => {
    const root = await import('../../src/index.js');
    const fhir = await import('../../src/fhir/index.js');
    for (const name of ['SUPPORTED_FHIR_VERSIONS', 'createFhirCatalog', 'isFhirPackageError', 'loadFhirPackage']) {
      expect(root[name], name).toBe(fhir[name]);
    }
  });
});
