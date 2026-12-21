# 11. Risks and Technical Debt

_Lists technically observable risks and debt. Likelihood, impact, and prioritization require maintainer review._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

| ID | Item | Consequence | Suggested follow-up |
|---|---|---|---|
| R-1 | The XML format (ADR-0002) is proposed, not accepted | Types or attributes may still change | Maintainer sign-off before the first release |
| R-2 | Renaming or removing a moddle type or property silently breaks consumers | Existing diagrams lose data | Human sign-off, an ADR and a MAJOR release |
| R-3 | `annotationRef` can point at an `mt:Annotation` that no longer exists | Dangling reference | Cross-extension lint rule or UI hint |
| R-4 | The core BPMN XSD gate is informational | A schema-invalid BPMN core does not fail the run | Decide whether strict core validation should gate releases |
| R-5 | The namespace URI does not resolve yet | No public format documentation at the URI | Publish namespace documents with the documentation site |
