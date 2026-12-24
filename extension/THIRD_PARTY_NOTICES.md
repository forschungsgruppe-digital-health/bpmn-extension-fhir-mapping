# Third-party notices

The source code of this package is licensed under the MIT License; see [`LICENSE`](LICENSE).

## Content bundled with the package

The package has no runtime dependencies; `bpmn-js`, `bpmn-js-properties-panel`
and `@bpmn-io/properties-panel` are peer dependencies supplied by the host
application under their own licences (see <https://bpmn.io/license/> for the
bpmn.io licence and its watermark requirement).

The package bundles no third-party content. In particular, it contains no
content of the FHIR specification or of an implementation guide.

## FHIR specification content

FHIR® is a registered trademark of Health Level Seven International (HL7). The
package stores references to FHIR resource types and to canonical URLs of FHIR
`StructureDefinition` resources in BPMN models.

FHIR packages that an application loads (for example `hl7.fhir.r4.core` or an
implementation guide) remain under the terms of their publishers. An index
created at build time with the Vite plugin or `fdh-fhir-index` contains names,
URLs, descriptions, element structures and codes of the package, and the licence
the package declares in its `package.json` (`license`; empty when it declares
none). The properties panel shows that licence in its package list. Check the
terms of the package before you ship such an index with an application.

The repository, not the published package, contains indexes of the three FHIR
core packages as test data; see `extension/test/fixtures/fhir/README.md`.

Update this file whenever third-party content is added to the package tarball.
