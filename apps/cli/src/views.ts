import type { compareViews } from "@accessiblemcp/browser";
type Report = Awaited<ReturnType<typeof compareViews>>;
const html = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export function viewReport(r: Report) {
  const count = r.rows.filter((row) => row.review.length).length;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>HEI · Compare views</title><style>
body{font:16px/1.5 system-ui;color:#18343b;margin:4vw auto;width:92%;max-width:75rem;overflow-wrap:anywhere}
h1{margin:0} p{max-width:75ch} table{border-collapse:collapse;width:100%;table-layout:fixed;margin-top:1rem}
th,td{padding:.8rem;text-align:left;vertical-align:top;border-bottom:1px solid #a8bbb7}
thead{background:#153238;color:white}small{display:block;color:#405959}
tr.review{background:#fff6e4} h2{margin-top:2.5rem} .flag{display:inline-block;background:#7a1f1f;color:white;padding:0 .4rem;border-radius:.2rem;font-size:.8rem}#filter:checked~table tbody tr:not(.review){display:none}
@media(max-width:650px){body{font-size:14px}th,td{padding:.3rem}}
</style><main><strong>HEI Inspector</strong><h1>${html(r.origin)}</h1>
<p>${html(r.source)}</p><p>${html(r.limitations)}</p>
<p>${r.rows.length} of ${r.total} items · ${r.frames} embedded frames excluded</p>
${textSections(r)}
<h2>Controls and headings</h2>
<input type="checkbox" id="filter"><label for="filter"> Show only items to review (${count})</label>
<table><thead><tr><th>Page text</th><th>Playwright standard</th><th>Playwright agent</th><th>Review</th></tr></thead><tbody>
${r.rows
  .map(
    (
      x,
    ) => `<tr class="${x.review.length ? "review" : ""}"><td>${html(x.visible || "No text detected")}<small>${html(x.role)} · ${Math.round(x.box.x)}, ${Math.round(x.box.y)} px</small></td>
<td>${html(x.accessibility ? x.accessibility.name || "Unnamed" : "Unmatched")}<small>${html([x.accessibility?.role, x.description ? "Page description · " + x.description : "", x.state].filter(Boolean).join(" · "))}</small></td>
<td>${x.agent ? html(x.agent.name || "Unnamed") + "<small>" + html(x.agent.role + " · " + x.agent.ref) + "</small>" : "Unmatched"}</td>
<td>${html(x.review.join(". ") || "—")}</td></tr>`,
  )
  .join("")}</tbody></table></main></html>`;
}

const px = (b?: { x: number; y: number; width: number; height: number }) =>
  b ? Math.round(b.x) + ", " + Math.round(b.y) + " px · " + Math.round(b.width) + "×" + Math.round(b.height) : "No box";
function textSections(r: Report) {
  const t = r.text;
  const section = (title: string, intro: string, head: string[], rows: string[][]) =>
    `<h2>${html(title)} (${rows.length})</h2><p>${html(intro)}</p>` +
    (rows.length
      ? `<table><thead><tr>${head.map((h) => `<th>${html(h)}</th>`).join("")}</tr></thead><tbody>${rows
          .map((cells) => `<tr class="review">${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`
      : "<p>None detected.</p>");
  return (
    `<h2>Page text</h2><p>${html(r.textSource)}</p><p>${html(r.textLimitations)}</p>` +
    section(
      "Only in the agent snapshot",
      "Software reading the page receives this text. A sighted person does not see it.",
      ["Text", "Why people miss it"],
      t.agentOnly.map((x) => [
        html(x.text) + (x.mentionsSoftware ? ` <span class="flag">Mentions AI or agents</span>` : ""),
        html(x.reason) + "<small>" + html(px(x.box)) + "</small>",
      ]),
    ) +
    section(
      "Only on screen",
      "A sighted person sees this text. The agent snapshot does not contain it.",
      ["Text", "Why software misses it"],
      t.peopleOnly.map((x) => [html(x.text), html(x.reason) + "<small>" + html(px(x.box)) + "</small>"]),
    ) +
    section(
      "Visible but missing from the accessibility tree",
      "A sighted person sees this text. The standard accessibility snapshot, closest to what a screen reader uses, does not contain it.",
      ["Text", "Why"],
      t.hiddenFromAssistiveTech.map((x) => [html(x.text), html(x.reason) + "<small>" + html(px(x.box)) + "</small>"]),
    ) +
    section(
      "Images and canvases without a text alternative",
      "People can see these. Software receives no description. Check each one for prices, terms, warnings or instructions.",
      ["Element", "Position"],
      t.visualOnly.map((x) => [
        html(x.kind) + "<small>" + html(x.alternative === "fallback" ? "Canvas fallback content only" : "No text alternative") + "</small>",
        html(px(x.box)),
      ]),
    )
  );
}
