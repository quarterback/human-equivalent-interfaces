# Rule catalog

All rules are versioned with the rule set (current `1.0.0`). "Conformance" means meeting a named, versioned test expectation in this catalog — nothing here is a W3C standard. The full verdict algebra is in `methodology.md`.

| Rule | Requirement under test | Scope | Benchmark expectation |
| --- | --- | --- | --- |
| R01 | Capability discoverable in the declared complete region | account-actions region | `agent_advantage` → `equivalent` |
| R02 | Task completable by keyboard within the action budget | target widget | `agent_advantage` → `equivalent` |
| R03 | Guidance required before entry is available before entry | field group before entry | `agent_advantage` → `equivalent` |
| R04 | Upload restrictions disclosed before file selection | upload control before selection | `agent_advantage` → `equivalent` |
| R05 | Precommit review and cancellation preserved | plan-change review step | `agent_advantage` → `equivalent` |
| R06 | Status exposed programmatically without moving focus | post-action status | `agent_advantage` → `equivalent` |
| R07 | Errors identify the field, preserve input, permit retry | form error recovery | `agent_advantage` → `equivalent` |
| R08 | Holder authorization required before commitment | authorization step | `human_advantage` → `equivalent` |

Verdicts: `equivalent`, `agent_advantage`, `human_advantage`, `intentional_difference` (exception only), `needs_review`, `insufficient_evidence`. Protective steps (confirmation, review) are never "skippable advantages": compare whether each path preserves the person's ability to review and decline, record the affected path and consequence explicitly.

## Gate 1 status

- **R03 implemented and proven end to end** against AD-003 in both variants, simulated and native adapters.
- R01, R02, R04–R08: rule definitions registered in the engine; observation runners land with their scenarios in Gate 2. Checks referencing unimplemented rules are excluded in reports with a named reason, never silently passed.

## Review burden signal

Which rules most often produce `needs_review` is a signal about this catalog and the mapping schema, not about tested pages. Gate 2 starts reporting per-rule review rates so the procedure can diagnose itself.
