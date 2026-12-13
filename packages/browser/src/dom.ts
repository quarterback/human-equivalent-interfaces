import type { Locator } from "@accessiblemcp/contracts";

/**
 * DOM-side helpers. Every function here is self-contained (no closures over
 * module state) so it can be serialized into the page via page.evaluate.
 */

const IMPLICIT_ROLES: [string, string][] = [
  ["input[type=number]", "spinbutton"],
  ["input[type=text]", "textbox"],
  ["input:not([type])", "textbox"],
  ["textarea", "textbox"],
  ["select", "combobox"],
  ["button", "button"],
  ["a[href]", "link"],
  ["fieldset", "group"],
];

function implicitRole(el: Element): string | null {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  for (const [sel, role] of IMPLICIT_ROLES) {
    if (el.matches(sel)) return role;
  }
  return null;
}

function textOfRefs(root: Document, el: Element, attr: string): string {
  const ids = (el.getAttribute(attr) ?? "").trim().split(/\s+/).filter(Boolean);
  return ids
    .map((id) => root.getElementById(id)?.textContent?.trim() ?? "")
    .filter(Boolean)
    .join(" ");
}

/** Accessible name subset (accname-1.2 order for form controls). */
function accessibleName(root: Document, el: Element): string {
  const labelledby = textOfRefs(root, el, "aria-labelledby");
  if (labelledby) return labelledby;
  const aria = el.getAttribute("aria-label");
  if (aria?.trim()) return aria.trim();
  if (el instanceof HTMLElement && "labels" in el && (el as HTMLInputElement).labels?.length) {
    return Array.from((el as HTMLInputElement).labels as NodeListOf<HTMLLabelElement>)
      .map((l) => l.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
  }
  const wrapping = el.closest("label");
  if (wrapping?.textContent?.trim()) return wrapping.textContent.trim();
  const title = el.getAttribute("title");
  if (title?.trim()) return title.trim();
  return "";
}

function accessibleDescription(root: Document, el: Element): string {
  return textOfRefs(root, el, "aria-describedby").trim();
}

/** The operational "visible" predicate (decision 0003, docs/methodology). */
function isVisiblyRendered(el: Element): boolean {
  if (!el.isConnected) return false;
  let node: Element | null = el;
  while (node) {
    if (node.getAttribute("aria-hidden") === "true") return false;
    node = node.parentElement;
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  if (Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  return true;
}

function normalize(s: string): string {
  return s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Visible guidance text within a scope, as whole-text units, longest first. */
function guidanceTextsInScope(scope: Element): string[] {
  const out: string[] = [];
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  const collected: string[] = [];
  while (node) {
    const el = node as Element;
    const hasElementChildren = [...el.children].some((c) => (c.textContent ?? "").trim().length > 0);
    if (!hasElementChildren && isVisiblyRendered(el)) {
      const text = (el.textContent ?? "").trim();
      if (text) collected.push(text);
    }
    node = walker.nextNode();
  }
  const whole = (scope.textContent ?? "").trim();
  if (whole) collected.push(whole);
  for (const c of collected) {
    const n = normalize(c);
    if (!out.map(normalize).includes(n)) out.push(c);
  }
  return out.sort((a, b) => b.length - a.length);
}

export interface DomQuery {
  locator: Locator;
  scopeLocator?: Locator;
  phrase?: string;
}

export interface DomQueryResult {
  found: boolean;
  multiple: boolean;
  visibleGuidance: string[];
  accessibleName: string;
  accessibleDescription: string;
}

/**
 * Runs in page context. Self-contained on purpose: Playwright serializes
 * only this function, so every helper it needs lives inside it.
 */
export function queryDomScript(q: DomQuery): DomQueryResult {
  const norm = (s: string): string => s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const implicit = (el: Element): string | null => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const map: [string, string][] = [
      ["input[type=number]", "spinbutton"],
      ["input[type=text]", "textbox"],
      ["input:not([type])", "textbox"],
      ["textarea", "textbox"],
      ["select", "combobox"],
      ["button", "button"],
      ["a[href]", "link"],
      ["fieldset", "group"],
    ];
    for (const [sel, role] of map) if (el.matches(sel)) return role;
    return null;
  };
  const refs = (el: Element, attr: string): string =>
    (el.getAttribute(attr) ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
  const accName = (el: Element): string => {
    const labelledby = refs(el, "aria-labelledby");
    if (labelledby) return labelledby;
    const aria = el.getAttribute("aria-label");
    if (aria?.trim()) return aria.trim();
    const labels = (el as HTMLInputElement).labels;
    if (el instanceof HTMLElement && "labels" in el && labels?.length) {
      return Array.from(labels)
        .map((l) => l.textContent?.trim() ?? "")
        .filter(Boolean)
        .join(" ");
    }
    const wrapping = el.closest("label");
    if (wrapping?.textContent?.trim()) return wrapping.textContent.trim();
    const title = el.getAttribute("title");
    if (title?.trim()) return title.trim();
    return "";
  };
  const accDesc = (el: Element): string => refs(el, "aria-describedby").trim();
  const visible = (el: Element): boolean => {
    if (!el.isConnected) return false;
    let node: Element | null = el;
    while (node) {
      if (node.getAttribute("aria-hidden") === "true") return false;
      node = node.parentElement;
    }
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };
  const guidance = (scope: Element): string[] => {
    const collected: string[] = [];
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode();
    while (node) {
      const el = node as Element;
      const hasTextChildren = [...el.children].some((c) => (c.textContent ?? "").trim().length > 0);
      if (!hasTextChildren && visible(el)) {
        const text = (el.textContent ?? "").trim();
        if (text) collected.push(text);
      }
      node = walker.nextNode();
    }
    const whole = (scope.textContent ?? "").trim();
    if (whole) collected.push(whole);
    const out: string[] = [];
    for (const c of collected) {
      if (!out.some((o) => norm(o) === norm(c))) out.push(c);
    }
    return out.sort((a, b) => b.length - a.length);
  };
  const resolve = (loc: Locator): Element[] => {
    if ("css" in loc) return [...document.querySelectorAll(loc.css)];
    if ("testId" in loc) return [...document.querySelectorAll(`[data-testid="${loc.testId}"]`)];
    const matches = [...document.querySelectorAll("*")].filter((el) => implicit(el) === loc.role);
    return matches.filter((el) => norm(accName(el)) === norm(loc.name ?? ""));
  };
  const scopeEls = q.scopeLocator ? resolve(q.scopeLocator) : [document.body];
  const targets = resolve(q.locator);
  const scope = scopeEls[0] ?? null;
  const target = targets[0] ?? null;
  return {
    found: targets.length > 0,
    multiple: targets.length > 1,
    visibleGuidance: scope ? guidance(scope) : [],
    accessibleName: target ? accName(target) : "",
    accessibleDescription: target ? accDesc(target) : "",
  };
}

/** JSON Pointer (RFC 6901) lookup into a tool record. */
export function jsonPointerGet(doc: unknown, pointer: string): unknown {
  if (pointer === "") return doc;
  if (!pointer.startsWith("/")) throw new Error(`invalid JSON pointer: ${pointer}`);
  let cur = doc as Record<string, unknown>;
  for (const rawSeg of pointer.slice(1).split("/")) {
    const seg = rawSeg.replace(/~1/g, "/").replace(/~0/g, "~");
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg] as Record<string, unknown>;
  }
  return cur;
}

export { isVisiblyRendered, accessibleName, accessibleDescription, normalize as normalizeDomText };
