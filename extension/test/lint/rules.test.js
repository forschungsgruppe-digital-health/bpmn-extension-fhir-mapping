import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { MAPPING_ROLES } from '../../src/core/roles.js';

const require = createRequire(import.meta.url);
const pluginDir = '../../lint/bpmnlint-plugin-fhir-mapping';
const plugin = require(`${pluginDir}/index.js`);
const rule = name => require(`${pluginDir}/rules/${name}.js`);

const mapping = (properties = {}) => ({ $type: 'fm:Mapping', id: 'fm-map-1', resourceType: 'Observation', ...properties });

/** Run a rule over nodes given as `{ nodeId: mappings[] }`. */
function lint(name, nodes) {
  const reports = [];
  const instance = rule(name)();
  const reporter = { report: (...args) => reports.push(args) };
  for (const [id, mappings] of Object.entries(nodes)) {
    instance.check({ id, extensionElements: { values: [{ $type: 'fm:Mappings', values: mappings }] } }, reporter);
  }
  return reports;
}

describe('bpmnlint-plugin-fhir-mapping', () => {
  it('enables every shipped rule as an error in the recommended config', () => {
    const rules = plugin.configs.recommended.rules;
    expect(rules).toEqual({
      'mapping-in-container': 'error',
      'mapping-requires-id': 'error',
      'mapping-requires-target': 'error',
      'mapping-role-known': 'error',
      'element-mapping-requires-path': 'error',
      'fhir-extension-requires-url': 'error'
    });
    for (const name of Object.keys(rules)) {
      expect(typeof rule(name)().check, name).toBe('function');
    }
  });

  it.each(Object.keys(plugin.configs.recommended.rules))(
    '%s ignores nodes without mappings and foreign extension elements',
    (name) => {
      const reports = [];
      const instance = rule(name)();
      const reporter = { report: (...args) => reports.push(args) };
      instance.check({ id: 'Task_1' }, reporter);
      instance.check({ id: 'Task_2', extensionElements: {} }, reporter);
      instance.check({
        id: 'Task_3',
        extensionElements: { values: [{ $type: 'mt:Annotations', values: [{ $type: 'mt:Annotation' }] }] }
      }, reporter);
      instance.check({ id: 'Task_4', extensionElements: { values: [{ $type: 'fm:Mappings' }] } }, reporter);
      expect(reports).toEqual([]);
    }
  );
});

describe('mapping-requires-id', () => {
  it('accepts well-formed ids', () => {
    expect(lint('mapping-requires-id', {
      Task_1: [mapping({ id: 'fm-map-1' }), mapping({ id: 'Custom_Id.2' })]
    })).toEqual([]);
  });

  it('reports mappings without a valid id', () => {
    const reports = lint('mapping-requires-id', {
      Task_1: [mapping({ id: 'invalid id' }), mapping({ id: '  ' }), mapping({ id: undefined })]
    });
    expect(reports).toHaveLength(3);
    expect(reports[0]).toEqual(['Task_1', 'fm:Mapping requires a non-empty valid "id" attribute']);
  });

  it('reports ids with surrounding whitespace, which the helpers cannot address', () => {
    const reports = lint('mapping-requires-id', {
      Task_1: [mapping({ id: ' a ' }), mapping({ id: 'a ' }), mapping({ id: '\ta' }), mapping({ id: 'a' })]
    });
    expect(reports).toEqual(Array(3).fill(['Task_1', 'fm:Mapping requires a non-empty valid "id" attribute']));
  });

  it('reports duplicate ids on one element but allows reuse across elements', () => {
    const reports = lint('mapping-requires-id', {
      Task_1: [mapping(), mapping()],
      Task_2: [mapping()]
    });
    expect(reports).toHaveLength(1);
    expect(reports[0][0]).toBe('Task_1');
    expect(reports[0][1]).toContain('Duplicate fm:Mapping "id" attribute "fm-map-1"');
  });
});

describe('mapping-requires-target', () => {
  it('accepts a resource type, a profile, or both', () => {
    expect(lint('mapping-requires-target', {
      Task_1: [
        mapping({ id: 'a' }),
        mapping({ id: 'b', resourceType: undefined, profile: 'https://example.invalid/fhir/StructureDefinition/p' }),
        mapping({ id: 'c', kind: 'profile', profile: 'https://example.invalid/fhir/StructureDefinition/p' }),
        mapping({ id: 'd', kind: 'resource' })
      ]
    })).toEqual([]);
  });

  it('reports a mapping without target', () => {
    const reports = lint('mapping-requires-target', {
      Task_1: [mapping({ resourceType: ' ', profile: '' }), mapping({ id: undefined, resourceType: undefined })]
    });
    expect(reports).toEqual([
      ['Task_1', 'fm:Mapping "fm-map-1" requires a "resourceType" or a "profile" attribute'],
      ['Task_1', 'fm:Mapping requires a "resourceType" or a "profile" attribute']
    ]);
  });

  it('reports an unknown kind and a profile kind without profile', () => {
    const reports = lint('mapping-requires-target', {
      Task_1: [mapping({ kind: 'extension' }), mapping({ kind: 'profile' })]
    });
    expect(reports).toHaveLength(2);
    expect(reports[0][1]).toContain('unknown "kind" "extension"');
    expect(reports[1][1]).toContain('of kind "profile" requires a "profile" attribute');
  });
});

describe('mapping-role-known', () => {
  it('accepts every role of the vocabulary and a mapping without role', () => {
    expect(MAPPING_ROLES).toHaveLength(7);
    expect(lint('mapping-role-known', {
      Task_1: [...MAPPING_ROLES, undefined, '', ' '].map((role, index) => mapping({ id: `m-${index}`, role }))
    })).toEqual([]);
  });

  it('reports any other value and names the vocabulary of the extension', () => {
    const reports = lint('mapping-role-known', {
      Task_1: [mapping({ role: 'writes' }), mapping({ id: undefined, role: 'Output' }), mapping({ role: 'output ' })]
    });
    const expected = `(expected ${MAPPING_ROLES.join(', ')})`;
    expect(reports).toEqual([
      ['Task_1', `fm:Mapping "fm-map-1" has an unknown "role" "writes" ${expected}`],
      ['Task_1', `fm:Mapping has an unknown "role" "Output" ${expected}`],
      ['Task_1', `fm:Mapping "fm-map-1" has an unknown "role" "output " ${expected}`]
    ]);
  });
});

describe('element-mapping-requires-path', () => {
  it('accepts element mappings with a path and mappings without elements', () => {
    expect(lint('element-mapping-requires-path', {
      Task_1: [
        mapping(),
        mapping({ elements: [{ $type: 'fm:ElementMapping', path: 'Observation.code', annotationRef: 'mt-ann-1' }] })
      ]
    })).toEqual([]);
  });

  it('reports each element mapping without a path', () => {
    const reports = lint('element-mapping-requires-path', {
      Task_1: [mapping({ elements: [
        { $type: 'fm:ElementMapping', value: 'final' },
        { $type: 'fm:ElementMapping', path: '   ' },
        { $type: 'fm:ElementMapping', path: 'Observation.status' }
      ] })]
    });
    expect(reports).toEqual([
      ['Task_1', 'fm:ElementMapping in fm:Mapping "fm-map-1" requires a non-empty "path" attribute'],
      ['Task_1', 'fm:ElementMapping in fm:Mapping "fm-map-1" requires a non-empty "path" attribute']
    ]);
  });
});

describe('fhir-extension-requires-url', () => {
  it('accepts extensions with a url', () => {
    expect(lint('fhir-extension-requires-url', {
      Task_1: [mapping({ extensions: [{ $type: 'fm:FhirExtension', url: 'https://example.invalid/fhir/StructureDefinition/e' }] })]
    })).toEqual([]);
  });

  it('reports an extension without a url', () => {
    const reports = lint('fhir-extension-requires-url', {
      Task_1: [mapping({ extensions: [{ $type: 'fm:FhirExtension', label: 'No URL' }] })]
    });
    expect(reports).toEqual([
      ['Task_1', 'fm:FhirExtension in fm:Mapping "fm-map-1" requires a non-empty "url" attribute']
    ]);
  });
});

describe('mapping-in-container', () => {
  const check = (values) => {
    const reports = [];
    rule('mapping-in-container')().check(
      { id: 'Task_1', extensionElements: { values } },
      { report: (...args) => reports.push(args) }
    );
    return reports;
  };

  it('accepts mappings nested in fm:Mappings, also in several containers', () => {
    expect(check([
      { $type: 'fm:Mappings', values: [mapping()] },
      { $type: 'mt:Annotations', values: [] },
      { $type: 'fm:Mappings', values: [mapping({ id: 'fm-map-2' })] }
    ])).toEqual([]);
  });

  it('reports fm: elements placed directly in extensionElements', () => {
    expect(check([
      mapping(),
      { $type: 'fm:FhirExtension', url: 'https://example.invalid/ext' },
      { $type: 'fm:ElementMapping', path: 'Observation.status' }
    ])).toEqual([
      ['Task_1', 'fm:Mapping must be nested in fm:Mappings, not placed directly in bpmn:extensionElements'],
      ['Task_1', 'fm:FhirExtension must be nested in fm:Mapping, not placed directly in bpmn:extensionElements'],
      ['Task_1', 'fm:ElementMapping must be nested in fm:Mapping, not placed directly in bpmn:extensionElements']
    ]);
  });

  it('is the only rule that sees a bare mapping', () => {
    const others = Object.keys(plugin.configs.recommended.rules).filter(name => name !== 'mapping-in-container');
    for (const name of others) {
      const reports = [];
      rule(name)().check(
        { id: 'Task_1', extensionElements: { values: [{ $type: 'fm:Mapping' }] } },
        { report: (...args) => reports.push(args) }
      );
      expect(reports, name).toEqual([]);
    }
  });
});
