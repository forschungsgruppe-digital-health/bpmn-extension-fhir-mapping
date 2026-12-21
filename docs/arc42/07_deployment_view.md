# 7. Deployment View

_Describes distribution and execution environments. This repository publishes a library; it does not operate a backend service._

> **Stub.** This chapter is completed as the corresponding parts of the
> extension are implemented.

- **Package:** GitHub Packages (`https://npm.pkg.github.com`), published by
  `publish.yml`, which `release-please.yml` calls after Release Please has
  created a release (see [CONTRIBUTING](../../CONTRIBUTING.md#releases-and-publishing)).
- **Demo and documentation:** GitHub Pages (`pages.yml`); the documentation
  site and per-push previews are planned.
- **Namespace documents:** the `fm:` namespace URI is intended to resolve on
  GitHub Pages to the format documentation, descriptor and XSD (planned).
