# Valid BPMN fixtures

These BPMN files contain only synthetic data and are used by the conformance
checks (`npm run check:conformance`).

| File | Purpose |
|---|---|
| `minimal-valid.bpmn` | Smallest structurally valid diagram with one `fm:` mapping |

The negative fixtures live in [`../invalid/`](../invalid/). Each of them must
be rejected by `bpmnlint` (`npm run check:invalid`); do not "fix" them.
