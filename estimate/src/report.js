// One self-contained HTML page: plan on the left, estimate on the right.
// Hovering a row lights up the objects its quantity came from; clicking pins it and shows the breakdown.

import { TRADES } from "./takeoff.js";
import { fmtBand, fmtNT } from "./price.js";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const P = (poly) => poly.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
const PART_LABEL = { floor: "地坪", walls: "牆面", ceiling: "天花", wall: "", door: "", item: "", point: "", room: "" };
const POINT_LABEL = { power: "插座", power220: "220V", net: "網路", light: "燈", water: "給水", drain: "排水" };

function planSVG(m) {
  const xs = m.walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = m.walls.flatMap((w) => [w.a.y, w.b.y]);
  const x0 = Math.min(...xs) - 30, y0 = Math.min(...ys) - 30;
  const W = Math.max(...xs) - x0 + 30, H = Math.max(...ys) - y0 + 30;
  const g = [];
  for (const r of m.rooms) {
    g.push(`<polygon class="room" data-id="${r.id}" points="${P(r.poly)}"/>`);
    g.push(`<polygon class="room-net" data-id="${r.id}" points="${P(r.net)}"/>`);
  }
  for (const it of m.items) {
    const { x1, y1, x2, y2 } = it.box;
    g.push(`<rect class="item ${it.build ? "built" : "loose"}" data-id="${it.id}" x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}"/>`);
    g.push(`<text class="lbl" x="${it.center.x}" y="${it.center.y + 4}">${esc(it.label)}</text>`);
  }
  for (const w of m.walls) {
    g.push(`<line class="wall ${w.stage}" data-id="${w.id}" x1="${w.a.x}" y1="${w.a.y}" x2="${w.b.x}" y2="${w.b.y}" stroke-width="${w.t}"/>`);
  }
  for (const o of m.windows) g.push(`<line class="window" data-id="${o.id}" x1="${o.a.x}" y1="${o.a.y}" x2="${o.b.x}" y2="${o.b.y}"/>`);
  for (const d of m.doors) g.push(`<line class="door ${d.stage}" data-id="${d.id}" x1="${d.a.x}" y1="${d.a.y}" x2="${d.b.x}" y2="${d.b.y}"/>`);
  for (const p of m.points) {
    const cls = `pt ${p.kind} ${p.stage === "keep" ? "old" : "new"}`;
    g.push(`<circle class="${cls}" data-id="${p.id}" cx="${p.at.x}" cy="${p.at.y}" r="${p.kind === "light" ? 9 : 6}"><title>${esc(POINT_LABEL[p.kind] || p.kind)}${p.note ? `：${esc(p.note)}` : ""}</title></circle>`);
  }
  for (const r of m.rooms) g.push(`<text class="room-lbl" x="${r.center.x}" y="${r.center.y - 20}">${esc(r.name)}</text><text class="room-m2" x="${r.center.x}" y="${r.center.y}">${r.floorM2.toFixed(1)} m²</text>`);
  return `<svg viewBox="${x0} ${y0} ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${g.join("")}</svg>`;
}

export function renderHTML(m, priced, { title } = {}) {
  const name = (id) => {
    const o = m.byId.get(id);
    if (!o) return id;
    if (m.walls.includes(o)) return `牆 ${o.id}（${Math.round(o.len)} cm）`;
    if (m.points.includes(o)) return `${POINT_LABEL[o.kind] || o.kind}${o.note ? `（${o.note}）` : ""}${o.room ? `・${o.room.name}` : ""}`;
    return o.name || o.label || id;
  };
  const rowsByTrade = TRADES.map((t) => [t, priced.rows.filter((r) => r.trade === t)]).filter(([, rs]) => rs.length);
  const tradeSum = (rs) => ({ low: rs.reduce((s, r) => s + (r.band?.low || 0), 0), high: rs.reduce((s, r) => s + (r.band?.high || 0), 0) });

  const body = rowsByTrade.map(([trade, rs]) => {
    const head = `<tr class="trade"><th colspan="4">${esc(trade)}</th><th class="num">${fmtBand(tradeSum(rs))}</th></tr>`;
    const lines = rs.map((r) => {
      const ids = [...new Set(r.sources.map((s) => s.id))];
      const breakdown = r.sources.map((s) => `<li>${esc(name(s.id))}${PART_LABEL[s.part] ? ` ${PART_LABEL[s.part]}` : ""}${s.qty != null ? `：${s.qty} ${esc(r.unit)}` : ""}${s.missing ? `（缺${esc(s.missing)}）` : ""}</li>`).join("");
      const status = r.status === "needs_input" ? `<span class="tag need">待補資料</span>` : r.status === "estimate" ? `<span class="tag est">估</span>` : "";
      const qty = r.overridden ? `${r.qty}<small>（算出 ${r.qtyBase}）</small>` : r.qty;
      return `<tr class="row ${r.status}" data-ids="${ids.join(" ")}">
        <td>${esc(r.label)} ${status}${r.band?.withMaterial ? `<span class="tag mat">含料</span>` : ""}</td>
        <td class="num">${qty}</td><td>${esc(r.unit)}</td>
        <td class="num">${r.band ? `${fmtNT(r.band.unitLow)}–${fmtNT(r.band.unitHigh)}` : "—"}</td>
        <td class="num">${r.band ? fmtBand(r.band) : `<span class="why">${esc(r.why)}</span>`}</td></tr>
        <tr class="detail"><td colspan="5"><ul>${breakdown}</ul>${r.notes.length ? `<p>${esc(r.notes.join("；"))}</p>` : ""}</td></tr>`;
    }).join("");
    return head + lines;
  }).join("");

  const t = priced;
  const totals = `
    <tr class="sum"><td colspan="4">小計（${t.priced} 項已計價${t.unpriced.length ? `，${t.unpriced.length} 項待補` : ""}）</td><td class="num">${fmtBand(t.subtotal)}</td></tr>
    ${t.management.rate ? `<tr class="sum"><td colspan="4">設計／管理費 ${Math.round(t.management.rate * 100)}%</td><td class="num">${fmtBand(t.management)}</td></tr>` : ""}
    ${t.tax.on ? `<tr class="sum"><td colspan="4">營業稅 5%</td><td class="num">${fmtBand(t.tax)}</td></tr>` : ""}
    <tr class="total"><td colspan="4">總計</td><td class="num">${fmtBand(t.total)}</td></tr>`;
  const todo = t.unpriced.length
    ? `<div class="todo"><b>還不能計價的項目</b><ul>${t.unpriced.map((u) => `<li>${esc(u.label)}：${esc(u.why)}</li>`).join("")}</ul></div>`
    : "";

  return `<!doctype html>
<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title || `${m.name} 工程估價`)}</title>
<style>
  :root { --ink:#222; --mute:#777; --line:#e3e3e3; --hot:#d9480f; }
  * { box-sizing:border-box; }
  body { margin:0; font:14px/1.5 "Noto Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif; color:var(--ink); background:#fafaf8; }
  header { padding:16px 24px 8px; } h1 { font-size:20px; margin:0 0 4px; } header p { margin:0; color:var(--mute); }
  main { display:grid; grid-template-columns:minmax(320px,1fr) minmax(460px,1.1fr); gap:20px; padding:8px 24px 24px; align-items:start; }
  .plan { position:sticky; top:8px; background:#fff; border:1px solid var(--line); border-radius:10px; padding:10px; }
  .plan svg { width:100%; height:auto; display:block; }
  .legend { display:flex; flex-wrap:wrap; gap:12px; font-size:12px; color:var(--mute); margin-top:6px; }
  .legend i { display:inline-block; width:18px; height:4px; vertical-align:middle; margin-right:4px; }
  .room { fill:#f3efe6; stroke:none; } .room-net { fill:none; stroke:none; }
  .room-lbl { font-size:16px; font-weight:700; fill:#8a8070; text-anchor:middle; } .room-m2 { font-size:12px; fill:#aaa094; text-anchor:middle; }
  .wall { stroke:#333; stroke-linecap:square; } .wall.demolish { stroke:#e03131; stroke-dasharray:14 8; } .wall.new { stroke:#1971c2; }
  .window { stroke:#74c0fc; stroke-width:6; } .door { stroke:#fff; stroke-width:14; } .door.new, .door.replace { stroke:#a5d8ff; } .door.demolish { stroke:#ffc9c9; }
  .item { fill:#fff; stroke:#999; stroke-width:1.5; } .item.built { fill:#fff4e6; stroke:#d9480f; stroke-width:2; } .item.loose { stroke-dasharray:4 3; }
  .lbl { font-size:12px; fill:#555; text-anchor:middle; pointer-events:none; }
  .pt { stroke:#fff; stroke-width:2; } .pt.old { fill:#bbb; } .pt.new { fill:#2b8a3e; } .pt.light.new { fill:#fab005; } .pt.power220.new { fill:#7048e8; } .pt.water.new, .pt.drain.new { fill:#1c7ed6; }
  .hot.room, .hot.room-net { fill:#ffd8a8; } .hot.wall { stroke:var(--hot) !important; } .hot.item { fill:#ffd8a8; stroke:var(--hot); stroke-width:4; }
  .hot.door { stroke:var(--hot) !important; } .hot.pt { r:12; stroke:var(--hot); stroke-width:3; } .hot.window { stroke:var(--hot); }
  table { width:100%; border-collapse:collapse; background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  th, td { padding:7px 10px; border-bottom:1px solid var(--line); text-align:left; vertical-align:top; }
  .num { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
  tr.trade th { background:#f4f2ee; font-size:13px; } tr.row { cursor:pointer; } tr.row:hover, tr.row.pinned { background:#fff4e6; }
  tr.detail { display:none; } tr.detail.open { display:table-row; } tr.detail td { background:#fffaf3; color:#555; font-size:13px; }
  tr.detail ul { margin:0; padding-left:18px; columns:2; } tr.detail p { margin:4px 0 0; color:var(--mute); }
  tr.needs_input td:first-child { color:#a61e4d; } .why { color:#a61e4d; white-space:normal; }
  .tag { font-size:11px; padding:1px 6px; border-radius:8px; margin-left:4px; } .tag.need { background:#ffdeeb; color:#a61e4d; } .tag.est { background:#fff3bf; color:#8f5f00; } .tag.mat { background:#e7f5ff; color:#1864ab; }
  small { color:var(--mute); }
  tr.sum td { background:#fafafa; } tr.total td { font-size:17px; font-weight:700; background:#fff4e6; }
  .todo { margin-top:12px; padding:10px 14px; background:#fff0f6; border:1px solid #fcc2d7; border-radius:10px; color:#a61e4d; }
  .todo ul { margin:4px 0 0; padding-left:18px; }
  .stamp { margin-top:10px; font-size:12px; color:var(--mute); }
  @media (max-width: 900px) { main { grid-template-columns:1fr; } .plan { position:static; } }
</style></head>
<body>
<header><h1>${esc(title || `${m.name} 工程估價`)}</h1><p>${esc(m.note)}</p></header>
<main>
  <section class="plan">${planSVG(m)}
    <div class="legend"><span><i style="background:#e03131"></i>拆除牆</span><span><i style="background:#1971c2"></i>新作牆</span><span><i style="background:#d9480f"></i>訂製櫃體</span><span><i style="background:#2b8a3e"></i>新增插座</span><span><i style="background:#fab005"></i>新增燈</span><span><i style="background:#7048e8"></i>220V</span><span><i style="background:#1c7ed6"></i>給排水</span></div>
    <p class="stamp">滑到右邊任一列，這裡會亮出那一列的數量是從哪裡算來的；點一下可以固定並看明細。</p>
  </section>
  <section>
    <table><thead><tr><th>工項</th><th class="num">數量</th><th>單位</th><th class="num">單價區間</th><th class="num">小計區間</th></tr></thead>
    <tbody>${body}${totals}</tbody></table>
    ${todo}
    <p class="stamp">${esc(t.stamp)}。數量以牆面內緣淨面積、牆中心線長度計算，並扣除門窗洞；實際以現場丈量為準。</p>
  </section>
</main>
<script>
  const svg = document.querySelector(".plan svg");
  let pinned = null;
  function light(row) {
    svg.querySelectorAll(".hot").forEach((el) => el.classList.remove("hot"));
    if (!row) return;
    for (const id of row.dataset.ids.split(" ").filter(Boolean)) svg.querySelectorAll('[data-id="' + CSS.escape(id) + '"]').forEach((el) => el.classList.add("hot"));
  }
  document.querySelectorAll("tr.row").forEach((row) => {
    row.addEventListener("mouseenter", () => light(row));
    row.addEventListener("mouseleave", () => light(pinned));
    row.addEventListener("click", () => {
      const detail = row.nextElementSibling;
      if (pinned === row) { pinned = null; row.classList.remove("pinned"); detail.classList.remove("open"); light(null); return; }
      if (pinned) { pinned.classList.remove("pinned"); pinned.nextElementSibling.classList.remove("open"); }
      pinned = row; row.classList.add("pinned"); detail.classList.add("open"); light(row);
    });
  });
</script>
</body></html>`;
}
