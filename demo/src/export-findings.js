// The warnings of the FHIR export as findings of bpm-plus-diagnostics, so that
// they stay visible in the diagram and in the findings list after the export
// dialog is closed. This file knows the service `bpmPlusDiagnostics` by name
// only; the package itself is wired in diagnostics.js.

/** The name under which the findings are reported. */
export const EXPORT_SOURCE = 'fhir-export';

/**
 * Turn the warnings of an export into findings.
 *
 * The export has no severities: each of its warnings names something that the
 * FHIR resources do not say the way the diagram does.
 *
 * @param {Array<{ code: string, elementId?: string, message: string }>} warnings - Warnings of `exportFhirXml()`.
 * @param {string} version - The exported FHIR version, as the page shows it.
 * @returns {object[]} One finding per warning.
 */
export function toExportFindings(warnings, version) {
  return warnings.map(({ code, elementId, message }) => ({
    // One element can have several warnings of one code, one per mapping. Code,
    // element and message together are what the export itself tells apart.
    key: [ EXPORT_SOURCE, code, elementId || '', message ].join(':'),
    severity: 'warning',
    scope: elementId ? { type: 'element', elementId } : { type: 'diagram' },
    message,
    detail: `${code}, export for FHIR ${version}`
  }));
}

/**
 * Report the warnings of an export until the diagram changes. A warning
 * describes the diagram as it was exported: after a change, an undo or another
 * file nobody knows whether it still holds.
 *
 * @param {import('bpmn-js/lib/Modeler').default} modeler - The modeler with the service `bpmPlusDiagnostics`.
 * @returns {{ begin: () => (warnings: object[], version: string) => boolean }} Call `begin` before the
 *   export starts and the returned function with its result. It returns false when the diagram has
 *   changed since then; nothing is reported in that case.
 */
export function connectExportFindings(modeler) {
  const diagnostics = modeler.get('bpmPlusDiagnostics');
  let revision = 0;

  // `diagram.clear` fires when another diagram takes the place of this one, and
  // not when a file cannot be read. The braces matter: a listener that returns
  // a value stops the event.
  modeler.get('eventBus').on([ 'commandStack.changed', 'diagram.clear' ], () => {
    revision += 1;
    diagnostics.clear(EXPORT_SOURCE);
  });

  return {
    begin() {
      const exported = revision;
      return (warnings, version) => {
        // The export is asynchronous. The diagram may have changed meanwhile.
        if (revision !== exported) return false;
        diagnostics.set(EXPORT_SOURCE, toExportFindings(warnings, version));
        return true;
      };
    }
  };
}
