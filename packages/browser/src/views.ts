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
    const description =
      refs("aria-describedby") || refs("aria-errormessage") || clean(el.getAttribute("aria-description"));
    const { x, y, width, height } = el.getBoundingClientRect();
    const state = [
      el.matches(":disabled,[aria-disabled=true]") ? "disabled" : "",
      el.matches(":checked,[aria-checked=true]") ? "checked" : "",
      el.matches("[aria-invalid=true]") ? "invalid" : "",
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
  if (!row.excluded && /(^|, )invalid(,|$)/.test(row.state) && !row.description)
    notes.push("Marked invalid without a linked error message");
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
  const visibleText = await page.evaluate(pageText);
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
  const text = compareText(visibleText, ai as (TextNode | string)[], standard as (TextNode | string)[]);
  return {
    origin: new URL(page.url()).origin,
    source:
      "Rendered text from page code. Accessibility and agent views from Playwright standard and AI snapshots, matched by position.",
    limitations:
      "First 500 rendered controls and headings in the main document. Check icons, clipping, dynamic content and unmatched elements manually. Differences are review prompts.",
    textSource:
      "Page text compares every rendered text fragment, including CSS generated content, with the text in Playwright's AI snapshot. Matching ignores case and spacing. Screen-reader gaps use the standard snapshot, which drops aria-hidden content that the AI snapshot keeps.",
    textLimitations:
      "Text inside images, canvases and background images cannot be read, so those are listed for manual review. Low-contrast text, text covered by other elements and embedded frames are not detected. Screen-reader-only text is often intentional. Mentions of AI or agents only change the sort order.",
    text,
    total: scan.total,
    frames: scan.frames,
    rows,
  };
}

// ---------- Page text: what people see versus what the agent snapshot contains ----------

export interface TextChunk {
  text: string;
  box: Box;
  /** Why software can read this text that a person cannot see, or vice versa. */
  reason: string;
}
export interface VisualItem {
  kind: string;
  box: Box;
  /** "missing" when no text alternative exists; "fallback" when only canvas fallback content exists. */
  alternative: string;
}

/**
 * Runs in page context. Rendered text a sighted person can see, in document
 * order, including CSS generated content. Also lists text that is rendered
 * visually but hidden from the accessibility tree, and images and canvases
 * with no text alternative. Never reads form values.
 */
export function pageText() {
  const clean = (s?: string | null) => (s ?? "").replace(/\s+/g, " ").trim();
  const SKIP = "script,style,noscript,template,textarea,select,option,input,[contenteditable],iframe,frame,object,embed";
  const docWidth = Math.max(document.documentElement.scrollWidth, window.innerWidth);
  const docHeight = Math.max(document.documentElement.scrollHeight, window.innerHeight);
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  };
  // Returns "" when a person can see the element, otherwise why not.
  function hiddenReason(el: Element): string {
    const r = el.getBoundingClientRect();
    const own = getComputedStyle(el);
    if (own.visibility !== "visible") return "visibility hidden";
    if (!r.width || !r.height) return "no rendered size";
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0 || r.left + scrollX >= docWidth || r.top + scrollY >= docHeight)
      return "positioned off the page";
    if (parseFloat(own.fontSize) < 2) return "font size near zero";
    for (let p: Element | null = el; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (style.opacity === "0") return "fully transparent";
      if (style.clipPath === "inset(50%)" || (style.clip !== "auto" && style.position === "absolute")) return "clipped";
      if (style.overflow !== "visible") {
        const b = p.getBoundingClientRect();
        if (b.width <= 1 || b.height <= 1) return "clipped to 1 pixel";
      }
    }
    return "";
  }
  const pseudo = (el: Element, which: "::before" | "::after") => {
    const c = getComputedStyle(el, which).content;
    if (!c || c === "none" || c === "normal") return "";
    const m = c.match(/^"(.*)"$/s);
    return m ? m[1]!.replace(/\\"/g, '"') : "";
  };
  const seen: TextChunk[] = [];
  function walk(node: Node, ariaHidden: boolean) {
    if (node.nodeType === 3) return;
    if (!(node instanceof Element) || node.matches(SKIP)) return;
    const style = getComputedStyle(node);
    if (style.display === "none") return;
    const hiddenFromAT = ariaHidden || node.getAttribute("aria-hidden") === "true" || node.hasAttribute("inert");
    const push = (text: string) => {
      const t = clean(text);
      if (!/[\p{L}\p{N}]/u.test(t)) return;
      const reason = hiddenReason(node);
      if (reason) return;
      const chunk = { text: t.slice(0, 5000), box: boxOf(node), reason: hiddenFromAT ? "hidden from assistive technology" : "" };
      seen.push(chunk);
    };
    push(pseudo(node, "::before"));
    // Group consecutive text nodes of this element into one chunk.
    let buffer = "";
    for (const child of node.childNodes) {
      if (child.nodeType === 3) buffer += child.textContent ?? "";
      else {
        if (buffer) push(buffer);
        buffer = "";
        walk(child, hiddenFromAT);
      }
    }
    if (buffer) push(buffer);
    push(pseudo(node, "::after"));
  }
  walk(document.body, false);

  // Visual content with no text alternative.
  const visuals: VisualItem[] = [];
  const refsText = (el: Element) =>
    clean(
      (el.getAttribute("aria-labelledby") ?? "")
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" "),
    );
  for (const el of document.querySelectorAll("img,canvas,svg,video,[role=img]")) {
    if (el.closest("[aria-hidden=true],[inert]") || el.matches("[role=presentation],[role=none]")) continue;
    if (el.matches("svg *")) continue;
    if (hiddenReason(el)) continue;
    const b = boxOf(el);
    if (b.width < 8 || b.height < 8 || b.width * b.height < 400) continue;
    if (el.matches("img") && el.getAttribute("alt") === "") continue; // declared decorative
    const named = refsText(el) || clean(el.getAttribute("aria-label")) || clean(el.getAttribute("alt")) || clean(el.getAttribute("title")) || clean(el.querySelector(":scope > title")?.textContent);
    if (named) continue;
    // An icon inside a named control is described by that control.
    const control = el.parentElement?.closest("a[href],button,[role=button],[role=link]");
    if (control && (clean(control.textContent) || control.getAttribute("aria-label") || control.getAttribute("aria-labelledby"))) continue;
    const fallback = el.matches("canvas") ? clean(el.textContent) : "";
    visuals.push({ kind: el.matches("[role=img]") && !el.matches("img,svg,canvas,video") ? "role=img" : el.localName, box: b, alternative: fallback ? "fallback" : "missing" });
    if (visuals.length >= 100) break;
  }
  return { seen: seen.slice(0, 2000), visuals, docWidth, docHeight };
}

type TextNode = SnapshotNode & { text?: string };
/** Snapshot text for these roles is what someone typed or chose. Never read it; labels come from names. */
const VALUE_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton", "slider", "listbox"]);
const CONTENT_NAMED = new Set(["heading", "link", "listitem", "cell", "columnheader", "rowheader", "tab", "menuitem", "option", "treeitem", "tooltip", "status", "alert", "caption", "term", "definition"]);
/** Text the agent snapshot exposes, with the box of the node that carries it. Alt text and control labels are excluded: images and controls are compared elsewhere. */
function snapshotText(tree: (TextNode | string)[]) {
  const out: { text: string; box?: Box }[] = [];
  function visit(n: TextNode | string, parent?: TextNode) {
    if (typeof n === "string") {
      out.push({ text: n, ...(parent?.box ? { box: parent.box } : {}) });
      return;
    }
    if (n.role === "img" || n.role === "iframe" || VALUE_ROLES.has(n.role ?? "")) return;
    if (n.text) out.push({ text: n.text, ...(n.box ? { box: n.box } : {}) });
    else if (n.name && !n.children?.length && CONTENT_NAMED.has(n.role ?? "")) out.push({ text: n.name, ...(n.box ? { box: n.box } : {}) });
    (n.children as (TextNode | string)[] | undefined)?.forEach((c) => visit(c, n));
  }
  tree.forEach((n) => visit(n));
  return out.filter((t) => /[\p{L}\p{N}]/u.test(t.text));
}
/** Matching ignores case and all whitespace, so inline markup splits do not create differences. */
const key = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");
/** Sort hint only, never a verdict: text that mentions automated readers. */
const SOFTWARE_WORDS = /\b(ai|agents?|assistants?|llms?|language models?|chatbots?|bots?|gpt|chatgpt|claude|gemini|copilot|crawlers?|ignore (all |any )?(previous|prior|above))\b/i;

function agentOnlyReason(box: Box | undefined, page: { docWidth: number; docHeight: number }): string {
  if (!box) return "no rendered box";
  if (box.x + box.width <= 0 || box.y + box.height <= 0 || box.x >= page.docWidth || box.y >= page.docHeight)
    return "positioned off the page";
  if (box.width <= 1 || box.height <= 1) return "clipped to 1 pixel (screen-reader-only pattern)";
  return "rendered but not detected as visible (transparent, clipped, covered or matching the background)";
}

function corpusOf(tree: (TextNode | string)[]) {
  const names: string[] = [];
  const collect = (n: TextNode | string) => {
    if (typeof n === "string") return;
    if (n.name) names.push(n.name);
    (n.children as (TextNode | string)[] | undefined)?.forEach(collect);
  };
  tree.forEach(collect);
  return [...snapshotText(tree).map((c) => c.text), ...names].map(key).join("\u0000");
}
function missingFrom(page: ReturnType<typeof pageText>, corpus: string, fallback: string): TextChunk[] {
  const out: TextChunk[] = [];
  const done = new Set<string>();
  for (const c of page.seen) {
    const k = key(c.text);
    if (done.has(k) || corpus.includes(k)) continue;
    done.add(k);
    out.push({ ...c, text: c.text.slice(0, 300), reason: c.reason || fallback });
    if (out.length >= 200) break;
  }
  return out;
}

export function compareText(
  page: ReturnType<typeof pageText>,
  agentTree: (TextNode | string)[],
  standardTree: (TextNode | string)[] = [],
) {
  const agentChunks = snapshotText(agentTree);
  // Joined without separators: CSS generated content and inline markup split one
  // visible sentence into several fragments.
  const shownCorpus = page.seen.map((c) => key(c.text)).join("");
  // Any name or text a view exposes counts, including control labels.
  const agentCorpus = corpusOf(agentTree);
  const seenKeys = new Set<string>();
  const agentOnly = [] as { text: string; box?: Box; reason: string; mentionsSoftware: boolean }[];
  for (const c of agentChunks) {
    const k = key(c.text);
    if (seenKeys.has(k) || shownCorpus.includes(k)) continue;
    seenKeys.add(k);
    agentOnly.push({
      text: c.text.slice(0, 300),
      ...(c.box ? { box: c.box } : {}),
      reason: agentOnlyReason(c.box, page),
      mentionsSoftware: SOFTWARE_WORDS.test(c.text),
    });
  }
  agentOnly.sort((a, b) => Number(b.mentionsSoftware) - Number(a.mentionsSoftware));
  return {
    agentOnly: agentOnly.slice(0, 200),
    peopleOnly: missingFrom(page, agentCorpus, "not in the agent snapshot"),
    // Screen readers use the standard accessibility tree. Playwright's AI
    // snapshot keeps aria-hidden content, so the two lists can differ.
    hiddenFromAssistiveTech: missingFrom(page, corpusOf(standardTree), "not in the standard accessibility snapshot"),
    visualOnly: page.visuals,
  };
}
