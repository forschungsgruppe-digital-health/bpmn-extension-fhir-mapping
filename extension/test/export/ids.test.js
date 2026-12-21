import { describe, expect, it } from 'vitest';
import { toFhirId } from '../../src/export/index.js';
import { createIdRegistry } from '../../src/export/ids.js';

const FHIR_ID = /^[A-Za-z0-9\-.]{1,64}$/;

describe('toFhirId', () => {
  it('replaces characters FHIR ids do not allow', () => {
    expect(toFhirId('Activity_0x1y2z3')).toBe('Activity-0x1y2z3');
    expect(toFhirId('a b/c#d')).toBe('a-b-c-d');
    expect(toFhirId('Ok.id-1')).toBe('Ok.id-1');
    expect(toFhirId('')).toBe('id');
    expect(toFhirId(undefined)).toBe('id');
  });

  it('shortens long ids deterministically and keeps them distinct', () => {
    const a = toFhirId(`${'x'.repeat(70)}a`);
    const b = toFhirId(`${'x'.repeat(70)}b`);
    expect(a).toMatch(FHIR_ID);
    expect(a).toHaveLength(64);
    expect(a).not.toBe(b);
    expect(toFhirId(`${'x'.repeat(70)}a`)).toBe(a);
  });
});

describe('createIdRegistry', () => {
  it('returns the same id for the same source and resolves collisions in order of first use', () => {
    const assign = createIdRegistry();
    expect(assign('a_b')).toBe('a-b');
    expect(assign('a-b')).toBe('a-b-2');
    expect(assign('a.b')).toBe('a.b');
    expect(assign('a_b')).toBe('a-b');
    expect(assign('a b')).toBe('a-b-3');
  });

  it('keeps collision suffixes within 64 characters', () => {
    const assign = createIdRegistry();
    const first = assign(`${'y'.repeat(63)}_`);
    const second = assign(`${'y'.repeat(63)}-`);
    expect(first).toHaveLength(64);
    expect(second).toMatch(FHIR_ID);
    expect(second).not.toBe(first);
    expect(second.endsWith('-2')).toBe(true);
  });
});
