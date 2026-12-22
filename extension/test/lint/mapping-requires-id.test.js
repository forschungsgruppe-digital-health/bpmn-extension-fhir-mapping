import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const mappingRequiresId = require(
  '../../lint/bpmnlint-plugin-fhir-mapping/rules/mapping-requires-id.js'
);

function lint(nodes) {
  const reports = [];
  const rule = mappingRequiresId();
  const reporter = { report: (...args) => reports.push(args) };
  for (const [id, mappings] of Object.entries(nodes)) {
    rule.check({
      id,
      extensionElements: { values: [{ $type: 'fm:Mappings', values: mappings }] }
    }, reporter);
  }
  return reports;
}

describe('mapping-requires-id', () => {
  it('accepts well-formed ids', () => {
    expect(lint({ Task_1: [
      { $type: 'fm:Mapping', id: 'fm-map-1' },
      { $type: 'fm:Mapping', id: 'Custom_Id.2' }
    ] })).toHaveLength(0);
  });

  it('reports mappings without a valid id', () => {
    const reports = lint({ Task_1: [
      { $type: 'fm:Mapping', id: 'invalid id' },
      { $type: 'fm:Mapping', id: '  ' },
      { $type: 'fm:Mapping' }
    ] });
    expect(reports).toHaveLength(3);
    expect(reports[0]).toEqual(['Task_1', 'fm:Mapping requires a non-empty valid "id" attribute']);
  });

  it('reports duplicate ids on one element but allows reuse across elements', () => {
    const reports = lint({
      Task_1: [{ $type: 'fm:Mapping', id: 'fm-map-1' }, { $type: 'fm:Mapping', id: 'fm-map-1' }],
      Task_2: [{ $type: 'fm:Mapping', id: 'fm-map-1' }]
    });
    expect(reports).toHaveLength(1);
    expect(reports[0][0]).toBe('Task_1');
    expect(reports[0][1]).toContain('Duplicate fm:Mapping "id" attribute "fm-map-1"');
  });

  it('ignores elements without mappings and foreign extension elements', () => {
    const reports = [];
    const rule = mappingRequiresId();
    const reporter = { report: (...args) => reports.push(args) };
    rule.check({ id: 'Task_1' }, reporter);
    rule.check({ id: 'Task_2', extensionElements: { values: [{ $type: 'mt:Annotations', values: [{ $type: 'mt:Annotation' }] }] } }, reporter);
    expect(reports).toHaveLength(0);
  });
});
