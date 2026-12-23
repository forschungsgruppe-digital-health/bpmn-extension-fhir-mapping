# Valid BPMN fixtures

These BPMN files contain only synthetic data and are used by the conformance
checks (`npm run check:conformance`).

| File | Purpose |
|---|---|
| `minimal-valid.bpmn` | Smallest structurally valid diagram with one mapping |
| `lab-order.bpmn` | Synthetic laboratory order: `ServiceRequest`, a profiled `Observation` and a `DocumentReference` with a cross-version FHIR extension, with element mappings and roles |
| `terminology-and-fhir-mapping.bpmn` | One task that carries `mt:` annotations of bpmn-extension-medical-terminology and a mapping with an element whose value comes from such an annotation (`elementSource`) |
| `referral-pathway.bpmn` | Richer pathway for the FHIR export: lanes, a timer start event, exclusive and parallel gateways, a data store, and mappings of all three workflow patterns (Definition, Request, Event) |

A mapping is stored as a FHIR `ConceptMap` in the form of FHIR R4
([ADR-0009](../../docs/adr/0009-store-mappings-as-conceptmap.md)). None of the
files has generated comments, so none uses the namespace `fm:`.

Profile, package and code-system identifiers under `example.invalid` and
`example.synthetic.*` are artificial. The `mt:` descriptor is not registered by
the conformance tools; the roundtrip check still requires the `mt:` elements to
survive.

The negative fixtures live in [`../invalid/`](../invalid/). Each names the lint
rule it must trip in an `expect-lint:` comment and must be rejected by that
rule (`npm run check:invalid`); do not "fix" them.
