// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/properties-panel/properties-panel.css', import.meta.url), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [ ...css.matchAll(/([^{}]+)\{([^{}]*)\}/g) ].map(([ , selector, body ]) => ({ selector: selector.trim(), body }));
const valuesOf = (property) => rules.flatMap(({ selector, body }) =>
  [ ...body.matchAll(new RegExp(`(?:^|[;\\s])${property}\\s*:\\s*([^;]+)`, 'g')) ].map(([ , value ]) => [ selector, value.trim() ]));

describe('stylesheet of the properties panel', () => {
  // Relative sizes add up in nested elements; the host sets the size on every element.
  it('uses the text sizes of the host only', () => {
    const own = valuesOf('font-size').filter(([ , value ]) => !/^(inherit|var\(--fm-size-(text|input|tag)\))$/.test(value));
    expect(own).toEqual([ [ '.fhir-mapping .fm-icon-button', '16px' ] ]);
  });

  it('lets a text size reach the elements inside, whichever stylesheet is loaded first', () => {
    // `.bio-properties-panel *` of the host has one class; these need two.
    expect(valuesOf('font-size')).toContainEqual([ '.bio-properties-panel .fhir-mapping *', 'inherit' ]);
    expect(valuesOf('font-size')).toContainEqual([ '.fhir-mapping,\n.bio-properties-panel .fhir-mapping', 'var(--fm-size-text)' ]);
  });

  // The scroll container of the host hides what is wider than the panel.
  it('breaks long names everywhere in the group', () => {
    expect(valuesOf('overflow-wrap')).toEqual([ [ '.fhir-mapping', 'anywhere' ] ]);
  });

  it('draws solid lines only, like the host', () => {
    expect(css).not.toMatch(/\b(dashed|dotted)\b/);
  });
});
