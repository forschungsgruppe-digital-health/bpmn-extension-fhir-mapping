# Valid BPMN fixtures

These BPMN files contain only synthetic data and are used by the conformance
checks (`npm run check:conformance`).

| File | Purpose |
|---|---|
| `minimal-valid.bpmn` | Smallest structurally valid diagram with one `fm:` mapping |
| `lab-order.bpmn` | Synthetic laboratory order: `ServiceRequest`, a profiled `Observation` and a `DocumentReference` with a cross-version FHIR extension, with element mappings and roles |
| `terminology-and-fhir-mapping.bpmn` | One task that carries `mt:` annotations of bpmn-extension-medical-terminology and an `fm:` mapping whose `annotationRef` points at the annotation |
| `referral-pathway.bpmn` | Richer pathway for the FHIR export: lanes, a timer start event, exclusive and parallel gateways, a data store, and mappings of all three workflow patterns (Definition, Request, Event) |

Profile, package and code-system identifiers under `example.invalid` and
`example.synthetic.*` are artificial. The `mt:` descriptor is not registered by
the conformance tools; the roundtrip check still requires the `mt:` elements to
survive.

The negative fixtures live in [`../invalid/`](../invalid/). Each names the lint
rule it must trip in an `expect-lint:` comment and must be rejected by that
rule (`npm run check:invalid`); do not "fix" them.
