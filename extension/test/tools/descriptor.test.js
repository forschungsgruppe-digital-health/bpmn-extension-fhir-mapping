import { BpmnModdle } from 'bpmn-moddle';
import { describe, expect, it } from 'vitest';
import shipped from '../../src/moddle/fhir-mapping.json';
import { DESCRIPTOR_PATH, describeXml, readDescriptor } from '../../../tools/lib/descriptor.mjs';
import { renderNamespacePage } from '../../../tools/generate-namespace-docs.mjs';
import { generateXsd } from '../../../tools/moddle-to-xsd.mjs';

/** A synthetic descriptor with everything a property can become. */
const createDescriptor = (xml) => ({
  name: 'Library', prefix: 'x', uri: shipped.uri, ...(xml && { xml }),
  types: [
    { name: 'BookShelf', superClass: [ 'Element' ], properties: [
      { name: 'id', type: 'String', isAttr: true },
      { name: 'owner', type: 'String' },
      { name: 'content', type: 'RareBook', isMany: true }
    ] },
    { name: 'RareBook', properties: [ { name: 'lang', type: 'String', isAttr: true }, { name: 'title', type: 'String', isBody: true } ] }
  ]
});

describe('the moddle descriptor of the extension', () => {
  it('is the file that .bpmnlintrc registers', () => {
    expect(DESCRIPTOR_PATH).toBe('extension/src/moddle/fhir-mapping.json');
    expect(readDescriptor()).toEqual(shipped);
  });

  it.each([
    [ 'the names of the types', undefined, 'BookShelf', 'RareBook' ],
    [ 'names in lower camel case', { tagAlias: 'lowerCase' }, 'bookShelf', 'rareBook' ]
  ])('describes the XML that bpmn-moddle writes, with %s', async (_, alias, shelf, book) => {
    const descriptor = createDescriptor(alias);
    const elements = describeXml(descriptor);
    expect(elements).toMatchObject([
      { tag: shelf, isExtensionElement: true, attributes: [ { name: 'id' } ], body: undefined, children: [
        { tag: 'owner', isPrimitive: true, isDeclared: false }, { tag: book, isPrimitive: false, isDeclared: true }
      ] },
      { tag: book, isExtensionElement: false, attributes: [ { name: 'lang' } ], body: { name: 'title' }, children: [] }
    ]);

    const moddle = new BpmnModdle({ x: createDescriptor(alias) }); // moddle changes what it is given
    const { xml } = await moddle.toXML(moddle.create('x:BookShelf', {
      id: '1', owner: 'A', content: [ moddle.create('x:RareBook', { lang: 'en', title: 'T' }) ]
    }));
    expect(xml).toContain(
      `<x:${shelf} xmlns:x="${descriptor.uri}" id="1"><x:owner>A</x:owner><x:${book} lang="en">T</x:${book}></x:${shelf}>`
    );

    // The schema and the reference page say the same.
    const { xsd } = generateXsd(descriptor);
    for (const line of [ `<xsd:element name="${shelf}"`, `<xsd:element ref="x:${book}"/>`, '<xsd:element name="owner" type="xsd:string"/>' ]) {
      expect(xsd).toContain(line);
    }
    const page = renderNamespacePage(descriptor);
    expect(page.match(/^### .+$/gm)).toEqual([ `### \`x:${shelf}\``, `### \`x:${book}\`` ]);
    for (const row of [
      '| `id` | attribute `@id` | `String` | 0..1 |',
      '| `owner` | child `<x:owner>` | `String` | 0..1 |',
      `| \`content\` | child \`<x:${book}>\` | \`RareBook\` | 0..n |`,
      '| `title` | text of the element | `String` | 0..1 |'
    ]) {
      expect(page).toContain(row);
    }
  });
});
