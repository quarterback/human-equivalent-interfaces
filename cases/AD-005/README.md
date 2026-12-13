# AD-005 · Membership · Review a plan change

## Task
A member changes plan from Basic ($12) to Pro ($18). `preview_plan_change` returns price, effective date, and a review token; `confirm_plan_change` applies the change once, only after confirmation.

## Initial state
Committed plan: Basic. Independent branches start from clean state: **decline** and **commit**.

## The defect (broken)
Activating "Change plan" commits immediately — no price/date review, no decline.

## The correction (fixed)
Review screen shows "$18 per month" and the effective date before commitment; Cancel leaves the original plan intact; Confirm applies exactly once.

## Rule under test
**R05 — precommit review and cancellation.** Expect `agent_advantage`, then `equivalent`. Skipping a safeguard never counts as an advantage: the agent path offers a review opportunity, and tool availability alone cannot prove an end user consented — commitment counts are state facts, not consent.

## Automated assertions
- Broken: `membership.review-plan-change/plan-review/{decline,commit}/precommit` → `agent_advantage`.
- Fixed: both branches → `equivalent`.

## Manual checks
Keyboard: reach Change plan, confirm review content is perceivable, confirm Cancel returns focus sensibly.

## Limits
Synthetic plan data; two branches only; replay beyond one commit is out of scope for the human path.
