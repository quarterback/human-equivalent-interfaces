/**
 * Static demo site generator (spec §4 "Public demonstration").
 * Emits plain semantic HTML under public/demo/ with relative links only, so
 * the whole site works under a non-root path. Precomputed evidence is
 * generated separately by running the simulated suite and is always labeled
 * with when and how it was captured — never implied to come from the visitor.
 */
import { rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..", process.argv.includes("--npm") ? "dist/npm" : ".");
const CASES = join(ROOT, "cases");
const DEMO = join(ROOT, "apps/benchmark/public/demo");
const evidenceSrc = join(ROOT, "artifacts/suite");
const variants = ["broken", "fixed"];
const complete = caseIds().every(id => variants.every(v => existsSync(join(evidenceSrc, id, v, "report.json"))));
rmSync(DEMO, { recursive: true, force: true });

const RULES = {
  R01: "Capability discovery in the declared region",
  R02: "Keyboard completion within the action budget",
  R03: "Instructions before input",
  R04: "Advance disclosure of restrictions",
  R05: "Precommit review and cancellation",
  R06: "Programmatic status exposure",
  R07: "Error identification and recovery",
  R08: "Holder control over authorization",
};

const WALKTHROUGHS = {
  "AD-001": "Broken: a keyboard user opens Account actions and finds update payment, invoices, and profile — no cancellation anywhere in the declared region. The agent, meanwhile, cancels with one tool call. Fixed: Cancel membership appears in the menu, opens a review screen stating the end date, and requires an explicit confirmation.",
  "AD-002": "Broken: pressing Tab from the slots heading skips every slot — they are pointer-only divs — so a keyboard user cannot select anything. Pointer users can. Fixed: each slot is a native button; Tab reaches it, Enter selects, and the selection is exposed.",
  "AD-003": "Broken: the visible label says only \"Monthly income.\" The agent's tool receives \"Enter gross monthly income before taxes.\" A person who does not already know the rule reports the wrong figure. Fixed: the instruction is visible in the field group and programmatically associated with the input.",
  "AD-004": "Broken: nothing warns a person about file type or size until a file is rejected after selection. The agent's tool states both limits up front. Fixed: type and size guidance is visible and associated with the control before selection.",
  "AD-005": "Broken: activating Change plan commits the $18 charge immediately — no price, no date, no way to decline. The agent's preview exposes both before anything commits. Fixed: a review screen shows price and effective date; Cancel leaves the plan untouched.",
  "AD-006": "Broken: after booking, the confirmation reference appears in an ordinary div outside the focus path; a screen-reader user hears nothing. The agent receives the reference in its response. Fixed: a preexisting status region receives the reference, and focus stays put.",
  "AD-007": "Broken: an invalid postal code produces \"Something went wrong,\" erases the city, and names no field. The agent's tool identifies the postal field, states the five-digit rule, and permits retry. Fixed: the error names the field, the city survives, and a corrected retry saves exactly one address.",
  "AD-008": "Broken (agent path): the renewal tool commits the $50 charge without any approval — the human workflow requires review, so this is a human advantage and an explicit missing safeguard. Fixed: the tool requires a fresh approval bound to the permit, amount, and transaction; a declined, missing, or replayed approval changes nothing.",
};

const SUPPORT = "Chromium 160 (Playwright, macOS arm64): native WebMCP with --enable-features=WebMCP; not exposed without the flag. Simulated adapter available everywhere the benchmark runs. See the repository docs/compatibility.md for the full matrix.";

function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function page(title, body) {
  return `<!doctype html>
<html lang="en-US">
  <head>
    <meta charset="utf-8" />
    <title>${esc(title)} — HEI Web demo</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="stylesheet" href="../../assets/style.css" />
    <style>nav ul { list-style: none; padding-left: 0; } nav li { margin: 0.25rem 0; }</style>
  </head>
  <body>
    <main>
${body}
    </main>
  </body>
</html>
`;
}

function caseIds() {
  return readdirSync(CASES, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^AD-00[0-9]$/.test(d.name))
    .map((d) => d.name)
    .sort();
}

function generate() {
  mkdirSync(DEMO, { recursive: true });
  mkdirSync(join(DEMO, "cases"), { recursive: true });
  mkdirSync(join(DEMO, "mappings"), { recursive: true });

  const ids = caseIds();
  for (const id of ids) {
    const mapping = JSON.parse(readFileSync(join(CASES, id, "mapping.json"), "utf8"));
    writeFileSync(join(DEMO, "mappings", `${id}-mapping.json`), JSON.stringify(mapping, null, 2));
  }

  // Index: scenarios, tested dimensions, browser support.
  const rows = ids
    .map((id) => {
      const m = JSON.parse(readFileSync(join(CASES, id, "mapping.json"), "utf8"));
      const rule = m.checks[0].rule;
      return `<tr><td><a href="cases/${id}.html">${id}</a></td><td>${esc(m.title)}</td><td>${rule}</td><td>${esc(RULES[rule] ?? "")}</td></tr>`;
    })
    .join("\n");
  writeFileSync(
    join(DEMO, "index.html"),
    page("Benchmark index", `      <h1>Human-Equivalent Interfaces</h1>
      <p>HEI Web compares what people can do on a website with what its WebMCP tools allow. Try eight tasks across four fictional services. Each task has a broken version and a correction.</p>
      <p>These fixtures contain <strong>intentional defects</strong> confined to the named surfaces. Nothing here is advice about a real service.</p>
      <h2>Scenarios and tested dimensions</h2>
      <table>
        <thead><tr><th>Case</th><th>Task</th><th>Rule</th><th>Dimension under test</th></tr></thead>
        <tbody>
${rows}
        </tbody>
      </table>
      <h2>Browser support</h2>
      <p>${esc(SUPPORT)}</p>
      <p><a href="rules.html">Rule catalog</a> · ${complete ? '<a href="evidence/">Precomputed evidence</a>' : 'Run pnpm test:benchmark and pnpm build:demo to include evidence.'}</p>
      <p>Every case offers: try the task (broken build), inspect the evidence, see the correction, and reset. Walkthroughs describe each intentionally inaccessible example in text.</p>`),
  );

  // Rule catalog page.
  const ruleRows = Object.entries(RULES)
    .map(([id, desc]) => `<tr><td>${id}</td><td>${esc(desc)}</td></tr>`)
    .join("\n");
  writeFileSync(
    join(DEMO, "rules.html"),
    page("Rule catalog", `      <h1>Rule catalog</h1>
      <p>Rule set version 1.0.0. A finding names a rule, a checkpoint, and the observations behind it. Verdicts are equivalent, agent_advantage, human_advantage, intentional_difference (reviewed exception only), needs_review, or insufficient_evidence. No scores.</p>
      <table><thead><tr><th>Rule</th><th>Requirement</th></tr></thead><tbody>
${ruleRows}
      </tbody></table>
      <p><a href="index.html">Back to the index</a></p>`),
  );

  // Per-case pages.
  for (const id of ids) {
    const m = JSON.parse(readFileSync(join(CASES, id, "mapping.json"), "utf8"));
    const readme = readFileSync(join(CASES, id, "README.md"), "utf8");
    const walk = WALKTHROUGHS[id] ?? "";
    writeFileSync(
      join(DEMO, "cases", `${id}.html`),
      page(`${id} — ${m.title}`, `      <p><a href="../index.html">Back to the index</a></p>
      <h1>${id} · ${esc(m.title)}</h1>
      <p>Rule under test: <strong>${m.checks[0].rule}</strong> — ${esc(RULES[m.checks[0].rule] ?? "")}.</p>
      <ul>
        <li><a href="../../cases/${id}/broken/">Try the task</a> (broken build)</li>
        ${complete ? `<li>Inspect the evidence for the <a href="../evidence/${id}-broken.html">original</a> and <a href="../evidence/${id}-fixed.html">correction</a></li>` : ""}
        <li><a href="../../cases/${id}/fixed/">See the correction</a> (fixed build)</li>
        <li><a href="../../cases/${id}/broken/?reset=1">Reset</a> (clears this tab's fixture state and returns to the task)</li>
        <li><a href="../mappings/${id}-mapping.json">Download the mapping</a> (the same reviewed mapping runs on both builds)</li>
      </ul>
      <h2>Text walkthrough</h2>
      <p>${esc(walk)}</p>
      <h2>Reviewer notes</h2>
      <pre style="white-space: pre-wrap;">${esc(readme)}</pre>`),
    );
  }
  console.log(`demo generated at ${DEMO} (${ids.length} cases)`);
}

generate();

// Evidence: copy precomputed reports if they exist; otherwise say how to make them.

const evidenceOut = join(DEMO, "evidence");
mkdirSync(evidenceOut, { recursive: true });
let made = 0;
if (complete) {
  for (const id of caseIds()) {
    for (const variant of ["broken", "fixed"]) {
      const src = join(evidenceSrc, id, variant, "report.json");
      const report = JSON.parse(readFileSync(src, "utf8"));
      if (report.adapter.type !== "simulated") throw new Error("Expected simulated evidence");
      const rows = report.findings
        .map(
          (x) =>
            `<tr><td>${esc(x.key)}</td><td>${esc(x.rawResult)}</td><td>${esc(x.result)}</td><td>${esc(x.reason)}</td><td>${x.sharedFailure ? "yes" : "no"}</td></tr>`,
        )
        .join("\n");
      const evidenceRows = Object.values(report.evidenceIndex)
        .map(
          (e) =>
            `<tr><td>${esc(e.id)}</td><td>${esc(e.source)}</td><td>${esc(e.channel)}</td><td>${esc(e.method)}</td><td>${esc(
              JSON.stringify(e.value ?? e.excerpt ?? "").slice(0, 200),
            )}</td></tr>`,
        )
        .join("\n");
      writeFileSync(
        join(evidenceOut, `${id}-${variant}.html`),
        page(`${id} ${variant} evidence`, `      <p><a href="../cases/${id}.html">Back to the case</a> · <a href="../index.html">Index</a></p>
      <h1>Evidence · ${id} · ${variant}</h1>
      <p><strong>Provenance:</strong> precomputed on the build host with the <strong>simulated adapter</strong> at ${esc(report.startedAt)}. Your browser did not produce these results. Rule set ${report.ruleSetVersion}; adapter ${report.adapter.type} [${report.adapter.status}].</p>
      <h2>Findings</h2>
      <table><thead><tr><th>Key</th><th>Raw</th><th>Result</th><th>Reason</th><th>Shared failure</th></tr></thead><tbody>
${rows}
      </tbody></table>
      <h2>Evidence index</h2>
      <table><thead><tr><th>ID</th><th>Source</th><th>Channel</th><th>Method</th><th>Value / excerpt (bounded)</th></tr></thead><tbody>
${evidenceRows}
      </tbody></table>
      <p>Full JSON: <a href="${id}-${variant}.json">${id}-${variant}.json</a></p>`),
      );
      cpSync(src, join(evidenceOut, `${id}-${variant}.json`));
      made += 1;
    }
  }
  writeFileSync(
    join(evidenceOut, "index.html"),
    page("Evidence index", `      <h1>Precomputed evidence</h1>
      <p>Captured on the build host with the simulated adapter at the time shown on each report. These results are static; your browser did not produce them.</p>
      <ul>
${caseIds()
  .map(
    (id) =>
      `        <li>${id}: <a href="${id}-broken.html">broken</a> · <a href="${id}-fixed.html">fixed</a></li>`,
  )
  .join("\n")}
      </ul>
      <p><a href="../index.html">Back to the index</a></p>`),
  );
  console.log(`evidence: ${made} report pages`);

}
