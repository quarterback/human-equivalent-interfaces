import { STEPS_OPS, type Mapping, type Step, type Locator } from "@accessiblemcp/contracts";
import {
  queryDomScript,
  pageViews,
  differences,
  observeR03,
  jsonPointerGet,
  type AdapterObservation,
  type ToolRecord,
  type PageLike,
} from "@accessiblemcp/browser";
import { evaluate } from "@accessiblemcp/engine";
import { inventory, pageControls, highlight } from "./page";
import { blank, cleanTools, locator, parseMapping, rules, step } from "./model";

const get = (id: string) => document.getElementById(id)!;
const field = (id: string) => get(id) as HTMLInputElement;
const val = (id: string) => field(id).value.trim();
const put = (id: string, s: string) => (field(id).value = s);
const text = (id: string, s: string) => (get(id).textContent = s);
const pretty = (v: unknown) => JSON.stringify(v, null, 2);
const element = (tag: string, s: string) => {
  const node = document.createElement(tag);
  node.textContent = s;
  return node;
};
function options(id: string, items: string[], labels = items) {
  get(id).replaceChildren(...items.map((v, i) => new Option(labels[i], v)));
}
function warn(e: unknown) {
  text("error", e instanceof Error ? e.message : String(e));
  get("error").scrollIntoView({ block: "nearest" });
}
function action(fn: () => unknown) {
  return () => {
    text("error", "");
    void Promise.resolve().then(fn).catch(warn);
  };
}
function click(id: string, fn: () => unknown) {
  get(id).onclick = action(fn);
}
function button(label: string, fn: () => unknown) {
  const b = element("button", label);
  b.onclick = action(fn);
  return b;
}
let epoch = 0,
  tabId = -1,
  documentId = "",
  origin = "",
  key = "",
  mode = "",
  fixture = false;
let tools: ToolRecord[] = [],
  controls: Awaited<ReturnType<typeof pageControls>> = [];
let mapping: Mapping | undefined;
let history: Step[][] = [],
  editing = -1,
  picking = false;
function draft() {
  if (!mapping) throw Error("Create or import a mapping first.");
  return mapping;
}
function persist() {
  if (!mapping || !key) return;
  put("raw", pretty(mapping));
  void chrome.storage.session.set({ [key]: { mapping, notes: val("notes") } }).catch(warn);
}
function clearSession() {
  ++epoch;
  if (picking) void chrome.tabs.sendMessage(tabId, "hei-stop-picker").catch(() => {});
  picking = false;
  key = "";
  documentId = "";
  mapping = undefined;
  tools = [];
  controls = [];
  resetSteps();
  snapshot = { rows: [], total: 0, frames: 0 };
  lens = "both";
  history = [];
  editing = -1;
  get("workspace").hidden = true;
  get("clear").hidden = true;
  document.querySelector("nav")!.hidden = true;
  put("search", "");
  get("browse").append(get("detail"));
  get("items").replaceChildren();
  get("detail").replaceChildren();
  get("detail").hidden = true;
  sample(false);
  for (const id of ["title", "id", "role", "pointer", "phrases", "locator", "ref"]) put(id, "");
  for (const id of ["steps", "controls", "target", "tool", "others", "properties"]) get(id).replaceChildren();
  for (const details of document.querySelectorAll("details")) details.open = false;
  for (const id of ["tools", "results", "files", "example"]) get(id).replaceChildren();
  for (const id of ["notes", "filter", "raw", "branch", "arg"]) put(id, "");
  for (const id of ["matches", "status", "origin", "error", "json", "command"]) text(id, "");
  text("page", "Inspect the current tab");
}
function view(id: string) {
  for (const b of document.querySelectorAll<HTMLButtonElement>("nav button")) {
    const current = b.dataset.view === id;
    get(b.dataset.view!).hidden = !current;
    if (current) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  document.querySelector("nav")!.hidden = !mapping;
  get(id).querySelector("h2")?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function verify(version: number) {
  if (epoch !== version) throw Error("Page changed. Inspect the current tab again.");
}
async function isolated<A, R>(func: (arg: A) => R | Promise<R>, arg: A) {
  const version = epoch;
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    func,
    args: [arg],
  });
  verify(version);
  if (!frame || frame.documentId !== documentId || frame.result === undefined)
    throw Error("Document changed. Inspect again.");
  return frame.result as R;
}
async function inspect() {
  clearSession();
  const version = epoch;
  text("status", "Reading the active page…");
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  verify(version);
  if (!tab?.id || !tab.url?.match(/^https?:\/\//)) {
    text("status", "Open a regular HTTP or HTTPS page and click the HEI toolbar icon to grant access.");
    return;
  }
  tabId = tab.id;
  origin = new URL(tab.url).origin;
  key = `hei:${tabId}:${origin}`;
  text("origin", origin);
  text("page", (tab.title || "Current page").slice(0, 120));
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({ origin: location.origin, frames: window.frames.length }),
  });
  verify(version);
  if (!frame?.documentId || frame.result?.origin !== origin)
    throw Error("Tab changed or access denied. Inspect again.");
  documentId = frame.documentId;
  const captured = await isolated(pageViews, false);
  verify(version);
  snapshot = captured;
  controls = await isolated(pageControls, false);
  const scan = chrome.scripting.executeScript({
    target: { tabId, documentIds: [documentId] },
    world: "MAIN",
    func: inventory,
  });
  const data = await Promise.race([
    scan.then((rows) => rows[0]?.result).catch(() => undefined),
    new Promise<undefined>((resolve) => setTimeout(resolve, 3500)),
  ]);
  verify(version);
  fixture = !!data?.fixture && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);
  mode = data?.mode === "simulated" && fixture ? "simulated" : "native";
  const label: Record<string, string> = {
    empty: "No tools registered",
    unsupported: "WebMCP unavailable",
    failed: "Discovery failed",
    denied: "Access denied",
    partial: "Partial list. Frame or limit exclusions apply.",
    supported: "Discovery complete",
  };
  let status = data ? label[data.status] : "Discovery timed out or blocked";
  try {
    tools = cleanTools(data?.tools ?? []);
  } catch {
    tools = [];
    status = "Unreadable tool descriptions";
  }
  text(
    "scan",
    `${controls.length} ${controls.length === 1 ? "control" : "controls"} · ${new Date().toLocaleTimeString()}${frame.result.frames ? " · Embedded frames excluded" : ""}`,
  );
  text("status", "");
  text("inspect", "Refresh");
  browse();
  renderTools(status ?? "Unknown discovery state");
  const stored = (await chrome.storage.session.get(key))[key];
  verify(version);
  get("workspace").hidden = false;
  view("inventory");
  if (stored) {
    get("clear").hidden = false;
    const resume = button("Resume draft", () => {
      put("notes", stored.notes);
      openMap(stored.mapping);
    });
    resume.dataset.resume = "true";
    get("example").append(resume);
  }
  if (fixture) {
    const example = Object.values(examples).find((m) =>
      m.agent.tools.some((t) => tools.some((u) => u.name === t.name)),
    );
    if (example)
      get("example").append(
        button("Use benchmark mapping", () => openMap({ ...structuredClone(example), origin }, true)),
      );
  }
}
declare const examples: Record<string, Mapping>;
function sample(fixed: boolean) {
  const phrase = examples["AD-003"]!.checks[0]!.fact!.acceptedPhrases![0]!;
  text("instruction", phrase);
  text("hint", phrase);
  get("hint").hidden = !fixed;
  const input = get("sampleAmount");
  if (fixed) input.setAttribute("aria-describedby", "hint");
  else input.removeAttribute("aria-describedby");
  text(
    "verdict",
    fixed
      ? "Both get the same instruction. The form also links the instruction to the field so a screen reader can announce it."
      : "Only the software knows to use income before taxes. The applicant has to guess.",
  );
  text("fix", fixed ? "Show the original form" : "Show the corrected form");
}
click("fix", () => sample(get("hint").hidden));
let snapshot: ReturnType<typeof pageViews> = { rows: [], total: 0, frames: 0 };
let lens = "both";
function browse(limit = 8) {
  const term = val("search").toLowerCase();
  const rows = snapshot.rows;
  const total = rows.filter((row) => differences(row).length).length;
  text("summary", rows.length + " items scanned · " + total + " to review");
  text("reviewOnly", "Differences (" + total + ")");
  text(
    "explain",
    lens === "agent"
      ? "These role and name pairs estimate how software could find controls. Run the CLI for a Playwright snapshot."
      : lens === "access"
        ? "HEI estimates names and descriptions from page code. Check how a screen reader announces them."
        : lens === "diff"
          ? "These items need a closer look. Icons and extra context can explain some differences."
          : "Compare the words on the page with the names in its code. Select an item to find it on the page.",
  );
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-lens]"))
    b.setAttribute("aria-pressed", String(b.dataset.lens === lens));
  const matches = rows.filter(
    (c) =>
      (lens !== "diff" || differences(c).length) &&
      [c.name, c.visible, c.role, c.description, c.role === "spinbutton" ? "number field" : ""]
        .join(" ")
        .toLowerCase()
        .includes(term),
  );
  text(
    "total",
    matches.length
      ? "Showing " + Math.min(limit, matches.length) + " of " + matches.length
      : term
        ? "No matches. Try another name."
        : lens === "diff"
          ? "No label differences detected in this scan."
          : "No items found on this page.",
  );
  const panel = get("detail");
  panel.hidden = true;
  get("browse").append(panel);
  const list = matches.slice(0, limit).map((item) => {
    const issues = differences(item);
    const name = item.excluded ? "Hidden or inert" : item.name || "No name detected";
    const visible = item.visible || "No visible text detected";
    const row = button("", async () => {
      if (row.nextElementSibling === panel && !panel.hidden) {
        panel.hidden = true;
        return;
      }
      const current = await isolated(pageViews, false);
      const fresh = current.rows.find((x) => x.css === item.css);
      if (!fresh || fresh.name !== item.name || fresh.visible !== item.visible || fresh.role !== item.role)
        throw Error("The page changed. Select Refresh to check it again.");
      await isolated(highlight, item.css);
      panel.replaceChildren(
        element("h3", "Page text"),
        element("p", visible),
        element("h3", "Estimated accessible name"),
        element("p", name),
        element("h3", "Linked description"),
        element("p", item.description || "None detected"),
        element("h3", "Automation estimate"),
        element(
          "p",
          item.excluded ? "May be skipped by role searches" : item.role + " · " + (item.name || "Unnamed"),
        ),
        element(
          "small",
          issues.length
            ? issues.join(". ") + ". Check the surrounding text and any icons."
            : "The labels match. This check doesn’t verify the whole task.",
        ),
      );
      row.after(panel);
      panel.hidden = false;
      panel.focus();
    });
    row.append(element("small", [item.role, item.state].filter(Boolean).join(" · ")));
    if (lens === "agent") {
      row.append(
        element(
          "code",
          item.excluded ? "May be skipped · " + visible : item.role + " " + JSON.stringify(item.name),
        ),
      );
    } else if (lens === "access") {
      row.append(element("strong", name));
      if (item.description && !item.excluded) row.append(element("span", item.description));
    } else {
      row.append(element("strong", visible));
      if (issues.length) row.append(element("span", "In code · " + name));
    }
    if (issues.length) row.className = "different";
    return row;
  });
  get("items").replaceChildren(...list);
  get("more").hidden = limit >= matches.length;
  click("more", () => {
    browse(limit + 10);
    (get("items").children[limit] as HTMLElement)?.focus();
  });
}
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-lens]"))
  b.onclick = () => {
    lens = b.dataset.lens!;
    browse();
  };
field("search").oninput = () => browse();
function captureData(scan: typeof snapshot) {
  return {
    total: scan.total,
    frames: scan.frames,
    rows: scan.rows.map((item) => {
      const { css, ...row } = item;
      return { ...row, review: differences(item) };
    }),
  };
}
const timeline: { title: string; scan: ReturnType<typeof captureData> }[] = [];
function resetSteps() {
  timeline.length = 0;
  get("timeline").replaceChildren();
  text("stepStatus", "");
  put("stepName", "");
  get("forget").hidden = true;
  text("saveViews", "Download scan");
}
click("forget", resetSteps);
click("capture", async () => {
  if (timeline.length >= 10) throw Error("Download and clear these 10 steps before recording more.");
  const scan = await isolated(pageViews, false);
  const title = val("stepName") || "Step " + (timeline.length + 1);
  const data = captureData(scan);
  timeline.push({ title, scan: data });
  snapshot = scan;
  browse();
  get("timeline").append(
    element(
      "li",
      title +
        " · " +
        scan.rows.length +
        " items · " +
        data.rows.filter((row) => row.review.length).length +
        " to review",
    ),
  );
  text("stepStatus", "Saved " + title + ".");
  put("stepName", "");
  get("forget").hidden = false;
  text("saveViews", "Download saved steps");
});
click("saveViews", () => {
  const data = {
    origin,
    source: "Page code estimates. No Playwright or screen reader capture.",
    ...(timeline.length ? { steps: timeline } : captureData(snapshot)),
  };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([pretty(data)], { type: "application/json" }));
  a.download = timeline.length ? "hei-steps.json" : "hei-page.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
});
function renderTools(state: string) {
  const available = tools.length > 0;
  text("headline", "Compare page labels");
  get("toolSection").hidden = !available;
  text("toolHeading", mode === "imported" ? "Imported tools for manual review" : "Compare WebMCP tasks");
  text(
    "scope",
    "Scanned " +
      snapshot.rows.length +
      " of " +
      snapshot.total +
      " rendered controls and headings. Embedded frames excluded. HEI can miss icons, clipping and offscreen text.",
  );
  text(
    "source",
    `${mode === "simulated" ? "Simulated WebMCP" : mode === "native" ? "Native WebMCP" : "Imported inventory"} · ${tools.length} ${tools.length === 1 ? "tool" : "tools"}. ${state}`,
  );
  get("tools").replaceChildren(
    ...tools.map((t) => {
      const box = element("article", "");
      const schema = element("details", "");
      schema.append(element("summary", "Inputs and constraints"), element("pre", pretty(t.inputSchema)));
      box.append(
        element("h3", t.name),
        element("p", t.description),
        schema,
        button("Compare " + t.name, () => create(t.name)),
      );
      return box;
    }),
  );
}
function create(name: string) {
  const m = blank(origin, name);
  openMap(m, true);
  suggest();
}
function primary() {
  const m = draft();
  return m.agent.tools.find((t) => t.alias === m.checks[0]!.agentSource.tool)!;
}
function suggest() {
  const c = draft().checks[0]!;
  const tool = tools.find((t) => t.name === primary().name);
  const paths = Object.keys(tool?.inputSchema.properties ?? {}).map(
    (k) => "/inputSchema/properties/" + k.replaceAll("~", "~0").replaceAll("/", "~1") + "/description",
  );
  options("properties", paths);
  c.agentSource.pointer = c.rule === "R03" && paths.length ? paths[0]! : "/inputSchema";
  put("pointer", c.agentSource.pointer);
  const desc = tool && jsonPointerGet(tool, c.agentSource.pointer);
  put("phrases", typeof desc === "string" ? desc : "");
  if (c.fact) c.fact.acceptedPhrases = val("phrases") ? [val("phrases")] : [];
  persist();
}
function openMap(m: Mapping, fresh = false) {
  mapping = m;
  get("clear").hidden = false;
  if (fresh) put("notes", "");
  get("example").querySelector("[data-resume]")?.remove();
  history = [];
  editing = -1;
  const check = m.checks[0]!;
  for (const id of ["title", "id", "role"] as const) put(id, m[id]);
  put("rule", check.rule);
  put("pointer", check.agentSource.pointer);
  put("phrases", check.fact?.acceptedPhrases?.join("\n") ?? "");
  const names = [...new Set([...m.agent.tools.map((t) => t.name), ...tools.map((t) => t.name)])];
  options("tool", names.length ? names : [""]);
  put("tool", primary().name);
  renderOthers();
  options("target", Object.keys(m.human.targets));
  put("target", check.humanSource.target);
  text(
    "binding",
    "Site: " +
      (m.origin ?? "unbound") +
      (m.checks.length > 1 ? " · Editing the first of " + m.checks.length + " checks" : ""),
  );
  get("rebind").hidden = m.origin === origin;
  listControls();
  renderSteps();
  view("edit");
  persist();
  action(showTarget)();
}
function renderOthers() {
  const m = draft();
  const box = get("others");
  box.replaceChildren(element("legend", "Additional tools"));
  for (const name of [...new Set([...tools.map((t) => t.name), ...m.agent.tools.map((t) => t.name)])]) {
    if (!name || name === primary().name) continue;
    const label = element("label", "");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = m.agent.tools.some((t) => t.name === name);
    cb.onchange = () => {
      if (cb.checked)
        m.agent.tools.push({
          name,
          alias: name === "confirm_plan_change" ? "confirmTool" : crypto.randomUUID().slice(0, 8),
        });
      else m.agent.tools = m.agent.tools.filter((t) => t.name !== name);
      renderRefs();
      persist();
    };
    label.append(cb, " " + name);
    box.append(label);
  }
  box.hidden = box.children.length === 1;
}
function listControls() {
  const items = controls
    .map((c, i) => [String(i), c.role + " · " + c.name + " · " + c.css] as const)
    .filter(([, s]) => s.toLowerCase().includes(val("filter").toLowerCase()));
  options(
    "controls",
    items.map((x) => x[0]),
    items.map((x) => x[1]),
  );
  if (items.length) put("controls", items[0]![0]);
}
async function showTarget() {
  const loc = draft().human.targets[val("target")];
  put("locator", loc ? ("css" in loc ? loc.css : JSON.stringify(loc)) : "");
  if (!loc || !val("locator")) {
    text("matches", "Choose a control.");
    return;
  }
  const result = await isolated(queryDomScript, { locator: loc });
  text(
    "matches",
    !result.found
      ? "Stale locator. Choose another control."
      : result.multiple
        ? "Ambiguous locator. Choose a unique control."
        : "1 match · " + (result.accessibleName || val("target")),
  );
}
async function useControl(item: (typeof controls)[number] | undefined) {
  if (!item || item.count !== 1) throw Error("Select one uniquely identified control.");
  const m = draft(),
    c = m.checks[0]!,
    alias = val("target");
  await isolated(highlight, item.css);
  const byRole = { role: item.role, name: item.name };
  const match = await isolated(queryDomScript, { locator: byRole });
  m.human.targets[alias] =
    match.found && !match.multiple ? byRole : item.testId ? { testId: item.testId } : { css: item.css };
  if (alias === c.humanSource.target && c.humanSource.scope)
    m.human.targets[c.humanSource.scope] = { css: item.scope };
  persist();
  await showTarget();
}
function renderRefs() {
  const m = draft();
  options("ref", val("op") === "call" ? m.agent.tools.map((t) => t.alias) : Object.keys(m.human.targets));
}
function renderSteps() {
  renderRefs();
  const steps = draft().human.steps;
  text("add", editing < 0 ? "Add step" : "Save step");
  get("steps").replaceChildren(
    ...steps.map((s, i) => {
      const li = element("li", Object.values(s).join(" · ") + " ");
      const move = (j: number) => {
        history.push(structuredClone(steps));
        steps.splice(i, 1);
        if (j >= 0) steps.splice(j, 0, s);
        editing = -1;
        renderSteps();
        persist();
        (get("steps").children[Math.max(0, j)]?.querySelector("button") ?? get("add")).focus();
      };
      li.append(
        button("Edit", () => {
          editing = i;
          put("op", s.op);
          renderRefs();
          put("ref", s.target ?? s.tool ?? "");
          put("arg", s.checkpoint ?? s.inputRef ?? s.key ?? s.state ?? "");
          put("branch", s.branch ?? "");
          text("add", "Save step");
          field("op").focus();
        }),
      );
      if (i > 0) li.append(button("Up", () => move(i - 1)));
      if (i + 1 < steps.length) li.append(button("Down", () => move(i + 1)));
      li.append(button("Delete", () => move(-1)));
      return li;
    }),
  );
}
function checked() {
  const m = parseMapping(pretty(draft()));
  if (m.origin !== origin)
    throw Error("Review the origin and rebind this mapping before comparing or exporting.");
  if (new URL(m.path, origin).origin !== origin) throw Error("Review the relative path.");
  return m;
}
async function review(save: boolean) {
  const version = epoch;
  const m = checked();
  if (val("raw") !== pretty(m)) throw Error("Apply or discard your advanced mapping edits first.");
  const results = get("results");
  results.replaceChildren();
  const missing: string[] = [];
  for (const [name, loc] of Object.entries({ ...m.human.targets, "(ready)": m.ready })) {
    const match = await isolated(queryDomScript, { locator: loc });
    if (!match.found || match.multiple)
      missing.push(name + (match.multiple ? " is ambiguous" : " has no match"));
  }
  if (missing.length) throw Error("Repair these locators before continuing: " + missing.join(", "));
  const adapter: AdapterObservation = {
    tools,
    status: tools.length ? "supported" : "supported_zero_tools",
    apiLocation: null,
    type: mode === "simulated" ? "simulated" : "native",
  };
  for (const c of m.checks) {
    const box = element("article", "");
    box.append(element("h3", c.rule + " · " + c.checkpoint));
    if (
      c.rule !== "R03" ||
      mode === "imported" ||
      (c.applicability && !c.applicability.roles.includes(m.role))
    ) {
      box.append(
        element(
          "p",
          c.rule === "R05"
            ? "Requires replay · decline and commit branches. No plan change has been made."
            : "Requires replay or review. No active steps run in the panel.",
        ),
      );
    } else {
      if (!c.fact?.acceptedPhrases?.some((p) => p.trim()))
        throw Error("Review and enter at least one accepted instruction.");
      const page: PageLike = {
        url: () => origin,
        async evaluate<R>(fn: unknown, q?: unknown) {
          if (fn !== queryDomScript) throw Error("Only passive DOM queries are allowed.");
          return (await isolated(queryDomScript, q as Parameters<typeof queryDomScript>[0])) as R;
        },
      };
      const obs = await observeR03(page, adapter, c, m.human.targets, m.agent.tools, c.checkpoint);
      const finding = evaluate({ check: c, agent: obs.agent, human: obs.human });
      box.append(
        element(
          "strong",
          finding.result === "agent_advantage"
            ? "The page is missing guidance"
            : finding.result === "equivalent"
              ? "Both provide the instruction"
              : finding.result.replaceAll("_", " "),
        ),
      );
      if (finding.result === "agent_advantage")
        box.append(
          element(
            "p",
            "The tool has the instruction. Check whether people can see it and whether the field links to it.",
          ),
        );
      if (finding.result === "insufficient_evidence")
        box.append(element("p", "Check the tool name and schema pointer, then inspect the page again."));
      const pair = element("div", "");
      pair.className = "pair";
      for (const source of ["human", "agent"] as const) {
        const col = element("div", "");
        col.append(element("h3", source === "human" ? "Page" : "Tool"));
        for (const ev of obs.evidence.filter((x) => x.source === source)) {
          const label =
            source === "agent"
              ? "Input description"
              : ev.channel === "accessibleDescription"
                ? "Field description"
                : "Visible guidance";
          col.append(element("p", label), element("pre", ev.excerpt || "No matching text"));
        }
        pair.append(col);
      }
      box.append(
        pair,
        element(
          "p",
          "DOM estimate for the selected scope. Verify the wording and accessible description manually.",
        ),
      );
    }
    results.append(box);
  }
  verify(version);
  if (!save) {
    view("review");
    return;
  }
  const active =
    m.checks.some((c) => !["R03", "R04"].includes(c.rule)) || m.human.steps.some((s) => s.op !== "observe");
  const bindings = Object.fromEntries(
    m.human.steps.filter((s) => s.inputRef).map((s) => [s.inputRef!, null]),
  );
  if (m.checks.some((c) => c.rule === "R05"))
    Object.assign(bindings, { preview: { planId: "pro" }, plan: { planId: "pro" } });
  const files = get("files");
  files.replaceChildren();
  function download(name: string, content: string) {
    files.append(
      button("Download " + name, () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 15000);
      }),
    );
  }
  text("json", pretty(m));
  download("mapping.json", pretty(m));
  if (Object.keys(bindings).length) download("inputs.example.json", pretty(bindings));
  if (val("notes")) download("notes.json", pretty({ mappingId: m.id, reviewerNotes: val("notes") }));
  // Quote the reviewed origin even when a browser accepts shell punctuation.
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const base = quote(origin + "/REVIEW-TASK-PATH/");
  const flags = active ? " --execute --allow-origin " + quote(origin) : "";
  text(
    "command",
    "hei-web run mapping.json --base-url " +
      base +
      " --adapter " +
      (mode === "simulated" ? "simulated" : "native") +
      (Object.keys(bindings).length ? " --inputs inputs.example.json" : "") +
      flags +
      " --out artifacts/result",
  );
  text(
    "notice",
    "Replace REVIEW-TASK-PATH with the reviewed task directory. " +
      (active
        ? "Active replay may change state. Check every step and synthetic input first."
        : "This check reads the page without submitting the form."),
  );
  view("save");
}
options(
  "rule",
  rules.map((_, i) => "R0" + (i + 1)),
  rules.map(([s], i) => "R0" + (i + 1) + " · " + s),
);
options("op", [...STEPS_OPS]);
for (const b of document.querySelectorAll<HTMLButtonElement>("nav button"))
  b.onclick = action(() => {
    if (b.dataset.view === "inventory") return view("inventory");
    if (b.dataset.view === "edit") return mapping ? view("edit") : create(tools[0]?.name ?? "");
    return review(b.dataset.view === "save");
  });
click("inspect", inspect);
click("clear", async () => {
  const old = key;
  clearSession();
  if (old) await chrome.storage.session.remove(old);
  text("status", "Draft cleared.");
});
click("new", () => create(tools[0]?.name ?? ""));
click("rebind", () => {
  const m = draft();
  m.origin = origin;
  openMap(m);
});
click("applyJson", () => openMap(parseMapping(field("raw").value)));
click("apply", async () => {
  const loc = locator(val("locator"));
  const result = await isolated(queryDomScript, { locator: loc });
  if (!result.found || result.multiple) throw Error("Use a locator that matches exactly one element.");
  draft().human.targets[val("target")] = loc;
  persist();
  await showTarget();
});
click("use", () => useControl(val("controls") ? controls[Number(val("controls"))] : undefined));
click("pick", async () => {
  if (picking) return;
  picking = true;
  text("matches", "Choose a control on the page. Escape cancels.");
  try {
    const [item] = await isolated(pageControls, true);
    if (item) await useControl(item);
    else text("matches", "Selection canceled.");
  } finally {
    picking = false;
    get("pick").focus();
  }
});
document.addEventListener("keydown", (e) => {
  if (picking && e.key === "Escape") void chrome.tabs.sendMessage(tabId, "hei-stop-picker").catch(() => {});
});
field("filter").oninput = listControls;
field("controls").onchange = action(async () => {
  const item = controls[Number(val("controls"))];
  if (item) await isolated(highlight, item.css);
});
field("target").onchange = action(showTarget);
field("op").onchange = renderRefs;
field("tool").onchange = action(() => {
  primary().name = val("tool");
  renderOthers();
  suggest();
});
field("rule").onchange = action(() => {
  const m = draft(),
    c = m.checks[0]!;
  c.rule = val("rule") as typeof c.rule;
  c.humanSource.channels =
    c.rule === "R03"
      ? ["visibleGuidance", "accessibleDescription"]
      : [rules[Number(c.rule.slice(1)) - 1]![1]];
  if (c.rule !== "R03" && c.humanSource.scope === "group") {
    delete c.humanSource.scope;
    delete m.human.targets.group;
  }
  if (c.rule === "R03" && !c.humanSource.scope) {
    c.humanSource.scope = "group";
    m.human.targets.group = { css: "" };
  }
  if (m.human.steps.length === 1 && m.human.steps[0]?.op === "observe") {
    c.checkpoint = c.rule === "R03" ? "before-entry" : c.rule === "R05" ? "precommit" : "check";
    m.human.steps[0].checkpoint = c.checkpoint;
  }
  openMap(m);
  suggest();
});
for (const id of ["id", "title", "role"] as const)
  field(id).oninput = () => {
    draft()[id] = val(id);
    persist();
  };
field("pointer").oninput = () => {
  draft().checks[0]!.agentSource.pointer = val("pointer");
  persist();
};
field("phrases").oninput = () => {
  const c = draft().checks[0]!;
  c.fact ??= { id: "instruction" };
  c.fact.acceptedPhrases = val("phrases")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  persist();
};
field("notes").oninput = persist;
get("step").onsubmit = (e) => {
  e.preventDefault();
  const steps = draft().human.steps;
  const s = step(val("op") as Step["op"], val("ref"), val("arg"), val("branch"));
  history.push(structuredClone(steps));
  if (editing !== -1) {
    const previous = steps[editing];
    if (previous?.op === s.op && previous.saveAs) s.saveAs = previous.saveAs;
    steps[editing] = s;
  } else steps.push(s);
  editing = -1;
  renderSteps();
  persist();
};
click("undo", () => {
  if (history.length) {
    draft().human.steps = history.pop()!;
    editing = -1;
    renderSteps();
    persist();
  }
});
click("compare", () => review(false));
click("preview", () => review(true));
click("copy", async () => {
  await navigator.clipboard.writeText(valText());
  text("copy", "Copied");
});
function valText() {
  return get("command").textContent ?? "";
}
for (const id of ["file", "inventoryFile"])
  field(id).onchange = action(async () => {
    const file = field(id).files?.[0];
    put(id, "");
    if (!file) return;
    if (file.size > 1048576) throw Error("Choose a JSON file smaller than 1 MiB.");
    const version = epoch,
      content = await file.text();
    verify(version);
    if (id === "file") openMap(parseMapping(content), true);
    else {
      const data = JSON.parse(content);
      tools = cleanTools(data?.tools ?? data);
      mode = "imported";
      renderTools("Review only. This inventory was supplied in a file.");
    }
  });
chrome.tabs.onActivated.addListener(({ tabId: id }) => {
  if (id !== tabId) clearSession();
});
chrome.tabs.onUpdated.addListener((id, info) => {
  if (id === tabId && (info.status === "loading" || info.url)) clearSession();
});
action(inspect)();
