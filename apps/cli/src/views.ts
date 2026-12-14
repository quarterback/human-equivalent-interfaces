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
tr.review{background:#fff6e4}#filter:checked~table tbody tr:not(.review){display:none}
@media(max-width:650px){body{font-size:14px}th,td{padding:.3rem}}
</style><main><strong>HEI Inspector</strong><h1>${html(r.origin)}</h1>
<p>${html(r.source)}</p><p>${html(r.limitations)}</p>
<p>${r.rows.length} of ${r.total} items · ${r.frames} embedded frames excluded</p>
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
