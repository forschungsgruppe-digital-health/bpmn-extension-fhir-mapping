import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG,
  resolveFhirMappingPropertiesConfig
} from '../../src/properties-panel/config.js';
import {
  buildCatalogQuery,
  getResultSummary,
  getTargetReleases,
  getUnresolvedPart,
  groupCatalogEntries,
  keepOfferedValues
} from '../../src/properties-panel/catalog-utils.js';
import { describeElement, splitCodedValue, toStatement } from '../../src/properties-panel/element-statement.js';
import { createFhirCatalog } from '../../src/fhir/catalog.js';
import { toFhirExtensionData } from '../../src/fhir/extensions.js';
import { toFhirMappingData } from '../../src/fhir/mapping-data.js';
import { getTerminologyAnnotations } from '../../src/properties-panel/terminology-annotations.js';
import { readTerminologyAnnotations } from '../../src/export/bpmn-reader.js';
import { createModdle, MT_NS } from '../helpers/moddle.js';
import { STUB_ENTRIES } from '../helpers/stub-catalog.js';

const byName = (name) => STUB_ENTRIES.find(entry => entry.name === name);

describe('FHIR mapping properties configuration', () => {
  it('has the documented defaults', () => {
    expect(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG).toEqual({
      showMappings: true,
      showPackages: true,
      showBadges: true,
      showComments: false,
      searchDebounceMs: 200,
      searchLimit: 50
    });
    expect(Object.isFrozen(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG)).toBe(true);
    expect(resolveFhirMappingPropertiesConfig()).toEqual(DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG);
  });

  it('applies overrides and ignores undefined values', () => {
    expect(resolveFhirMappingPropertiesConfig({
      showBadges: false, showComments: true, searchDebounceMs: 0, searchLimit: 5, showMappings: undefined
    })).toEqual({
      ...DEFAULT_FHIR_MAPPING_PROPERTIES_CONFIG,
      showBadges: false,
      showComments: true,
      searchDebounceMs: 0,
      searchLimit: 5
    });
  });

  it('rejects malformed values and unknown keys', () => {
    expect(() => resolveFhirMappingPropertiesConfig({ showBadges: 'yes' })).toThrow('showBadges must be a boolean');
    expect(() => resolveFhirMappingPropertiesConfig({ searchDebounceMs: -1 })).toThrow('at least 0');
    expect(() => resolveFhirMappingPropertiesConfig({ searchLimit: 0 })).toThrow('at least 1');
    expect(() => resolveFhirMappingPropertiesConfig({ showBadge: true })).toThrow('Unknown');
    expect(() => resolveFhirMappingPropertiesConfig(null)).toThrow(TypeError);
  });
});

describe('catalog query and grouping', () => {
  const identity = (template, replacements = {}) => template.replace(/{([^}]+)}/g, (_, key) => replacements[key]);
  const grouped = (entries, groupBy) => groupCatalogEntries(entries, groupBy, identity)
    .map(group => [ group.label, group.entries.map(entry => entry.name) ]);

  it('leaves empty criteria out and searches only the available kinds', () => {
    expect(buildCatalogQuery({ text: '  ', kinds: [ 'resource' ], filters: { workflowPatterns: [] } }))
      .toEqual({ kinds: [ 'resource' ] });
    expect(buildCatalogQuery({
      text: ' obs ',
      kinds: [ 'resource', 'profile' ],
      filters: { kinds: [ 'profile', 'extension' ], categories: [ 'Clinical' ], workflowPatterns: [ 'event', null ] },
      fhirVersions: [ '4.0.1' ],
      limit: 20
    })).toEqual({
      text: 'obs',
      kinds: [ 'profile' ],
      categories: [ 'Clinical' ],
      workflowPatterns: [ 'event', null ],
      fhirVersions: [ '4.0.1' ],
      limit: 20
    });
  });

  it('groups by what the entries state, known patterns and kinds first, "Not stated" last', () => {
    const unknown = { ...byName('Task'), name: 'SyntheticPathway', workflowPattern: 'pathway', maturity: '10' };
    const entries = [
      byName('SyntheticBackport'), unknown, byName('PlanDefinition'), { ...byName('Observation'), maturity: '2' }, byName('Patient')
    ];

    expect(grouped(entries, 'categories')).toEqual([
      [ 'Base · Individuals', [ 'Patient' ] ],
      [ 'Base · Workflow', [ 'SyntheticPathway' ] ],
      [ 'Clinical · Diagnostics', [ 'Observation' ] ],
      [ 'Not stated', [ 'SyntheticBackport', 'PlanDefinition' ] ]
    ]);
    expect(grouped(entries, 'workflowPatterns')).toEqual([
      [ 'Definition', [ 'PlanDefinition' ] ],
      [ 'Event', [ 'Observation' ] ],
      [ 'Pathway', [ 'SyntheticPathway' ] ],
      [ 'Not stated', [ 'SyntheticBackport', 'Patient' ] ]
    ]);
    expect(grouped(entries, 'kinds').map(([ label, names ]) => [ label, names.length ])).toEqual([ [ 'Resource', 4 ], [ 'Extension', 1 ] ]);
    // numbers in numeric order
    expect(grouped(entries, 'maturities').map(([ label ]) => label)).toEqual([ 'FMM 2', 'FMM 10', 'Not stated' ]);
    expect(grouped([
      { ...byName('Task'), releases: [ { fhirVersion: '4.0.1' }, { fhirVersion: '5.0.0' } ] }, byName('Observation')
    ], 'fhirVersions')).toEqual([ [ 'R4', [ 'Observation' ] ], [ 'R4, R5', [ 'Task' ] ] ]);
    expect(grouped(entries, 'none')).toEqual([ [ '', entries.map(entry => entry.name) ] ]);
    expect(grouped([], 'categories')).toEqual([]);
    expect(grouped([], 'none')).toEqual([]);

    // For a text, the group of the best match comes first.
    expect(groupCatalogEntries(entries, 'workflowPatterns', identity, { byRelevance: true }).map(({ label }) => label))
      .toEqual([ 'Not stated', 'Pathway', 'Definition', 'Event' ]);
  });

  it('keeps the filter values the catalog still offers', () => {
    const facets = { categories: [ { value: 'Clinical', count: 0, values: [ { value: 'Clinical.Summary', count: 0 } ] }, { value: null, count: 1 } ] };
    const filters = { categories: [ 'Clinical.Summary', null ], fhirVersions: [ '4.0.1' ] };
    expect(keepOfferedValues(filters, [ '4.0.1' ], facets)).toBe(filters);
    expect(keepOfferedValues(filters, [ '5.0.0' ], facets)).toEqual({ ...filters, fhirVersions: [] });
    expect(keepOfferedValues({ categories: [ 'Base', 'Clinical' ] }, [], facets)).toEqual({ categories: [ 'Clinical' ] });
    // While packages load, a value may still arrive.
    const early = { categories: [ 'Base' ] };
    expect(keepOfferedValues(early, [], undefined)).toBe(early);
  });

  it('maps the chosen FHIR versions of a result, or the first it has', () => {
    const releases = [ '4.0.1', '4.3.0', '5.0.0' ].map(fhirVersion => ({ ...byName('Observation'), fhirVersion }));
    const versions = (chosen) => getTargetReleases({ ...releases[0], releases }, chosen).map(({ fhirVersion }) => fhirVersion);
    expect(versions([ 'R5', '4.0' ])).toEqual([ '4.0.1', '5.0.0' ]);
    expect(versions([ '3.0.2' ])).toEqual([ '4.0.1' ]);
    expect(versions([ undefined ])).toEqual([ '4.0.1' ]);
    expect(getTargetReleases(releases[1], [ '5.0.0' ])).toEqual([ releases[1] ]);
  });

  it('records the origin of a chosen entry', () => {
    expect(toFhirMappingData(byName('Observation'))).toEqual({
      resourceType: 'Observation',
      fhirVersion: '4.0.1',
      packageName: 'hl7.fhir.r4.core',
      packageVersion: '4.0.1',
      label: 'Observation'
    });
    expect(toFhirMappingData(byName('SyntheticVitalSign'))).toEqual({
      resourceType: 'Observation',
      profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-vital-sign',
      fhirVersion: '4.0.1',
      packageName: 'synthetic.example.ig',
      packageVersion: '0.1.0',
      label: 'Synthetic vital sign profile'
    });
    expect(toFhirExtensionData(byName('SyntheticBackport'))).toEqual({
      url: 'https://example.invalid/fhir/5.0/StructureDefinition/extension-Synthetic.backport',
      label: 'Synthetic R5 backport extension',
      packageName: 'synthetic.example.ig',
      packageVersion: '0.1.0'
    });
  });

  it('summarises the number of results', () => {
    expect(getResultSummary(0, 10)).toBeUndefined();
    expect(getResultSummary(5, 5)).toEqual({ template: '{count} result(s)', replacements: { count: 5 } });
    expect(getResultSummary(5, undefined).template).toBe('{count} result(s)');
    expect(getResultSummary(5, 12)).toEqual({
      template: 'Showing {count} of {total} results', replacements: { count: 5, total: 12 }
    });
  });
});

describe('what the loaded packages do not cover (FHIR-14)', () => {
  const R4 = { name: 'hl7.fhir.r4.core', version: '4.0.1', fhirVersion: '4.0.1' };
  const IG = { name: 'example.synthetic.ig', version: '1.2.3', fhirVersion: '4.0.1' };

  it('judges a named package by its name, whatever its version and spelling', () => {
    expect(getUnresolvedPart({ packageName: 'Example.Synthetic.IG', fhirVersion: '4.0.1' }, [ R4, IG ])).toBeUndefined();
    expect(getUnresolvedPart({ packageName: 'example.other.ig', fhirVersion: '4.0.1' }, [ R4, IG ])).toBe('package');
    expect(getUnresolvedPart({ packageName: 'example.other.ig' }, [])).toBe('package');
  });

  it('judges a mapping without a package by its FHIR release', () => {
    expect(getUnresolvedPart({ fhirVersion: '4.0' }, [ R4 ])).toBeUndefined();
    expect(getUnresolvedPart({ fhirVersion: 'R4' }, [ R4 ])).toBeUndefined();
    expect(getUnresolvedPart({ fhirVersion: '5.0.0' }, [ R4 ])).toBe('fhirVersion');
    expect(getUnresolvedPart({ fhirVersion: '9.9.9' }, [ R4 ])).toBe('fhirVersion');
    expect(getUnresolvedPart({ fhirVersion: '4.0.1' }, [])).toBe('fhirVersion');
    expect(getUnresolvedPart({}, [ R4 ])).toBeUndefined();
  });

  it('says nothing while packages load or when a catalog does not state the FHIR version of a package', () => {
    expect(getUnresolvedPart({ packageName: 'example.other.ig' }, [ R4 ], { status: 'loading' })).toBeUndefined();
    expect(getUnresolvedPart({ fhirVersion: '5.0.0' }, [ R4 ], { status: 'loading' })).toBeUndefined();
    expect(getUnresolvedPart({ packageName: 'example.other.ig' }, [ R4 ], { status: 'failed' })).toBe('package');
    expect(getUnresolvedPart({ fhirVersion: '5.0.0' }, [ R4, { name: 'example.silent', version: '1.0.0' } ])).toBeUndefined();
  });

  // "Loading" is what the catalog loads on its own. A package that is loaded by name, or one
  // that was not requested yet, is not loaded, and the mark says so until it is there.
  it('keeps the mark while a package is loaded by name and while nothing was requested', async () => {
    const stop = new AbortController();
    const catalog = createFhirCatalog({ autoLoad: false, fetch: () => new Promise(() => {}) });
    const mark = mapping => getUnresolvedPart(mapping, catalog.listPackages(), catalog.getLoadState());
    expect(catalog.getLoadState().status).toBe('idle');
    expect(mark({ packageName: 'hl7.fhir.r4.core', fhirVersion: '4.0.1' })).toBe('package');

    const loading = catalog.loadPackage('example.synthetic.ig@1.0.0', { signal: stop.signal });
    expect(catalog.getLoadState().status).toBe('idle');
    expect(mark({ packageName: 'example.synthetic.ig', fhirVersion: '4.0.1' })).toBe('package');
    stop.abort();
    await expect(loading).rejects.toThrow();
  });

  it('is described like that on the documentation site', () => {
    const page = readFileSync(new URL('../../../docs-site/src/content/docs/properties-panel.md', import.meta.url), 'utf8')
      .replace(/\s+/g, ' ');
    expect(page).not.toContain('Nothing is marked while packages are still loading.');
    expect(page).toContain('Nothing is marked while the packages that the catalog loads by itself are still loading');
    expect(page).toContain('A package you load by name keeps the mark until it has arrived');
    expect(page).toMatch(/`autoLoad: false`[^.]*marked until/);
  });
});

describe('element statement of the form', () => {
  const types = {
    Observation: { status: [ 'code' ], code: [ 'CodeableConcept' ], 'value[x]': [ 'Quantity', 'CodeableConcept', 'string' ], 'effective[x]': [ 'dateTime', 'Period' ] },
    CodeableConcept: { coding: [ 'Coding' ], text: [ 'string' ] },
    Coding: { code: [ 'code' ] }
  };
  const getType = (name) => types[name] && {
    elements: Object.entries(types[name]).map(([ path, codes ]) => ({ path: `${name}.${path}`, types: codes.map(code => ({ code })) }))
  };
  const unknown = () => undefined;
  const value = (path, text, valueType = '') => ({ mode: 'value', path, value: text, valueType, annotationRef: 'mt-ann-1' });

  it.each([
    [ 'SYN-001', '', 'SYN-001' ],
    [ 'https://example.invalid/cs|SYN-001', 'https://example.invalid/cs', 'SYN-001' ],
    [ 'https://example.invalid/cs|2.0|SYN-001', 'https://example.invalid/cs|2.0', 'SYN-001' ],
    [ '|SYN-001', '', 'SYN-001' ],
    [ 'https://example.invalid/cs|', 'https://example.invalid/cs', '' ],
    [ '', '', '' ]
  ])('splits the coded value "%s" at the last bar', (text, system, code) => {
    expect(splitCodedValue(text)).toEqual({ system, value: code });
  });

  it('knows the types of an element, and which of them the statement has to name', () => {
    const describe = (path, valueType, lookup = getType) => describeElement({ path, valueType }, lookup);
    // one type: nothing to choose, whatever was chosen before
    expect(describe('Observation.status', 'Quantity')).toEqual({ path: 'Observation.status', types: [ 'code' ], valueType: '', isCoded: false });
    expect(describe('Observation.code')).toMatchObject({ types: [ 'CodeableConcept' ], valueType: '', isCoded: true });
    expect(describe('Observation.code.coding')).toMatchObject({ types: [ 'Coding' ], isCoded: true });
    expect(describe('Observation.code.coding.code')).toMatchObject({ types: [ 'code' ], isCoded: false });
    // a slice has the type of its element, and stays in the path
    expect(describe('Observation.code:synthetic.coding'))
      .toEqual({ path: 'Observation.code:synthetic.coding', types: [ 'Coding' ], valueType: '', isCoded: true });
    // several types
    expect(describe(' Observation.value[x] ')).toEqual({
      path: 'Observation.value', types: [ 'Quantity', 'CodeableConcept', 'string' ], valueType: '', isCoded: false
    });
    expect(describe('Observation.value', 'CodeableConcept')).toMatchObject({ valueType: 'CodeableConcept', isCoded: true });
    expect(describe('Observation.value.ofType(CodeableConcept)')).toMatchObject({ path: 'Observation.value', valueType: 'CodeableConcept', isCoded: true });
    expect(describe('Observation.value.ofType(CodeableConcept)', 'string')).toMatchObject({ valueType: 'string', isCoded: false });
    expect(describe('Observation.effective', 'Quantity')).toMatchObject({ types: [ 'dateTime', 'Period' ], valueType: '' });
    // nothing known: the type is what the user says
    expect(describe('Observation.value', 'CodeableConcept', unknown)).toMatchObject({ types: [], valueType: 'CodeableConcept', isCoded: true });
    expect(describe('Observation.unheardOf')).toEqual({ path: 'Observation.unheardOf', types: [], valueType: '', isCoded: false });
    expect(describe('')).toMatchObject({ types: [], valueType: '' });
  });

  it('makes the statement that is stored', () => {
    const coded = 'https://example.invalid/cs|SYN-001';
    expect(toStatement(value('Observation.code', coded), getType))
      .toEqual({ path: 'Observation.code', system: 'https://example.invalid/cs', value: 'SYN-001' });
    expect(toStatement(value('Observation.value[x]', coded, 'CodeableConcept'), getType))
      .toEqual({ path: 'Observation.value', valueType: 'CodeableConcept', system: 'https://example.invalid/cs', value: 'SYN-001' });
    // Only a coded value has a code system.
    expect(toStatement(value('Observation.value', coded, 'string'), getType))
      .toEqual({ path: 'Observation.value', valueType: 'string', value: coded });
    expect(toStatement(value('Observation.code', coded), unknown)).toEqual({ path: 'Observation.code', value: coded });
    expect(toStatement(value('Observation.status', 'final', 'Quantity'), getType)).toEqual({ path: 'Observation.status', value: 'final' });
    expect(toStatement({ ...value('Observation.code', coded, 'Quantity'), mode: 'annotation' }, getType))
      .toEqual({ path: 'Observation.code', annotationRef: 'mt-ann-1' });
  });

  it('leaves it to the data layer to refuse a path or a type', () => {
    expect(() => toStatement(value('Observation. code', 'a'), getType)).toThrow('must not contain spaces');
    expect(() => toStatement(value('[x]', 'a'), getType)).toThrow('needs a "path"');
    expect(() => toStatement(value('Observation.unheardOf', 'a', 'no type'), getType)).toThrow('is not the name of a FHIR data type');
  });
});

describe('terminology annotations of bpmn-extension-medical-terminology', () => {
  const XML = `
    <bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:mt="${MT_NS}" id="Task_Synthetic">
      <bpmn:extensionElements>
        <mt:annotations>
          <mt:annotation id="mt-ann-1" text="Synthetic vital sign">
            <mt:coding system="https://example.invalid/cs" code="SYN-001" display="Synthetic display" />
          </mt:annotation>
          <mt:annotation id="mt-ann-2">
            <mt:coding system="https://example.invalid/cs" code="SYN-002" display="Synthetic second" />
          </mt:annotation>
          <mt:annotation text="Synthetic annotation without id" />
        </mt:annotations>
        <ConceptMap xmlns="http://hl7.org/fhir"><status value="draft" /></ConceptMap>
      </bpmn:extensionElements>
    </bpmn:task>`;
  const expected = [
    { id: 'mt-ann-1', text: 'Synthetic vital sign' },
    { id: 'mt-ann-2', text: 'Synthetic second' }
  ];

  it('reads typed mt: annotations', async () => {
    const { rootElement } = await createModdle({ withTerminology: true }).fromXML(XML, 'bpmn:Task');
    expect(getTerminologyAnnotations(rootElement)).toEqual(expected);
    expect(getTerminologyAnnotations({ businessObject: rootElement })).toEqual(expected);
  });

  it('reads mt: annotations kept as generic elements when the descriptor is not registered', async () => {
    const { rootElement } = await createModdle().fromXML(XML, 'bpmn:Task');
    expect(rootElement.extensionElements.values[0].$type).toBe('mt:annotations');
    expect(getTerminologyAnnotations(rootElement)).toEqual(expected);
  });

  it('reads the annotations under another prefix, like the FHIR export does', async () => {
    const renamed = XML.replace('xmlns:mt=', 'xmlns:term=').replace(/(<\/?)mt:/g, '$1term:');
    expect(renamed).toContain('<term:annotations>');
    for (const withTerminology of [ false, true ]) {
      const { rootElement } = await createModdle({ withTerminology }).fromXML(renamed, 'bpmn:Task');
      expect(getTerminologyAnnotations(rootElement), `mt descriptor: ${withTerminology}`).toEqual(expected);
      expect(readTerminologyAnnotations(rootElement).map(annotation => annotation.id))
        .toEqual([ 'mt-ann-1', 'mt-ann-2', undefined ]);
    }
    // a foreign namespace with the same local names is not terminology
    const foreign = XML.replace(/xmlns:mt="[^"]*"/, 'xmlns:mt="https://example.invalid/other"');
    const { rootElement } = await createModdle().fromXML(foreign, 'bpmn:Task');
    expect(getTerminologyAnnotations(rootElement)).toEqual([]);
    expect(readTerminologyAnnotations(rootElement)).toEqual([]);
  });

  it('yields nothing for elements without annotations', () => {
    expect(getTerminologyAnnotations(undefined)).toEqual([]);
    expect(getTerminologyAnnotations({ businessObject: { $type: 'bpmn:Task' } })).toEqual([]);
  });
});
