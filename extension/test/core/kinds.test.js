import { describe, expect, it } from 'vitest';
import { parseArguments } from '../../src/cli/generate-fhir-index.js';
import { createMappingConfig } from '../../src/config/mapping-config.js';
import { CATALOG_KINDS, isKindSelection } from '../../src/core/kinds.js';
import * as catalogSearch from '../../src/fhir/catalog-search.js';
import { createCatalogStore } from '../../src/fhir/catalog-store.js';
import { createFhirPackageIndex } from '../../src/fhir/package.js';

const MANIFEST = { name: 'example.synthetic.ig', version: '1.2.3', fhirVersions: [ '4.0.1' ] };

/** Every place that takes a list of kinds from outside; each returns the kinds it accepted. */
const CONSUMERS = [
  [ 'the configuration', kinds => createMappingConfig({ kinds }).kinds ],
  [ 'the package scanner', kinds => createFhirPackageIndex(MANIFEST, [], { kinds }).kinds ],
  [ 'the command line', kinds => /** @type {any} */ (parseArguments([ '--out', 'x.json', '--kinds', kinds.join(',') ])).kinds ]
];

describe('kinds of catalog entries', () => {
  it('has one list, which the catalog search exports as well', () => {
    expect(CATALOG_KINDS).toEqual([ 'resource', 'profile', 'extension' ]);
    expect(catalogSearch.CATALOG_KINDS).toBe(CATALOG_KINDS);
  });

  it('accepts a non-empty list of known kinds only', () => {
    expect(isKindSelection([ 'extension', 'resource' ])).toBe(true);
    expect(isKindSelection([ 'profile', 'profile' ])).toBe(true);
    for (const value of [ [], [ 'resource', 'datatype' ], 'resource', undefined, null ]) {
      expect(isKindSelection(value), String(value)).toBe(false);
    }
  });

  it.each(CONSUMERS)('%s takes every kind and rejects an unknown one', (_, accept) => {
    expect(accept([ ...CATALOG_KINDS ])).toEqual(CATALOG_KINDS);
    for (const kind of CATALOG_KINDS) expect(accept([ kind ])).toEqual([ kind ]);
    expect(() => accept([ 'resource', 'datatype' ])).toThrow(/kinds .*resource, profile, extension/);
  });

  it('the package store rejects an unknown kind, too', () => {
    const store = createCatalogStore({ fhirVersion: '4.0.1', kinds: CATALOG_KINDS });
    expect(() => store.add(createFhirPackageIndex(MANIFEST, []), { kinds: /** @type {any} */ ([ 'datatype' ]) }))
      .toThrow(/kinds .*resource, profile, extension/);
  });
});
