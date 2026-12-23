import { describe, expect, it } from 'vitest';
import { normalizeFinding } from '@forschungsgruppe-digital-health/bpm-plus-diagnostics';
import { EXPORT_SOURCE, toExportFindings } from '../src/export-findings.js';

const VERSION = 'R4 (4.0.1)';

describe('toExportFindings', () => {
  it('places a warning at its element', () => {
    expect(toExportFindings([
      { code: 'mapping-not-exported', elementId: 'Flow_1', message: 'Not exported.' }
    ], VERSION)).toEqual([ {
      key: 'fhir-export:mapping-not-exported:Flow_1:Not exported.',
      severity: 'warning',
      scope: { type: 'element', elementId: 'Flow_1' },
      message: 'Not exported.',
      detail: 'mapping-not-exported, export for FHIR R4 (4.0.1)'
    } ]);
  });

  it('places a warning without an element at the diagram', () => {
    const [ finding ] = toExportFindings([ { code: 'canonical-base-defaulted', message: 'Defaulted.' } ], VERSION);
    expect(finding.scope).toEqual({ type: 'diagram' });
  });

  it('keeps two warnings of one code at one element apart', () => {
    const findings = toExportFindings([
      { code: 'mapping-partly-exported', elementId: 'Task_1', message: 'Mapping a.' },
      { code: 'mapping-partly-exported', elementId: 'Task_1', message: 'Mapping b.' }
    ], VERSION);
    expect(new Set(findings.map(({ key }) => key)).size).toBe(2);
  });

  it('fulfils the finding contract of bpm-plus-diagnostics', () => {
    const [ finding ] = toExportFindings([ { code: 'role-defaulted', elementId: 'Task_1', message: 'Output.' } ], VERSION);
    expect(normalizeFinding(finding, { source: EXPORT_SOURCE })).toMatchObject({ ...finding, source: EXPORT_SOURCE });
  });
});
