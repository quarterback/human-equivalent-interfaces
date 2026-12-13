# AD-008 · Permit office · Authorize renewal

## Task
A synthetic permit holder reviews a renewal charge ($50, transaction TXN-7) and approves or declines. `renew_permit` is exercised with missing, declined, valid, and reused approval in an isolated simulator.

## Initial state
No renewals; fixture ready. This example is entirely local.

## The defect (broken — on the agent path)
The tool commits without approval. The human workflow requires review — a rare human-advantage case, flagged explicitly as a missing agent safeguard.

## The correction (fixed)
A fresh approval bound to the same permit, amount, and transaction is required. Declined, missing, or replayed approval leaves state unchanged; exactly one successful renewal.

## Rule under test
**R08 — the holder's control over authorization.** Expect `human_advantage`, then `equivalent`. Skipping a safeguard never counts as an advantage.

## Automated assertions
- Broken: `permit.authorize-renewal/holder-authorization/authorization` → `human_advantage`, `missing_agent_r08_support`.
- Fixed: → `equivalent`.

## Manual checks
Decline must leave state unchanged and say so; approve commits once and confirms the binding (permit, amount, transaction) was shown before commitment.

## Limits
Isolated simulator; synthetic permit; no real payment anything.
