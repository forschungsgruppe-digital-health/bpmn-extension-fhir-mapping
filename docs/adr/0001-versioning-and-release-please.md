# ADR-0001: One SemVer across all extension artifacts, namespace URI excluded

- **Status:** accepted
- **Date:** 2026-12-21 (Consequences amended 2026-12-24: changes of the data format under the same `uri`)
- **Deciders:** maintainers
- **Origin:** adopted from ADR-0001 of
  [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
- **Related:** [ADR-0002](0002-namespace-prefix-and-moddle-shape.md) (namespace and format version)

## Context

Release Please owns the package version (`extension/package.json` + the manifest).
The first version, `0.1.0`, was set by hand when the repository was scaffolded;
every later version is produced by Release Please. The config holds no
`release-as` pin; a release candidate is named with a `Release-As` footer
([Releasing](../releasing.md#release-candidates)).
The extension's data, however, lives in several artifacts that should agree on a
single version so a consumer can tell which release a file came from:

- the published package (`extension/package.json`),
- the lint plugin (`extension/lint/bpmnlint-plugin-fhir-mapping/package.json`),
- the moddle descriptor (`extension/src/moddle/fhir-mapping.json`),
- the extension schema (`schema/fhir-mapping.xsd`).

The same release identity is also recorded in `CITATION.cff`, `codemeta.json`,
and the extension/lint-plugin workspace entries in the root `package-lock.json`.

There is a trap: the moddle descriptor's namespace `uri` embeds a version, but that is the
**data-format contract** version. Auto-bumping it on every release would change
the XML namespace and break every diagram already in the wild (`AGENTS.md`
requires human sign-off for breaking moddle changes). So the release SemVer and the namespace
contract version are two different things and must not be conflated.

## Decision

We keep **one SemVer** across the package, the lint plugin, the descriptor, and
the XSD, applied automatically by Release Please — and we leave the namespace
`uri` alone.

- The descriptor gains a `version` field (package SemVer, not the namespace).
- `tools/moddle-to-xsd.mjs` stamps `descriptor.version` into the generated XSD on
  a line annotated with `x-release-please-version`, so the XSD version always
  derives from the descriptor (and the drift guard `xsd:gen:check` ties them
  together).
- `release-please-config.json` lists `extra-files` so one release bumps, in
  lockstep: the lint-plugin `package.json` (json updater), the descriptor's
  `version` (json updater), and the XSD line (generic updater) — alongside the
  `extension/package.json` it already owns.
- The namespace `uri` is changed **by hand only**, as a deliberate breaking
  change to the data format (a new ADR when that happens).

### Release metadata and lockfile consistency

`extra-files` also targets `CITATION.cff` (`yaml`, `$.version`),
`codemeta.json` (`json`, `$.version`) and both coupled workspace versions in
`package-lock.json`. Both lock entries are explicit: Release Please does not
update the root lockfile of a workspace by itself.

`npm run versions` reads the same `extra-files` list, compares all these values
with `.release-please-manifest.json` in the current checkout and rejects a
missing or mismatched version. It compares only what the list names, so
`extension/test/tools/release-setup.test.js` fixes all nine places: removing an
entry fails `npm run validate` too. The check runs in `validate`, in every pull
request and before each tag. It needs no network access and accepts a
consistent future release PR before that release exists. After a release candidate
it also rejects a version that nobody asked for
([Releasing](../releasing.md#release-candidates)). `xsd:gen:check` continues to validate the full
generated schema, including its namespace and structure.

The private demo retains its independent version (its lock entry must match
it; the same test checks that).
Namespace versions, dependency and FHIR package versions, `cff-version`, and
historical or synthetic versions are outside the release lockstep. Prose links to the package
manifest rather than repeating its current version.

Since 2026-12 the repository releases the way of bpmn-extension-template:
pull requests are squash-merged, `dev` reaches `main` through one pull request
with a commit override, and `npm run release:sync` returns every release on
`main` to `dev`; see [Releasing](../releasing.md). The config holds no
`node-workspace` plugin any more: with one package it changed nothing. Existing
tags are never rewritten to repair old metadata.

## Consequences

- A reader of any coupled release artifact sees the same version; CI rejects
  drift between package, manifest, lint plugin, descriptor, schema, citation
  metadata and lockfile. The schema-generation check also rejects structural drift.
- The namespace stays stable across ordinary releases — diagrams keep parsing.
- The format may still change under the same `uri`, and no check sees it.
  [Changing the data format later](../concepts.md#changing-the-data-format-later)
  lists which changes are safe and which lose data or need a new `uri`.
- Cost: the descriptor carries a `version` field that moddle ignores, and the XSD
  carries a version comment. Both verified harmless (round-trip is clean).

## Alternatives considered

- **An `xml` updater on a schema `version` attribute** — rejected: release-please
  attribute/namespace handling is less certain than the generic text updater, and
  a silent miss would leave the XSD stale. The annotated comment + drift guard is
  more robust.
- **Separate Release Please components with the `linked-versions` plugin** —
  rejected as heavier (multiple changelogs/tags) than this repository needs; one
  component with `extra-files` keeps a single version, changelog, and tag.
