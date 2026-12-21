/**
 * Deterministic FHIR ids from BPMN ids.
 *
 * The FHIR `id` type allows `[A-Za-z0-9\-\.]{1,64}`. BPMN ids are XML NCNames
 * and bpmn-js generates ids with underscores (`Activity_0x1y2z3`), which FHIR
 * does not allow. The export therefore rewrites ids and keeps the original
 * BPMN id next to the rewritten one (see `docs/export.md`).
 *
 * @module export/ids
 */

const MAX_LENGTH = 64;
const INVALID = /[^A-Za-z0-9.-]/g;

/** FNV-1a, 32 bit, as eight hex digits. Used only to shorten over-long ids. */
function hash(text) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value.toString(16).padStart(8, '0');
}

/**
 * Rewrite a string into a valid FHIR id.
 *
 * Every character outside `[A-Za-z0-9.-]` becomes `-`. A result longer than 64
 * characters is cut and gets a hash of the original as suffix, so that distinct
 * long ids stay distinct. An empty input yields `id`.
 *
 * @param {string} value - BPMN id or any other text.
 * @returns {string} A valid FHIR id.
 * @example
 * ```js
 * toFhirId('Activity_0x1y2z3'); // 'Activity-0x1y2z3'
 * ```
 * @category FHIR export
 */
export function toFhirId(value) {
  const text = String(value ?? '');
  const clean = text.replace(INVALID, '-') || 'id';
  if (clean.length <= MAX_LENGTH) return clean;
  return `${clean.slice(0, MAX_LENGTH - 9)}-${hash(text)}`;
}

/**
 * Create an id registry: maps source ids to FHIR ids that are unique within
 * the registry. The same source id always yields the same FHIR id; two source
 * ids that would collide after rewriting (`a_b` and `a-b`) get a numeric
 * suffix in order of first use.
 *
 * @returns {(sourceId: string) => string} Lookup-or-assign function.
 * @internal
 */
export function createIdRegistry() {
  const bySource = new Map();
  const used = new Set();

  return function assign(sourceId) {
    const key = String(sourceId ?? '');
    if (bySource.has(key)) return bySource.get(key);

    const base = toFhirId(key);
    let candidate = base;
    let sequence = 2;
    while (used.has(candidate)) {
      const suffix = `-${sequence}`;
      candidate = base.slice(0, MAX_LENGTH - suffix.length) + suffix;
      sequence += 1;
    }
    used.add(candidate);
    bySource.set(key, candidate);
    return candidate;
  };
}
