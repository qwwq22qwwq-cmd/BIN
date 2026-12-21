// Plan + findings → one SVG report: the plan with numbered markers, the list beside it.

import { bbox } from "./geom.js";

const COLOR = { error: "#c62828", warn: "#e08a00", info: "#2f6fb5" };
const SEV_LABEL = { error: "要改", warn: "建議改", info: "參考" };
const ROOM_FILL = { living: "#f6ead4", dining: "#f6ead4", kitchen: "#efe0c4", bath: "#d8ecea", laundry: "#e4e9ec", master: "#dde6f0", bedroom: "#e3ebf3", study: "#e6eadf" };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const P = (poly) => poly.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

/** Wrap text to roughly `n` full-width characters per line. */
function wrap(text, n) {
  const out = [];
  let line = "";
  let w = 0;
  for (const ch of text) {
    const cw = /[\u0000-\u00ff]/.test(ch) ? 0.55 : 1;
    if (w + cw > n) { out.push(line); line = ""; w = 0; }
    line += ch;
    w += cw;
  }
  if (line) out.push(line);
  return out;
}

export function renderReport(plan, result, { title } = {}) {
  const bb = bbox(plan.walls.flatMap((w) => w.poly));
  const pad = 40;
  const planW = bb.x2 - bb.x1 + pad * 2;
  const planH = bb.y2 - bb.y1 + pad * 2;
  const listX = planW + 30;
  const listW = 560;
  const flagged = new Map();
  result.findings.forEach((f, i) => f.objIds.forEach((id) => { if (!flagged.has(id)) flagged.set(id, f.severity); }));

  const g = [];
  g.push(`<g transform="translate(${pad - bb.x1},${pad - bb.y1 + 60})">`);
  for (const r of plan.rooms) {
    g.push(`<polygon points="${P(r.poly)}" fill="${ROOM_FILL[r.type] || "#eee"}"/>`);
  }
  for (const b of plan.beams) g.push(`<polygon points="${P(b.poly)}" fill="none" stroke="#8a6d3b" stroke-width="2" stroke-dasharray="10 6"/>`);
  for (const it of plan.items) {
    const sev = flagged.get(it.id);
    const { x1, y1, x2, y2 } = it.box;
    g.push(`<rect x="${x1}" y="${y1}" width="${x2 - x1}" height="${y2 - y1}" fill="#fff" fill-opacity="0.85" stroke="${sev ? COLOR[sev] : "#777"}" stroke-width="${sev ? 3 : 1.5}"/>`);
    // a short tick on the front edge shows which way the item faces
    const c = it.center, f = it.facing;
    const hx = (x2 - x1) / 2, hy = (y2 - y1) / 2;
    const ex = c.x + f.x * hx, ey = c.y + f.y * hy;
    g.push(`<line x1="${ex - f.y * 8}" y1="${ey - f.x * 8}" x2="${ex + f.y * 8}" y2="${ey + f.x * 8}" stroke="#777" stroke-width="3"/>`);
    g.push(`<text x="${c.x}" y="${c.y + 5}" font-size="14" text-anchor="middle" fill="#333">${esc(it.label)}</text>`);
  }
  for (const w of plan.walls) g.push(`<polygon points="${P(w.poly)}" fill="#2b2b2b"/>`);
  for (const d of plan.doors) {
    const sev = flagged.get(d.id);
    g.push(`<line x1="${d.a.x}" y1="${d.a.y}" x2="${d.b.x}" y2="${d.b.y}" stroke="#fff" stroke-width="${plan.walls[0].t + 2}"/>`);
    if (d.swing) {
      const fan = d.swing;
      const tip = fan[fan.length - 1];
      g.push(`<line x1="${d.hinge.x}" y1="${d.hinge.y}" x2="${tip.x}" y2="${tip.y}" stroke="${sev ? COLOR[sev] : "#555"}" stroke-width="2.5"/>`);
      g.push(`<polyline points="${P(fan.slice(1))}" fill="none" stroke="${sev ? COLOR[sev] : "#999"}" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    } else if (d.type === "slide") {
      g.push(`<line x1="${d.a.x}" y1="${d.a.y}" x2="${d.b.x}" y2="${d.b.y}" stroke="${sev ? COLOR[sev] : "#555"}" stroke-width="3" stroke-dasharray="14 5"/>`);
    }
  }
  for (const p of plan.points) {
    const { x, y } = p.at;
    if (p.pkind === "light") g.push(`<circle cx="${x}" cy="${y}" r="9" fill="#ffe27a" stroke="#b08a00"/>`);
    else if (p.pkind === "drain") g.push(`<circle cx="${x}" cy="${y}" r="6" fill="#2b6f73"/>`);
    else if (p.pkind === "power" || p.pkind === "power220") g.push(`<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="${p.pkind === "power220" ? "#7a3fb0" : "#444"}"/>`);
    else g.push(`<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="none" stroke="#444" stroke-width="2"/>`);
  }
  for (const r of plan.rooms) g.push(`<text x="${r.center.x}" y="${r.poly.reduce((m, p) => Math.max(m, p.y), -Infinity) - 22}" font-size="17" font-weight="700" text-anchor="middle" fill="#555" opacity="0.7">${esc(r.name)}</text>`);
  // numbered markers, nudged apart when several land on the same spot
  const used = [];
  result.findings.forEach((f, i) => {
    if (!f.at) return;
    // on furniture, sit in the top-left corner so the item's name stays readable
    const first = plan.byId.get(f.objIds[0]);
    let { x, y } = first?.kind === "item" ? { x: first.box.x1 + 14, y: first.box.y1 + 14 } : f.at;
    while (used.some((u) => Math.hypot(u.x - x, u.y - y) < 26)) x += 26;
    used.push({ x, y });
    g.push(`<circle cx="${x}" cy="${y}" r="12" fill="${COLOR[f.severity]}" stroke="#fff" stroke-width="2"/>`);
    g.push(`<text x="${x}" y="${y + 5}" font-size="14" font-weight="700" text-anchor="middle" fill="#fff">${i + 1}</text>`);
  });
  g.push("</g>");

  // the list
  const L = [];
  let y = 60;
  const c = result.counts;
  L.push(`<text x="${listX}" y="${y + 10}" font-size="34" font-weight="700" fill="${result.score >= 80 ? "#2e7d32" : result.score >= 50 ? "#e08a00" : "#c62828"}">${result.score}</text>`);
  L.push(`<text x="${listX + 70}" y="${y + 10}" font-size="15" fill="#444">分　要改 ${c.error}・建議改 ${c.warn}・參考 ${c.info}</text>`);
  y += 44;
  result.findings.forEach((f, i) => {
    L.push(`<circle cx="${listX + 11}" cy="${y - 5}" r="11" fill="${COLOR[f.severity]}"/>`);
    L.push(`<text x="${listX + 11}" y="${y}" font-size="13" font-weight="700" text-anchor="middle" fill="#fff">${i + 1}</text>`);
    L.push(`<text x="${listX + 30}" y="${y}" font-size="15" font-weight="700" fill="#222">${esc(f.title)}<tspan font-weight="400" fill="${COLOR[f.severity]}">　${SEV_LABEL[f.severity]}${f.custom ? "・自訂" : ""}</tspan></text>`);
    y += 20;
    for (const line of wrap(f.detail, 34)) { L.push(`<text x="${listX + 30}" y="${y}" font-size="13" fill="#333">${esc(line)}</text>`); y += 17; }
    if (f.fix) { L.push(`<text x="${listX + 30}" y="${y}" font-size="13" fill="#2e7d32">→ ${esc(f.fix.text)}</text>`); y += 17; }
    for (const line of wrap(f.advice, 36)) { L.push(`<text x="${listX + 30}" y="${y}" font-size="12" fill="#777">${esc(line)}</text>`); y += 15; }
    y += 10;
  });

  const width = listX + listW;
  const height = Math.max(planH + 80, y + 20);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif">`,
    `<rect width="100%" height="100%" fill="#fff"/>`,
    `<text x="${pad}" y="36" font-size="22" font-weight="700" fill="#222">${esc(title || `${plan.name} 空間健檢`)}</text>`,
    ...g,
    ...L,
    `</svg>`,
  ].join("\n");
}
