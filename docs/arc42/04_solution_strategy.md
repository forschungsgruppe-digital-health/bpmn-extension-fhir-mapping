# 4. Solution Strategy

_Summarizes the fundamental design decisions and strategies that shape the extension and its evolution._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

Decisions taken so far:

- **One publishable extension package** in `extension/`, with the demo and
  the lint plugin as private workspaces.
- **The moddle descriptor is the source of truth** for the XML format; the XML
  Schema is generated from it and guarded against drift.
- **Standard `extensionElements` only**; no sidecar file and no meaning in
  BPMN-DI. See [ADR-0002](../adr/0002-namespace-prefix-and-moddle-shape.md).
- **Raw ESM with peer dependencies**, no build step, no runtime dependencies.
- **Deterministic checks decide**; `npm run verify` is the single gate for
  hooks and CI.

To be added: strategy for FHIR package loading, the catalog, generated
comments and the FHIR export; conclusions from [`docs/research/`](../research/README.md).
