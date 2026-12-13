# AD-002 · Clinic · Select an appointment

## Task
A patient selects Tuesday 10:30 a.m. (`tue-1030`) from exactly three slots. The tool `select_slot` accepts the stable slot ID.

## Initial state
Three slots rendered; fixture ready. Target slot: `tue-1030`.

## The defect (broken)
Slots are pointer-operable only: no tabindex, no native controls, no keyboard handlers. Pointer selection proven separately; from the focus anchor, the bounded keyboard walk (Tab, arrows, Enter, Space — max 30 actions) never lands focus on any slot.

## The correction (fixed)
Native button controls per slot — Tab reaches them, Enter/Space activates. Focus visibility verified manually.

## Rule under test
**R02 — keyboard completion.** Expect `agent_advantage`, then `equivalent`. An exhausted budget without a complete cycle is inconclusive (`unknown`), never `absent`; `absent` requires the bounded walk to demonstrate no slot can receive focus.

## Automated assertions
- Broken: `clinic.select-appointment/keyboard-select/slot-selected` → `agent_advantage`.
- Fixed: → `equivalent`.

## Manual checks
Verify focus remains visible on each Tab stop; test with a screen reader that selection state is announced.

## Limits
One widget cycle; English fixture; the key list is the fixed runner list.
