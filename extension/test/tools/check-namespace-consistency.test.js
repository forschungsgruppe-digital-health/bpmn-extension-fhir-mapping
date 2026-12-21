import {
  cpSync,
  existsSync,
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
import { checkNamespaceConsistency } from '../../../tools/check-namespace-consistency.mjs';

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
    if (existsSync(join(repoRoot, 'demo/public'))) {
      cpSync(join(repoRoot, 'demo/public'), join(root, 'demo/public'), { recursive: true });
    }
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const rewrite = (file, from, to) => {
    const path = join(root, file);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(from, to));
  };

  it('accepts the repository artifacts', () => {
    expect(checkNamespaceConsistency(root).errors).toEqual([]);
  });

  it('rejects a stale generated XSD namespace', () => {
    rewrite('schema/fhir-mapping.xsd', '/ns/fhir-mapping/v1', '/ns/fhir-mapping/v2');
    expect(checkNamespaceConsistency(root).errors[0]).toContain('targetNamespace');
  });

  it('rejects a BPMN file bound to a different FHIR mapping namespace', () => {
    rewrite('examples/valid/minimal-valid.bpmn', '/ns/fhir-mapping/v1', '/ns/fhir-mapping/v2');
    expect(checkNamespaceConsistency(root).errors[0]).toContain('minimal-valid.bpmn');
  });

  it('checks diagrams under docs/, which lint and roundtrip cover too', () => {
    mkdirSync(join(root, 'docs/diagrams'), { recursive: true });
    cpSync(join(root, 'examples/valid/minimal-valid.bpmn'), join(root, 'docs/diagrams/synthetic.bpmn'));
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
