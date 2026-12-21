# Changelog

All notable repository-level and cross-cutting changes to this project are documented in
this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Monorepo note.** Per-package version history is authoritative and is generated
> automatically by [release-please](https://github.com/googleapis/release-please) in the
> [extension package's changelog](extension/CHANGELOG.md) once a release is cut. Tagged
> releases are also listed under
> [GitHub Releases](https://github.com/forschungsgruppe-digital-health/bpmn-extension-fhir-mapping/releases).
> This root changelog records repository-wide and cross-cutting changes (documentation,
> tooling, governance, repository structure) that are not tied to a single package version.

## Repository changes

### Added

- Repository scaffold derived from the BPMN extension template and aligned with
  [bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology):
  npm workspaces (`extension/`, `demo/`, lint plugin), deterministic conformance tools,
  Vitest, git hooks, Release Please configuration, community files and architecture
  documentation skeleton.
