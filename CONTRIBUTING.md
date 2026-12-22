# Contributing

## Setup

```bash
git clone https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping.git
cd bpmn-extension-fhir-mapping
npm install --legacy-peer-deps
```

Use Node.js 22 or later. The XSD checks need `xmllint` (libxml2; on
Debian/Ubuntu `apt-get install libxml2-utils`). `npm install` points git at the
committed hooks in `.githooks/` (pre-commit: conformance and package checks for
the staged file types; pre-push: `npm run verify`).

`--legacy-peer-deps` mirrors the sibling repository
bpmn-extension-medical-terminology and is what CI uses: npm then neither
auto-installs peer dependencies nor fails on their ranges; the demo workspace
supplies bpmn-js and the properties panel. A plain `npm install` currently
resolves as well.

## Layout

| Path | Purpose |
|---|---|
| `extension/` | Published `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` package |
| `extension/lint/bpmnlint-plugin-fhir-mapping/` | bpmnlint rules for `fm:` data (private workspace) |
| `schema/` | XML Schema generated from the moddle descriptor |
| `demo/` | Private bpmn-js integration demo |
| `examples/valid/` | Synthetic BPMN fixtures that must pass |
| `examples/invalid/` | Negative BPMN fixtures that must fail lint |
| `examples/export/` | Golden files of the FHIR export, generated from `examples/valid/` |
| `tools/` | Conformance and publishing checks |
| `docs/` | Architecture (arc42), ADRs, research, primer |

## Commands

```bash
npm run verify              # the quality gate (alias: npm run validate)
npm test                    # Vitest suite (extension/test/)
npm run check:conformance   # lint + negative fixtures + roundtrip + XSD + namespace
npm run check:packages      # publishing conventions
npm run check:versions      # release metadata agrees on one version
npm run xsd:gen             # regenerate schema/fhir-mapping.xsd from the descriptor
npm run check:fhir-xml      # validate examples/export against the FHIR XML schema (downloads it once; not part of verify)
npm run dev                 # demo modeler
npm run build               # build the demo
```

`npm run verify` is the required local quality gate and is what CI runs.
BPMN-core XSD validation (`check:xsd`) is informational, because the standard
schema does not validate foreign extension content; BPMN linting, the negative
fixtures, moddle roundtrip stability, the generated-XSD drift guard and
extension XSD validation are blocking. `npm run lint:invalid` is expected to
exit non-zero; `npm run check:invalid` is the passing form of the same check.

## Extension rules

FHIR mapping data belongs only in `fm:` elements under
`bpmn:extensionElements`. Do not change BPMN core structures, and do not store
mapping meaning in BPMN-DI. Generated `bpmn:TextAnnotation` /
`bpmn:Association` comments carry an `fm:GeneratedComment` marker and are
removed completely when hidden. Examples and tests must use clearly synthetic
data.

The moddle descriptor is `extension/src/moddle/fhir-mapping.json`. After
changing it, run `npm run xsd:gen` and commit the regenerated schema, and keep
`extension/src/core/types.js` and `extension/src/types.d.ts` in step.

The defaults (FHIR R4, `hl7.fhir.r4.core`, annotatable BPMN element types)
live in `extension/src/config/mapping-config.json`; consumers override them
with `createMappingConfig()`. A new lint rule needs a fixture under
`examples/invalid/` with an `expect-lint:` comment naming the rule.

Ask a maintainer before you

- rename or remove a moddle type or property, or change the `uri` or `prefix`
  (breaking: existing diagrams stop loading correctly),
- add a runtime dependency to `extension/package.json`,
- edit a fixture under `examples/invalid/`.

## Branches and pull requests

- `dev` is the integration branch. Branch from `dev` (`feat/…`, `fix/…`,
  `docs/…`, `chore/…`) and open the pull request **into `dev`**.
- **Stacked pull requests are welcome.** When a change builds on an open pull
  request, branch from that branch, open the pull request against it and say
  so in the description ("Stacked on #123"). Retarget to `dev` once the parent
  is merged. The `validate` workflow runs for every pull request whatever its
  base branch, and runs again when a pull request is retargeted.
- `main` holds released states. Promote a release through a separate `dev` to
  `main` pull request. Do not push directly to `main`.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/). They drive
the version and the changelog:

| Prefix | Effect |
|---|---|
| `fix:` | patch release |
| `feat:` | minor release |
| `feat!:`, `fix!:` or a `BREAKING CHANGE:` footer | major release (minor while the version is below 1.0.0) |
| `docs:`, `chore:`, `test:`, `refactor:`, `ci:` | no release on their own |

## Releases and publishing

The published package is
`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping` on GitHub
Packages (`https://npm.pkg.github.com`). Release Please maintains the release
pull request on `main`, tags releases as `fhir-mapping-v<version>` and writes
`extension/CHANGELOG.md`. Do not publish manually.

Release Please runs with the built-in `GITHUB_TOKEN`. GitHub starts no
workflows for events caused by that token, so `release-please.yml` starts the
follow-up work itself:

- **Publishing.** When Release Please has created a release,
  `release-please.yml` calls `publish.yml` with the new tag. `publish.yml` also
  runs when a person publishes a GitHub Release, and can be dispatched by hand
  from `main` for an existing tag (recovery). Publishing an already published
  version is skipped.
- **Validating the release pull request.** `release-please.yml` dispatches the
  `validate` workflow on the release branch each time it creates or updates
  the release pull request; the checks appear on that pull request. Wait for
  them before merging. If they are missing, run the workflow by hand: Actions,
  `validate`, "Run workflow", and select the `release-please--…` branch.

Secrets: none is required. `publish.yml` authenticates with `GITHUB_TOKEN`
(`packages: write`). If the organisation's package permissions reject that
token, a maintainer adds a repository secret `GH_PACKAGES_TOKEN` (or
`PACKAGES_TOKEN`) holding a token with `write:packages`; the workflow prefers
it when present and names the missing permission in its error when publishing
is refused.

Check the prospective archive before a release:

```bash
cd extension
npm pack --dry-run
```

### Version consistency and release handoff

`extension/package.json` is the version reference for each checkout. Release
Please updates the coupled artifacts listed in
[ADR-0001](docs/adr/0001-versioning-and-release-please.md): the lint plugin,
the moddle descriptor's `version`, the XSD version line, `CITATION.cff`,
`codemeta.json` and both workspace entries in the root lockfile. Never edit
these versions by hand. `npm run check:versions` compares them; it is part of
`npm run verify`, the pre-push hook, PR validation and the publish gate. The
publish gate additionally checks that the release tag equals
`fhir-mapping-v<package version>`.

After every release:

1. Check the release tag and the successful publish workflow on `main`.
2. Open a pull request with **base `dev`, head `main`** to bring the release
   manifest, package versions, lockfile, schema and changelog back to
   development.
3. Wait for validation and merge using a **merge commit**. Do not squash or
   rebase the release handoff.
4. Update the local `dev` checkout and run `npm run check:versions` before
   starting the next release cycle.

The namespace URI, FHIR versions, FHIR package versions, dependency versions
and the CFF schema version do not track the package version. The private demo
has its own version.
