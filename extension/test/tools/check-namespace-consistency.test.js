import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FHIR_NAMESPACE } from '../../src/concept-map/vocabulary.js';
import { checkNamespaceConsistency } from '../../../tools/check-namespace-consistency.mjs';
import { withGeneratedComment } from './helpers/generated-comment.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const files = [
  'extension/src/moddle/fhir-mapping.json',
  'schema/fhir-mapping.xsd',
  'README.md',
  'schema/README.md',
  'docs/ARCHITECTURE.md',
  'docs/adr/0002-namespace-prefix-and-moddle-shape.md',
  'docs/arc42/02_architecture_constraints.md'
];

describe('namespace consistency check', () => {
  let root;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'fhir-mapping-namespace-'));
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      cpSync(join(repoRoot, file), join(root, file));
    }
    cpSync(join(repoRoot, 'examples'), join(root, 'examples'), { recursive: true });
    cpSync(join(repoRoot, 'demo/src'), join(root, 'demo/src'), { recursive: true });
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const rewrite = (file, from, to) => {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(from, to));
  };

  /** Give an example a generated comment. */
  const comment = (file, options) => {
    const path = join(root, file);
    writeFileSync(path, withGeneratedComment(readFileSync(path, 'utf8'), options));
  };

  it('accepts the repository artifacts', () => {
    const { errors, conceptMaps } = checkNamespaceConsistency(root);
    expect(errors).toEqual([]);
    expect(conceptMaps).toBeGreaterThan(0);
  });

  it('accepts a generated comment', () => {
    comment('examples/valid/minimal-valid.bpmn');
    expect(checkNamespaceConsistency(root).errors).toEqual([]);
  });

  it('rejects a stale generated XSD namespace', () => {
    rewrite('schema/fhir-mapping.xsd', '/ns/fhir-mapping/v1', '/ns/fhir-mapping/v2');
    expect(checkNamespaceConsistency(root).errors[0]).toContain('targetNamespace');
  });

  it('rejects a BPMN file whose fm: prefix has a different namespace, or none', () => {
    comment('examples/valid/minimal-valid.bpmn', { uri: 'https://example.invalid/ns/fhir-mapping/v2' });
    comment('examples/valid/lab-order.bpmn', { uri: '' });
    expect(checkNamespaceConsistency(root).errors).toEqual([
      'examples/valid/lab-order.bpmn: uses fm: elements without an xmlns:fm declaration',
      expect.stringContaining('examples/valid/minimal-valid.bpmn: xmlns:fm must equal')
    ]);
  });

  it.each([
    ['namespace', FHIR_NAMESPACE, 'http://hl7.org/fhir/', 'the namespace of a ConceptMap must equal'],
    ['source', '/CodeSystem/bpmn-element-types', '/CodeSystem/bpmn-elements', 'a ConceptMap has no group with the source']
  ])('rejects a mapping nobody would read because its %s has a typo', (_, from, to, message) => {
    rewrite('examples/valid/minimal-valid.bpmn', `${from}"`, `${to}"`);
    expect(checkNamespaceConsistency(root).errors).toEqual([
      expect.stringContaining(`examples/valid/minimal-valid.bpmn: ${message}`)
    ]);
  });

  it('fails when no example has a mapping', () => {
    for (const directory of ['examples', 'demo/src']) rmSync(join(root, directory), { recursive: true });
    expect(checkNamespaceConsistency(root).errors).toEqual([expect.stringContaining('nothing was checked')]);
  });

  it('checks diagrams under docs/, which lint and roundtrip cover too', () => {
    mkdirSync(join(root, 'docs/diagrams'), { recursive: true });
    cpSync(join(root, 'examples/valid/minimal-valid.bpmn'), join(root, 'docs/diagrams/synthetic.bpmn'));
    comment('docs/diagrams/synthetic.bpmn');
    expect(checkNamespaceConsistency(root).errors).toEqual([]);
    rewrite('docs/diagrams/synthetic.bpmn', '/ns/fhir-mapping/v1', '/ns/fhir-mapping/typo');
    expect(checkNamespaceConsistency(root).errors).toEqual([
      expect.stringContaining('docs/diagrams/synthetic.bpmn: xmlns:fm must equal')
    ]);
  });

  it('rejects current documentation that omits the canonical URI', () => {
    rewrite('README.md', /https:\/\/forschungsgruppe-digital-health[^\s"<)]+\/ns\/fhir-mapping\/v1/g, 'namespace-v1');
    expect(checkNamespaceConsistency(root).errors[0]).toContain('README.md');
  });
});
