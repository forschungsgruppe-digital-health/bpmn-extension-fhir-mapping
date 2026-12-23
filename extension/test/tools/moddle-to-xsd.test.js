import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import descriptor from '../../src/moddle/fhir-mapping.json';
import { extensionTags, generateXsd } from '../../../tools/moddle-to-xsd.mjs';
import { readExample } from '../helpers/moddle.js';
import { withGeneratedComment } from './helpers/generated-comment.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const hasXmllint = spawnSync('xmllint', ['--version']).status === 0;

/** The generator knows more than the descriptor of this extension needs. */
const LIBRARY = {
  uri: 'https://example.invalid/ns/library/v1',
  prefix: 'x',
  version: '1.2.3',
  xml: { tagAlias: 'lowerCase' },
  types: [
    { name: 'Library', superClass: ['Element'], properties: [
      { name: 'id', type: 'String', isAttr: true },
      { name: 'open', type: 'Boolean', isAttr: true, default: false },
      { name: 'books', type: 'Book', isMany: true },
      { name: 'notes', type: 'Note', isMany: true }
    ] },
    { name: 'Book', superClass: ['Element'], properties: [{ name: 'pages', type: 'Integer', isAttr: true }] },
    { name: 'Note', properties: [{ name: 'text', type: 'String', isBody: true }, { name: 'lang', type: 'String', isAttr: true }] }
  ]
};

/** Validate `bpmn:extensionElements` content against BPMN core plus the schema of a descriptor. */
function createValidator(dir, extension) {
  const bpmnXsd = join(repoRoot, 'node_modules/bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd');
  writeFileSync(join(dir, 'extension.xsd'), generateXsd(extension).xsd);
  writeFileSync(join(dir, 'driver.xsd'), `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <xsd:import namespace="http://www.omg.org/spec/BPMN/20100524/MODEL" schemaLocation="${bpmnXsd}"/>
  <xsd:import namespace="${extension.uri}" schemaLocation="${join(dir, 'extension.xsd')}"/>
</xsd:schema>`);
  return marker => {
    const xml = withGeneratedComment(readExample('minimal-valid.bpmn'), { marker });
    expect(xml).toContain(marker);
    return execFileSync(
      'xmllint', ['--noout', '--schema', join(dir, 'driver.xsd'), '-'], { input: xml, stdio: 'pipe' }
    );
  };
}

describe('XSD generation', () => {
  it('matches the committed schema', () => {
    expect(generateXsd(descriptor).xsd).toBe(readFileSync(join(repoRoot, 'schema/fhir-mapping.xsd'), 'utf8'));
    expect(generateXsd(descriptor).warnings).toEqual([]);
    expect(extensionTags(descriptor)).toEqual(['generatedComment']);
  });

  it('writes attributes, text content and the version of the descriptor', () => {
    const { xsd, warnings } = generateXsd(LIBRARY);
    expect(warnings).toEqual([]);
    expect(xsd).toContain('<!-- extension version 1.2.3 ');
    expect(xsd).toContain('<xsd:attribute name="id" type="xsd:string"/>');
    expect(xsd).toContain('<xsd:attribute name="open" type="xsd:boolean" default="false"/>');
    expect(xsd).toContain('<xsd:attribute name="pages" type="xsd:int"/>');
    expect(xsd).toContain('<xsd:extension base="xsd:string">\n        <xsd:attribute name="lang" type="xsd:string"/>');
    expect(extensionTags(LIBRARY)).toEqual(['library', 'book']);
  });

  it('accepts the children of a type with several child properties in any order', () => {
    const { xsd } = generateXsd(LIBRARY);
    const library = xsd.slice(xsd.indexOf('<xsd:complexType name="tLibrary">'), xsd.indexOf('name="book"'));
    expect(library).toContain('<xsd:choice minOccurs="0" maxOccurs="unbounded">');
    expect(library).toContain('<xsd:element ref="x:book"/>');
    expect(library).toContain('<xsd:element ref="x:note"/>');
    expect(library).not.toContain('xsd:sequence');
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

  describe.skipIf(!hasXmllint)('with xmllint', () => {
    let dir;
    beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fhir-mapping-xsd-')); });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('accepts a generated comment and rejects any content of it', () => {
      const validate = createValidator(dir, descriptor);
      expect(() => validate('<fm:generatedComment/>')).not.toThrow();
      expect(() => validate('<fm:generatedComment id="1"/>')).toThrow(/attribute 'id' is not allowed/);
      expect(() => validate('<fm:generatedComment><fm:generatedComment/></fm:generatedComment>')).toThrow(/generatedComment/);
    });

    it('validates an element whose children are not in descriptor order', () => {
      const validate = createValidator(dir, LIBRARY);
      const library = children => `<x:library xmlns:x="${LIBRARY.uri}">${children}</x:library>`;
      expect(() => validate(library('<x:note>a</x:note><x:book pages="1"/><x:note lang="en">b</x:note>'))).not.toThrow();

      // the schema is still engaged: an undeclared child is rejected
      expect(() => validate(library('<x:note>a</x:note><x:shelf/>'))).toThrow(/shelf/);
    });
  });
});
