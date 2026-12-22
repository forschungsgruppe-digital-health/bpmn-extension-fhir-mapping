import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALLOWED, checkFhirResourceNames, readResourceTypes } from '../../../tools/check-fhir-resource-names.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

describe('check for FHIR resource types in the published code', () => {
  let root;

  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  /** What the check says about one source file. */
  const check = (content, path = 'extension/src/synthetic.js') => {
    write(path, content);
    return checkFhirResourceNames(root).errors;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fhir-mapping-names-'));
    cpSync(join(repoRoot, 'extension/test/fixtures/fhir'), join(root, 'extension/test/fixtures/fhir'), { recursive: true });
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('takes the names from the fixtures of all releases', () => {
    const types = readResourceTypes(root);
    expect(types.size).toBeGreaterThan(170);
    for (const type of ['Patient', 'EffectEvidenceSynthesis', 'MedicinalProductDefinition', 'Transport', ...ALLOWED]) {
      expect(types.has(type), type).toBe(true);
    }
    expect(types.has('Coding')).toBe(false);
  });

  it.each([
    ['a string', "const type = 'Patient';"],
    ['part of a string', "const url = 'http://hl7.org/fhir/StructureDefinition/Patient';"],
    ['an element path', "const path = 'Observation.code';"],
    ['a template', 'const text = `${name} on Patient ${id}`;'],
    ['a regular expression', 'const pattern = /^(Patient|Group)$/;'],
    ['an object key', 'const levels = { Patient: 3 };'],
    ['a quoted object key', "const levels = { 'Patient': 3 };"],
    ['a property', 'const level = levels.Patient;'],
    ['a name behind a colon', "const text = 'type:Patient';"],
    ['a name with a prefix of FHIR', "const text = 'fhir:Patient';"],
    ['a second name in a sentence', "const text = 'Patient or Practitioner';"],
    ['a name at the beginning of a sentence', "const text = 'Done. Patient is a resource type';"],
    ['a method of an object', 'const levels = { Patient() { return 3; } };'],
    ['an accessor', 'const levels = { get Patient() { return 3; } };'],
    ['a class field', 'class Levels { static Patient = 3; }'],
    ['a method of a class', 'class Levels { Patient() { return 3; } }'],
    ['a destructured property', 'const { Patient } = levels;'],
    ['a renamed destructured property', 'const { Patient: level } = levels;'],
    ['a list in another spelling', "const types = [ 'patient', 'practitioner', 'other' ];"],
    ['a list in kebab case', "const types = new Set([ 'service-request', 'related-person' ]);"],
    ['object keys in another spelling', "const levels = { patient: 3, 'related-person': 2 };"],
    ['the cases of a switch', "switch (type) { case 'patient': case 'practitioner': break; }"]
  ])('finds %s', (_label, content) => {
    expect(check(content)).toEqual([expect.stringMatching(/^extension\/src\/synthetic\.js: .*\(line 1\)/)]);
  });

  it.each([
    ['jsx', 'export const x = <option>Patient</option>;'],
    ['tsx', "export const x: string = 'Patient';"],
    ['mts', "export type T = 'Patient' | 'Other';"],
    ['cts', "export interface Levels { Patient: number }"],
    ['css', '.x::after { content: "Patient"; }'],
    ['xml', '<types><type name="Patient"/></types>'],
    ['csv', 'type;level\nPatient;3'],
    ['yaml', '- Patient']
  ])('looks at .%s files', (extension, content) => {
    expect(check(content, `extension/src/x.${extension}`)).toEqual([expect.stringMatching(/Patient \(line [12]\)$/)]);
  });

  it('passes over documentation and over the comments of any file', () => {
    expect(check('Map a `Patient`.', 'extension/src/README.md')).toEqual([]);
    expect(check('/* Patient */\n.x { color: red; }', 'extension/src/x.css')).toEqual([]);
    expect(check('<!-- Patient\n --><types/>', 'extension/src/x.xml')).toEqual([]);
  });

  it('looks at the lint plugin, at declarations and at JSON data', () => {
    expect(check("module.exports = [ 'Patient' ];", 'extension/lint/plugin/rules/x.js')).toHaveLength(1);
    expect(check("export type T = 'Patient';", 'extension/src/x.d.ts')).toHaveLength(2);
    expect(check('{"levels":{"Patient":3},"types":["Device"]}', 'extension/src/x.json')).toContain('extension/src/x.json: Patient, Device');
    expect(check('{"types":["related-person","device"]}', 'extension/src/y.json')).toContain('extension/src/y.json: RelatedPerson, Device');
  });

  it.each([
    ['comments', "// Patient\n/** `Patient` */\nexport const x = 1;"],
    ['elements of BPMN and of the extensions', "const types = [ 'bpmn:Task', 'bpmn:Group', '<fm:List>', 'mt:List' ];"],
    ['the resource types the exporter writes and the scanner reads', `const types = ${JSON.stringify(ALLOWED)};`],
    ['the label of the grouping', "translate('Group by');"],
    ['longer names and one word in another spelling', "const names = [ 'PatientList', 'patient', 'group-fhir-mapping', 'SyntheticPatient' ];"],
    ['variables', 'import Group from "./x.js"; const List = Group;']
  ])('passes over %s', (_label, content) => {
    expect(check(content)).toEqual([]);
  });

  it('fails without fixtures instead of passing without having looked', () => {
    rmSync(join(root, 'extension/test/fixtures/fhir/hl7.fhir.r5.core-5.0.0.json'));
    expect(check('')).toEqual([expect.stringMatching(/fixtures of the FHIR core packages are missing/)]);
  });
});
