import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
    const cache = steps.find(part => part.includes('actions/cache/restore@')) ?? '';
    // The directory the tool uses when FHIR_XSD_CACHE is not set.
    expect(cache).toMatch(/path: ~\/\.cache\/bpmn-extension-fhir-mapping\/fhir-xsd\n/);
    expect(workflow.indexOf(cache)).toBeLessThan(workflow.indexOf(step));
  });

  // A cache is not replaced under its key. Saved after a run in which the
  // schema of one release could not be downloaded, it would lack that schema
  // for good, and every later run would depend on hl7.org.
  it('keeps the schema in the cache only after a run that had every schema', () => {
    expect(workflow).not.toMatch(/uses: actions\/cache@/);
    const save = steps.find(part => part.includes('actions/cache/save@')) ?? '';
    expect(save).toMatch(/path: ~\/\.cache\/bpmn-extension-fhir-mapping\/fhir-xsd\n/);
    expect(save).toMatch(/if: .*steps\.fhir-xml\.outputs\.schemas == 'complete'/);
    expect(workflow.indexOf(step)).toBeLessThan(workflow.indexOf(save));
    expect(step).toMatch(/^ {8}id: fhir-xml$/m);
    // Only exit code 0 says that every schema was there.
    expect(step).toMatch(/if \[ "\$status" -eq 0 \]; then\n\s+echo "schemas=complete" >> "\$GITHUB_OUTPUT"\n\s+fi/);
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

// The run without arguments, as CI starts it, over the files of this repository.
// The schemas are stand-ins again: one accepts every document, one none.
describe.skipIf(!canRun)('FHIR XML schema check without arguments', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const anyDocument = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="${FHIR_NAMESPACE}">
  ${[ 'Bundle', 'ConceptMap', 'StructureDefinition', 'CodeSystem' ].map(name => `<xs:element name="${name}"/>`).join('')}
</xs:schema>`;
  const noDocument = anyDocument.replace(/name="(\w+)"/g, 'name="No$1"');
  let dir;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-fhir-xml-'));
    writeFileSync(join(dir, 'no-network.mjs'), `globalThis.fetch = async () => { throw new Error('synthetic: no network'); };\n`);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Run the tool with these schemas in its cache and without a network. */
  function run(schemas) {
    for (const [ release, schema ] of Object.entries(schemas)) {
      mkdirSync(join(dir, 'cache', release, 'xsd'), { recursive: true });
      writeFileSync(join(dir, 'cache', release, 'xsd/fhir-single.xsd'), schema);
    }
    return spawnSync(process.execPath, [ '--import', join(dir, 'no-network.mjs'), tool ], {
      cwd: root, encoding: 'utf8', env: { ...process.env, FHIR_XSD_CACHE: join(dir, 'cache') }
    });
  }

  it('validates the golden files of every release against the schema of that release', () => {
    const result = run({ r4: anyDocument, r4b: anyDocument, r5: anyDocument });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    for (const [ directory, release ] of [ [ '', 'R4' ], [ 'r4b/', 'R4B' ], [ 'r5/', 'R5' ] ]) {
      const files = readdirSync(join(root, 'examples/export', directory)).filter(name => name.endsWith('.xml'));
      expect(files.length, `golden files in examples/export/${directory}`).toBeGreaterThan(3);
      const section = result.stdout.split(/^validate-fhir-xml: validating .* against FHIR /m)
        .find(part => part.startsWith(`${release} `)) ?? '';
      for (const name of files) expect(section, `FHIR ${release}`).toContain(`✓ examples/export/${directory}${name}\n`);
    }
    // No directory of golden files that the run leaves out.
    const directories = readdirSync(join(root, 'examples/export'), { withFileTypes: true }).filter(entry => entry.isDirectory());
    expect(directories.map(entry => entry.name).sort()).toEqual([ 'r4b', 'r5' ]);
  });

  // CI reports exit code 3 as a warning. An invalid document must not hide behind it.
  it('fails for an invalid document when the schema of another release cannot be downloaded', () => {
    const result = run({ r4: noDocument });
    expect(result.stdout).toMatch(/✖ examples\/export\/minimal-valid\.xml/);
    expect(result.stderr).toContain('download failed (synthetic: no network)');
    expect(result.stdout).toMatch(/not validated: FHIR R4B, R5/);
    expect(result.status).toBe(1);
  });

  it('validates what it has a schema for, and exits with 3 when one cannot be downloaded', () => {
    const result = run({ r4: anyDocument, r4b: anyDocument });
    expect(result.stdout).toContain('✓ examples/export/minimal-valid.xml\n');
    expect(result.stdout).toContain('✓ examples/export/r4b/minimal-valid.xml\n');
    expect(result.stdout).not.toContain('examples/export/r5/');
    expect(result.stdout).not.toContain('OK —');
    expect(result.stderr).toMatch(/not validated: FHIR R5/);
    expect(result.status).toBe(3);
  });
});
