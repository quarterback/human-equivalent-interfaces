import type { Page } from "playwright";

export type Box = { x: number; y: number; width: number; height: number };
export interface ViewRow {
  css: string;
  role: string;
  visible: string;
  name: string;
  description: string;
  excluded: boolean;
  box: Box;
  state: string;
  agent?: { ref: string; role: string; name: string } | null;
}

// Self-contained for both chrome.scripting and Playwright. Never read editable values.
export function pageViews(_unused?: boolean) {
  const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  function path(el: Element): string {
    if (!el.parentElement) return "html";
    if (el.id && document.querySelectorAll("#" + CSS.escape(el.id)).length === 1)
      return "#" + CSS.escape(el.id);
    return path(el.parentElement) + " > :nth-child(" + ([...el.parentElement.children].indexOf(el) + 1) + ")";
  }
  function shown(el: Element) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility !== "visible") return false;
    for (let p: Element | null = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.opacity === "0" || style.clipPath === "inset(50%)" || style.clip !== "auto") return false;
    }
    return true;
  }
  function words(el: Element, visual: boolean): string {
    const parts: string[] = [];
    function read(node: Node) {
      if (node.nodeType === 3) {
        parts.push(node.textContent ?? "");
        return;
      }
      if (!(node instanceof Element) || node.matches("script,style,textarea,input,select,[contenteditable]"))
        return;
      if (visual ? !shown(node) : node.getAttribute("aria-hidden") === "true") return;
      if (!visual && node.matches("img")) parts.push(node.getAttribute("alt") ?? "");
      else node.childNodes.forEach(read);
    }
    read(el);
    return clean(parts.join(" "));
  }
  const selector =
    "button,a[href],input:not([type=hidden]):not([type=password]),select,textarea,summary,h1,h2,h3,h4,h5,h6,[role]:not([role=none]):not([role=presentation])";
  const elements = [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (el) =>
      !el.closest("[contenteditable]") &&
      !el.matches("input[type=password],input[type=hidden],input[type=file]") &&
      shown(el),
  );
  const rows: ViewRow[] = [];
  for (const el of elements.slice(0, 500)) {
    const input = el instanceof HTMLInputElement;
    const role =
      el.getAttribute("role") ||
      (el.matches("h1,h2,h3,h4,h5,h6")
        ? "heading"
        : el.matches("a")
          ? "link"
          : el.matches("button,summary,input[type=submit],input[type=button],input[type=reset]")
            ? "button"
            : el.matches("select")
              ? "combobox"
              : input && el.type === "number"
                ? "spinbutton"
                : input && ["radio", "checkbox"].includes(el.type)
                  ? el.type
                  : el.matches("input,textarea")
                    ? "textbox"
                    : el.localName);
    const refs = (attr: string) =>
      clean(
        (el.getAttribute(attr) ?? "")
          .split(/\s+/)
          .map((id) => {
            const n = document.getElementById(id);
            return n ? words(n, false) : "";
          })
          .join(" "),
      );
    const labels = [...((el as HTMLInputElement).labels ?? [])];
    const label = (visual: boolean) => clean(labels.map((n) => words(n, visual)).join(" "));
    const caption = input && role === "button" ? clean(el.getAttribute("value")) : "";
    const visible = label(true) || caption || words(el, true);
    const name =
      refs("aria-labelledby") ||
      clean(el.getAttribute("aria-label")) ||
      label(false) ||
      caption ||
      words(el, false) ||
      clean(el.title);
    const description = refs("aria-describedby") || clean(el.getAttribute("aria-description"));
    const { x, y, width, height } = el.getBoundingClientRect();
    const state = [
      el.matches(":disabled,[aria-disabled=true]") ? "disabled" : "",
      el.matches(":checked,[aria-checked=true]") ? "checked" : "",
      el.hasAttribute("aria-expanded")
        ? el.getAttribute("aria-expanded") === "true"
          ? "expanded"
          : "collapsed"
        : "",
    ]
      .filter(Boolean)
      .join(", ");
    rows.push({
      css: path(el),
      role,
      visible,
      name,
      description,
      state,
      box: { x, y, width, height },
      excluded: !!el.closest("[aria-hidden=true],[inert]"),
    });
  }
  return { rows, total: elements.length, frames: window.frames.length };
}
export function differences(row: ViewRow): string[] {
  const notes: string[] = [];
  if (row.excluded) notes.push("Inside a region marked hidden or inert");
  else if (!row.name) notes.push("No accessible name detected");
  else if (!row.visible) notes.push("No visible text detected");
  else if (row.visible !== row.name) notes.push("Visible text and accessible name differ");
  if (row.agent === null) notes.push("No unique Playwright match");
  else if (row.agent && (row.agent.name !== row.name || row.agent.role !== row.role))
    notes.push("Playwright and page code differ");
  return notes;
}
type SnapshotNode = { box?: Box; ref?: string; role?: string; name?: string; children?: SnapshotNode[] };
function indexTree(tree: SnapshotNode[]) {
  const nodes: SnapshotNode[] = [];
  function visit(n: SnapshotNode) {
    if (n.box && n.role && n.role !== "generic") nodes.push(n);
    n.children?.forEach(visit);
  }
  tree.forEach(visit);
  return nodes;
}
function overlaps(a: Box, b: Box) {
  return (["x", "y", "width", "height"] as const).every((k) => Math.abs(a[k] - b[k]) < 0.51);
}
export async function compareViews(page: Page) {
  const scan = await page.evaluate(pageViews, false);
  const body = page.locator("body");
  const [standard, ai] = await Promise.all([
    body.ariaSnapshotJSON({ boxes: true, timeout: 5000 }),
    body.ariaSnapshotJSON({ mode: "ai", boxes: true, timeout: 5000 }),
  ]);
  const agentTree = indexTree(ai as SnapshotNode[]);
  const accessTree = indexTree(standard as SnapshotNode[]);
  const rows = scan.rows.map((row) => {
    const repeated = scan.rows.some((other) => other !== row && overlaps(other.box, row.box));
    function match(nodes: SnapshotNode[]) {
      if (repeated) return;
      const hits = nodes.filter((n) => overlaps(n.box!, row.box));
      return hits.length === 1 ? hits[0] : undefined;
    }
    const hit = match(agentTree);
    const accessible = match(accessTree);
    const accessibility = accessible ? { role: accessible.role!, name: accessible.name ?? "" } : null;
    row.agent = hit?.ref ? { ref: hit.ref, role: hit.role!, name: hit.name ?? "" } : null;
    const review = differences(row);
    if (!accessibility) review.push("No unique standard snapshot match");
    else if (row.agent && (accessibility.name !== row.agent.name || accessibility.role !== row.agent.role))
      review.push("Standard and AI snapshots differ");
    const { css, ...safe } = row;
    return { ...safe, accessibility, review };
  });
  return {
    origin: new URL(page.url()).origin,
    source:
      "Rendered text from page code. Accessibility and agent views from Playwright standard and AI snapshots, matched by position.",
    limitations:
      "First 500 rendered controls and headings in the main document. Check icons, clipping, dynamic content and unmatched elements manually. Differences are review prompts.",
    total: scan.total,
    frames: scan.frames,
    rows,
  };
}
