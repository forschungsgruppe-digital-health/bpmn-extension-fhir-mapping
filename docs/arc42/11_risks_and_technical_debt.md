# 11. Risks and Technical Debt

_Lists technically observable risks and debt. Likelihood, impact, and prioritization require maintainer review._

| ID | Item | Consequence | Suggested follow-up |
|---|---|---|---|
| R-1 | The XML format (ADR-0002) is proposed, not accepted | Types or attributes may still change | Maintainer sign-off before the first release |
| R-2 | Renaming or removing a moddle type or property silently breaks consumers | Existing diagrams lose data | Human sign-off, an ADR and a MAJOR release |
| R-3 | `annotationRef` can point at an `mt:Annotation` that no longer exists | Dangling reference | Cross-extension lint rule or UI hint |
| R-4 | The core BPMN XSD gate is informational | A schema-invalid BPMN core does not fail the run | Decide whether strict core validation should gate releases |
| R-5 | The namespace URI does not resolve until the release site is deployed from `main` | No public format documentation at the URI | Enable GitHub Pages and promote the documentation site to `main`; see `CONTRIBUTING.md` |
| R-6 | The repository is private; GitHub Pages for a private repository depends on the organisation's plan, and a Pages site is public unless access control is available and configured | Preview and namespace documents may be unavailable, or publicly visible earlier than intended | Maintainer decision on visibility before enabling Pages |
| R-7 | Cross-origin access to the FHIR package registries was measured with `curl` only and is not contractual | Runtime package loading may fail in a browser or stop working later | Browser smoke test first; configurable mirror; bundled R4 index (ADR-0006) |
| R-8 | The registries differ in endpoints, metadata and even in the bytes of the same package version | Loader bugs that show only against one registry; no cross-registry checksum | Test against each supported registry; compare checksums only with the registry used |
| R-9 | Module membership of resource types is not machine-readable; in the curated table 38 of 146 R4 resource types (20 of 141 in R4B, 15 of 158 in R5) are in no module index, and some types are in several modules | The level filter rests on a curated table per FHIR release; the table can go stale | Both rules are implemented as data: a `primary` module for types in several modules, a level derived from the resource-list category and marked `levelSource: 'category-fallback'` for types in none; test that every resource type of the bundled core packages gets a level (ADR-0005) |
| R-10 | The translation of mapping targets into the export (by workflow pattern) is an extrapolation with no precedent in the literature | The export may be judged wrong by FHIR specialists and change | Review ADR-0003 with FHIR specialists; validate real output with the HL7 validator before calling it stable |
| R-11 | `PlanDefinition` cannot express loops, merges and several gateway and event types | Exports of realistic models are incomplete | Machine-readable warnings; document the limits (ADR-0003) |
| R-12 | FHIR ids are stricter than BPMN ids | Rewritten ids could collide or lose traceability | Deterministic, collision-free rewrite; keep the original id; golden-file tests |
| R-13 | Content of FHIR packages is untrusted and can be large | Markup injection in the panel; a frozen editor; excessive memory use | Text-only rendering, size limits, compact index (NFR-02, NFR-03, FHIR-11) |
| R-14 | A bundled index of FHIR core content adds third-party content to the package | Larger package; licence notice needed | Measure and budget the size; update `THIRD_PARTY_NOTICES.md` |
| R-15 | Four ADRs (0002, 0003, 0004, 0006) are proposed, not accepted | Building blocks are implemented on decisions that can still change | Maintainer sign-off before the first release |
| R-16 | Building blocks were developed in parallel against type contracts | Seams can fail although each block passes its own tests | Integration tests with the real bundled catalog (`extension/test/integration/`, `extension/test/modeler/`) and a manual browser check of the demo; the browser check is not automated |
| R-18 | bpmn-extension-medical-terminology is not installed in this repository (GitHub Packages only) | Coexistence is tested against a copy of its moddle descriptor; the two extensions' modules have not run together in one modeler here | Run both in one application before the first release; keep the descriptor copy in step |
| R-17 | The research rests on a limited search (14 of 38 sources read in full; several indexes not queried directly) | Relevant prior work may be missing | Treat negative findings as provisional; re-check before publication |

## Technical debt

| ID | Item | Follow-up |
|---|---|---|
| D-1 | The documentation type gate checks an allowlist of TypeScript error codes only; a full `checkJs` sweep reports further findings | Schedule a typing pass over `extension/src/` |
| D-2 | The version matrix shows the development state until a release exists | Run `npm run docs:versions -- --refresh` after the first release and commit `docs-site/published-versions.json` |
| D-3 | The Pages workflows build the tree of the other branch on every deployment | Acceptable at the current size; revisit if build time becomes a problem |
| D-4 | No automated check that a model contains no patient data | Not decidable in general; kept as a rule and in the documentation |
