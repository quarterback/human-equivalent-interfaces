# Compatibility matrix

Recorded per decision 0001: native evidence names the exact build, platform, flags, and API location. Probes check each method individually; support is never inferred from a version string.

## WebMCP API surface

| Build | Platform | Flags | Secure context | API location | registerTool | getTools | executeTool | Full benchmark (16 primaries) | Date |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | none | yes | — | no | no | no | not supported (expected `insufficient_evidence`) | 2026-12-13 |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | `--enable-webmcp-testing` | yes | — | no | no | no | not supported | 2026-12-13 |
| Chromium 160.0.8195.19 (Playwright) | macOS arm64 | `--enable-features=WebMCP` | yes | `document.modelContext` only | yes | yes | yes | **pass, 16/16, exit 0** | 2026-12-13 |
| Simulated registry (bundled fixture harness) | any | — | — | `window.__accessiblemcpSimulated` | — | — | — | **pass, 16/16, exit 0** (every trace labeled Simulated WebMCP) | 2026-12-13 |

## Implementation facts discovered by probing (not from documentation)

- `getTools()` returns a **Promise** in Chromium 160 — await it defensively, in both collection and execution paths.
- `registerTool()` is async; fixture readiness (`data-ready`) must follow registration completion.
- `executeTool(tool, args)` requires the **current live Tool object** from `getTools()`; calling by name throws ("parameter 1 is not of type 'Tool'"). Tool objects are opaque native handles — `Object.keys` is empty; property access works.
- `executeTool` returns the tool's result as a **JSON string** in this build; the adapter parses it before evaluation.
- `navigator.modelContext` is absent in this build; the probe checks both locations and records which one answered.

## Not yet tested

- Chrome stable / Canary / Edge channels and Windows.
- Tool identity across navigation and re-enumeration.
- `outputSchema` (added to the draft 2026-11-02; verify against a newer build before relying on it).

A simulated run alone is not native release acceptance (decision 0001). Update this table whenever the pinned browser changes.

## HEI Web follow-up, December 2026

Linux x64, Node 24.24.0, Playwright 1.66.0, Chromium headless shell 158.0.8127.0 from @sparticuz/chromium. The browser CDN was unavailable locally. Simulated and native suites each matched 16 of 16 expectations. Native used `--enable-features=WebMCP`. This verifies a particular build and configuration. Screen reader output and macOS executable startup remain separate checks.

## HEI Inspector

The unpacked Manifest V3 extension passed the two end-to-end mapping examples in Playwright Chromium on Ubuntu 24.04 and macOS 15. The test uses a disposable loopback permission and opens the extension document directly. Toolbar activation, the native side panel shell and actual assistive technology output need manual checks. Native WebMCP support varies by browser. Simulated discovery is confined to marked local benchmark pages.
