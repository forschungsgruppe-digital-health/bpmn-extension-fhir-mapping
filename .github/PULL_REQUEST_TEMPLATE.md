## What and why

<!-- One or two sentences. Link the issue: Closes #123 -->

## How it was checked

- [ ] `npm run verify` passes locally
- [ ] Tests added or updated for the changed behaviour

## Checklist

- [ ] Base branch is `dev` (or the parent branch of a stacked PR — name it below)
- [ ] PR title follows [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, …)
- [ ] Only synthetic data in diagrams, fixtures, tests and screenshots
- [ ] No hand-edited versions (`package.json`, manifest, descriptor, XSD) — Release Please owns them

## Needs maintainer sign-off

<!-- Tick what applies; leave unticked otherwise. -->

- [ ] Changes the form of the stored `ConceptMap` (breaking)
- [ ] Renames or removes a moddle type or property, or changes the `fm:` `uri` / `prefix` (breaking)
- [ ] Adds a runtime dependency to `extension/package.json`
- [ ] Edits a fixture under `examples/invalid/`

## Stacked PR

<!-- If this PR builds on another open PR: "Stacked on #123". Otherwise delete this section. -->
