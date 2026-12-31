<!--
Base branch: dev. The title becomes the commit Release Please reads:
<type>[(scope)][!]: <description>, for example "fix(panel): keep the selected profile".
See CONTRIBUTING.md#pull-requests.
-->

## What and why

<!-- One or two sentences. Link the issue: Closes #123 -->

## How it was checked

- [ ] `npm run validate` passes locally
- [ ] Tests added or updated for the changed behaviour

## Checklist

- [ ] Base branch is `dev` (or the parent branch of a stacked PR — name it below)
- [ ] The title's type fits the change (`feat:`, `fix:`, `docs:`, …; `!` for a breaking one)
- [ ] Only synthetic data in diagrams, fixtures, tests and screenshots
- [ ] No hand-edited versions (`package.json`, manifest, descriptor, XSD) and no entry in `extension/CHANGELOG.md` — Release Please owns them, except for a repair that `docs/releasing.md` describes

## Needs maintainer sign-off

<!-- Tick what applies; leave unticked otherwise. -->

- [ ] Changes the form of the stored `ConceptMap` (breaking)
- [ ] Renames or removes a moddle type or property, or changes the `fm:` `uri` / `prefix` (breaking)
- [ ] Adds a runtime dependency to `extension/package.json`
- [ ] Edits a fixture under `examples/invalid/`

## Stacked PR

<!-- If this PR builds on another open PR: "Stacked on #123". Otherwise delete this section. -->
