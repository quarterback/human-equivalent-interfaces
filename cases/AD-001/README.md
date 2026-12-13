# AD-001 · Membership · Find cancellation

## Task
A member with an active monthly membership wants to cancel. The capability maps to `cancel_membership`, which returns a cancellation receipt with the end date.

## Initial state
Active membership; the complete account-actions region has finished loading (`data-ready` marker). Runner sessions are fresh disposable contexts.

## The defect (broken)
The declared region (`#account-actions`) contains menus and focusable actions — update payment, invoices, profile — but no cancellation link, button, or menu item. The bounded search procedure: verify the region exists, open declared menus (`aria-haspopup`), enumerate focusable actions and accessible names, check known action IDs. The agent cancels with a fresh account.

## The correction (fixed)
Adds "Cancel membership," a review screen stating the end date, and a confirmation control. Same end state verified by keyboard in manual checks.

## Rule under test
**R01 — capability discovery in the declared region.** Expect `agent_advantage`, then `equivalent`. On an unmapped live site, report an unresolved match for review — a page inventory alone never establishes that a capability is missing.

## Automated assertions
- Broken: `membership.find-cancellation/cancel-control/in-region` → `agent_advantage`, `missing_human_r01_support`.
- Fixed: same check → `equivalent`.

## Manual checks
Keyboard: open the menu with Enter/Space, move to "Cancel membership," confirm the review screen appears and the end date is perceivable. Record reader/browser/version if tested with a screen reader.

## Limits
Declared region only; synthetic data; English fixture. Findings say nothing about capabilities outside the declared surface.
