# Methodology

## What a finding is

A finding records a **specific difference in observed behavior** between two paths to the same capability: the agent path (a WebMCP tool, exercised directly) and the human path (browser controls, observed through named channels). Findings never become scores. There is no number that sums them up, no WCAG certification, and no claim about what a screen reader said — actual assistive-technology output stays a manual check, recorded separately with reader, browser, version, and observed speech.

The layers stay separate (this mirrors the architecture of `pbbg-content-schema` and the anti-drift rule in spec §2):

1. **Mapping** — what to test: tools, targets, steps, checkpoints, facts. Never a verdict.
2. **Observation** — raw evidence states per side, captured at a checkpoint.
3. **Rule evaluation** — a pure function over evidence states. The evaluator never reads the expected result, fixture ID, variant name, URL suffix, or application source.
4. **Report** — findings plus evidence index, exceptions applied with their provenance.

## The verdict algebra

Evidence states: `present`, `absent`, `unknown`, `not_applicable`. `absent` is used only after a complete, bounded check; a failed selector, expired session, or unsupported API yields `unknown`.

| agent \ human | present | absent | unknown |
| --- | --- | --- | --- |
| **present** | `equivalent` | `agent_advantage` | `insufficient_evidence` |
| **absent** | `human_advantage` | `needs_review` + shared failure | `insufficient_evidence` |
| **unknown** | `insufficient_evidence` | `insufficient_evidence` | `insufficient_evidence` |

`intentional_difference` never appears in this table. It is applied afterward when a reviewed, unexpired exception matches the finding key and raw result; `rawResult` and all evidence remain in the report. Both-sides-fail is always `needs_review` with reason `both_missing` and a `sharedFailure` flag — equally poor experiences are never silently passed. `unknown` can never be waived into a pass.

One deliberate extension: observed text that is not on the reviewed phrase list is ambiguous, not absent. It sets a `wording: "unlisted"` flag on that side's observation, and the engine downgrades the finding to `needs_review` with reason `unrecognized_wording`. Automatic semantic matching stays deferred; unrecognized alternatives go to review.

## Text and fact comparison

- Unicode NFC, trim, collapse whitespace; comparison is case-insensitive because the reviewed phrase list is the authority.
- Semantic equivalence requires a reviewed list of acceptable phrases or structured facts. Paraphrases not on the list go to review (above).
- Structured facts compare after unit conversion: `"5 MiB"` equals `5242880`; `"5 MB"` does not.

## The operational definition of "visible"

Decision 0003. Guidance text counts as **visible** when every element carrying it:

1. is connected to the document,
2. has a nonzero rendered box,
3. is not `display: none`, not `visibility: hidden` or `collapse`,
4. has computed opacity greater than 0,
5. is not inside an `aria-hidden="true"` subtree, and
6. is a descendant of the declared scope element.

A hidden accessible description alone never satisfies the visible-guidance channel (spec AD-003). Edge cases this predicate gets wrong — clipped, off-screen, or canvas-rendered text — are review material, not verdicts, and the manual checks in each case README cover them.

## Instrument calibration

The benchmark's expected totals exist to catch a vacuous suite: a run that returns all-equal has **failed**, because it means the instrument no longer detects the defects it was built to detect. Engine controls (Gate 2) exercise each failure mode of the decision procedure itself — stale locator, expired exception, ambiguous wording, missing API — the way a confusion matrix tests a classifier. Each control must show that an independent change in observed behavior changes the verdict, and unchanged controls must stay unchanged.

## Independent observations

The agent path and the human path are observed in **independent fresh states** — after the human side is observed, the page is reloaded with storage cleared before any tool runs (and vice versa). A tool call's effects can never pollute a human-path observation; a human interaction's effects can never pollute a tool observation. This is what makes "both paths meet the requirement" a claim about two separate journeys rather than one contaminated session.

## Provenance

Every report records: adapter type (`native`, `simulated`, `prerecorded`), the full probe (build, platform, flags, secure context, API location, per-method availability), the mapping digest, rule and rule-set versions, and per-item evidence (source, channel, checkpoint, locator or schema pointer, method, bounded excerpt ≤ 300 characters, redaction status). Simulated traces are always labeled **Simulated WebMCP** and never counted as native evidence.
