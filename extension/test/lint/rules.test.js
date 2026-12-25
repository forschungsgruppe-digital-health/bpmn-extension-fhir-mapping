import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { isUriReference } from '../../src/concept-map/mapping-target.js';
import * as vocabulary from '../../src/concept-map/vocabulary.js';
import { MAPPING_ROLES, hasMappingRole, toRoleCode } from '../../src/core/roles.js';
import { SUPPORTED_FHIR_VERSIONS } from '../../src/fhir/index.js';
import { isValidMappingId } from '../../src/services/MappingHelper.js';
import { addMapping } from '../../src/services/MappingModeling.js';
import { readReleaseFacts } from '../helpers/fhir-fixtures.js';
import { getTerminologyAnnotations } from '../../src/properties-panel/terminology-annotations.js';
import { MT_NS, createModdle, findById, setup } from '../helpers/moddle.js';

const require = createRequire(import.meta.url);
const pluginDir = '../../lint/bpmnlint-plugin-fhir-mapping';
const plugin = require(`${pluginDir}/index.js`);
const pluginVocabulary = require(`${pluginDir}/lib/vocabulary.js`);
const rule = name => require(`${pluginDir}/rules/${name}.js`);
const RULES = Object.keys(plugin.configs.recommended.rules);

const SYSTEM = vocabulary.BPMN_ELEMENT_TYPE_SYSTEM;
const PROFILE = 'https://example.invalid/fhir/StructureDefinition/p';
const EXTENSION = 'https://example.invalid/fhir/StructureDefinition/e';

// ── FHIR XML ─────────────────────────────────────────────

const property = (code, value) => `
  <extension url="${vocabulary.EXTENSION_URLS.targetProperty}">
    <extension url="code"><valueCode value="${code}"/></extension>
    <extension url="value">${value}</extension>
  </extension>`;
const role = (code, system = vocabulary.ROLE_SYSTEM) =>
  property('role', `<valueCoding><system value="${system}"/><code value="${code}"/></valueCoding>`);
const product = (path, value) => `<product><property value="${path}"/><value value="${value}"/></product>`;

/** A mapping; `content` replaces what follows the extensions. */
const target = ({
  id = 'fm-map-1', extensions = '', rows = '',
  content = `<code value="Observation"/><equivalence value="relatedto"/>${rows}`
} = {}) => `<target${id === undefined ? '' : ` id="${id}"`}>${extensions}${content}</target>`;

const group = (targets = target(), {
  source = SYSTEM, code = 'bpmn:Task', system = 'http://hl7.org/fhir/resource-types', version = '4.0.1'
} = {}) => `
  <group>
    <source value="${source}"/>
    ${system ? `<target value="${system}"/>` : ''}
    ${version ? `<targetVersion value="${version}"/>` : ''}
    <element><code value="${code}"/>${targets}</element>
  </group>`;

const conceptMap = (groups = group(), head = '<status value="draft"/>') =>
  `<ConceptMap xmlns="http://hl7.org/fhir">${head}${groups}</ConceptMap>`;

/** The same XML with a prefix on every element. */
const withPrefix = (xml, prefix = 'f') => xml
  .replace('xmlns=', `xmlns:${prefix}=`)
  .replace(/<(\/?)([A-Za-z])/g, `<$1${prefix}:$2`);

/** Parse BPMN elements that carry extension elements, given as `{ id: xml }`. */
async function parse(content, { tag = 'task', namespaces = '' } = {}) {
  const elements = Object.entries(content).map(([id, xml]) =>
    `<bpmn:${tag} id="${id}"><bpmn:extensionElements>${xml}</bpmn:extensionElements></bpmn:${tag}>`);
  const { rootElement, warnings } = await createModdle().fromXML(`<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ${namespaces}
  id="Definitions_1" targetNamespace="https://example.invalid/bpmn">
  <bpmn:process id="Process_1">${elements.join('')}</bpmn:process>
</bpmn:definitions>`);
  expect(warnings).toEqual([]);
  return Object.keys(content).map(id => findById(rootElement, id));
}

/** Messages of a rule for one element as `[ id, message ]`, or for several nodes. */
function run(name, nodes) {
  const reports = [];
  const instance = rule(name)();
  for (const node of nodes) instance.check(node, { report: (...args) => reports.push(args) });
  return reports;
}

/** Messages of a rule for a task with the given extension elements. */
async function lint(name, xml, options) {
  const reports = run(name, await parse({ Task_1: xml }, options));
  expect(reports.every(([id]) => id === 'Task_1')).toBe(true);
  return reports.map(([, message]) => message);
}

/** Messages of all rules, by rule. */
async function lintAll(xml, options) {
  const nodes = await parse({ Task_1: xml }, options);
  return Object.fromEntries(RULES
    .map(name => [name, run(name, nodes).map(([, message]) => message)])
    .filter(([, messages]) => messages.length));
}

// ── all rules ────────────────────────────────────────────

describe('bpmnlint-plugin-fhir-mapping', () => {
  it('enables every shipped rule as an error in the recommended config', () => {
    expect(plugin.configs.recommended.rules).toEqual({
      'mapping-structure': 'error',
      'mapping-requires-id': 'error',
      'mapping-requires-target': 'error',
      'mapping-role-known': 'error',
      'element-mapping-requires-path': 'error',
      'fhir-extension-requires-url': 'error',
      'annotation-reference-resolves': 'error'
    });
    for (const name of RULES) expect(typeof rule(name)().check, name).toBe('function');
  });

  it('uses the names of the extension', () => {
    expect(pluginVocabulary).toMatchObject({
      FHIR_NAMESPACE: vocabulary.FHIR_NAMESPACE,
      BPMN_ELEMENT_TYPE_SYSTEM: vocabulary.BPMN_ELEMENT_TYPE_SYSTEM,
      TARGET_PROPERTY_URL: vocabulary.EXTENSION_URLS.targetProperty,
      ELEMENT_SOURCE_URL: vocabulary.EXTENSION_URLS.elementSource,
      ROLE_SYSTEM: vocabulary.ROLE_SYSTEM
    });
    expect(pluginVocabulary.ROLES).toEqual(Object.fromEntries(MAPPING_ROLES.map(name => [toRoleCode(name), name])));
    for (const version of ['', ...SUPPORTED_FHIR_VERSIONS, 'R4', 'R4B', 'R5', '3.0.2', '6.0.0-ballot3', 'R6', '10.0.0', 'latest']) {
      expect(pluginVocabulary.getTargetSystem(version), version).toBe(vocabulary.getTargetSystem(version));
    }
  });

  it('takes the same texts for a mapping id', () => {
    const characters = Array.from({ length: 0x10000 }, (_, code) => String.fromCharCode(code));
    const texts = ['', 'fm-map-1', ...characters.flatMap(character => [character, `a${character}`, `${character}a`])];
    const accepted = texts.filter(isValidMappingId);
    // Letters, digits, ".", "_" and "-": 65 characters.
    expect(accepted).toHaveLength(1 + 3 * 65);
    expect(texts.filter(text => pluginVocabulary.MAPPING_ID_PATTERN.test(text))).toEqual(accepted);
  });

  it('takes the same texts for a URI', () => {
    // Every text of up to four of these characters.
    const characters = ['a', '1', ':', '/', '#', '?', '%', ' ', '[', '|'];
    let texts = [''];
    for (let length = 0; length < 4; length += 1) texts = [...new Set([...texts, ...texts.flatMap(text => characters.map(character => text + character))])];
    for (const text of texts) expect(pluginVocabulary.isUriReference(text), text).toBe(isUriReference(text));
  });

  it('knows the elements of a ConceptMap in the order of FHIR R4', () => {
    const facts = readReleaseFacts('4.0.1');
    const paths = {
      ConceptMap: 'ConceptMap',
      group: 'ConceptMap.group',
      element: 'ConceptMap.group.element',
      target: 'ConceptMap.group.element.target',
      dependsOn: 'ConceptMap.group.element.target.dependsOn',
      product: facts.getXmlElements('ConceptMap.group.element.target').get('product')
    };
    expect(Object.keys(pluginVocabulary.CONCEPT_MAP)).toEqual(Object.keys(paths));
    for (const [level, { elements, repeatable, required }] of Object.entries(pluginVocabulary.CONCEPT_MAP)) {
      const children = [...facts.getXmlElements(paths[level])].filter(([, type]) => type !== '@').map(([name]) => name);
      expect(elements, level).toEqual(children);
      expect(repeatable, level)
        .toEqual(children.filter(name => facts.getElement(`${paths[level]}.${name}`)?.repeats));
      expect(children, level).toEqual(expect.arrayContaining(required));
    }
  });

  it('accepts a ConceptMap, with whatever prefix and place of the namespace declaration', async () => {
    const xml = conceptMap(group(target({ extensions: role('out'), rows: product('Observation.status', 'final') })));
    expect(await lintAll(xml)).toEqual({});
    expect(await lintAll(withPrefix(xml))).toEqual({});
    expect(await lintAll(withPrefix(xml).replace(/ xmlns:f="[^"]+"/, ''), { namespaces: 'xmlns:f="http://hl7.org/fhir"' }))
      .toEqual({});
  });

  it('finds the problems of a ConceptMap with another prefix', async () => {
    const wrong = conceptMap(group(target({ id: 'my id', extensions: role('writes'), content: product('Observation. status', '') })));
    const expected = {
      'mapping-structure': [
        'FHIR mapping "my id" requires "equivalence"', 'A "product" of FHIR mapping "my id" requires "value"'
      ],
      'mapping-requires-id': [expect.stringContaining('"my id"')],
      'mapping-requires-target': [expect.stringContaining('"my id"')],
      'mapping-role-known': [expect.stringContaining('"writes"')],
      'element-mapping-requires-path': [expect.stringContaining('"Observation. status"')]
    };
    expect(await lintAll(wrong)).toEqual(expected);
    expect(await lintAll(withPrefix(wrong))).toEqual(expected);
    // bpmn-moddle leaves the namespace of the second one unresolved
    const foreign = '<Basic xmlns="http://hl7.org/fhir"/>';
    expect(await lintAll(foreign + withPrefix(wrong))).toEqual(expected);
  });

  it.each(RULES)('%s ignores nodes without mappings and foreign extension elements', async (name) => {
    // a mapping that breaks every rule, as long as the ConceptMap is one of this extension
    const broken = target({
      id: 'my id', extensions: role('writes'),
      content: '<product/><product><property value="Observation.extension.url"/></product>'
        + `<product><property value="Observation.code"/><value><extension url="${vocabulary.EXTENSION_URLS.elementSource}">`
        + '<valueUri value="#mt-missing"/></extension></value></product>'
    });
    const ours = conceptMap(group(broken), '');
    expect(run(name, await parse({ Task_1: ours })).length).toBeGreaterThan(0);

    const nodes = await parse({
      Empty: '',
      Terminology: '<mt:annotations xmlns:mt="https://example.invalid/mt"><mt:annotation/></mt:annotations>',
      WithoutSource: ours.replace(/<source [^>]+>/, ''),
      OtherSource: conceptMap(group(broken, { source: 'http://loinc.org' }), ''),
      OtherNamespace: ours.replace('http://hl7.org/fhir', 'https://example.invalid/fhir'),
      WithoutNamespace: ours.replace(' xmlns="http://hl7.org/fhir"', ''),
      OtherResource: ours.replaceAll('ConceptMap', 'Basic')
    });
    expect(run(name, [
      { $type: 'bpmn:Task', id: 'Task_1' },
      { $type: 'bpmn:Task', id: 'Task_2', extensionElements: {} },
      ...nodes
    ])).toEqual([]);
  });

  it('leaves a group with another source alone, also in a ConceptMap with mappings', async () => {
    const other = '<group><source value="http://loinc.org"/><element><target><product/></target></element></group>';
    expect(await lintAll(conceptMap(other + group()))).toEqual({});
  });
});

describe('a ConceptMap written by addMapping()', () => {
  const COMPLETE = {
    label: 'Synthetic & "quoted" label',
    packageName: 'example.synthetic.lab',
    packageVersion: '0.0.1',
    extensions: [
      { url: EXTENSION, label: 'Synthetic extension', packageName: 'example.synthetic.ext', packageVersion: '1.0.0' },
      { url: `${EXTENSION}2` }
    ],
    elements: [
      { path: 'Observation.status', value: 'final' },
      { path: 'Observation.code', annotationRef: 'mt-ann-1' },
      { path: 'Observation.category.coding', system: 'https://example.invalid/fhir/CodeSystem/c', value: 'laboratory' },
      { path: 'Observation.value[x]', valueType: 'Quantity' },
      { path: 'Observation.effective.ofType(dateTime)', value: '2026-01-01' },
      { path: 'Observation.basedOn' },
      // About these elements, not the profile and the extensions of the mapping.
      { path: 'Observation.meta.profile' },
      { path: 'Observation.extension.url' },
      { path: 'Observation.extension.url', annotationRef: 'mt-ann-1' }
    ]
  };

  it.each([
    ['a resource type', { resourceType: 'Observation' }],
    ['a profile', { profile: PROFILE }],
    ['a resource type and a profile', { resourceType: 'Observation', profile: PROFILE, fhirVersion: 'R4' }],
    ['an extension without resource type', { profile: PROFILE, extensions: [{ url: EXTENSION }] }],
    ['everything', { resourceType: 'Observation', profile: PROFILE, role: 'input', ...COMPLETE }],
    ['several FHIR versions', [
      { resourceType: 'Observation', role: 'output', fhirVersion: '4.0.1', ...COMPLETE },
      { resourceType: 'Observation', fhirVersion: '4.3.0' },
      { resourceType: 'Observation', role: 'input', fhirVersion: 'R5', ...COMPLETE },
      { resourceType: 'Observation', fhirVersion: '6.0.0-ballot3' },
      { resourceType: 'Observation' }
    ]]
  ])('passes every rule for %s, in the model and in the file', async (_, data) => {
    // With the annotation the element statements of COMPLETE refer to.
    const { element, ctx, bo, moddle } = setup({ withTerminology: true });
    bo.extensionElements = moddle.create('bpmn:ExtensionElements', {
      values: [moddle.create('mt:Annotations', { values: [moddle.create('mt:Annotation', { id: 'mt-ann-1', text: 'Synthetic' })] })]
    });
    addMapping(element, data, ctx);
    addMapping(element, data, ctx);
    for (const name of RULES) expect(run(name, [bo]), name).toEqual([]);

    const definitions = moddle.create('bpmn:Definitions', {
      targetNamespace: 'https://example.invalid/bpmn',
      rootElements: [moddle.create('bpmn:Process', { id: 'Process_1', flowElements: [bo] })]
    });
    const { xml } = await moddle.toXML(definitions);
    const { rootElement } = await createModdle().fromXML(xml);
    const read = findById(rootElement, bo.id);
    // Read without the descriptor of the terminology extension, as bpmnlint does here.
    expect(read.extensionElements.values.map(value => value.$type.split(':').pop())).toEqual(['annotations', 'ConceptMap']);
    for (const name of RULES) expect(run(name, [read]), name).toEqual([]);
  });
});

// ── single rules ─────────────────────────────────────────

describe('mapping-structure', () => {
  const RULE = 'mapping-structure';

  it('accepts everything FHIR R4 allows', async () => {
    const extension = `<extension url="${EXTENSION}"><valueString value="x"/></extension>`;
    const row = `<property value="Observation.code"/><system value="http://loinc.org"/><value value="1"/><display value="x"/>`;
    expect(await lint(RULE, conceptMap(`
      <group id="g">${extension}<source value="${SYSTEM}"/><sourceVersion value="1"/>
        <target value="http://hl7.org/fhir/resource-types"/><targetVersion value="4.0.1"/>
        <element id="e"><code value="bpmn:Task"/><display value="Task"/>
          <target id="a">${extension}${extension}<code value="Observation"/><display value="x"/><equivalence value="wider"/>
            <comment value="x"/><dependsOn>${row}</dependsOn><dependsOn>${row}</dependsOn>
            <product>${extension}${row}</product><product>${row}</product></target>
          <target id="b"><equivalence value="unmatched"/></target>
        </element>
        <element><code value="bpmn:Task"/></element>
        <unmapped><anything/></unmapped>
      </group>${group()}`, `
      <id value="x"/><text><status value="empty"/></text><contained><Basic/></contained><contained><Basic/></contained>
      ${extension}<url value="${PROFILE}"/><title value="x"/><status value="active"/><description value="x"/>
      <sourceUri value="${PROFILE}"/>`))).toEqual([]);
  });

  it('reports elements FHIR R4 does not have, for example those of R5', async () => {
    expect(await lint(RULE, conceptMap(group(`
      <target id="a"><code value="Observation"/><relationship value="related-to"/>
        <property><code value="role"/></property><property><code value="label"/></property></target>`),
    '<versionAlgorithmString value="semver"/><status value="draft"/>'))).toEqual([
      'The ConceptMap of the FHIR mappings must not contain "versionAlgorithmString": FHIR R4 has no such element there',
      'FHIR mapping "a" must not contain "relationship": FHIR R4 has no such element there',
      'FHIR mapping "a" must not contain "property": FHIR R4 has no such element there',
      'FHIR mapping "a" requires "equivalence"'
    ]);
  });

  it('reports an element of another namespace, also one with a name FHIR has', async () => {
    expect(await lint(RULE, conceptMap(group(target({
      rows: '<x:comment xmlns:x="https://example.invalid/x" value="x"/>'
    }))))).toEqual(['FHIR mapping "fm-map-1" must not contain "comment": FHIR R4 has no such element there']);
  });

  it('reports elements in the wrong order and names the place', async () => {
    expect(await lint(RULE, conceptMap(`
      <group><target value="http://hl7.org/fhir/resource-types"/><source value="${SYSTEM}"/>
        <element><target id="a"><equivalence value="relatedto"/><code value="Observation"/>
          <product><value value="final"/><property value="Observation.status"/></product></target>
          <code value="bpmn:Task"/></element></group><status value="draft"/>`, ''))).toEqual([
      'The ConceptMap of the FHIR mappings must have "status" before "group"',
      'A "group" of the FHIR mappings must have "source" before "target"',
      'An "element" of the FHIR mappings must have "code" before "target"',
      'FHIR mapping "a" must have "code" before "equivalence"',
      'A "product" of FHIR mapping "a" must have "property" before "value"'
    ]);
  });

  it('reports each problem once, however many elements it concerns', async () => {
    const extension = `<extension url="${EXTENSION}"/>`;
    expect(await lint(RULE, conceptMap(group(target({
      content: `<code value="Observation"/>${extension}${extension}<equivalence value="relatedto"/>`
    }))))).toEqual(['FHIR mapping "fm-map-1" must have "extension" before "code"']);
  });

  it('reports elements that are repeated where FHIR R4 allows one', async () => {
    expect(await lint(RULE, conceptMap(group(target({
      content: '<code value="Observation"/><code value="Condition"/><equivalence value="relatedto"/><equivalence value="equal"/>'
        + '<product><property value="Observation.status"/><value value="a"/><value value="b"/></product>'
    })), '<status value="draft"/><status value="active"/>'))).toEqual([
      'The ConceptMap of the FHIR mappings must not contain "status" more than once',
      'FHIR mapping "fm-map-1" must not contain "code" more than once',
      'FHIR mapping "fm-map-1" must not contain "equivalence" more than once',
      'A "product" of FHIR mapping "fm-map-1" must not contain "value" more than once'
    ]);
  });

  it('reports a property this extension reads once, and leaves others alone', async () => {
    const text = (code, value) => property(code, `<valueString value="${value}"/>`);
    const lintProperties = content => lint(RULE, conceptMap(group(target({
      content: `${content}<code value="Observation"/><equivalence value="relatedto"/>`
    }))));
    expect(await lintProperties(role('in') + role('out') + text('label', 'A') + text('label', 'B') + text('package', 'a#1') + text('package', 'b#1'))).toEqual([
      'FHIR mapping "fm-map-1" must not have the property "role" more than once',
      'FHIR mapping "fm-map-1" must not have the property "label" more than once',
      'FHIR mapping "fm-map-1" must not have the property "package" more than once'
    ]);
    expect(await lintProperties(['extension-package', 'other'].map(code => text(code, 'a 1') + text(code, 'b 2')).join(''))).toEqual([]);
  });

  it('reports a code system and a reference to an annotation that are not URIs', async () => {
    const row = (system, source) => `<product><property value="Observation.code"/><system value="${system}"/><value>
      <extension url="${vocabulary.EXTENSION_URLS.elementSource}"><valueUri value="${source}"/></extension></value></product>`;
    expect(await lint(RULE, conceptMap(group(target({ rows: row('https://example.invalid/cs|1.0', '#mt-ann-1') }))))).toEqual([]);
    expect(await lint(RULE, conceptMap(group(target({ rows: row('https://example.invalid/cs|Version 1', '#my ann') }))))).toEqual([
      'A "product" of FHIR mapping "fm-map-1" contains "https://example.invalid/cs|Version 1", which is not a valid URI',
      'A "product" of FHIR mapping "fm-map-1" contains "#my ann", which is not a valid URI'
    ]);
  });

  it('reports what is missing or empty, and accepts an extension in the place of a value', async () => {
    const absent = `<value><extension url="${vocabulary.EXTENSION_URLS.dataAbsentReason}"><valueCode value="unknown"/></extension></value>`;
    expect(await lint(RULE, conceptMap(`
      <group><source value="${SYSTEM}"/></group>
      ${group(target({ content: `<code value="Observation"/><equivalence/>
        <dependsOn/>
        <product><property value="Observation.status"/></product>
        <product><property value="Observation.code"/><value value=""/></product>
        <product><property value="Observation.subject"/>${absent}</product>` }))}`, ''))).toEqual([
      'The ConceptMap of the FHIR mappings requires "status"',
      'A "group" of the FHIR mappings requires "element"',
      'FHIR mapping "fm-map-1" requires "equivalence"',
      'A "dependsOn" of FHIR mapping "fm-map-1" requires "property"',
      'A "dependsOn" of FHIR mapping "fm-map-1" requires "value"',
      'A "product" of FHIR mapping "fm-map-1" requires "value"',
      'A "product" of FHIR mapping "fm-map-1" requires "value"'
    ]);
  });

  it('leaves a missing path and a missing URL to the rules that are about them', async () => {
    expect(await lintAll(conceptMap(group(target({
      rows: '<product><value value="final"/></product><product><property value="Observation.extension.url"/></product>'
    }))))).toEqual({
      'element-mapping-requires-path': [expect.any(String)],
      'fhir-extension-requires-url': [expect.any(String)]
    });
  });

  it('reports a ConceptMap that is stated for another BPMN element type', async () => {
    const expected = 'An "element" of the FHIR mappings requires the "code" "bpmn:Task", the type of this BPMN element';
    for (const code of ['bpmn:UserTask', 'Task', '']) {
      expect(await lint(RULE, conceptMap(group(target(), { code }))), code).toEqual([expected]);
    }
    expect(await lint(RULE, conceptMap(group(target(), { code: 'bpmn:DataObjectReference' })), { tag: 'dataObjectReference' }))
      .toEqual([]);
  });
});

describe('mapping-requires-id', () => {
  const RULE = 'mapping-requires-id';
  const targets = ids => conceptMap(group(ids.map(id => target({ id })).join('')));

  it('accepts well-formed ids', async () => {
    expect(await lint(RULE, targets(['fm-map-1', 'Custom_Id.2']))).toEqual([]);
  });

  it('reports mappings without a valid id', async () => {
    const problem = 'requires a valid "id": letters, digits, ".", "_" and "-"';
    expect(await lint(RULE, conceptMap(group(
      target({ id: 'invalid id' }) + target({ id: '' }) + '<target><code value="Observation"/></target>'
    )))).toEqual([`FHIR mapping "invalid id" ${problem}`, `FHIR mapping ${problem}`, `FHIR mapping ${problem}`]);
  });

  it('reports ids with surrounding whitespace, which the helpers cannot address', async () => {
    expect(await lint(RULE, targets([' a ', 'a ', '&#9;a', 'a']))).toHaveLength(3);
  });

  it('reports duplicate ids on one element, across groups and ConceptMaps, but allows reuse across elements', async () => {
    const expected = 'FHIR mapping "fm-map-1" has the same "id" as another mapping of this element; change one of them';
    const nodes = await parse({
      Task_1: targets(['fm-map-1', 'fm-map-1']),
      Task_2: conceptMap(group() + group(target(), { version: '4.3.0' })),
      Task_3: conceptMap() + conceptMap(),
      Task_4: conceptMap()
    });
    expect(run(RULE, nodes)).toEqual([['Task_1', expected], ['Task_2', expected], ['Task_3', expected]]);
  });
});

describe('mapping-requires-target', () => {
  const RULE = 'mapping-requires-target';
  const equivalence = '<equivalence value="relatedto"/>';

  it('accepts a resource type, a profile, or both', async () => {
    expect(await lint(RULE, conceptMap(group([
      target({ id: 'a' }),
      target({ id: 'b', content: equivalence + product('Resource.meta.profile', PROFILE) }),
      target({ id: 'c', rows: product('Observation.meta.profile', PROFILE) })
    ].join(''))))).toEqual([]);
  });

  it('reports a second profile, which would be read as a statement about the element', async () => {
    const rows = [`${PROFILE}1`, `${PROFILE}2`].map(url => product('Observation.meta.profile', url)).join('');
    expect(await lint(RULE, conceptMap(group(target({ rows }))))).toEqual([
      'FHIR mapping "fm-map-1" must not state more than one profile; add a mapping for each'
    ]);
  });

  it('reports a mapping without target', async () => {
    expect(await lint(RULE, conceptMap(group([
      target({ id: 'a', content: `<code value=" "/>${equivalence}${product('Observation.meta.profile', '')}` }),
      target({ id: 'b', content: equivalence + product('Observation.status', 'final') }),
      `<target>${equivalence}</target>`,
      // Bound to an annotation, it is about the element and does not name the profile.
      target({ id: 'd', content: `${equivalence}<product><property value="Observation.meta.profile"/><value value="${PROFILE}">
        <extension url="${vocabulary.EXTENSION_URLS.elementSource}"><valueUri value="#mt-ann-1"/></extension></value></product>` })
    ].join(''))))).toEqual([
      'FHIR mapping "a" requires a resource type ("code") or a profile',
      'FHIR mapping "b" requires a resource type ("code") or a profile',
      'FHIR mapping requires a resource type ("code") or a profile',
      'FHIR mapping "d" requires a resource type ("code") or a profile'
    ]);
  });

  it('reports a group whose target does not fit the FHIR version, once per group', async () => {
    const groups = [
      group(target({ id: 'a' }) + target({ id: 'b' }), { version: '5.0.0' }),
      group(target({ id: 'c' }), { system: 'http://hl7.org/fhir/fhir-types' }),
      group(target({ id: 'd' }), { system: '', version: '' }),
      group(target({ id: 'e' }), { system: 'http://hl7.org/fhir/fhir-types', version: '5.0.0' })
    ];
    expect(await lint(RULE, conceptMap(groups.join('')))).toEqual([
      'The group of FHIR mapping "a" requires the "target" "http://hl7.org/fhir/fhir-types" for FHIR 5.0.0',
      'The group of FHIR mapping "c" requires the "target" "http://hl7.org/fhir/resource-types" for FHIR 4.0.1',
      'The group of FHIR mapping "d" requires the "target" "http://hl7.org/fhir/resource-types" for a mapping without FHIR version'
    ]);
  });
});

describe('mapping-role-known', () => {
  const RULE = 'mapping-role-known';
  const withRoles = roles => conceptMap(group(roles
    .map((extensions, index) => target({ id: `m-${index}`, extensions })).join('')));

  it.each(['task', 'subProcess', 'callActivity', 'startEvent', 'boundaryEvent'])('accepts the roles at a %s', async (tag) => {
    const nodes = await parse({ Node_1: withRoles([role('in'), role('out'), '']) }, { tag });
    expect(nodes.map(hasMappingRole)).toEqual([true]);
    expect(run(RULE, nodes)).toEqual([]);
  });

  it('does not read other properties and extensions as a role', async () => {
    const other = `<extension url="${EXTENSION}"><extension url="code"><valueCode value="role"/></extension></extension>`;
    expect(await lint(RULE, withRoles([property('label', '<valueString value="writes"/>') + other]))).toEqual([]);
  });

  it('reports any other code', async () => {
    const expected = '(expected "in" for input or "out" for output)';
    expect(await lint(RULE, withRoles([role('writes'), role('IN'), role(''), property('role', '')]))).toEqual([
      `FHIR mapping "m-0" has an unknown role "writes" ${expected}`,
      `FHIR mapping "m-1" has an unknown role "IN" ${expected}`,
      `FHIR mapping "m-2" has an unknown role "" ${expected}`,
      `FHIR mapping "m-3" has an unknown role "" ${expected}`
    ]);
  });

  it('reports a code of another system, or of none', async () => {
    const expected = 'requires the "system" "http://hl7.org/fhir/operation-parameter-use" for its role';
    expect(await lint(RULE, withRoles([role('in', 'http://loinc.org'), property('role', '<valueString value="in"/>')])))
      .toEqual([`FHIR mapping "m-0" ${expected}`, `FHIR mapping "m-1" ${expected}`]);
  });

  it.each(['dataObjectReference', 'dataStoreReference', 'exclusiveGateway'])('reports a role at a %s', async (tag) => {
    const nodes = await parse({ Node_1: withRoles([role('in'), role('writes'), '']) }, { tag });
    expect(nodes.map(hasMappingRole)).toEqual([false]);
    expect(run(RULE, nodes)).toEqual([
      ['Node_1', 'FHIR mapping "m-0" has a role, but only activities and events can have one; remove it'],
      ['Node_1', 'FHIR mapping "m-1" has a role, but only activities and events can have one; remove it']
    ]);
  });
});

describe('element-mapping-requires-path', () => {
  const RULE = 'element-mapping-requires-path';

  it('accepts element mappings with a path and mappings without elements', async () => {
    expect(await lint(RULE, conceptMap(group(target({ id: 'a' }) + target({
      id: 'b', rows: product('Observation.code', 'x') + product('Observation.value.ofType(Quantity)', '1')
    }))))).toEqual([]);
  });

  it('reports each element mapping without a path, or with one that names no element', async () => {
    expect(await lint(RULE, conceptMap(group(target({ rows: [
      '<product><value value="final"/></product>',
      product('   ', 'x'),
      product('Observation. status', 'final'),
      product('Patient.name[0].family', 'x'),
      product("Patient.extension('https://example.invalid/e').value", 'x'),
      product('Observation.value[x]', '1'),
      product('Observation.', '1'),
      product('Observation.code..ofType(Quantity)', '1'),
      product('Observation.status', 'final')
    ].join('') }))))).toEqual([
      'An element mapping of FHIR mapping "fm-map-1" requires a FHIR element path ("property")',
      'An element mapping of FHIR mapping "fm-map-1" requires a FHIR element path ("property")',
      'The element path "Observation. status" of FHIR mapping "fm-map-1" must not contain spaces, square brackets, "%", or ":" other than before a slice name',
      'The element path "Patient.name[0].family" of FHIR mapping "fm-map-1" must not contain spaces, square brackets, "%", or ":" other than before a slice name',
      `The element path "Patient.extension('https://example.invalid/e').value" of FHIR mapping "fm-map-1" must not contain spaces, square brackets, "%", or ":" other than before a slice name`,
      'The element path "Observation.value[x]" of FHIR mapping "fm-map-1" must not contain "[x]"; '
        + 'add ".ofType(<data type>)" to state the type',
      'The element path "Observation." of FHIR mapping "fm-map-1" must not end with a dot: it names no element',
      'The element path "Observation.code..ofType(Quantity)" of FHIR mapping "fm-map-1" must not end with a dot: it names no element'
    ]);
  });
});

describe('fhir-extension-requires-url', () => {
  const RULE = 'fhir-extension-requires-url';

  it('accepts extensions with a url', async () => {
    expect(await lint(RULE, conceptMap(group(target({ rows: product('Observation.extension.url', EXTENSION) }))))).toEqual([]);
  });

  it('reports an extension without a url', async () => {
    expect(await lint(RULE, conceptMap(group(target({
      rows: '<product><property value="Observation.extension.url"/><display value="No URL"/></product>'
        + product('DomainResource.extension.url', ' ')
    }))))).toEqual(Array(2).fill('A FHIR extension of FHIR mapping "fm-map-1" requires a URL ("value")'));
  });

  it('reports extensions and packages that would not be read as they are written', async () => {
    const lintRows = (urls, packages = []) => lint(RULE, conceptMap(group(target({
      extensions: packages.map(text => property('extension-package', `<valueString value="${text}"/>`)).join(''),
      rows: urls.map(url => product('Observation.extension.url', url)).join('')
    }))));
    expect(await lintRows([EXTENSION, `${EXTENSION}2`], [`${EXTENSION} example.a#1.0`, `${EXTENSION}2 @scope/example.b`])).toEqual([]);
    expect(await lintRows(['https://example.invalid/my ext', EXTENSION, EXTENSION, EXTENSION])).toEqual([
      'The URL "https://example.invalid/my ext" of a FHIR extension of FHIR mapping "fm-map-1" must not contain spaces',
      `FHIR mapping "fm-map-1" must not list the FHIR extension "${EXTENSION}" more than once`
    ]);
    const wrongPackage = text => `The property "extension-package" of FHIR mapping "fm-map-1" requires the URL of one of its FHIR extensions, a space and a package, not "${text}"`;
    const wrong = ['', EXTENSION, `${EXTENSION} my package#1`, `${EXTENSION}2 example.a#1`];
    expect(await lintRows([EXTENSION], wrong)).toEqual([
      ...wrong.map(wrongPackage), `FHIR mapping "fm-map-1" must not state the package of the FHIR extension "${EXTENSION}" more than once`
    ]);
  });
});

describe('annotation-reference-resolves', () => {
  const RULE = 'annotation-reference-resolves';
  const MT = { namespaces: `xmlns:mt="${MT_NS}"` };
  const bound = (path, source) => `<product><property value="${path}"/><value>
    <extension url="${vocabulary.EXTENSION_URLS.elementSource}"><valueUri value="${source}"/></extension></value></product>`;
  const annotations = (...ids) =>
    `<mt:annotations>${ids.map(id => `<mt:annotation id="${id}" text="Synthetic"/>`).join('')}</mt:annotations>`;
  const mapped = (...rows) => conceptMap(group(target({ rows: rows.join('') })));

  it('accepts references to annotations of the same element, and mappings without one', async () => {
    expect(await lint(RULE, annotations('mt-ann-1', 'mt-ann-2')
      + mapped(bound('Observation.code', '#mt-ann-2'), bound('Observation.category', '#mt-ann-1'), product('Observation.status', 'final')), MT))
      .toEqual([]);
    expect(await lint(RULE, mapped(product('Observation.status', 'final')))).toEqual([]);
    expect(await lint(RULE, annotations('mt-ann-1'), MT)).toEqual([]);
    // The container may come after the mappings, and there may be several.
    expect(await lint(RULE, mapped(bound('Observation.code', '#b')) + annotations('a') + annotations('b'), MT)).toEqual([]);
  });

  it('reports a reference to an annotation the element does not have', async () => {
    expect(await lint(RULE, annotations('mt-ann-1')
      + mapped(bound('Observation.code', '#mt-ann-1'), bound('Observation.category', '#mt-missing')), MT)).toEqual([
      'The element mapping "Observation.category" of FHIR mapping "fm-map-1" refers to the terminology annotation "mt-missing", which this element does not have'
    ]);
    // No annotation at all, and an id that differs in case.
    expect(await lint(RULE, mapped(bound('Observation.code', '#mt-ann-1')))).toHaveLength(1);
    expect(await lint(RULE, annotations('MT-ANN-1') + mapped(bound('Observation.code', '#mt-ann-1')), MT)).toHaveLength(1);
  });

  it('looks at the element of the mapping only', async () => {
    const [ first, second ] = await parse({
      Task_1: annotations('mt-ann-1'),
      Task_2: mapped(bound('Observation.code', '#mt-ann-1'))
    }, MT);
    expect(run(RULE, [ first, second ]).map(([ id ]) => id)).toEqual([ 'Task_2' ]);
  });

  it('reads a value source that is no reference to an annotation as what it is', async () => {
    // Another kind of source is not ours to judge; "#" alone is no reference (mapping-structure reports bad URIs).
    expect(await lint(RULE, mapped(bound('Observation.code', 'https://example.invalid/source'), bound('Observation.category', '#')))).toEqual([]);
  });

  it('leaves a ConceptMap of another tool alone', async () => {
    expect(await lint(RULE, conceptMap(group(target({ rows: bound('Observation.code', '#mt-missing') }), { source: 'https://example.invalid/other' }))))
      .toEqual([]);
  });

  it('finds the annotations as the panel does: any prefix, with and without the descriptor of that extension', async () => {
    const xml = (prefix) => `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:${prefix}="${MT_NS}"
        id="Definitions_1" targetNamespace="https://example.invalid/bpmn"><bpmn:process id="Process_1"><bpmn:task id="Task_1">
      <bpmn:extensionElements>
        <${prefix}:annotations><${prefix}:annotation id="mt-ann-1" text="Synthetic"/><${prefix}:annotation text="no id"/></${prefix}:annotations>
        ${mapped(bound('Observation.code', '#mt-ann-1'), bound('Observation.category', '#mt-missing'))}
      </bpmn:extensionElements></bpmn:task></bpmn:process></bpmn:definitions>`;
    for (const prefix of [ 'mt', 'terms' ]) {
      for (const withTerminology of [ false, true ]) {
        const { rootElement } = await createModdle({ withTerminology }).fromXML(xml(prefix));
        const task = findById(rootElement, 'Task_1');
        expect(getTerminologyAnnotations(task).map(annotation => annotation.id), `${prefix} ${withTerminology}`).toEqual([ 'mt-ann-1' ]);
        expect(run(RULE, [ task ]).map(([ , message ]) => message), `${prefix} ${withTerminology}`).toEqual([
          expect.stringContaining('"mt-missing"')
        ]);
      }
    }
  });

  it('accepts what addMapping() writes for an annotation of the element', async () => {
    const context = setup({ withTerminology: true });
    const { rootElement } = await context.moddle.fromXML(
      `<bpmn:task xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:mt="${MT_NS}" id="Task_1">
        <bpmn:extensionElements>${annotations('mt-ann-1')}</bpmn:extensionElements></bpmn:task>`, 'bpmn:Task');
    context.element.businessObject = rootElement;
    addMapping(context.element, {
      resourceType: 'Observation', fhirVersion: '4.0.1',
      elements: [ { path: 'Observation.code', annotationRef: 'mt-ann-1' }, { path: 'Observation.category', annotationRef: 'mt-gone' } ]
    }, context.ctx);
    expect(run(RULE, [ rootElement ]).map(([ , message ]) => message)).toEqual([ expect.stringContaining('"mt-gone"') ]);
  });
});
