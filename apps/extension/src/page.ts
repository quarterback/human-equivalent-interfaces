import type { ToolRecord } from "@accessiblemcp/browser";

// These functions are serialized separately by chrome.scripting. No closures.
export async function inventory() {
  type Registry = { getTools(): Promise<(ToolRecord & { source?: Window })[]> };
  const page = window as Window & {
    __accessiblemcpBenchmark?: { name: string; schemaVersion: string };
    __accessiblemcpSimulated?: Registry;
  };
  const marker = page.__accessiblemcpBenchmark;
  const fixture =
    ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    marker?.name === "accessiblemcp-benchmark" &&
    marker.schemaVersion === "1.0.0";
  const native =
    (document as Document & { modelContext?: Registry }).modelContext ??
    (navigator as Navigator & { modelContext?: Registry }).modelContext;
  const simulated = !native?.getTools && fixture;
  const api = simulated ? page.__accessiblemcpSimulated : native;
  const mode = simulated ? "simulated" : "native";
  if (!api?.getTools) return { mode, status: "unsupported", tools: [], fixture };
  try {
    const raw = await api.getTools();
    const tools = raw
      .filter((t) => (t.source ? t.source === window : !window.frames.length || simulated))
      .slice(0, 100)
      .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
    return {
      mode,
      fixture,
      status: raw.length !== tools.length ? "partial" : tools.length ? "supported" : "empty",
      tools,
    };
  } catch (e) {
    return {
      mode,
      fixture,
      status: e instanceof DOMException && e.name === "SecurityError" ? "denied" : "failed",
      tools: [],
    };
  }
}

export async function pageControls(pick: boolean) {
  const selector =
    "a[href],button,input:not([type=hidden]):not([type=password]),textarea,select,fieldset,[role],[data-testid]";
  function path(el: Element): string {
    if (el.id) return "#" + CSS.escape(el.id);
    const test = el.getAttribute("data-testid");
    if (test) return '[data-testid="' + CSS.escape(test) + '"]';
    if (!el.parentElement) return "html";
    return path(el.parentElement) + " > :nth-child(" + ([...el.parentElement.children].indexOf(el) + 1) + ")";
  }
  function item(el: Element) {
    const label = (el as HTMLInputElement).labels?.[0]?.textContent;
    const name =
      el.getAttribute("aria-label") ||
      label ||
      (el.matches("button,a") ? el.textContent : el.getAttribute("title")) ||
      el.id ||
      el.localName;
    const scope = el.closest("fieldset,[role=group],form") ?? el.parentElement ?? el;
    const role = el.getAttribute("role") || (el.matches("input[type=number]") ? "spinbutton" : el.localName);
    const css = path(el);
    return {
      name: name.trim().slice(0, 120),
      role,
      css,
      scope: path(scope),
      count: document.querySelectorAll(css).length,
      testId: el.getAttribute("data-testid"),
    };
  }
  if (!pick) return [...document.querySelectorAll(selector)].slice(0, 500).map(item);
  // A transparent shield intercepts the whole pointer sequence, including the
  // final click. Do not dispatch events to or focus the control underneath.
  const shield = document.createElement("div");
  shield.style.cssText = "position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:#007b6812";
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;outline:3px solid #00735f;pointer-events:none";
  shield.append(box);
  document.documentElement.append(shield);
  return await new Promise<ReturnType<typeof item>[]>((resolve) => {
    const events = new AbortController();
    const opts = { capture: true, signal: events.signal };
    const timer = setTimeout(() => finish(), 30000);
    function finish(el?: Element) {
      events.abort();
      clearTimeout(timer);
      shield.remove();
      resolve(el ? [item(el)] : []);
    }
    function below(e: MouseEvent) {
      return (
        document
          .elementsFromPoint(e.clientX, e.clientY)
          .find((el) => !shield.contains(el))
          ?.closest(selector) ?? undefined
      );
    }
    shield.addEventListener(
      "pointermove",
      (e) => {
        const r = below(e)?.getBoundingClientRect();
        box.hidden = !r;
        if (r)
          Object.assign(box.style, {
            left: r.left + "px",
            top: r.top + "px",
            width: r.width + "px",
            height: r.height + "px",
          });
      },
      opts,
    );
    const stop = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const name of ["pointerdown", "pointerup", "mousedown", "mouseup"])
      window.addEventListener(name, stop, opts);
    window.addEventListener(
      "click",
      (e) => {
        stop(e);
        finish(below(e));
      },
      opts,
    );
    window.addEventListener(
      "keydown",
      (e) => {
        stop(e);
        if (e.key === "Escape") finish();
      },
      opts,
    );
    const cancel = (msg: unknown) => {
      if (msg === "hei-stop-picker") finish();
    };
    chrome.runtime.onMessage.addListener(cancel);
    events.signal.addEventListener("abort", () => chrome.runtime.onMessage.removeListener(cancel), {
      once: true,
    });
  });
}

export function highlight(css: string) {
  const el = document.querySelector(css);
  if (!el) throw Error("The page changed. Inspect again.");
  el.scrollIntoView({ block: "nearest", behavior: "instant" });
  const rect = el.getBoundingClientRect();
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483647",
    outline: "3px solid #00735f",
    top: rect.top + "px",
    left: rect.left + "px",
    width: rect.width + "px",
    height: rect.height + "px",
  });
  document.documentElement.append(box);
  setTimeout(() => box.remove(), 900);
  return true;
}
