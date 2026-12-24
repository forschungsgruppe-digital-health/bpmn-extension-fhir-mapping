import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FHIR_NAMESPACE } from '../../src/concept-map/vocabulary.js';
import { readExample } from '../helpers/moddle.js';

const tool = fileURLToPath(new URL('../../../tools/validate-fhir-xml.mjs', import.meta.url));
const canRun = ['xmllint --version', 'unzip -v'].every(command => !spawnSync(command, { shell: true }).status);

// In the place of the real schema, which the tool downloads: a ConceptMap starts with its status.
const SCHEMA = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns="${FHIR_NAMESPACE}"
    targetNamespace="${FHIR_NAMESPACE}" elementFormDefault="qualified">
  <xs:element name="ConceptMap"><xs:complexType><xs:sequence>
    <xs:element name="status"><xs:complexType><xs:attribute name="value"/></xs:complexType></xs:element>
    <xs:any processContents="skip" minOccurs="0" maxOccurs="unbounded"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

// The workflow is read as text, offline, as the other guards of the workflows do.
describe('FHIR XML schema check in CI', () => {
  const workflow = readFileSync(fileURLToPath(new URL('../../../.github/workflows/validate.yml', import.meta.url)), 'utf8');
  const steps = workflow.split(/\n(?= {6}- name: )/);
  const step = steps.find(part => part.includes('node tools/validate-fhir-xml.mjs')) ?? '';

  it('runs in the workflow, after a restore of the cached schema', () => {
    expect(step).not.toBe('');
    const cache = steps.find(part => part.includes('actions/cache@')) ?? '';
    // The directory the tool uses when FHIR_XSD_CACHE is not set.
    expect(cache).toMatch(/path: ~\/\.cache\/bpmn-extension-fhir-mapping\/fhir-xsd\n/);
    expect(workflow.indexOf(cache)).toBeLessThan(workflow.indexOf(step));
  });

  it('fails for every result but "schema-valid" and "the schema could not be downloaded"', () => {
    expect(step).toMatch(/"\$status" -eq 3/);
    expect(step).toContain('::warning::');
    expect(step).toMatch(/exit "\$status"/);
    // Not skipped quietly, and no result is thrown away.
    expect(step).not.toMatch(/continue-on-error|\|\| true/);
  });
});

describe.skipIf(!canRun)('FHIR XML schema check of the ConceptMaps in BPMN files', () => {
  const minimal = readExample('minimal-valid.bpmn');
  const declaration = ` xmlns="${FHIR_NAMESPACE}"`;
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-fhir-xml-'));
    mkdirSync(join(dir, 'cache/r4/xsd'), { recursive: true });
    writeFileSync(join(dir, 'cache/r4/xsd/fhir-single.xsd'), SCHEMA);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function validate(files) {
    for (const [name, xml] of Object.entries(files)) writeFileSync(join(dir, name), xml);
    return spawnSync(process.execPath, [tool, '--offline', ...Object.keys(files)], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, FHIR_XSD_CACHE: join(dir, 'cache') }
    });
  }

  it('validates each ConceptMap of a file, also with a prefix declared elsewhere', () => {
    const two = minimal.replace(/<ConceptMap[\s\S]*<\/ConceptMap>/, map => `${map}\n${map}`);
    const prefixed = minimal
      .replace(/<(\/?)(ConceptMap|status|group|source|target|element|code|equivalence)\b/g, '<$1f:$2')
      .replace(declaration, '')
      .replace('<bpmn:definitions ', `<bpmn:definitions xmlns:f="${FHIR_NAMESPACE}" `);
    const result = validate({ 'two.bpmn': two, 'prefixed.bpmn': prefixed });
    expect(result.stdout.match(/✓ .*$/gm)).toEqual([
      expect.stringMatching(/two\.bpmn, ConceptMap in line \d+$/),
      expect.stringMatching(/two\.bpmn, ConceptMap in line \d+$/),
      expect.stringMatching(/prefixed\.bpmn, ConceptMap in line \d+$/)
    ]);
    expect(result.stdout).toContain('OK — 3 document(s) are schema-valid (structure only; not a full FHIR validation)');
    expect(result.status).toBe(0);
  });

  it('fails for a ConceptMap that is not schema-valid', () => {
    const result = validate({ 'broken.bpmn': minimal.replace('<status value="draft" />', ''), 'good.bpmn': minimal });
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/✖ .*broken\.bpmn, ConceptMap in line \d+\n.*group/);
    expect(result.stdout).toMatch(/✓ .*good\.bpmn/);
  });

  // CI treats the two apart: without the schema nothing was checked, which is
  // not the fault of the change; everything else has to be looked at.
  it('exits with 3 when the schema cannot be downloaded, and with 2 when it may not be', () => {
    rmSync(join(dir, 'cache'), { recursive: true });
    writeFileSync(join(dir, 'good.bpmn'), minimal);
    writeFileSync(join(dir, 'no-network.mjs'), `globalThis.fetch = async () => { throw new Error('synthetic: no network'); };\n`);
    const run = (...args) => spawnSync(process.execPath, [ ...args, 'good.bpmn' ], {
      cwd: dir, encoding: 'utf8', env: { ...process.env, FHIR_XSD_CACHE: join(dir, 'cache') }
    });

    const unreachable = run('--import', './no-network.mjs', tool);
    expect(unreachable.stderr).toContain('download failed (synthetic: no network)');
    expect(unreachable.status).toBe(3);

    const offline = run(tool, '--offline');
    expect(offline.stderr).toContain('--offline is set');
    expect(offline.status).toBe(2);
  });

  it('fails for a BPMN file in which it finds no ConceptMap', () => {
    const result = validate({ 'typo.bpmn': minimal.replace(declaration, ' xmlns="http://hl7.org/fihr"') });
    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/✖ .*typo\.bpmn\n {4}no ConceptMap in the namespace/);
  });
});
