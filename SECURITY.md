# Security Policy

> **Status: actively developed research software — not for production use.** This
> package is intended for **synthetic data only**;
> never send real patient data to this project or to its maintainers.

## Supported versions

This project is an actively developed research artefact. Only the latest published version of
the extension package (`@forschungsgruppe-digital-health/bpmn-extension-fhir-mapping`)
receives security fixes; there is no long-term-support branch. The private demo workspace
(`bpmn-fhir-mapping-demo`) is not a published package and is out of scope for releases and
advisories.

## Reporting a vulnerability

Please report security issues **privately** — do **not** open a public issue for an unfixed
vulnerability.

- **Preferred:** open a private
  [GitHub security advisory](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/security/advisories/new)
  ("Report a vulnerability").
- The maintainers (TU Dresden / Forschungsgruppe Digital Health) aim to **acknowledge within 5
  working days** and to share an assessment and remediation plan within **30 days**.
- Include: affected package and version, a description, reproduction steps, and impact. Use **only
  synthetic data** in any reproduction.

## Scope

**In scope:** the publishable `extension` package, the moddle parse/serialize path,
and the build/release/CI
configuration (`.github/workflows/`, `release-please`).

**Out of scope:** the private demo app under `demo/`, documentation-only issues, and anything that would
require committing real patient data (prohibited — see below). General code-quality and lint findings
go through normal issues/PRs, not this process.

## Data handling

This is a healthcare-adjacent project. **Only synthetic clinical data with obviously artificial
content** may appear anywhere — in the repository, issues, pull requests, or reproductions. Never
commit or transmit real patient data or realistic clinical identifiers. See the hard rules in
[AGENTS.md](AGENTS.md).

## Supply chain

Every workflow pins GitHub Actions to commit SHAs (a test in the quality gate checks this) and
installs from the lockfile; a workflow that does not is a defect to report. Advisories for the root
lockfile, development dependencies included, are gated at `high` in CI
(`npm audit --audit-level=high`). Dependabot proposes updates of the dependencies and the actions
(`.github/dependabot.yml`).
Release tags and changelogs are managed by `release-please.yml`, in which Release Please starts only
after the full `validate.yml` has passed on the pushed commit. It is the only workflow that
publishes: it stages each release on npmjs.com for an approval with 2FA and publishes it to GitHub
Packages, from jobs that run no code of the repository or its dependencies
([Publishing](docs/publishing.md)).
