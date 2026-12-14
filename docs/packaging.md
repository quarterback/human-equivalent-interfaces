# Packaging

`pnpm package:cli` produces, under `artifacts/pkg/`:

| File | What it is | Verified |
| --- | --- | --- |
| `bundle.cjs` | Single-file CLI (~410 KiB). All dependencies inlined except Playwright. Run with any Node 24: `node bundle.cjs --version`. | yes — macOS arm64, from a clean directory with no checkout: `--version`, `validate`, `report` from a copied JSON, `compare` |
| `accessiblemcp-v0.1.0-darwin-arm64` | Node single-executable attempt via `postject`. | **blocked** — the injected binary segfaults at startup on the build host, including a minimal hello-world SEA (decision 0004). Not published. |
| `*.sha256` | Checksums. | yes |
| `INSTALL.txt` | Platform notes, unsigned status, Playwright requirement. | yes |

## Honest status

- **macOS arm64: bundle verified; SEA binary blocked.** The blocker is environmental (nvm Node 24.22.1 + postject + macOS arm64), recorded in decision 0004 with a reversal signal.
- **Linux x64: unverified.** No Linux host was available. Per spec, unverified platforms are marked, not claimed.
- **The browser is never embedded.** Browser commands require a resolvable Playwright installation and a separately installed compatible Chrome/Chromium via `--browser-path`. `doctor` explains each missing prerequisite.

## Non-SEA path that works today

```bash
node artifacts/pkg/bundle.cjs --version
node artifacts/pkg/bundle.cjs validate cases/AD-003/mapping.json
node artifacts/pkg/bundle.cjs report artifacts/after/report.json --format html --output after.html
```

Or from a repository checkout, the `./accessiblemcp` shim and `pnpm accessiblemcp` script both invoke the CLI.
