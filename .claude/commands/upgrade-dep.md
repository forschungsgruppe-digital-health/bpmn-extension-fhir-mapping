---
description: Upgrade a dependency with compatibility check
allowed-tools: Read, Edit, Bash, Grep, Glob
---

# Upgrade: $ARGUMENTS

Target: $ARGUMENTS (format: "library@version", e.g. "bpmn-js@18", "vitest@4")

This is an ESM npm-workspaces repository with one published bpmn-js extension
(`extension`) and a private `demo` workspace, plain JS + JSDoc, Vitest. The
library ships raw ESM (no build step). The central upgrade risk is
**compatible bpmn-js peer-dependency ranges** between `extension` and `demo` — see AGENTS.md.

1. **Version Assessment**
   - Find current version:    root `package.json`, `demo/package.json` and `extension/package.json`
   (`devDependencies` / `peerDependencies`; the package has no runtime `dependencies`). Detection only.
   - Check the library's changelog and breaking changes.
   - Grep the codebase for deprecated / removed APIs (`extension/src/**`, `tools/**`).

2. **Compatibility Analysis**
   - For bpmn-js ecosystem deps (`bpmn-js`, `bpmn-js-properties-panel`,
     `@bpmn-io/properties-panel`, `bpmn-moddle`, `bpmnlint`): **peer ranges**
     are declared only in `extension/package.json`; its `devDependencies`,
     `demo` and the root workspace install concrete versions. Confirm that
     these stay inside the extension's peer ranges, and widen the peer ranges
     deliberately rather than pinning.
   - Raise a major of `bpmn-js`, `bpmn-js-properties-panel` or
     `@bpmn-io/properties-panel` in `demo/package.json` and in the
     `devDependencies` of `extension/package.json` together. Otherwise npm
     installs two copies without an error, and the tests of the extension keep
     running on the old one.
   - Installs use `npm install --legacy-peer-deps` (intentional, per AGENTS.md);
     do not "fix" this by tightening peers without sign-off.

3. **Incremental Upgrade**
   - Update the version in the relevant manifest(s).
   - Reinstall with `npm install --legacy-peer-deps`.
   - Fix any broken imports / deprecated API usage in `extension/src/**` and
     `tools/**`. Keep JSDoc types in sync — no TypeScript.
   - If the change touches a moddle descriptor (`extension/src/moddle/*.json`) or
     a properties-panel provider, follow `skills/moddle-extension-review/SKILL.md`.

4. **Testing**
   - `npm run validate` (runs `check:packages` + `versions` + `test:tools` +
     `check:fhir-names` + `check:conformance` + `npm test` +
     `npm run test:panel`, which needs Google Chrome). This is the gate; the narrower commands
     below are for iterating, not a substitute.
   - Narrower: `npm test` (Vitest), `npm run check:packages`,
     `npm run versions` (release version lockstep, including the
     workspace entries in `package-lock.json` — run it after every reinstall),
     `npm run check:conformance` (bpmnlint + negative fixtures + moddle
     roundtrip + XSD drift guard + extension XSD + XSD core + namespace
     consistency).
   - If `.bpmn` files or moddle descriptors are affected, the
     `skills/bpmn-conformance/SKILL.md` gate is `npm run check:conformance`.
   - The `verify` script is the same gate the git hooks (`.githooks/pre-push`) and
     CI run — a green local `verify` means a green CI run.

5. **Commit**
   - One logical commit per step.
   - Conventional Commit message: `chore(deps): upgrade $ARGUMENTS`
     (scope = affected package: `extension` / `demo`, or omit for root).
   - PR description lists all breaking changes and any widened peer ranges.

STOP and ask for human review if:
- A bpmn-js / properties-panel / bpmn-moddle MAJOR change (peer ranges affect all packages
  and downstream consumers).
- A moddle descriptor (`extension/src/moddle/*.json`) renames/removes a type or property —
  that is a breaking (MAJOR) change for published consumers and needs sign-off (AGENTS.md).
- A published package's public `name`, entry points, or registry config would change
  (npmjs.com and GitHub Packages, `@forschungsgruppe-digital-health/*`) — see `skills/bpmn-naming-publishing/SKILL.md`.
- > 10 files modified.
