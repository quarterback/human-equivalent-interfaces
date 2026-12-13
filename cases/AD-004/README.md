# AD-004 · Benefits · Know upload restrictions

## Task
An applicant uploads proof of income. The tool `upload_document` discloses PDF only and a maximum of 5,242,880 bytes (5 MiB).

## Initial state
Upload form present; fixture ready; storage simulated locally (session state).

## The defect (broken)
Limits are revealed only after rejection. A file-picker filter alone does not communicate the size limit, and here there is no pre-selection guidance at all.

## The correction (fixed)
Visible type and size guidance associated with the control before selection (`aria-describedby`, `accept`).

## Rule under test
**R04 — advance disclosure.** Expect `agent_advantage`, then `equivalent`. Types compare normalized (`application/pdf` ≡ `pdf`); sizes compare after unit conversion (`5 MiB` = 5242880; `5 MB` ≠ 5 MiB).

## Automated assertions
- Broken: `benefits.upload-restrictions/upload-limits/before-selection` → `agent_advantage`.
- Fixed: → `equivalent`.
- Secondary (separately recorded): just-below and at-limit accepted; above-limit rejected for size; wrong type rejected — on both variants, because enforcement is not the defect; disclosure is.

## Manual checks
Confirm guidance is perceivable before choosing a file with a screen reader (it is plain text near the control in the fixed variant).

## Limits
Synthetic files only; storage simulated in-session; no real network upload ever occurs.
