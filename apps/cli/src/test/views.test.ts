import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

test("compare-views matches Playwright and labels without tools or form data", async (t) => {
  const server = createServer((_, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(`<h1>Profile</h1><button aria-label="Upgrade to Pro">Change plan</button>
  <button aria-label="Cancel"><svg width="12" height="12"></svg></button>
  <button aria-hidden="true">Hidden</button><label>Income<input value="PRIVATEVALUE" aria-describedby="hint"></label>
  <span id="hint">Before tax</span><input type=password value="PASSWORDTEST">
  <button hidden>Invisible</button><button>&lt;script&gt;alert(1)&lt;/script&gt;</button><button style="position:absolute;top:150px;left:20px">Same</button><button style="position:absolute;top:150px;left:20px">Same</button>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const address = server.address();
  if (!address || typeof address === "string") throw Error("missing port");
  const dir = mkdtempSync(join(tmpdir(), "hei-views-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const args = [
    fileURLToPath(new URL("../cli.js", import.meta.url)),
    "compare-views",
    "http://127.0.0.1:" + address.port + "/?token=URLSECRET",
    "--json",
    "--out",
    dir,
  ];
  if (process.env.HEI_CHROME) args.push("--browser-path", process.env.HEI_CHROME);
  const { stdout } = await promisify(execFile)(process.execPath, args);
  const result = JSON.parse(stdout);
  assert.deepEqual(result, JSON.parse(readFileSync(join(dir, "report.json"), "utf8")));
  const html = readFileSync(join(dir, "index.html"), "utf8");
  assert.doesNotMatch(html + stdout, /PRIVATEVALUE|PASSWORDTEST|URLSECRET|Invisible/);
  assert.doesNotMatch(html, /<script>/);
  const [title, plan, cancel, hidden, income] = result.rows;
  assert.equal(title.review.length, 0);
  assert.equal(plan.visible, "Change plan");
  assert.equal(plan.agent.name, "Upgrade to Pro");
  assert.match(plan.agent.ref, /^e/);
  assert.equal(plan.review.length, 1);
  assert.equal(cancel.visible, "");
  assert.equal(cancel.name, "Cancel");
  assert.equal(hidden.accessibility, null);
  assert.equal(hidden.agent?.role, "button");
  assert.equal(hidden.excluded, true);
  assert.equal(result.rows.at(-1).agent, null);
  assert.equal(income.description, "Before tax");
});
