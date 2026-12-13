# Implementation log

Running log per spec §9: commands, verified outcomes, design deviations, unresolved dependencies.

## 2026-12-13 — Gate 1: prove one comparison (DONE)

**Environment.** Node v24.22.1 (LTS), pnpm 9.15.9 via corepack, macOS arm64, git 2.50.1, TypeScript 5.6.3, Ajv 8.20.0, Playwright 1.49.x with bundled Chromium 160.0.8195.19.

**Built.** Workspace scaffold; `contracts` (mapping/exception schemas, offline validator, import limits, canonical digest); `engine` (verdict algebra, exception matching, baseline comparison, phrase/fact matching); `browser` (probe checking both API locations, native + simulated adapters with benchmark handshake, accessible name/description subset, visible predicate); `runner` (loopback static server, Playwright runMapping with readiness wait); `reports` (JSON report + text summary); AD-003 broken/fixed fixtures; `cases/AD-003` (mapping, inputs, expected, README); decision records 0000–0003; methodology and rule catalog.

**Verified commands.**

- `pnpm build` — green.
- `pnpm test` — 27/27 pass (contracts 3, engine 10, runner 14: 8 Gate 1 browser tests + 6 validation).
- `pnpm test:benchmark` (simulated) — exit 0; broken `agent_advantage`, fixed `equivalent`; matches expected.
- `pnpm test:native` — exit 0 with `--enable-features=WebMCP`: native evidence on Chromium 160, API at `document.modelContext`; matches expected.
- Three consecutive simulated runs — identical verdicts.

**Gate 1 required outcomes — all proven by tests.**

- Broken result, corrected result, same mapping on both variants — gate1 tests 1–2.
- Paraphrase review — unlisted wording → `needs_review` / `unrecognized_wording` (test 3; engine unit test).
- Missing API — native without flag → `unsupported` → `insufficient_evidence`, no silent simulation fallback (test 4).
- Stale selector — `insufficient_evidence` + diagnostic (test 5).
- Exception mechanics — active exception → `intentional_difference` with raw evidence retained; expiry at start of UTC date (test 6, engine tests).
- Intentionally reintroduced defect flips fixed back to `agent_advantage` (test 7) — the regression test CI will use.
- Evaluator isolation — renamed fixture keeps the verdict; changed observed behavior changes the verdict without touching the mapping (test 8).

**Design deviations from the spec text (all traced to decisions).**

1. Decision 0001: native acceptance defined per pinned build, because no stable channel ships WebMCP today.
2. Decision 0002: simulated boundary = benchmark handshake marker, since spec §7 replays user mappings against `benchmark serve`.
3. Decision 0003: visible predicate operationalized (published verbatim in methodology.md).
4. Added `wording: "unlisted"` observation flag — the spec's "unrecognized alternatives go to review" needs a vehicle; see methodology.
5. Mapping schema gained an optional `origin` field (export binding, spec §7) and enumerated press key list (contract A3).

**Native compatibility discovered by probing** — see `docs/compatibility.md`. Notable: `getTools()` returns a Promise in Chromium 160; `registerTool()` is async and readiness must follow it.

**Unresolved / next (Gate 2).** Rules R01, R02, R04–R08 observation runners; scenarios AD-001/2/4–8; engine controls (10 items); static demo site with walkthroughs; review-burden reporting; axe-core supplementary checks; reproducibility tooling across full suite.
