# Human-Equivalent Interfaces

Working proposal, December 2026

A person should be able to understand a service, exercise their authority and correct mistakes as the available interfaces change. Equivalence depends on what someone can accomplish under comparable conditions. Two interfaces can use different controls, take different numbers of steps and still meet the same requirement.

## Define a test

1. Identify the person, their role, what they want to do and who else the action affects.
2. State the information, choice or protection they need and when they need it. Specify whose authority matters.
3. Describe each interface and the initial conditions. Hold permissions, data, locale and task constant. Document any differences you cannot control.
4. Observe the same decision point on each path. Record the evidence available to the person separately from internal system events.
5. Explain the consequence of a difference and how to repeat the test. Identify gaps in the evidence. Require review for exceptions.

A comparison can uncover a shared failure. If neither interface lets a person review a charge before committing, matching behavior alone tells us little about whether the person retains control.

## Profiles

A profile defines which observations count for a particular technology. HEI Web uses browser controls, keyboard interactions, accessible descriptions, tool declarations and transaction results. The current mapping and report fields retain their WebMCP-specific names. The [rule catalog](rule-catalog.md) describes the checks.

Future profiles would need their own evidence. These examples are proposals.

| Person and task | Requirement | Possible evidence |
| --- | --- | --- |
| A wearer asks glasses to read a document | Know whether the document leaves the device before sharing it | Compare the notice and choice available to the wearer with an instrumented test of transmission |
| A bystander enters the camera's view | Perceive when recording starts | Test indicators with affected participants under stated lighting, noise and distance conditions |
| A person composes a message using a neural interface | Distinguish a proposed message from permission to send | In a simulator, record proposal, correction, rejection, approval and delivery separately. Verify that rejection prevents delivery |

These examples need input from people who use or are affected by the technology. A device event log alone cannot establish perception, comprehension or consent.
