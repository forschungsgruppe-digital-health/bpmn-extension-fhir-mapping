import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import descriptor from '../../src/moddle/fhir-mapping.json';
import { generateXsd } from '../../../tools/moddle-to-xsd.mjs';
import { readExample } from '../helpers/moddle.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;

describe('XSD generation', () => {
  it('matches the committed schema', () => {
    expect(generateXsd(descriptor).xsd).toBe(readFileSync(join(repoRoot, 'schema/fhir-mapping.xsd'), 'utf8'));
    expect(generateXsd(descriptor).warnings).toEqual([]);
  });

  it('accepts the children of a type with several child properties in any order', () => {
    const { xsd } = generateXsd(descriptor);
    const mapping = xsd.slice(xsd.indexOf('<xsd:complexType name="tMapping">'), xsd.indexOf('name="fhirExtension"'));
    expect(mapping).toContain('<xsd:choice minOccurs="0" maxOccurs="unbounded">');
    expect(mapping).toContain('<xsd:element ref="fm:fhirExtension"/>');
    expect(mapping).toContain('<xsd:element ref="fm:elementMapping"/>');
    expect(mapping).not.toContain('xsd:sequence');
  });

  it('keeps an exact sequence for a single child property and warns about uncapped single-valued children', () => {
    const { xsd, warnings } = generateXsd({
      uri: 'https://example.invalid/ns', prefix: 'x', xml: { tagAlias: 'lowerCase' },
      types: [
        { name: 'One', superClass: ['Element'], properties: [{ name: 'items', type: 'Item', isMany: true }] },
        { name: 'Two', superClass: ['Element'], properties: [
          { name: 'items', type: 'Item', isMany: true }, { name: 'single', type: 'Item' }
        ] },
        { name: 'Item', properties: [{ name: 'value', type: 'String', isAttr: true }] }
      ]
    });
    expect(xsd).toContain('<xsd:sequence>\n      <xsd:element ref="x:item" minOccurs="0" maxOccurs="unbounded"/>');
    expect(xsd).toContain('<xsd:choice minOccurs="0" maxOccurs="unbounded">');
    expect(warnings).toEqual([expect.stringContaining('Two.single')]);
  });

  it.skipIf(!hasXmllint)('validates a mapping whose children are not in descriptor order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-xsd-'));
    try {
      const bpmnXsd = join(repoRoot, 'node_modules/bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd');
      writeFileSync(join(dir, 'fm.xsd'), generateXsd(descriptor).xsd);
      writeFileSync(join(dir, 'driver.xsd'), `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <xsd:import namespace="http://www.omg.org/spec/BPMN/20100524/MODEL" schemaLocation="${bpmnXsd}"/>
  <xsd:import namespace="${descriptor.uri}" schemaLocation="${join(dir, 'fm.xsd')}"/>
</xsd:schema>`);
      const children = '<fm:elementMapping path="Observation.status"/>'
        + '<fm:fhirExtension url="https://example.invalid/ext"/>'
        + '<fm:elementMapping path="Observation.code"/>';
      const xml = readExample('minimal-valid.bpmn')
        .replace(/<fm:mapping ([^>]*?)\s*\/>/, `<fm:mapping $1>${children}</fm:mapping>`);
      expect(xml).toContain(children);
      writeFileSync(join(dir, 'reordered.bpmn'), xml);
      const validate = file => execFileSync(
        'xmllint', ['--noout', '--schema', join(dir, 'driver.xsd'), join(dir, file)], { stdio: 'pipe' }
      );
      expect(() => validate('reordered.bpmn')).not.toThrow();

      // the schema is still engaged: an undeclared child is rejected
      writeFileSync(join(dir, 'undeclared.bpmn'), xml.replace(children, '<fm:target/>'));
      expect(() => validate('undeclared.bpmn')).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
