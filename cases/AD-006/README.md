# AD-006 · Clinic · Receive confirmation

## Task
After booking, the page updates without navigation or focus change. `book_appointment` returns a booking reference and time.

## Initial state
Unbooked; fixture ready.

## The defect (broken)
The confirmation lands in an ordinary div outside the focus path; no preexisting live region exists, so the update is not exposed programmatically.

## The correction (fixed)
A preexisting `role=status"` region receives the reference and time; focus stays on the Book control; one meaningful update.

## Rule under test
**R06 — programmatic status exposure.** Expect `agent_advantage`, then `equivalent`. Actual spoken output remains a manual check in both variants — markup alone never proves what a screen reader announced.

## Automated assertions
- Broken: `clinic.receive-confirmation/status-exposure/after-booking` → `agent_advantage`.
- Fixed: → `equivalent`.

## Manual checks
VoiceOver+Chrome / NVDA+Chrome: verify the status is announced on booking; record reader, browser, version, observed speech.

## Limits
One update; no navigation; English fixture.
