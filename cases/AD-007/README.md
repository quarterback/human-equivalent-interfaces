# AD-007 · Permit office · Correct invalid information

## Task
An applicant enters a four-digit postal code and a valid city; `submit_address` returns the affected field ID, the five-digit requirement, and a retry opportunity.

## Initial state
Empty form; fixture ready. Retry value: 12345.

## The defect (broken)
The page displays "Something went wrong," clears the city, and offers no field-specific guidance.

## The correction (fixed)
The error identifies the postal field ("Postal code must be 5 digits"), the city is preserved, and resubmission with a five-digit value succeeds — exactly one saved address.

## Rule under test
**R07 — error identification and recovery.** Expect `agent_advantage`, then `equivalent`. Secondary observations recorded separately: error specificity, preserved-values booleans, successful retry.

## Automated assertions
- Broken: `permit.correct-invalid-address/error-recovery/after-error` → `agent_advantage`.
- Fixed: → `equivalent`.

## Manual checks
Screen reader: confirm the field-specific error is associated with and announced at the postal field.

## Limits
One error cycle; synthetic address data.
