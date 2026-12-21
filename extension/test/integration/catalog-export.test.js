// Seam between the FHIR catalog and the exporter, with the REAL bundled
// indexes (no network): the exporter asks `options.catalog.get(url)` for the
// workflow pattern and, for a mapping without `resourceType`, for the type.

import { describe, expect, it } from 'vitest';
import { DEFAULT_WORKFLOW_PATTERNS, exportFhir, exportFhirXml } from '../../src/export/index.js';
import { createFhirCatalog } from '../../src/fhir/index.js';
import { createModdle, readExample } from '../helpers/moddle.js';
import { bpmn } from '../export/helpers.js';

const noNetwork = async (url) => {
  throw new Error(`unexpected network request: ${url}`);
};
const EXAMPLES = [ 'minimal-valid.bpmn', 'lab-order.bpmn', 'referral-pathway.bpmn', 'terminology-and-fhir-mapping.bpmn' ];
const CORE = 'http://hl7.org/fhir/StructureDefinition/';

async function parse(xml) {
  const { rootElement } = await createModdle({ withTerminology: true }).fromXML(xml);
  return rootElement;
}

function process(mappingXml) {
  return bpmn(`
  <bpmn:process id="P" isExecutable="false">
    <bpmn:task id="T" name="Synthetic task">
      <bpmn:extensionElements><fm:mappings>${mappingXml}</fm:mappings></bpmn:extensionElements>
    </bpmn:task>
  </bpmn:process>`);
}

/** Types where the catalog of a release and the built-in table disagree. */
async function disagreements(fhirVersion) {
  const catalog = createFhirCatalog({ config: { fhirVersion }, fetch: noNetwork });
  const { entries } = await catalog.search({ kinds: [ 'resource' ] });
  return Object.fromEntries(entries
    .filter(entry => (DEFAULT_WORKFLOW_PATTERNS[entry.type] || null) !== entry.workflowPattern)
    .map(entry => [ entry.type, `${DEFAULT_WORKFLOW_PATTERNS[entry.type] || null} -> ${entry.workflowPattern}` ]));
}

describe('FHIR export with the real catalog', () => {
  it.each([ '4.0.1', '4.3.0', '5.0.0' ])('writes the same FHIR %s XML for the examples with and without the catalog', async (fhirVersion) => {
    const catalog = createFhirCatalog({ config: { fhirVersion }, fetch: noNetwork });
    for (const name of EXAMPLES) {
      const definitions = await parse(readExample(name));
      const standalone = await exportFhirXml(definitions, { fhirVersion });
      const withCatalog = await exportFhirXml(definitions, { fhirVersion, catalog });
      expect(withCatalog.xml, name).toBe(standalone.xml);
      expect(withCatalog.warnings, name).toEqual(standalone.warnings);
    }
  });

  it('takes the workflow pattern of every core resource type from the catalog', async () => {
    const catalog = createFhirCatalog({ fetch: noNetwork });
    for (const [ type, pattern ] of [ [ 'ServiceRequest', 'request' ], [ 'Observation', 'event' ], [ 'PlanDefinition', 'definition' ], [ 'Patient', null ] ]) {
      expect((await catalog.get(CORE + type)).workflowPattern, type).toBe(pattern);
    }
    // `Task` follows two patterns; both sides choose `request`, which `ActivityDefinition.kind` accepts.
    const task = await catalog.get(`${CORE}Task`);
    expect(task.workflowPatterns).toEqual([ 'request', 'event' ]);
    expect(task.workflowPattern).toBe(DEFAULT_WORKFLOW_PATTERNS.Task);
  });

  it('agrees with the built-in table on every request-pattern type of R4 and R4B', async () => {
    for (const fhirVersion of [ '4.0.1', '4.3.0' ]) {
      const differing = await disagreements(fhirVersion);
      expect(Object.values(differing).filter(change => change.includes('request')), fhirVersion).toEqual([]);
    }
  });

  it('pins where the packages and the built-in table differ', async () => {
    // The catalog reads the pattern from the package; the table follows the
    // list on the R4 workflow page. The catalog wins when it is passed. A
    // change here changes the export of these types — review docs/export.md.
    expect(await disagreements('4.0.1')).toEqual({
      AuditEvent: 'null -> event',
      DetectedIssue: 'null -> event',
      EffectEvidenceSynthesis: 'null -> definition',
      EventDefinition: 'null -> definition',
      Evidence: 'null -> definition',
      EvidenceVariable: 'null -> definition',
      ImmunizationEvaluation: 'null -> event',
      ObservationDefinition: 'definition -> null',
      Provenance: 'null -> event',
      ResearchDefinition: 'null -> definition',
      ResearchElementDefinition: 'null -> definition',
      RiskEvidenceSynthesis: 'null -> definition'
    });
    const r5 = await disagreements('5.0.0');
    expect(Object.entries(r5).filter(([ , change ]) => change.includes('request'))).toEqual([
      [ 'Contract', 'request -> event' ]
    ]);
  });

  it('resolves the type of a profile-only mapping through the catalog', async () => {
    const definitions = await parse(process(
      '<fm:mapping id="fm-map-1" kind="profile" profile="http://hl7.org/fhir/StructureDefinition/vitalsigns" role="output" />'
    ));

    const standalone = await exportFhir(definitions);
    expect(standalone.warnings.map(warning => warning.code)).toContain('mapping-without-type');

    const catalog = createFhirCatalog({ config: { kinds: [ 'resource', 'profile' ] }, fetch: noNetwork });
    const { resources, warnings } = await exportFhir(definitions, { catalog });
    expect(warnings).toEqual([]);
    expect(resources[0].action[0].output).toEqual([
      { type: 'Observation', profile: [ 'http://hl7.org/fhir/StructureDefinition/vitalsigns' ] }
    ]);
  });

  it('falls back to the built-in table for a profile the catalog does not hold', async () => {
    const definitions = await parse(process(
      '<fm:mapping id="fm-map-1" resourceType="ServiceRequest" kind="profile" profile="https://example.invalid/fhir/StructureDefinition/synthetic-referral" />'
    ));
    // The default catalog holds resource types only.
    const { resources, warnings } = await exportFhir(definitions, { catalog: createFhirCatalog({ fetch: noNetwork }) });
    expect(warnings).toEqual([]);
    expect(resources.map(resource => resource.resourceType)).toEqual([ 'PlanDefinition', 'ActivityDefinition' ]);
    expect(resources[1]).toMatchObject({
      kind: 'ServiceRequest',
      profile: 'https://example.invalid/fhir/StructureDefinition/synthetic-referral'
    });
  });
});
