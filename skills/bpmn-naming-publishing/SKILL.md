---
name: bpmn-naming-publishing
description: Check the FHIR mapping package against npm/bpmn.io packaging conventions and the publish check before a release or when editing extension/package.json. Verifies name, entry points, files in the tarball, peer dependencies, versions and what stops a release from reaching npmjs.com or GitHub Packages.
---

# Naming & publishing conventions

The deterministic checks decide; you explain and propose the diff.

## Run

```bash
npm run check:packages        # node tools/check-package-conventions.mjs
npm run versions              # node tools/check-versions.mjs
npm run publish:check -- --npm stage --github-packages true --repository forschungsgruppe-digital-health/bpmn-extension-fhir-mapping --private false
```

`npm run publish:check` without options reads the repository variables as CI
passes them; locally it reports that publishing is off.

## What they enforce

- **`check:packages`:** the packaging rules of bpmn.io for `extension/`, read
  from the manifest and from the files `npm pack --dry-run` reports: an
  accepted name, a `license` and a `LICENSE` file in the tarball, entry points
  and `exports` targets that are in the tarball, imports that name a declared
  dependency or peer dependency, the bpmn.io UI stack as `peerDependencies`.
  The private lint plugin is named and not checked.
- **`versions`:** every file that `release-please-config.json` lists under
  `extra-files` agrees with `.release-please-manifest.json`. That the list
  keeps all nine places is checked by
  `extension/test/tools/release-setup.test.js`. After a release candidate it
  also fails on a version that nobody asked for
  (`docs/releasing.md#release-candidates`).
- **`publish:check`:** everything in the repository that would stop a release:
  an unknown value of `NPM_PUBLISH` or `GH_PACKAGES_PUBLISH`, a version
  without a usable dist-tag, a `repository.url` other than this repository, a
  name outside the owner's scope, `"private": true`, a lifecycle script npm
  would run when packing, and any `publishConfig` other than
  `"access": "public"`.
- **`npm test`** (`extension/test/tools/release-setup.test.js`): `LICENSE` is
  identical to the repository `LICENSE`, `THIRD_PARTY_NOTICES.md` is in the
  tarball, every JavaScript entry point of `exports` has a `types` condition,
  and no test file is packed.

## When proposing fixes

- Keep the name `@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`,
  the `exports` map (`"."`, `"./moddle"`, `"./properties-panel"`, `"./diagram"`,
  `"./modeler"`, `"./export"`, `"./fhir"`, `"./vite"` and the others listed
  there) and the declared peer ranges; removing an entry of `exports` is a
  breaking change. Peer ranges must remain compatible with the demo.
- The `extension` package is the only published workspace and declares no
  runtime `dependencies` (adding one needs maintainer approval, see
  `AGENTS.md`). The `demo` workspace and the lint plugin are private.
- Never add `publishConfig.registry`, a `prepare`/`prepack` script or a build
  step: the release packs the files as committed, with `--ignore-scripts`.
- Never edit a version to make `versions` pass; report the file or the version it
  names. The only exceptions are the repairs in `docs/releasing.md`, if you are
  asked for one.
- Never publish by hand, and never set a publish variable, secret or
  environment without an explicit request. `docs/publishing.md` has the setup,
  `docs/releasing.md` the release.

Present a concrete `package.json` diff, then re-run the three commands to
confirm zero errors before opening the PR.
