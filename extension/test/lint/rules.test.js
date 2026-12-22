import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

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
      'mapping-requires-id': 'error',
      'mapping-requires-target': 'error',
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
