# Human-Equivalent Interfaces (HEI)

Human-Equivalent Interfaces is an independent project that tests whether people retain the information, choices and protections they need when a service offers more than one way to complete a task.

A benefits application asks for “Monthly income.” The software that can fill out the form gets the instruction “Enter gross monthly income before taxes.” The applicant has to guess whether to report take-home pay. [Try the income example](cases/AD-003/README.md) to see how a single line of guidance changes the result.

**HEI Web** is the first implementation. It compares what people can do on a website with what the same service makes available through [WebMCP](https://webmachinelearning.github.io/webmcp/), a browser interface that lets software discover and use actions on a page.

## Install HEI Inspector in Brave or Chrome

[Download HEI Inspector 0.2.0 (ZIP)](https://github.com/quarterback/human-equivalent-interfaces/releases/download/inspector-v0.2.0/hei-inspector-0.2.0.zip) and unzip it. Open `brave://extensions` or `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the extracted folder containing `manifest.json`.

Open a webpage, click HEI Inspector and select **Try an example with a benefits form**. [Read the installation and usage guide](apps/extension/README.md).

## Compare page labels without WebMCP

HEI Inspector compares page text with names it estimates from the page code. For Playwright’s standard and AI snapshots, run the following command from a built checkout.

```sh
./hei-web compare-views https://example.com --out artifacts/views
```

Open `artifacts/views/index.html` and select **Show only items to review**. The CLI also writes `report.json`. Use `--json` for machine-readable output. The CLI opens a fresh Chromium session. It reads labels and matches controls by position against Playwright’s standard and AI snapshots. An unmatched control may have moved, overlapped another control or appeared in only one view.

The report also compares all page text. It lists text that Playwright’s AI snapshot contains but a sighted person cannot see, such as off-screen or 1-pixel text, with the reason. It lists text people can see that the AI snapshot or the standard accessibility snapshot lacks, such as text marked `aria-hidden`. Images and canvases without a text alternative appear for manual review, since a price or warning drawn in them reaches people only. Fields marked invalid without a linked error message are flagged. Screen-reader-only text is often intentional. Text that mentions AI or agents sorts first and is not a verdict.

The scan covers up to 500 rendered controls and headings in the main document. It skips embedded documents, password fields and file inputs, and never reports field values. Check icons, clipped content, offscreen text and custom controls manually. These comparisons do not establish accessibility conformance or predict how a particular screen reader or agent will behave. Review exports for personal information.

## What the benchmark tests

Each example includes a defect, a correction and a test that runs against both versions. A mapping identifies the task, the controls and tools involved, and the point at which to collect evidence. The interfaces can work differently and still meet the same requirement.

| Task | What the test checks |
| --- | --- |
| [Cancel a membership](cases/AD-001/) | Can a member find the cancellation option in the account menu? |
| [Choose an appointment](cases/AD-002/) | Can someone select the same time slot using a keyboard? |
| [Report income](cases/AD-003/) | Does the applicant know which amount to enter before filling out the form? |
| [Upload a document](cases/AD-004/) | Can someone see file type and size limits before choosing a file? |
| [Change a plan](cases/AD-005/) | Can a member review the new price and decline the change before it takes effect? |
| [Confirm a booking](cases/AD-006/) | Can assistive technology detect the confirmation without moving focus? |
| [Correct an address](cases/AD-007/) | Can someone identify the error and retry without losing valid entries? |
| [Renew a permit](cases/AD-008/) | Does the service require the permit holder’s approval before it commits the renewal? |

The permit example shows why the distinction matters. A tool that can renew a permit without approval gives the permit holder less control. HEI records the missing safeguard even when the renewal succeeds.

## Use the CLI

The npm package and terminal command are both `hei-web`. Use Node.js 24. To test a local release archive before publication, run:

```sh
npm install -g ./hei-web-0.1.0.tgz
hei-web --help
```

After publication, use `npx hei-web --help` or `npm install -g hei-web`. Browser commands need Chrome or Chromium. Provide the executable with `--browser-path`. The [publishing guide](docs/packaging.md) explains how to build and test the npm archive.

## Run the demo from source

Use Node.js 24 and pnpm 9.15.9. The simulated benchmark runs locally with synthetic data. It requires no model, API key or browser extension.

```sh
git clone https://github.com/quarterback/human-equivalent-interfaces.git
cd human-equivalent-interfaces
pnpm install --frozen-lockfile
pnpm --filter @accessiblemcp/cli exec playwright install chromium
pnpm build
pnpm test:benchmark
pnpm build:demo
./hei-web benchmark serve --port 4173
```

Open the [benchmark](http://127.0.0.1:4173/demo/) or go straight to [the income example](http://127.0.0.1:4173/demo/cases/AD-003.html). Try the original form, inspect the recorded evidence and open the corrected form. Press Ctrl+C to stop the server.

A successful run matches **16 expected outcomes**. It catches the eight intentional defects and verifies all eight corrections.

## Compare two reports

From the project root, run the following command after the benchmark finishes.

```sh
./hei-web compare \
  artifacts/suite/AD-003/broken/report.json \
  artifacts/suite/AD-003/fixed/report.json \
  --out artifacts/income
```

Open `artifacts/income/index.html`. The comparison should mark the missing instruction as resolved. The underlying JSON reports preserve the observations behind each finding.

## Test with native WebMCP

Run `pnpm test:native` to exercise the browser’s implementation. The native and simulated suites write separate reports. Check [browser compatibility](docs/compatibility.md) before interpreting a failure. Missing browser support leaves a question unanswered.

Use `./hei-web --help` for the full command list. Only replay active steps in a controlled test environment. The `run` command requires `--execute` and an exact `--allow-origin` for active interactions.

## Project status

The benchmark, command-line tool and [HEI Inspector Chrome extension](apps/extension/README.md) are available. The extension lets you select page controls, compare instructions and export a mapping for CLI replay. The original `accessiblemcp` command still works, and the workspace packages retain their `@accessiblemcp` names. See the [HEI proposal](docs/hei.md) for how the method could apply beyond the web.

HEI is a proposed testing method. Each finding applies to a specific task, role and observed interface. A passing result does not establish WCAG compliance or tell you what a screen reader actually announced. Other interfaces, including wearables and neural input systems, remain research topics.

[Methodology](docs/methodology.md) · [Rule catalog](docs/rule-catalog.md) · [CLI packaging](docs/packaging.md) · [Implementation log](docs/implementation-log.md)
