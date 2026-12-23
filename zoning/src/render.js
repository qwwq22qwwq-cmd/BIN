// Self-contained HTML report: the plan with detected zones on the left, zones / warnings / suggestions on the right.

import { centre } from "./grid.js";
import { normBox } from "./geom.js";

const PALETTE = ["#ffd8a8", "#c3fae8", "#d0ebff", "#ffe3e3", "#e5dbff", "#fff3bf", "#d3f9d8", "#ffdeeb", "#e3fafc", "#f1f3f5"];
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f1 = (v) => Math.round(v * 10) / 10;

export function renderHTML(plan, res, { title, showCuts = true } = {}) {
  const g = res.grid;
  const xs = (plan.walls || []).flatMap((w) => [w.a[0], w.b[0]]), ys = (plan.walls || []).flatMap((w) => [w.a[1], w.b[1]]);
  const x0 = Math.min(...xs) - 40, y0 = Math.min(...ys) - 40, W = Math.max(...xs) - x0 + 40, H = Math.max(...ys) - y0 + 40;
  const colorOf = new Map();
  res.zones.forEach((z, i) => colorOf.set(z.id, z.color || PALETTE[i % PALETTE.length]));
  const sugg = new Map(res.suggestions.map((s) => [s.zone, s]));
  const svg = [];
  // zones: outlines as filled paths (holes via evenodd)
  for (const z of res.zones) {
    if (!z.outline.length) continue;
    const d = z.outline.map((l) => "M" + l.map((p) => `${f1(p.x)},${f1(p.y)}`).join("L") + "Z").join("");
    svg.push(`<path class="zone" data-zone="${z.id}" d="${d}" fill="${colorOf.get(z.id)}" fill-rule="evenodd"/>`);
  }
  for (const b of res.blocks) { const x = b.box; svg.push(`<rect class="blockbox" x="${x.x1}" y="${x.y1}" width="${x.x2 - x.x1}" height="${x.y2 - x.y1}" stroke="${b.color || "#868e96"}"/>`); }
  for (const it of plan.items || []) {
    const b = normBox(it.box);
    svg.push(`<rect class="item" x="${b.x1}" y="${b.y1}" width="${b.x2 - b.x1}" height="${b.y2 - b.y1}"/><text class="itl" x="${(b.x1 + b.x2) / 2}" y="${(b.y1 + b.y2) / 2 + 4}">${esc(it.name || it.sym)}</text>`);
  }
  for (const w of plan.walls || []) svg.push(`<line class="wall" x1="${w.a[0]}" y1="${w.a[1]}" x2="${w.b[0]}" y2="${w.b[1]}" stroke-width="${w.t || 12}"/>`);
  for (const b of res.bridges) svg.push(`<line class="bridge" x1="${f1(b.ax)}" y1="${f1(b.ay)}" x2="${f1(b.bx)}" y2="${f1(b.by)}"><title>自動封口：${b.gap} cm 的缺口視為門</title></line>`);
  for (const d of res.dividers) svg.push(`<polyline class="divider" points="${d.pts.map((p) => `${f1(p.x)},${f1(p.y)}`).join(" ")}"/>`);
  if (showCuts) for (const s of res.suggestions) for (const c of s.cuts || []) svg.push(`<line class="cut" x1="${c.a.x}" y1="${c.a.y}" x2="${c.b.x}" y2="${c.b.y}"/>`);
  for (const z of res.zones) {
    if (!z.anchor) continue;
    const s = sugg.get(z.id);
    const name = z.name || (s && s.suggestedName ? `（${s.suggestedName}？）` : "（未命名）");
    svg.push(`<text class="zn${z.name ? "" : " un"}" x="${z.anchor.x}" y="${z.anchor.y - 6}">${esc(name)}</text><text class="za" x="${z.anchor.x}" y="${z.anchor.y + 14}">${z.areaM2} m²・${z.ping} 坪</text>`);
  }
  if (showCuts) for (const s of res.suggestions) for (const p of s.split || []) {
    svg.push(`<text class="sp" x="${(p.box.x1 + p.box.x2) / 2}" y="${p.box.y2 - 16}">${esc(p.name)}</text>`);
  }

  const rows = res.zones.map((z) => {
    const s = sugg.get(z.id);
    return `<tr><td><i style="background:${colorOf.get(z.id)}"></i>${esc(z.name || "—")}${z.kind === "block" ? ' <span class="tag">色塊</span>' : ""}</td><td class="num">${z.areaM2}</td><td class="num">${z.ping}</td><td>${s ? esc(s.uses.join("、")) : ""}</td></tr>`;
  }).join("");
  const warn = res.warnings.map((w) => `<li class="w-${w.type}">${esc(w.text)}</li>`).join("");
  const sug = res.suggestions.map((s) => {
    const z = res.zones.find((q) => q.id === s.zone);
    const head = `${esc(z?.name || "未命名空間")}：傢俱看起來是 <b>${esc(s.uses.join("、"))}</b>，建議名稱「${esc(s.suggestedName)}」`;
    const body = s.split ? `建議切成 ${s.split.length} 塊：${s.split.map((p) => esc(p.name)).join("｜")}（紅色虛線）` : s.why ? esc(s.why) : "";
    return `<li>${head}${body ? `<br><small>${body}</small>` : ""}</li>`;
  }).join("");
  const total = res.zones.filter((z) => !z.outside).reduce((t, z) => t + z.areaM2, 0);

  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(title || `${plan.name || "plan"} 區域劃分`)}</title><style>
body{margin:0;font:14px/1.5 "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif;color:#222;background:#fafaf8}
header{padding:14px 22px 4px}h1{font-size:19px;margin:0}header p{margin:2px 0 0;color:#777}
main{display:grid;grid-template-columns:minmax(360px,1.3fr) minmax(320px,1fr);gap:18px;padding:10px 22px 22px;align-items:start}
.card{background:#fff;border:1px solid #e3e3e3;border-radius:10px;padding:12px}svg{width:100%;height:auto;display:block}
.zone{stroke:none}.wall{stroke:#333;stroke-linecap:square}.bridge{stroke:#f08c00;stroke-width:5;stroke-dasharray:6 5}
.divider{fill:none;stroke:#1c7ed6;stroke-width:4;stroke-dasharray:10 6}.cut{stroke:#e03131;stroke-width:4;stroke-dasharray:12 8}
.blockbox{fill:none;stroke-width:2;stroke-dasharray:3 3}.item{fill:#fff;fill-opacity:.75;stroke:#adb5bd}.itl{font-size:11px;fill:#868e96;text-anchor:middle}
.zn,.za,.sp{paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}
.zn{font-size:18px;font-weight:700;fill:#495057;text-anchor:middle}.zn.un{fill:#adb5bd;font-weight:400}.za{font-size:12px;fill:#868e96;text-anchor:middle}
.sp{font-size:13px;fill:#c92a2a;text-anchor:middle}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:#777;margin-top:8px}.legend b{display:inline-block;width:20px;height:0;border-top:4px dashed;vertical-align:middle;margin-right:4px}
table{width:100%;border-collapse:collapse}td,th{padding:5px 8px;border-bottom:1px solid #eee;text-align:left}.num{text-align:right}
td i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}.tag{font-size:11px;background:#f1f3f5;padding:0 5px;border-radius:6px}
h2{font-size:15px;margin:14px 0 6px}ul{margin:0;padding-left:18px}li{margin:3px 0}small{color:#666}.w-multi,.w-overlap,.w-outside,.w-covered{color:#c92a2a}.w-unnamed{color:#868e96}
</style></head><body>
<header><h1>${esc(title || `${plan.name || "plan"} 區域劃分`)}</h1><p>${esc(plan.note || "")}</p></header>
<main><section class="card"><svg viewBox="${x0} ${y0} ${W} ${H}">${svg.join("")}</svg>
<div class="legend"><span><b style="border-color:#f08c00"></b>自動封口（缺口 ≤ ${150} cm 視為門）</span><span><b style="border-color:#1c7ed6"></b>分界線</span>${showCuts ? '<span><b style="border-color:#e03131"></b>建議切線</span>' : ""}<span>格子 ${g ? g.size : "?"} cm</span></div></section>
<section class="card"><table><thead><tr><th>空間</th><th class="num">m²</th><th class="num">坪</th><th>傢俱判斷的用途</th></tr></thead><tbody>${rows}
<tr><td><b>室內合計</b></td><td class="num"><b>${Math.round(total * 100) / 100}</b></td><td class="num"><b>${Math.round((total / 3.3058) * 100) / 100}</b></td><td></td></tr></tbody></table>
${warn ? `<h2>提醒</h2><ul>${warn}</ul>` : ""}${sug ? `<h2>建議</h2><ul>${sug}</ul>` : ""}
<p><small>面積是牆面內緣的淨面積（格子計算後沿牆面修正）；門檻那一小條不算進任何空間。</small></p></section></main></body></html>`;
}
export { centre };
