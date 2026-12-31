---
name: architecture-review
description: Multi-axis review of code and architecture quality — correctness, readability, architecture, security, performance — before merge. Use when reviewing non-trivial changes under extension/src/ or tools/, code produced by another agent or human, or before merging any change.
---

<!--
Shortened and adapted from skills/code-review-and-quality/SKILL.md of
https://github.com/addyosmani/agent-skills, revision a4ae751 (2026-06-21).
MIT License, Copyright (c) 2025 Addy Osmani, see ./LICENSE.
The short version is the one of
https://github.com/forschungsgruppe-digital-health/bpmn-extension-template,
with the boundaries and commands of this repository.
-->

# Code and architecture review

Approve a change when it clearly improves the code, even if it is not perfect. Do not
block it because you would have written it differently.

First read what the change is for, then its tests, then the code. `npm run validate`
decides whether the checks pass; the review looks for what they cannot see.

## What to look at

**Correctness**

- Does it do what the pull request says, also for empty input, limits and errors?
- Do the tests check behavior, and would they fail without the change? A bug fix has a
  test that fails without it.
- Does a check fail when it has nothing to check? No tool may pass on a missing file
  or an empty directory.
- A change of what the properties panel shows or writes changes
  `extension/test/browser/properties-panel.browser.test.js` with it, without a mock
  (`npm run test:panel`).

**Readability**

- Can a newcomer follow it without the author? Are the names clear?
- Could it be done in fewer lines? Is an abstraction used often enough to be worth it?
- Is a special case added to code that has nothing to do with it?
- Do comments and messages say why, and what to do now?
- Is a document still short? How a tool works belongs into its comments.

**Architecture**

- `extension/src/index.js` imports no user interface code; that code is in
  `extension/src/properties-panel/` and `extension/src/diagram/`, behind entry points
  of their own.
- The extension contains no FHIR content and no list of resource types; what it knows
  comes from the loaded packages
  ([ADR-0007](../../docs/adr/0007-no-fhir-content-scan-packages.md),
  `npm run check:fhir-names`).
- Mappings are changed only through `addMapping`, `updateMapping` and `removeMapping`,
  one command-stack step each. Nothing else writes the `ConceptMap` in the model.
- Only `extension/src/concept-map/` knows the stored form. The lint plugin has its own
  copy in `extension/lint/bpmnlint-plugin-fhir-mapping/lib/`; a change of the form
  changes both.
- A `ConceptMap` of another tool, foreign extension elements and what this extension
  does not write in its own are preserved.
- The demo is an example, not part of the package. Nothing in `extension/` depends
  on it.
- Is there already a helper in `tools/lib/` that does this?
- Does a refactoring reduce what a reader must keep in mind, or only move it?
- Does a value fall back silently where it should fail?
- Does the change break users: the stored form, the `uri`, the `prefix`, a type or
  property of the descriptor, the ids of the rules, `exports` or the peer ranges? Then
  it needs a maintainer's decision, and the title a `!`.
- Every symbol exported from `extension/src/index.js` has a JSDoc summary and a
  `@category` (`npm run docs:types`, `npm run docs:gate`).
- A decision that is not obvious gets a record in `docs/adr/`.

**Security**

- No secrets in code, logs or examples, and only obviously synthetic clinical data.
- The content of a FHIR package is untrusted: the loader enforces its limits and
  compares the checksum, and nothing of a package is run or shown as HTML.
- Text from a diagram is untrusted as well: the panel and the demo show it as text,
  never as HTML.
- File names and values from a diagram, a pull request or GitHub never become part of
  a shell command.
- Workflows have only the rights they need, actions are pinned to a commit, and no job
  that can publish runs code of the repository.
- Is a new dependency needed at all? Is it maintained, free of known vulnerabilities
  (`npm audit`) and under a compatible license? The published package has no runtime
  dependency.

**Performance**

- No work on every change of the diagram that one event could do.
- No loop over all elements inside another one, and listeners are removed again.
- The search of the panel never waits for a package that is still loading.

## Report

Give every finding a level, the most important first:

| Level | Meaning |
|-------|---------|
| **Critical:** | Blocks the merge: a vulnerability, lost data, something that no longer works |
| *(none)* | Must be changed before the merge |
| **Optional:** | A suggestion |
| **Nit:** | A detail of style; the author may ignore it |
| **FYI:** | For information only |

- Say what goes wrong, with an example, and propose the way out: remove a wrapper, join
  two branches, use the helper that exists.
- Say a real problem directly, and give numbers if you have them. Never approve
  without having looked.
- One change per pull request. Ask to split one that mixes a refactoring with a new
  feature, or that has about 1,000 changed lines or more. This does not apply to the
  one from `dev` into `main` or to a template update.
- List code that the change leaves unused, and ask before you delete it.

The review is done when every critical finding is resolved, every required one is
resolved or put off with a reason, and `npm run validate` exits 0. For a part of the
gate, run it alone: `npm run check:conformance`, `npm test` or `npm run test:panel`.
