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

## Gate 2 status

All eight rules are implemented and proven end to end: 16 primary assertions (7 agent advantages, 1 human advantage, 8 equivalent) match expected outcomes in **simulated and native** modes, verified across three consecutive runs with identical normalized results. Engine controls cover: reviewed staff-only action (exclusion with named reason), expired exception, ambiguous wording, missing browser support, stale locator, both-paths-missing (shared failure), differing roles (incompatible comparison), unequal units (5 MB vs 5 MiB), valid paraphrase, and zero-tool sites — each control shows an independent change to observed behavior changing the verdict.

## Review burden signal

Which rules most often produce `needs_review` is a signal about this catalog and the mapping schema, not about tested pages. Gate 2 starts reporting per-rule review rates so the procedure can diagnose itself.
