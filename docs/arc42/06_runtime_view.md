# 6. Runtime View

_Describes important runtime interactions in the host bpmn-js application and in the conformance tools._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

The package has no server or long-running process. It runs inside a
consumer's bpmn-js modeler; the repository tools run as short-lived Node.js
processes.

Scenarios to document: loading an annotated diagram; adding, editing and
removing a mapping with undo and redo; loading a FHIR package and searching
the catalog; toggling generated comments; exporting FHIR XML; the conformance
pipeline (`npm run verify`).
