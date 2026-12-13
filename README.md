# AccessibleMCP

**Compare what people and agents can do on the web.**

AccessibleMCP is an open-source benchmark, command-line application, and Chrome extension that puts a website's human interface and its WebMCP tools side by side and records the differences with evidence. A designer maps a tool to the matching interaction on a page and exports a test. A developer replays that test against a controlled build, inspects the evidence, fixes the gap, and catches a recurrence in CI. A researcher reproduces the finding without an AI subscription or an account.

This repository is part of a body of decision-engineering work: codify the rules, separate the layers, audit the agents, keep a human in the decision loop. The comparison engine never invents a score. Every verdict names a rule, a checkpoint, the observations behind it, and what would reverse it. The methodology, the rule catalog, and the decision journal in `docs/decisions/` are as much the product as the code.

**First demonstration (AD-003).** A fictional benefits application asks for "Monthly income." The person sees the label and nothing else. The agent's `report_income` tool receives "Enter gross monthly income before taxes." AccessibleMCP shows the two sources side by side, maps the field, exports the test, replays it against the broken and fixed builds, and reports exactly what changed. See `cases/AD-003/README.md`.

## Status

Gate 1 of 5 complete when this README says so. Current gate progress lives in `docs/implementation-log.md`.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `packages/contracts` | Versioned JSON Schemas (2020-12), validators, example files. |
| `packages/engine` | Pure comparison rules, verdict algebra, exceptions, baseline comparison. No browser, disk, or network access. |
| `packages/browser` | WebMCP adapters (native and clearly labeled simulated), DOM probes, accessible name/description computation, the operational definition of "visible." |
| `packages/runner` | Playwright sessions, scenario execution, checkpoints, evidence capture, limits. |
| `packages/reports` | Stable JSON, terminal summaries, standalone accessible HTML. |
| `apps/benchmark` | Fictional services, broken/fixed fixture pairs, evidence viewer shell. |
| `apps/cli` | The `accessiblemcp` executable (Gate 3). |
| `apps/extension` | Manifest V3 side panel (Gate 4). |
| `cases` | One folder per scenario: mapping, inputs, expected results, reviewer notes. |
| `docs` | Methodology, rule catalog, decision journal, implementation log. |

## Quick start (Gate 1 harness)

```bash
corepack enable && pnpm install --frozen-lockfile
pnpm build
pnpm test
```

Prerequisites: Node.js 24 LTS (see `engines`), pnpm 9 (pinned via `packageManager`), and a Chromium build for Playwright (`pnpm exec playwright install chromium`). Native WebMCP support is **not** required for the simulated path; see `docs/compatibility.md` for what the pinned browser supports.

## What this project is not

- It does not award accessibility scores, claim WCAG certification, or infer what a screen reader said from markup.
- It does not require an MCP server, a model, a remote database, or a paid service.
- "Conformance" means meeting a named, versioned project test expectation. Nothing here is a W3C standard.

## License

MIT (see `LICENSE`). Distribution identifiers and branding are configurable; nothing is published without the owner's approval.
