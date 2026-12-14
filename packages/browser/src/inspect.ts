import type { Page } from "playwright";
import type { AdapterObservation } from "./adapters.js";

/**
 * Passive inspection (spec §6): enumerate tool metadata and human controls.
 * Never invokes tools, never submits forms, never clicks. No parity verdict
 * from an inventory alone.
 */

export interface ControlRecord {
  role: string;
  name: string;
  context: string;
}

export interface InspectionResult {
  url: string;
  title: string;
  adapter: AdapterObservation;
  tools: { name: string; description: string; inputSchema: Record<string, unknown> }[];
  controls: ControlRecord[];
  limitations: string[];
}

/** Self-contained control inventory. Runs in page context. */
const inventoryControlsScript = () => {
  const norm = (s: string) => s.normalize("NFC").trim().replace(/\s+/g, " ");
  const refs = (el: Element, attr: string) =>
    (el.getAttribute(attr) ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
  const nameOf = (el: Element): string => {
    const labelledby = refs(el, "aria-labelledby");
    if (labelledby) return norm(labelledby);
    const aria = el.getAttribute("aria-label");
    if (aria?.trim()) return norm(aria);
    const labels = (el as HTMLInputElement).labels;
    if (el instanceof HTMLElement && "labels" in el && labels?.length) {
      return norm([...labels].map((l) => l.textContent?.trim() ?? "").filter(Boolean).join(" "));
    }
    const wrapping = el.closest("label");
    if (wrapping?.textContent?.trim()) return norm(wrapping.textContent.trim());
    const title = el.getAttribute("title");
    if (title?.trim()) return norm(title);
    return norm(el.textContent ?? "").slice(0, 120);
  };
  const implicit = (el: Element): string | null => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const map: [string, string][] = [
      ["input[type=number]", "spinbutton"],
      ["input[type=text]", "textbox"],
      ["input:not([type])", "textbox"],
      ["input[type=file]", "button"],
      ["textarea", "textbox"],
      ["select", "combobox"],
      ["button", "button"],
      ["a[href]", "link"],
      ["fieldset", "group"],
    ];
    for (const [sel, role] of map) if (el.matches(sel)) return role;
    return null;
  };
  const controls: { role: string; name: string; context: string }[] = [];
  const seen = new Set<string>();
  for (const el of document.querySelectorAll("a[href], button, input, select, textarea, [role]")) {
    const role = implicit(el);
    if (!role) continue;
    // skip purely presentational roles and elements hidden from everyone
    if (["presentation", "none"].includes(role)) continue;
    if (!el.isConnected || el.getAttribute("aria-hidden") === "true") continue;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") continue;
    const name = nameOf(el);
    const ctx = norm(el.closest("section, fieldset, form, [role=group]")?.querySelector("h1,h2,h3,legend")?.textContent ?? "");
    const key = role + "|" + name + "|" + ctx;
    if (seen.has(key)) continue;
    seen.add(key);
    controls.push({ role, name: name.slice(0, 200), context: ctx.slice(0, 120) });
  }
  return { title: document.title, controls: controls.slice(0, 200) };
};

export async function inspectPage(page: Page, adapter: AdapterObservation): Promise<InspectionResult> {
  const inv = await page.evaluate<{ title: string; controls: ControlRecord[] }>(inventoryControlsScript as never);
  const limitations: string[] = [];
  if (adapter.status === "unsupported") {
    limitations.push("WebMCP API unavailable in this browser/context; tool metadata could not be enumerated. A simulated or imported inventory is not evidence about this page.");
  } else if (adapter.tools.length === 0) {
    limitations.push("Registry responded with zero tools.");
  }
  limitations.push(
    "Accessible names are computed with a documented subset of accname-1.2 (aria-labelledby, aria-label, associated label, wrapping label, title).",
  );
  limitations.push(
    "No mapping was supplied: every tool and control is unmapped. An inventory alone cannot establish that a capability is missing — see methodology.",
  );
  limitations.push("No tools were invoked and no forms were acted on.");
  return {
    url: page.url(),
    title: inv.title,
    adapter,
    tools: adapter.tools,
    controls: inv.controls,
    limitations,
  };
}
