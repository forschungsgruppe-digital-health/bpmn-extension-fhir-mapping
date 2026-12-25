# Test fixtures

## `medical-terminology.moddle.json`

A verbatim copy of the `mt:` moddle descriptor of
[bpmn-extension-medical-terminology](https://github.com/forschungsgruppe-digital-health/bpmn-extension-medical-terminology)
(`extension/src/moddle/medical-terminology.json` of version `1.0.0-rc.2`, MIT
licence, same copyright holder). In the published `1.0.0-rc.4` only the field
`version` differs.

It is used only by the tests that prove `fm:` and `mt:` data coexist on one
BPMN element and round-trip together. It is test data, not a dependency: the
published package neither imports nor ships it. Refresh the copy when the `mt:`
descriptor changes.
