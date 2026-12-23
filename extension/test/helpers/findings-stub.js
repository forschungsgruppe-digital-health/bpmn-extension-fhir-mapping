/**
 * A stand-in for the service `bpmPlusDiagnostics` of bpm-plus-diagnostics: as
 * much as a producer of findings uses, with the checks of its contract that
 * matter here. The real service is tested in `demo/test/`.
 */
export function createFindingsStub() {
  const sources = new Map();
  return {
    set(source, findings) {
      for (const { key, severity, scope, message } of findings) {
        if (!key || !message || !scope?.type || ![ 'error', 'warning', 'info' ].includes(severity)) {
          throw new TypeError(`Invalid finding ${key}.`);
        }
      }
      sources.set(source, findings.map(finding => ({ ...finding, source })));
      return true;
    },
    getBySource: source => [ ...(sources.get(source) || []) ]
  };
}
