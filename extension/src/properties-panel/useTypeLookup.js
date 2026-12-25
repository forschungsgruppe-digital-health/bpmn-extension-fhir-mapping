import { useEffect, useState } from '@bpmn-io/properties-panel/preact/hooks';

/**
 * What the loaded packages say about the FHIR types a mapping can refer to.
 *
 * @param {object} [catalog] - FHIR catalog.
 * @param {string} [type] - Resource type of the mapping.
 * @param {string} [fhirVersion] - FHIR version of the mapping; it does not have to be an active one.
 * @param {number} revision - Revision of the catalog; asks again when it changes.
 * @returns {(name: string) => import('../core/types.js').FhirTypeFacts | undefined}
 *   Looks up a type by its name. Knows none while, or because, the catalog
 *   does not hold the packages.
 */
export function useTypeLookup(catalog, type, fhirVersion, revision) {
  const [ known, setKnown ] = useState({});

  useEffect(() => {
    if (!catalog || !fhirVersion) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    // Without the package there are no suggestions; that is not an error here.
    const ask = async (lookup) => {
      try {
        return await lookup();
      } catch {
        return undefined;
      }
    };
    Promise.all([
      // the resource type can be defined by another package than the data types
      ask(() => type && catalog.getTypeFacts?.(type, { fhirVersion, signal })),
      ask(() => catalog.getReleaseFacts?.(fhirVersion, { signal }))
    ]).then(([ own, release ]) => {
      if (!signal.aborted) setKnown({ catalog, type, fhirVersion, own, release });
    });
    return () => controller.abort();
  }, [ catalog, type, fhirVersion, revision ]);

  const isCurrent = known.catalog === catalog && known.type === type && known.fhirVersion === fhirVersion;
  return name => (isCurrent ? (name === type && known.own) || known.release?.getType(name) : undefined);
}
