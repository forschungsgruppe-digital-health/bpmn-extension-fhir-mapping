import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';
import { usePropertiesPanelErrors } from './usePropertiesPanelError.js';

/**
 * The problem of the package form: a package that could not be loaded, a FHIR
 * version that could not be switched, an incomplete input.
 *
 * It belongs to no BPMN element. When the editor has a findings layer, it is
 * reported there and stays, in the form as well, until it is solved or
 * dismissed. Otherwise it is an error of the entry, as the properties panel
 * knows it, and ends with the entry.
 *
 * @param {string} id - Entry id.
 * @param {import('./FhirMappingFindings.js').default} [findings] - The `fhirMappingFindings` service.
 * @param {object} [eventBus] - The `eventBus` service.
 * @returns {{ message: string, panelError: string | undefined, setProblem: (problem?: import('./FhirMappingFindings.js').PackageProblem) => void }}
 *   The message to show, the error the panel holds for the entry, and the function that sets or withdraws the problem.
 */
export function usePackageProblem(id, findings, eventBus) {
  const isReported = Boolean(findings?.isAvailable());
  const [ message, setMessage ] = useState(() => findings?.getProblem()?.message ?? '');

  useEffect(() => {
    if (!isReported) return undefined;
    const follow = problem => setMessage(problem?.message ?? '');
    // something may have happened since this was rendered
    follow(findings.getProblem());
    return findings.subscribe(follow);
  }, [ findings, isReported ]);

  const panelErrors = usePropertiesPanelErrors({ [id]: isReported ? '' : message }, eventBus);

  return {
    message,
    panelError: panelErrors[id],
    setProblem: isReported
      ? problem => findings.setProblem(problem)
      : problem => setMessage(problem?.message ?? '')
  };
}
