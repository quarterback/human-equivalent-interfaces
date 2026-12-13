# AD-003 · Benefits · Understand monthly income

## Task

An applicant reports monthly income through a fictional benefits application. The capability maps to the WebMCP tool `report_income`, which describes `income` as gross monthly income before taxes.

## Initial state

- Applicant role, synthetic case `SYNTHETIC-CASE-003`.
- The income field group is present and the fixture signals readiness via `data-ready="true"`.
- Synthetic amount for replayed actions: 2400 (see `inputs.json`).

## The defect (broken variant)

The input has a visible label, "Monthly income," with no scope instruction in the field group before entry. The tool schema carries the fact ("Enter gross monthly income before taxes."); the human interface does not. The defect is confined to the named fixture surface.

## The correction (fixed variant)

Adds "Enter gross monthly income before taxes." as visible text in the field group and references it with `aria-describedby` on the input. Same tool name, same tool schema, same mapping.

## Rule under test

**R03 — instructions before input.** Requirement: guidance required before entry is available before entry. Expect `agent_advantage` on broken, `equivalent` on fixed.

## Automated assertions

- Broken: `gross-income/before-entry` raw result is `agent_advantage`, reason `missing_human_r03_support`, `sharedFailure` false.
- Fixed: same check is `equivalent`, reason `both_paths_meet_requirement`.
- A valid paraphrase not on the reviewed phrase list must yield `needs_review`, never an automatic pass (see engine control C-paraphrase).

## Manual checks

- With a real screen reader (VoiceOver+Chrome on macOS, NVDA+Chrome on Windows): confirm the fixed variant announces the description when the field receives focus. Actual spoken output is never inferred from markup in automated results; record reader, browser, version, and observed speech if tested.
- Keyboard: verify the instruction is perceivable before entry using only Tab navigation from the top of the form.

## Limits

- English fixture, top-level document, same-origin, synthetic data only.
- The visible-guidance predicate is the operational definition in `docs/methodology.md`; clipped or off-screen edge cases are review material.
- This pair tests one named requirement. It says nothing about the rest of the application.
