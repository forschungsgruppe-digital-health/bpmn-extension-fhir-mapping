# FHIR core packages as test data

Compact package indexes of the FHIR core packages, so that the tests run
offline with real content. The extension scans packages at runtime or at build
time and ships none of this: `extension/test/` is not part of the published
package.

| File | Package |
|---|---|
| `hl7.fhir.r4.core-4.0.1.json` | `hl7.fhir.r4.core` 4.0.1 |
| `hl7.fhir.r4b.core-4.3.0.json` | `hl7.fhir.r4b.core` 4.3.0 |
| `hl7.fhir.r5.core-5.0.0.json` | `hl7.fhir.r5.core` 5.0.0 |

Source: <https://packages2.fhir.org/packages>, the default registry. The files
hold names, canonical URLs, shortened descriptions, element structures and the
codes bound to `code` elements. The FHIR specification is published under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)
(<https://hl7.org/fhir/license.html>).

The files are generated, not edited. Regenerate them after a change to the
scanner or to the index format:

```bash
npm run fhir:fixtures          # download the packages once and write the files
npm run fhir:fixtures:check    # fail when the committed files differ
```

Use them through `extension/test/helpers/fhir-fixtures.js`.
