# 0004: Ship the single-file bundle now; treat the native SEA binary as a blocked experiment

## Status

accepted (blocker recorded)

## Context

Gate 3 requires a standalone CLI distribution. The plan was a Node single-executable application: esbuild → CJS bundle → `node --build-sea` → injected binary. Two facts emerged on the build machine (macOS arm64, Node 24.22.1 from nvm):

1. `node --build-sea` does not exist on this Node version; the manual `--experimental-sea-config` + `postject` flow is required.
2. The injected binary segfaults at startup — **including a minimal hello-world SEA built the same way**. The failure is in the injection mechanism on this host, not in our code. Ad-hoc re-signing (`codesign --sign -`) does not fix it.

## Options

1. Keep debugging postject/nvm/code-signing interaction (unbounded; environmental).
2. Ship the esbuild single-file bundle (`bundle.cjs`, ~410 KiB, all dependencies inlined except Playwright, which the spec already plans to keep separately installed via `--browser-path`) and mark the SEA binary blocked.
3. Switch to a different bundler/runtime (Bun compile, Deno compile) — changes the runtime away from the pinned Node LTS.

## Decision

Option 2, with option 3 recorded as the reversal path if the SEA mechanism keeps failing on CI. The bundle runs every non-browser command offline from a clean directory (verified: `--version`, `validate`, `report` from a copied JSON, `compare`). Browser commands need a resolvable Playwright plus a separately installed Chrome/Chromium — the spec's `--browser-path` design, not an embedded browser. Linux x64 is unverified (no Linux host here) and is marked as such.

## Confidence

high

## Reversal signal

A clean CI run (GitHub `macos-14`) builds a hello-world SEA successfully, or Bun/Deno produce a working compiled CLI on both target platforms.

## Consequences

`pnpm package:cli` produces a verified bundle and a known-bad binary attempt; the binary is not published. INSTALL.txt states the unsigned status and the Playwright requirement honestly.
