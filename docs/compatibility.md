# Compatibility matrix

Recorded per decision 0001: native evidence names the exact build, platform, flags, and API location. Probes check each method individually; support is never inferred from a version string.

## WebMCP API surface

| Build | Platform | Flags | Secure context | API location | registerTool | getTools | executeTool | Native AD-003 | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | none | yes | — | no | no | no | not supported (expected `insufficient_evidence`) | 2026-12-13 |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | `--enable-webmcp-testing` | yes | — | no | no | no | not supported | 2026-12-13 |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | `--enable-features=WebMCP` | yes | `document.modelContext` only | yes | yes (returns a Promise) | yes | **pass: broken `agent_advantage`, fixed `equivalent`** | 2026-12-13 |
| Simulated registry (bundled fixture harness) | any | — | — | `window.__accessiblemcpSimulated` | — | — | — | pass: broken `agent_advantage`, fixed `equivalent` (labeled Simulated WebMCP) | 2026-12-13 |

## Implementation notes discovered by probing (not from docs)

- `getTools()` returns a **Promise** in Chromium 160 — await it defensively.
- `registerTool()` is async; fixture readiness (`data-ready`) must follow registration completion.
- `navigator.modelContext` is absent in this build; the probe checks both locations and records which one answered.

## Not yet tested

- Chrome stable / Canary / Edge channels, Windows, Linux.
- Tool identity across navigation and re-enumeration.
- `outputSchema` (added to the draft 2026-11-02; this build predates reliable support).

A simulated run alone is not native release acceptance (decision 0001). Update this table whenever the pinned browser changes.
