import { describe, expect, it } from 'vitest';
import descriptor from '../../src/moddle/fhir-mapping.json';
import { namespaceLocation, renderNamespacePage } from '../../../tools/generate-namespace-docs.mjs';

describe('namespace reference', () => {
  it('describes every type of the descriptor and says where the mappings are', () => {
    const page = renderNamespacePage(descriptor);
    expect(page).toContain(`| Namespace URI | \`${descriptor.uri}\` |`);
    expect(page.match(/^### .+$/gm)).toEqual(['### `fm:generatedComment`']);
    expect(page).toContain('This element declares no properties.');
    expect(page).toContain('`ConceptMap` in the namespace `http://hl7.org/fhir`');
  });

  it('lists attributes and children of a type', () => {
    const page = renderNamespacePage({ ...descriptor, types: [{ name: 'Item', superClass: ['Element'], properties: [
      { name: 'id', type: 'String', isAttr: true },
      { name: 'parts', type: 'Part', isMany: true }
    ] }] });
    expect(page).toContain('| `id` | attribute `@id` | `String` | 0..1 |');
    expect(page).toContain('| `parts` | child `<fm:part>` | `Part` | 0..n |');
  });

  it('refuses a namespace this repository does not publish', () => {
    expect(namespaceLocation(descriptor).formatVersion).toBe('v1');
    for (const uri of ['https://example.invalid/ns/fhir-mapping/v1', descriptor.uri.replace(/v1$/, 'latest')]) {
      expect(() => namespaceLocation({ ...descriptor, uri }), uri).toThrow(/descriptor uri must/);
    }
  });
});
