# HEI Web standalone CLI

Use Node.js 24 and the pinned pnpm version. After installation and build, run the simulated suite before generating the demo so the executable includes recorded reports.

```sh
pnpm test:benchmark
pnpm build:demo
pnpm package:cli
node apps/cli/scripts/smoke-package.mjs /absolute/path/to/chromium
```

The executable, checksum and installation instructions are in `artifacts/pkg/`. In that directory run `shasum -a 256 -c hei-v*.sha256`. If an archive loses the executable bit, run `chmod +x` on the executable. Builds have no publisher signature. macOS uses ad hoc signing.

The executable includes Node, the CLI, Playwright, fixture data and the generated demo. It extracts files into a private temporary directory for each invocation and removes them on normal exit. A forced shutdown may leave a directory behind. Supply a compatible browser separately with `--browser-path`. You do not need a checkout, pnpm or a system Node installation to run the executable.

The smoke test copies only the binary to a temporary directory, runs AD-003 with an explicit browser, renders a saved result and compares the two variants. The CI workflow runs these checks separately on Linux and macOS. Download the matching artifact from a successful run, then verify its checksum.

## Verification record

- Linux x64 passed local smoke checks using Node 24.24.0 and Chromium 158.0.8127.0. The tests used a clean directory on a development host.
- macOS arm64 previously failed at startup. The build now removes the old signature before injection, specifies the Node SEA Mach-O segment and signs the result again. Confirm on macOS before distributing it. See [the original blocker](decisions/0004-packaging-blocker.md).

## Publish the npm CLI

Use the repository root. The CLI workspace and internal libraries stay private. The root package builds the CLI from TypeScript, bundles the internal libraries, and includes only the benchmark inputs, fixture pages and static demo. Playwright installs as a runtime dependency. The extension and native executables have separate distributions.

Use Node 24 and a clean checkout of the release commit. From the root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @accessiblemcp/cli exec playwright install chromium
pnpm test:npm
npm pack
npm publish ./hei-web-0.1.0.tgz --dry-run --access public
```

The smoke test installs the archive into a temporary project and runs all 16 simulated expectations. You can also provide a Chrome path as the argument to `pnpm test:npm`.

When ready, sign in to the npm account that should own the package. Check the account and publish the same archive you tested.

```sh
npm whoami
npm publish ./hei-web-0.1.0.tgz --access public
```

A dry run does not reserve the package name. On subsequent releases update the version and archive name. The npm package installs only the `hei-web` command. Existing checkout scripts `./hei` and `./accessiblemcp` remain local aliases.
