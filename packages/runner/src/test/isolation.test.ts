import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serveBenchmark } from "../server.js";
import { runHumanSteps, BudgetExhausted } from "../executor.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(HERE, "../../../..");
const PUBLIC_ROOT = join(REPO_ROOT, "apps/benchmark/public");

test("isolation + reset: one tab's state never leaks into another; reset restores initial state", { timeout: 60000 }, async () => {
  const server = await serveBenchmark(PUBLIC_ROOT);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext();
    const tab1 = await ctx.newPage();
    const tab2 = await ctx.newPage();
    await tab1.goto(`${server.url}/cases/AD-005/broken/`);
    await tab2.goto(`${server.url}/cases/AD-005/broken/`);
    // Tab 1 commits a plan change.
    await tab1.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) => /change plan/i.test(b.textContent ?? ""));
      if (!(btn instanceof HTMLElement)) throw new Error("change-plan button missing");
      btn.click();
    });
    const probe = () => (window as unknown as { __amcpState: { commitCount: number } }).__amcpState;
    const st1 = await tab1.evaluate(probe);
    const st2 = await tab2.evaluate(probe);
    assert.equal(st1.commitCount, 1, "tab 1 committed");
    assert.equal(st2.commitCount, 0, "tab 2 unaffected (sessionStorage is per-tab)");
    // Reset tab 1 via the documented reset route.
    await tab1.goto(`${server.url}/cases/AD-005/broken/?reset=1`);
    const st1After = await tab1.evaluate(probe);
    assert.equal(st1After.commitCount, 0, "tab 1 restored to initial state");
    const st2Still = await tab2.evaluate(probe);
    assert.equal(st2Still.commitCount, 0, "tab 2 still clean");
  } finally {
    await browser.close();
    await server.close();
  }
});

test("timing limits: a step that cannot complete ends the branch with step_time, recorded", { timeout: 60000 }, async () => {
  const server = await serveBenchmark(PUBLIC_ROOT);
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(`${server.url}/cases/AD-003/fixed/`);
    const mapping = JSON.parse(readFileSync(join(REPO_ROOT, "cases/AD-003/mapping.json"), "utf8"));
    mapping.human.targets["neverAppears"] = { css: "#this-element-does-not-exist" };
    await assert.rejects(
      runHumanSteps(
        { page, mapping, inputs: {}, memory: new Map() },
        [{ op: "waitFor", target: "neverAppears", state: "visible" }],
        "test",
      ),
      (e: unknown) => e instanceof BudgetExhausted && e.kind === "step_time",
    );
  } finally {
    await browser.close();
    await server.close();
  }
});

test("step budget: more than 100 steps per branch is rejected before execution", async () => {
  const mapping = JSON.parse(readFileSync(join(REPO_ROOT, "cases/AD-003/mapping.json"), "utf8"));
  const steps = Array.from({ length: 101 }, () => ({ op: "observe", checkpoint: "x" }));
  // 101 steps: the loop must refuse at the 100-step boundary. Use a stub page.
  const stubPage = { evaluate: async () => ({}), url: () => "about:blank" };
  await assert.rejects(
    runHumanSteps({ page: stubPage as never, mapping, inputs: {}, memory: new Map() }, steps as never, "budget"),
    (e: unknown) => e instanceof BudgetExhausted && e.kind === "steps",
  );
});
