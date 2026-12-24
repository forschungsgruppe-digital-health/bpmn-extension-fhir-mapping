---
agent: 'agent'
description: 'Check workspace packages against npm / bpmn.io publishing conventions'
---
Follow `skills/bpmn-naming-publishing/SKILL.md` exactly.

Run `npm run check:packages`, `npm run versions` and the `npm run publish:check` command of the
skill from the repo root and explain every error: name, license, entry points, files in the
tarball, peer dependencies, versions and `publishConfig`. The deterministic check
decides; you explain and propose the diff.
