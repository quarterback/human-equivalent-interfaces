# Human-Equivalent Interfaces (HEI)

What can people still understand, decide and do when a service offers another way to complete a task?

HEI is an independent project to test that question. **HEI Web** is the first implementation. It compares a person's experience on a web page with the capabilities a service exposes through WebMCP.

For example, an application asks for monthly income. The tool description tells software to use gross income before taxes. The page never tells the applicant. [Case AD-003](cases/AD-003/README.md) tests whether that instruction appears before the person enters an amount, both visibly and in the field's accessible description.

## Try the benchmark

Use Node.js 24 and pnpm 9.15.9. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm --filter @accessiblemcp/cli exec playwright install chromium
pnpm build
pnpm test:benchmark
pnpm build:demo
./hei benchmark serve --port 4173
```

Open [the demo](http://127.0.0.1:4173/demo/) or [the income example](http://127.0.0.1:4173/demo/cases/AD-003.html). Stop the server with Ctrl+C. The demo includes recorded evidence after you run the simulated suite and rebuild it. The eight examples deliberately include defects. A successful benchmark detects those defects and verifies the corrections.

## Check a result

```sh
./hei compare artifacts/suite/AD-003/broken/report.json artifacts/suite/AD-003/fixed/report.json --out artifacts/income
./hei doctor --launch-arg=--enable-features=WebMCP --json
./hei benchmark run --adapter native --case AD-003
./hei --help
```

Open `artifacts/income/index.html` to read the comparison. Supply `--browser-path` with the path to an installed Chrome or Chromium executable when needed. Simulated results describe the local fixtures. Native runs use the browser's WebMCP implementation.

## Scope and status

- The CLI and benchmark work from a checkout. See [packaging](docs/packaging.md) for standalone executables. The browser extension is deferred.
- Existing `accessiblemcp` commands, workspace package names and mapping IDs remain valid. Use `./hei` or `pnpm hei` for new examples.
- Use reviewed mappings on disposable test environments. Active replay with `run` requires `--execute` and an explicit `--allow-origin`. A missing match needs investigation. It cannot establish that a whole service excludes someone.
- HEI Web covers eight defined tasks. It does not certify WCAG compliance, measure actual spoken output or test wearables or neural devices.

## Documentation

[HEI proposal](docs/hei.md) · [Web methodology](docs/methodology.md) · [Rule catalog](docs/rule-catalog.md) · [Compatibility](docs/compatibility.md) · [Implementation log](docs/implementation-log.md)

For development, run `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:benchmark` and `pnpm test:native`. The two benchmark commands produce separate reports. Lint currently checks TypeScript.
