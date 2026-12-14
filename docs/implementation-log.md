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

## 2026-12-13 — Gate 2: complete the benchmark (DONE)

**Built on Gate 1.** Generic workflow executor (8 ops, named branches, allowlisted alias+JSON-pointer bindings, budgets: 100 steps/branch, 5s/step with the ending limit recorded, 60s/branch). Observers for R01/R02/R04–R08, each running human and agent phases as independent fresh-state observations. Seven new fixture pairs with documented test-only state probes, per-tab sessionStorage state, and `?reset=1` reset. Seven case folders (mapping/inputs/expected/README) — all mappings validate offline. Suite runner with spec accounting (16 primaries), per-case reports, manifest, normalized digests, exit codes. Static demo generator (`pnpm build:demo`): index with scenarios/dimensions/support, rule catalog, per-case pages with Try/Inspect/Correction/Reset, text walkthroughs for every intentionally inaccessible example, downloadable mappings, precomputed evidence pages labeled with provenance.

**Verified.**
- `pnpm test` — 35/35 (added: 5 controls, 3 isolation/timing).
- Simulated suite — 16/16, exit 0. Native suite (Chromium 160, `--enable-features=WebMCP`) — 16/16, exit 0.
- Three consecutive simulated runs — byte-identical normalized manifests.
- Isolation: one tab's committed state never reaches another tab; `?reset=1` restores initial state.
- Timing: a step that cannot complete ends the branch with `step_time` (5.2s real timeout in test); >100 steps refused with `steps`.
- Demo serves 200 under `/demo/` subpath, all links relative, rendered broken surfaces contain no leaked instruction (the phrase exists only in the agent tool schema).

**Native compatibility discovered by probing** (all in docs/compatibility.md): `getTools()` and `registerTool()` are async; `executeTool` requires the live Tool object and returns a JSON string; Tool objects are opaque handles.

**Design deviations added this gate.**
6. Human/agent phases reload with cleared storage between them — the spec's "two independent observations" made mechanical.
7. `check.applicability.roles` added to the mapping schema for reviewed staff-only actions (excluded with a named reason).
8. Empty-string schema descriptions count as plain absence (no wording flag) so the both-missing control can reach `both_missing`.
9. Playwright step timeouts map to `BudgetExhausted("step_time")` so the limit that ended a run is always named.

**Next (Gate 3).** CLI (`accessiblemcp` executable: doctor/validate/benchmark/run/inspect/compare/report), exit-code matrix, `--execute` + `--allow-origin` replay policy, standalone packaging spike.

## 2026-12-13 — Gate 3: ship the CLI (DONE)

**Built.** `apps/cli` with every §6 command: `--version`, `doctor --json`, `benchmark serve`, `benchmark run`, `validate`, `inspect`, `run`, `compare`, `report`. Exit-code matrix with precedence 4>2>3>1>0; `--fail-on discrepancy|review|never` (never disables finding-based failures only — missing evidence still exits 3); replay policy (`--execute` + exact `--allow-origin`, mapping origin binding refusal, out-of-scope `--inputs` refusal); `--browser-path` override; `--json` single-document stdout with diagnostics on stderr. Standalone HTML report and comparison rendering (no remote assets, no scripts). Shared suite module; root `./accessiblemcp` shim; CI workflow running fixture expectations on PRs with sanitized report artifacts.

**Verified (all acceptance commands from spec §6/§7 executed against the CLI).**
- `--version` 0 · `validate` 0/2 paths · `doctor --json` (probe + handshake; correctly FAILs native without flag, exit 3) · `benchmark serve --port 4173` (clean SIGINT stop) · `benchmark run --adapter simulated` 16/16 exit 0 · `--case AD-003 --adapter native` exit 0 · `inspect <url> --json` (zero tools invoked) · `run` broken (exit 1 default; 0 with `--fail-on never`), fixed (exit 0), `compare` → resolved exit 0, `report --format html` offline.
- Replay: AD-005 without `--execute` → 2; wrong `--allow-origin` → 2; correct pair → 0; out-of-scope inputs → 2; stale locator → 3; native without flag → 3.
- `compare`: regression/shared-failure → 1; disappeared check → missing_coverage (never resolved); role mismatch → 3.
- Secrets canary: no seeded value reaches stdout, report.json, or index.html.
- Tests: 42/42 across contracts/engine/runner/cli (7 CLI test groups spawn the real binary).
- Packaging: single-file esbuild bundle verified offline from a clean directory (version/validate/report/compare). SEA binary blocked: postject-injected Node segfaults at startup on this host including hello-world (decision 0004); Linux x64 unverified. `docs/packaging.md` records status honestly.

**Design deviations added.**
10. `makeValidator()` is async and loads Ajv lazily so the CLI bundles to one file without CJS interop hacks.
11. `inspect` exits 0 with limitations listed when the API is unavailable (inventory-with-limitations is the product); `run` treats adapter-unsupported as exit 3.

**Next (Gate 4).** Chrome extension: MV3 side panel, inspect/choose/locate/describe/compare/export/reopen flow, picker content script, drafts in session storage, keyboard authoring. Then Gate 5 handoff (license attribution, CONTRIBUTING, PRIVACY, changelog, compatibility matrix final).

## 2026-12-14 — HEI Web and Gate 3 follow-up

The desktop archive matched all 117 files in commit 1faa07f. Gate 4 remains deferred. HEI Web retains the original command alias and mapping identifiers.

- Corrected browser override handling, JSON output, case validation and adapter reporting. Populated registries now report `supported`. Empty registries keep `supported_zero_tools`. Earlier reports may label a populated registry as empty.
- Rebuilt the static demo from the actual simulated suite directory. Reports carry their recorded timestamps. Before a suite runs, the demo omits unavailable evidence links.
- Bundled Playwright, the runtime and fixtures with the executable. Added clean-directory smoke checks and a Linux and macOS CI matrix. Mac startup still needs verification.
- Local Linux x64 checks passed with Chromium 158.0.8127.0. All 44 tests passed. Native and simulated suites each matched 16 expectations. The packaged server returned all 76 linked demo URLs. The Linux binary passed a standalone AD-003 run, report and comparison.

## 2026-12-14 — Gate 4, HEI Inspector

- Added an unpacked Chrome side panel, local mapping editor, keyboard control list, pointer picker, draft recovery and JSON export. Installation and limits are in [the extension guide](../apps/extension/README.md).
- The extension uses the existing mapping schema, precompiled for Chrome, and the same R03 observer and decision rules as the CLI. The panel never executes a WebMCP action. The CLI handles the plan review branches in a disposable session.
- R03 now requires every requested guidance channel. The DOM observation omits hidden text and scripts. Added regressions for an invisible instruction and for an instruction without a description association.
- Replayed exported AD-003 and AD-005 mappings on the original and corrected fixtures. Full Chromium tests use an unpacked test copy. The optional local headless-shell harness substitutes Chrome APIs and is reported separately.
- Manual checks remain for real toolbar permissions, screen readers, forced colors and browser restart behavior. No Chrome Web Store submission.
