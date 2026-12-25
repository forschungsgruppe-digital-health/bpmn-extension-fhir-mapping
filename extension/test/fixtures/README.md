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

## `camunda/`

Two synthetic diagrams, each with a service task that has two mappings next to
the data of an execution platform: `camunda-7.bpmn` with `camunda:`,
`camunda-8.bpmn` with `zeebe:`. They serve two purposes:

- `extension/test/modeler/camunda-coexistence.integration.test.js` opens them
  in bpmn-js with the moddle descriptors of Camunda, the devDependencies
  `camunda-bpmn-moddle` and `zeebe-bpmn-moddle`.
- They are the diagrams for a trial by hand in Camunda Modeler, with the
  checklist in `docs-site/src/content/docs/camunda-modeler.md`. The automated
  test does not replace it: Camunda Modeler adds behaviors of its own.
