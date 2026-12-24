# GitHub Copilot — repository instructions

This repository's canonical agent guidance lives in **[`AGENTS.md`](../AGENTS.md)** at the
repo root. Read it first; everything below only summarizes the agent-skill wiring.

## Single source of truth

- Project context, conventions, and hard rules: **`AGENTS.md`**.
- Reusable validation workflows ("skills") live once in **`skills/<name>/SKILL.md`** (the only
  copy). Copilot auto-discovers them via the `.agents/skills` (and `.claude/skills`) symlink
  that points at `skills/` — Copilot scans `.github/skills` / `.claude/skills` / `.agents/skills`,
  not a top-level `skills/`. Do not duplicate skill content into this file.

## The quality gate is deterministic

Decisions are made by CLI tools wired to npm scripts, never by the model. Run the tool, read
the report, explain failures — never hand-wave a pass.

| Command | What it gates |
|---|---|
| `npm run check:conformance` | bpmnlint + negative fixtures + moddle roundtrip + extension XSD drift/validation + XSD core + namespace consistency |
| `npm run check:packages` | npm / bpmn.io publishing conventions for `extension/` |
| `npm run validate` | full gate: package/version checks, the tests of the release tools, conformance and tests (pre-push runs this; `npm run verify` is the same) |

## Skills and when they apply

- **bpmn-conformance** (`skills/bpmn-conformance/SKILL.md`) — when editing any `**/*.bpmn` or a
  moddle descriptor `extension/src/moddle/*.json`. Gate: `npm run check:conformance`.
- **moddle-extension-review** (`skills/moddle-extension-review/SKILL.md`) — when changing a moddle
  type / property / namespace / prefix in `extension/src/moddle/*.json`. Pair with
  `npm run check:conformance` (the roundtrip proves the descriptor).
- **bpmn-naming-publishing** (`skills/bpmn-naming-publishing/SKILL.md`) — when editing any
  `extension/package.json` or preparing a release. Gate: `npm run check:packages`.

When a task matches a trigger above, open and follow the named `SKILL.md` and run its gate
command before proposing a commit or PR.

## Hard rules (see `AGENTS.md`)

- FHIR mapping data goes only in `<extensionElements>`, as a FHIR `ConceptMap` in the form of R4
  (`docs/adr/0009-store-mappings-as-conceptmap.md`), never in the `bpmn:` / `bpmndi:` namespace,
  and never by changing the BPMN core structure. Changing that form needs human sign-off.
- The `fm:` namespace holds only the marker `fm:GeneratedComment`. Never register a moddle
  descriptor for the FHIR namespace.
- Generated `bpmn:TextAnnotation` / `bpmn:Association` comments carry an `fm:GeneratedComment`
  marker and are removed completely when comments are hidden.
- Changing the moddle `uri` or `prefix` breaks diagrams in the wild and needs human sign-off.
- Renaming or removing a moddle type/property is a breaking (MAJOR) change and needs human sign-off.
- ESM only; package names use `@forschungsgruppe-digital-health/*` (or `bpmn-js-*` / `bpmnlint-plugin-*`).
- Install with `npm install --legacy-peer-deps`.
