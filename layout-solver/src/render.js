// SVG rendering of a solved plan: rooms (coloured), partitions, doors with swing arcs,
// windows, plumbing points and the front door.

import { CELL } from "./land.js";

const FILL = {
  entry: "#efe6d8", living: "#f6e7c8", dining: "#f3dcc0", kitchen: "#e9d2b4", corridor: "#eeeeea",
  master: "#d6e4f0", bedroom: "#dde9f3", study: "#e3ecdc", bath: "#d4ece9", storage: "#e6e1ea",
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function renderSVG(site, result, { title = "" } = {}) {
  const pad = 60;
  const { box } = site;
  const w = box.x2 - box.x1 + pad * 2;
  const h = box.y2 - box.y1 + pad * 2 + 70;
  const X = (x) => (x - box.x1 + pad).toFixed(1);
  const Y = (y) => (y - box.y1 + pad + 50).toFixed(1);
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${Math.round(w)}" height="${Math.round(h)}" font-family="system-ui, 'Noto Sans TC', sans-serif">`);
  out.push(`<rect width="100%" height="100%" fill="#fff"/>`);
  if (title) out.push(`<text x="${pad}" y="34" font-size="22" font-weight="600" fill="#222">${esc(title)}</text>`);

  const { landed } = result;
  if (landed) {
    const { g, label, rooms } = landed;
    // Room fills: one rect per horizontal run of cells.
    for (let r = 0; r < g.rows; r++) {
      let c = 0;
      while (c < g.cols) {
        const l = label[r * g.cols + c];
        let e = c + 1;
        while (e < g.cols && label[r * g.cols + e] === l) e++;
        if (l >= 0) {
          const x = g.x0 + c * CELL;
          const y = g.y0 + r * CELL;
          out.push(`<rect x="${X(x)}" y="${Y(y)}" width="${(e - c) * CELL}" height="${CELL + 0.4}" fill="${FILL[rooms[l].type] || "#eee"}"/>`);
        }
        c = e;
      }
    }
    // Partitions
    for (const wl of landed.walls) out.push(`<line x1="${X(wl.a.x)}" y1="${Y(wl.a.y)}" x2="${X(wl.b.x)}" y2="${Y(wl.b.y)}" stroke="#333" stroke-width="10" stroke-linecap="square"/>`);
    // Doors: clear the opening, draw the leaf and the swing arc.
    for (const d of landed.doors) {
      out.push(`<line x1="${X(d.a.x)}" y1="${Y(d.a.y)}" x2="${X(d.b.x)}" y2="${Y(d.b.y)}" stroke="#fff" stroke-width="12"/>`);
      const end = d.fan[d.fan.length - 1];
      out.push(`<line x1="${X(d.hinge.x)}" y1="${Y(d.hinge.y)}" x2="${X(end.x)}" y2="${Y(end.y)}" stroke="#555" stroke-width="2.5"/>`);
      const arc = d.fan.slice(1).map((p, i) => `${i ? "L" : "M"}${X(p.x)},${Y(p.y)}`).join(" ");
      out.push(`<path d="${arc}" fill="none" stroke="#999" stroke-width="1.5" stroke-dasharray="5 4"/>`);
    }
    // Labels
    for (const r of rooms) {
      if (!r.cells || !r.center) continue;
      out.push(`<text x="${X(r.center.x)}" y="${Y(r.center.y - 6)}" font-size="17" text-anchor="middle" fill="#222">${esc(r.name)}</text>`);
      out.push(`<text x="${X(r.center.x)}" y="${Y(r.center.y + 16)}" font-size="13" text-anchor="middle" fill="#666">${r.m2.toFixed(1)} m²</text>`);
    }
  }

  // Shell (exterior walls)
  const shellPath = site.shell.map((p, i) => `${i ? "L" : "M"}${X(p.x)},${Y(p.y)}`).join(" ") + " Z";
  out.push(`<path d="${shellPath}" fill="none" stroke="#111" stroke-width="18" stroke-linejoin="miter"/>`);
  // Windows
  for (const win of site.windows) {
    out.push(`<line x1="${X(win.a.x)}" y1="${Y(win.a.y)}" x2="${X(win.b.x)}" y2="${Y(win.b.y)}" stroke="#fff" stroke-width="12"/>`);
    out.push(`<line x1="${X(win.a.x)}" y1="${Y(win.a.y)}" x2="${X(win.b.x)}" y2="${Y(win.b.y)}" stroke="#4a90c2" stroke-width="5"/>`);
  }
  // Plumbing
  for (const p of site.wet) {
    const col = p.kind === "bath" ? "#2b8a7e" : p.kind === "kitchen" ? "#c0703a" : "#6b6bb0";
    out.push(`<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="9" fill="${col}" stroke="#fff" stroke-width="2"><title>${p.kind}</title></circle>`);
  }
  // Front door marker
  const inw = site.frame.inward;
  const e = site.entry;
  out.push(`<line x1="${X(e.x - inw.x * 45)}" y1="${Y(e.y - inw.y * 45)}" x2="${X(e.x + inw.x * 10)}" y2="${Y(e.y + inw.y * 10)}" stroke="#d0021b" stroke-width="4" marker-end="url(#arr)"/>`);
  out.push(`<defs><marker id="arr" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#d0021b"/></marker></defs>`);

  // Status line
  if (result.check) {
    const status = result.check.ok ? "✓ 通過全部規則" : `✗ ${result.check.fails.length} 項未通過：${result.check.fails.slice(0, 3).map((f) => f.text).join("；")}`;
    out.push(`<text x="${pad}" y="${h - 18}" font-size="15" fill="${result.check.ok ? "#1f7a3a" : "#b00020"}">${esc(status)}</text>`);
  }
  out.push(`</svg>`);
  return out.join("\n");
}
