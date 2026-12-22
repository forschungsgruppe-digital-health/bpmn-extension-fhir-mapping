import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { exportConceptMap, exportFhirXml, toFhirXml } from '../../src/export/index.js';
import { createModdle } from '../helpers/moddle.js';
import { catalog } from './helpers.js';

/**
 * Golden files: `examples/export/` holds the FHIR XML generated from every
 * diagram in `examples/valid/` with the real FHIR core packages. The tests
 * fail when the exporter's output drifts from the committed files.
 *
 * Regenerate after an intended change:
 *   UPDATE_FHIR_EXAMPLES=1 npm test
 * then review the diff and run `npm run check:fhir-xml`.
 */

const validDir = new URL('../../../examples/valid/', import.meta.url);
const exportDir = new URL('../../../examples/export/', import.meta.url);
const update = process.env.UPDATE_FHIR_EXAMPLES === '1';

const examples = readdirSync(validDir).filter(name => name.endsWith('.bpmn')).sort();

/** [file below examples/export/, FHIR version] */
const RELEASES = [['', '4.0.1'], ['r5/', '5.0.0']];

function compare(target, actual) {
  if (update) {
    mkdirSync(new URL('.', target), { recursive: true });
    writeFileSync(target, actual);
  }
  expect(existsSync(target), `${fileURLToPath(target)} is missing; run UPDATE_FHIR_EXAMPLES=1 npm test`).toBe(true);
  expect(actual).toBe(readFileSync(target, 'utf8'));
}

async function load(name) {
  const { rootElement } = await createModdle().fromXML(readFileSync(new URL(name, validDir), 'utf8'));
  return rootElement;
}

describe('FHIR export golden files (examples/export)', () => {
  it('finds the example diagrams', () => {
    expect(examples).toContain('lab-order.bpmn');
    expect(examples).toContain('referral-pathway.bpmn');
  });

  describe.each(RELEASES)('Bundle, directory "%s" (FHIR %s)', (directory, fhirVersion) => {
    it.each(examples)('%s', async name => {
      const { xml } = await exportFhirXml(await load(name), { catalog, fhirVersion });
      compare(new URL(`${directory}${name.replace(/\.bpmn$/, '.xml')}`, exportDir), xml);
    });
  });

  it.each(RELEASES)('ConceptMap of referral-pathway.bpmn, directory "%s" (FHIR %s)', async (directory, fhirVersion) => {
    const { conceptMap } = await exportConceptMap(await load('referral-pathway.bpmn'), { catalog, fhirVersion });
    compare(
      new URL(`${directory}referral-pathway.conceptmap.xml`, exportDir),
      toFhirXml(conceptMap, { facts: await catalog.getReleaseFacts(fhirVersion) })
    );
  });

  it('has no stale golden files', () => {
    const expected = new Set([
      ...examples.map(name => name.replace(/\.bpmn$/, '.xml')),
      'referral-pathway.conceptmap.xml'
    ]);
    for (const [directory] of RELEASES) {
      const present = readdirSync(new URL(directory, exportDir)).filter(name => name.endsWith('.xml'));
      expect(present.filter(name => !expected.has(name)), `stale files in examples/export/${directory}`).toEqual([]);
    }
  });
});
