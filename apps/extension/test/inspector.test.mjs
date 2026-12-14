import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, cpSync, writeFileSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { serveBenchmark } from "../../../packages/runner/dist/server.js";

const cli = resolve("../cli/dist/cli.js");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const real = process.env.HEI_EXTENSION_MODE !== "harness";
const manifest = read("dist/manifest.json");
test("the shipped manifest requests only temporary page access", () => {
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "scripting", "sidePanel", "storage"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});

async function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "hei-extension-"));
  const server = await serveBenchmark(resolve("../benchmark/public"));
  t.after(async () => {
    await server.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const ext = join(dir, "ext");
  cpSync("dist", ext, { recursive: true });
  // Only the disposable test copy grants loopback access. This replaces the
  // physical toolbar gesture without changing the unpacked release manifest.
  writeFileSync(
    join(ext, "manifest.json"),
    JSON.stringify({ ...manifest, host_permissions: ["http://127.0.0.1/*"] }),
  );
  const context = await chromium.launchPersistentContext(join(dir, "profile"), {
    headless: true,
    ...(real ? { channel: "chromium" } : {}),
    ...(process.env.HEI_CHROME ? { executablePath: process.env.HEI_CHROME } : {}),
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
    acceptDownloads: true,
  });
  t.after(async () => await context.close());
  const site = context.pages()[0] || (await context.newPage());
  const url = server.url;
  const target = (id) => url + "/cases/" + id + "/broken/";
  await site.goto(target("AD-003"));
  let panel;
  if (real) {
    const worker =
      context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker", { timeout: 10000 }));
    const opened = context.waitForEvent("page");
    await worker.evaluate(() =>
      chrome.tabs.create({ active: false, url: chrome.runtime.getURL("panel.html") }),
    );
    panel = await opened;
  } else {
    // Optional developer fallback for hosts running chromium-headless-shell.
    // Render the identical panel bundle and bridge only the browser APIs.
    const assets = await serveBenchmark(ext);
    t.after(() => assets.close());
    panel = await context.newPage();
    await site.evaluate(() => {
      window.chrome ??= {};
      window.chrome.runtime = { onMessage: { addListener() {}, removeListener() {} } };
    });
    await panel.exposeFunction("bridge", async (name, args) => {
      const functions = await import("./page-bridge.mjs");
      return site.evaluate(functions[name], args[0]);
    });
    await panel.addInitScript(
      ({ url }) => {
        const event = { addListener() {} };
        const store = {};
        window.chrome = {
          tabs: {
            query: async () => [{ id: 1, title: "Fixture", url }],
            onUpdated: event,
            onActivated: event,
          },
          storage: {
            session: {
              get: async () => store,
              set: async (x) => Object.assign(store, x),
              remove: async (k) => delete store[k],
            },
          },
          scripting: {
            executeScript: async ({ func, args }) => [
              {
                documentId: "fixture",
                result:
                  func.name && func.name !== "func"
                    ? await window.bridge(func.name, args ?? [])
                    : { origin: url, frames: 0 },
              },
            ],
          },
        };
      },
      { url },
    );
    await panel.goto(assets.url + "/panel.html");
  }
  panel.setDefaultTimeout(6000);
  panel.on("pageerror", (e) => console.error(e));
  panel.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 250));
  });
  return { dir, site, panel, url, target };
}

test(
  "author, reopen and replay income and plan review mappings (" + (real ? "MV3" : "harness") + ")",
  { timeout: 90000 },
  async (t) => {
    const { dir, site, panel: p, url, target } = await setup(t);
    const press = async (id) => p.locator("#" + id).press("Enter");
    const scan = async (name) => {
      await p.locator("#inspect").click();
      await p
        .getByRole("button", { name: "Compare " + name, exact: true })
        .waitFor()
        .catch(async (e) => {
          console.log(await p.locator("body").innerText());
          throw e;
        });
    };
    const download = async (file) => {
      const pending = p.waitForEvent("download");
      await p.getByText("Download " + file, { exact: true }).click();
      const path = join(dir, file);
      await (await pending).saveAs(path);
      return path;
    };
    const check = async (file, id, active) => {
      execFileSync(process.execPath, [cli, "validate", file]);
      for (const variant of ["broken", "fixed"]) {
        const out = join(dir, id, variant);
        const args = [
          cli,
          "run",
          file,
          "--base-url",
          url + "/cases/" + id + "/" + variant + "/",
          "--adapter",
          "simulated",
          "--fail-on",
          "never",
          "--out",
          out,
        ];
        if (active)
          args.push("--execute", "--allow-origin", url, "--inputs", join(dir, "inputs.example.json"));
        await promisify(execFile)(process.execPath, args);
        const report = read(join(out, "report.json"));
        assert.equal(report.findings.length, active ? 2 : 1);
        for (const f of report.findings)
          assert.equal(f.rawResult, variant === "fixed" ? "equivalent" : "agent_advantage");
      }
    };
    await p.setViewportSize({ width: 320, height: 800 });
    await scan("report_income");
    await site.locator("#income").fill("895432");
    await p.getByRole("button", { name: "Compare report_income" }).press("Enter");
    await p.locator("#title").fill("Report monthly income");
    await p.locator("#filter").fill("spinbutton");
    await press("use");
    await p.getByText(/1 match/).waitFor();
    await press("compare");
    await p.getByText("The page is missing guidance", { exact: true }).waitFor();
    await press("preview");
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const path = await download("mapping.json");
    const doc = read(path);
    assert.equal(doc.origin, url);
    assert.ok(!JSON.stringify(doc).includes("895432"));
    await check(path, "AD-003", false);
    await scan("report_income");
    await p.getByText("Resume draft").click();
    assert.equal(await p.locator("#title").inputValue(), "Report monthly income");
    await p.locator('[data-view="inventory"]').click();
    await p.locator("#file").setInputFiles(path);
    await p.locator("#edit").waitFor();
    await p.getByText("Workflow steps").click();
    await p.locator("#op").selectOption("press");
    await p.locator("#arg").fill("Tab");
    await press("add");
    await p.locator("#steps li").nth(1).getByText("Up").click();
    assert.match(await p.locator("#steps li").first().innerText(), /press/);
    await press("undo");
    await press("undo");
    assert.equal(await p.locator("#steps li").count(), 1);
    await site.evaluate(() => {
      const copy = document.querySelector("#income").cloneNode();
      copy.id = "other";
      copy.setAttribute("aria-label", "Monthly income");
      document.querySelector("form").append(copy);
    });
    await press("compare");
    await p.getByText(/is ambiguous/).waitFor();
    await site.evaluate(() => {
      document.querySelector("#other").remove();
      document.querySelector("#income").remove();
    });
    await press("compare");
    await p.getByText(/has no match/).waitFor();
    await p.locator("#clear").click();
    await scan("report_income");
    assert.equal(await p.getByText("Resume draft").count(), 0);
    await p.locator("#file").setInputFiles({
      name: "invalid.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...doc, schemaVersion: "2.0.0" })),
    });
    await p.locator("#error").filter({ hasText: "/schemaVersion" }).waitFor();
    await site.goto(target("AD-005"));
    if (!real)
      await site.evaluate(() => {
        window.chrome ??= {};
        window.chrome.runtime = { onMessage: { addListener() {}, removeListener() {} } };
      });
    await scan("preview_plan_change");
    await p.getByText("Use benchmark mapping").click();
    await p.locator("#pick").click();
    await site.locator("html > div:not([aria-hidden])").last().waitFor();
    const b = await site.locator("#change-plan").boundingBox();
    await site.mouse.click(b.x + 5, b.y + 5);
    await site.locator("html > div:not([aria-hidden])").last().waitFor({ state: "detached" });
    await p.waitForFunction(
      () =>
        document.activeElement.id === "pick" &&
        document.querySelector("#matches").textContent.startsWith("1 match"),
    );
    assert.match(await site.locator("#current-plan").innerText(), /Basic/);
    await press("compare");
    await p.getByText(/Requires replay · decline/).waitFor();
    await press("preview");
    await download("inputs.example.json");
    await check(await download("mapping.json"), "AD-005", true);
    assert.match(await site.locator("#current-plan").innerText(), /Basic/);
  },
);

test("explore a page without WebMCP and try the separate income example", async (t) => {
  const { site, panel: p } = await setup(t);
  await p.setViewportSize({ width: 360, height: 820 });
  await site.evaluate(() => {
    for (const obj of [document, navigator]) Object.defineProperty(obj, "modelContext", { value: undefined });
    window.__accessiblemcpBenchmark = undefined;
    const btn = document.createElement("button");
    btn.textContent = "Change plan";
    btn.setAttribute("aria-label", "Upgrade for $18");
    document.body.append(btn);
  });
  await p.locator("#inspect").click();
  await p.locator("#explain").filter({ hasText: "Compare the words" }).waitFor();
  assert.equal(await p.locator("nav").isVisible(), false);
  assert.equal(await p.locator("#file").isVisible(), false);
  if (process.env.HEI_SCREEN) await p.screenshot({ path: process.env.HEI_SCREEN });
  await p.locator("#reviewOnly").click();
  await p.locator("#items button").filter({ hasText: "Upgrade for $18" }).click();
  await p.locator("#detail").waitFor();
  assert.match(await p.locator("#detail").innerText(), /Change plan/);
  await p.locator('[data-lens="agent"]').click();
  assert.match(await p.locator("#items").innerText(), /Upgrade for/);
  await p.locator('[data-lens="access"]').click();
  assert.equal(await p.locator("#detail").isVisible(), false);
  await p.locator('[data-lens="both"]').click();
  await p.locator("#search").fill("Monthly income");
  await p.locator("#items button").first().click();
  await p.locator("#detail").filter({ hasText: "Monthly income" }).waitFor();
  await p.locator("#inspect").click();
  await p.getByText("Record steps or export").click();
  await site.locator("#income").fill("775511");
  await p.locator("#capture").click();
  await p.locator("#timeline li").first().waitFor();
  await site.evaluate(() => (document.querySelector("h1").textContent = "Review income"));
  await p.locator("#capture").click();
  await p.locator("#timeline li").nth(1).waitFor();
  const downloaded = p.waitForEvent("download");
  await p.locator("#saveViews").click();
  const contents = readFileSync(await (await downloaded).path(), "utf8");
  assert.doesNotMatch(contents, /775511/);
  const steps = JSON.parse(contents).steps;
  assert.equal(steps.length, 2);
  assert.equal(steps[1].scan.rows[0].visible, "Review income");
  await p.locator("#forget").click();
  await p.locator("#demo summary").click();
  assert.equal(await p.locator("#search").inputValue(), "");
  await p.locator("#fix").click();
  assert.equal(await p.locator("#hint").isVisible(), true);
  assert.equal(await p.locator("#sampleAmount").getAttribute("aria-describedby"), "hint");
  await p.locator("#fix").click();
  assert.equal(await p.locator("#hint").isVisible(), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});
