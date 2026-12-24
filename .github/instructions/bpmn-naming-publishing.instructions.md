---
applyTo: "**/package.json"
---
You are editing a workspace package manifest.

Follow `skills/bpmn-naming-publishing/SKILL.md`.

Before proposing a commit or PR, run the deterministic gate and explain any failures:

```bash
npm run check:packages
```

It enforces npm / bpmn.io packaging conventions: an accepted name, a declared license with its
`LICENSE` file in the tarball, entry points (`main` / `exports`) that are in the tarball, imports
that resolve and peer dependencies. `npm run publish:check` adds what would stop a release, such as
a `publishConfig.registry` (see `skills/bpmn-naming-publishing/SKILL.md`).
