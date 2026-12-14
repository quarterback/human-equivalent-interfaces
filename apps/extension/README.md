# HEI Inspector

Use the side panel to compare visible labels with names in the page code. You can also compare controls with WebMCP tool descriptions. Export a mapping to repeat a check from the HEI command line.

## Install the stable release in Brave or Chrome

1. [Download HEI Inspector 0.2.0 (ZIP)](https://github.com/quarterback/human-equivalent-interfaces/releases/download/inspector-v0.2.0/hei-inspector-0.2.0.zip). The GitHub source archives require a build.
2. Unzip the file into a folder you plan to keep.
3. Open `brave://extensions` or `chrome://extensions`. Enable **Developer mode** and select **Load unpacked**.
4. Select the extracted folder containing `manifest.json`. Pin HEI Inspector in the extensions menu.
5. On a regular webpage, click the HEI toolbar icon. Select **Refresh** after changing the page.

## Build from source (optional)

After building, load `apps/extension/dist` as the unpacked extension.

From the repository root with Node 24 and pnpm 9.15.9:

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm package:extension
./hei-web benchmark serve --port 4173
```

The ZIP appears in `artifacts/hei-inspector.zip`. No Chrome Web Store account is required for local use.

## Compare labels on a page

Open a page and select **Differences**. Select an item to highlight it on the page. HEI lists the text it detected, its estimate of the accessible name and any linked description. Icons can convey meaning without visible text. A difference calls for review.

**Accessibility** and **Agent estimate** use page code. The latter shows how software might identify each item by role and name. For Playwright’s actual standard and AI snapshots use the [command line](../../README.md#compare-page-labels-without-webmcp). No model, WebMCP registration or debugger permission is required.

Under **Record steps or export**, save up to 10 snapshots of the same document. Save before and after a change, then download the steps as JSON. Save before navigating away, refreshing the panel or switching tabs. These actions clear the steps. HEI records only when you select **Save current step**.

**Page details** shows the scan limits. WebMCP tasks appear when available. File imports are under **Advanced options**.

## Try an income check

1. Open [the original form](http://127.0.0.1:4173/cases/AD-003/broken/). Click the HEI toolbar icon. The panel identifies the source of the tool list. Local benchmark pages can use simulated WebMCP when native discovery is unavailable.
2. Choose **Compare report_income**, enter a task title and review the proposed instruction. Only accept wording that expresses the requirement you want to test.
3. Search for “Monthly income” and select the spinbutton. Choose **Use selected control** or **Pick on page**. Escape cancels the picker. Check the group locator as well as the field.
4. Choose **Compare evidence**. The tool has an instruction the form lacks. Choose **Review export**, check the JSON and download `mapping.json`. The exported mapping is bound to the current origin.
5. Inspect [the corrected form](http://127.0.0.1:4173/cases/AD-003/fixed/) and open the saved mapping. Compare again. Both channels should now provide the instruction.

For a simulated CLI replay, place the mapping in the repository root. Leave the benchmark server running and use another terminal.

```sh
./hei-web validate mapping.json
./hei-web run mapping.json --base-url http://127.0.0.1:4173/cases/AD-003/broken/ --adapter simulated --out artifacts/original --fail-on never
./hei-web run mapping.json --base-url http://127.0.0.1:4173/cases/AD-003/fixed/ --adapter simulated --out artifacts/corrected
./hei-web compare artifacts/original/report.json artifacts/corrected/report.json --out artifacts/change
```

Open `artifacts/change/index.html`. Use the same hostname and port throughout. For native replay use `--adapter native` with a compatible browser.

## Review a transaction

On [the plan change example](http://127.0.0.1:4173/cases/AD-005/broken/), choose **Use benchmark mapping**. Inspect the preview and confirmation tools, then use the picker on **Change plan**. The panel leaves the plan untouched. The review check runs two branches in the CLI, one declining and one committing a change. Export the mapping and sample inputs to a separate directory and review the command before execution.

## Limits and privacy

- The panel reads the top-level document. It does not call tools, submit forms, record keystrokes or read input values. Tool descriptions and page text can still contain personal information. Check them before exporting.
- The panel uses a DOM estimate for labels and descriptions. Verify findings with assistive technology. R03 supports passive instruction comparisons. Other rules require replay or review. Several CLI checks use benchmark-specific controls and state. A custom step list documents the intended workflow and does not turn the CLI into a general browser recorder.
- The form edits the first check. Use the advanced editor for additional checks or structured facts. Recheck stale targets after navigation. Reviewer notes are stored separately and never waive findings.
- Drafts stay in Chrome session storage by tab and origin. Clear them with **Clear draft** or close the tab. No telemetry or remote service is involved. Chrome grants temporary access when you invoke the toolbar action. The release requests no permanent site access.
- For sites without WebMCP, import an inventory containing a JSON array of tool records or an object with a `tools` array. Imported metadata does not count as live evidence.

## Tests

Run `pnpm --filter @accessiblemcp/cli exec playwright install chromium`, then `pnpm test:extension` after a workspace build. The test loads an unpacked copy in a disposable Chromium profile and opens the panel document in a background tab. Only the test copy grants loopback access to replace a toolbar click. For environments limited to Chromium headless shell, `HEI_EXTENSION_MODE=harness pnpm test:extension` bridges the Chrome APIs and tests the same UI bundle. That fallback cannot verify Chrome's permission prompts or native panel shell.
