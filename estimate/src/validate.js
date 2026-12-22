// Input check for plan documents. Returns every problem with a path, instead of failing on the first.
// errors   = the document cannot be estimated as is
// warnings = it can, but something looks unintended (unknown field, value that will be ignored)

export const ENUMS = {
  wallStage: ["keep", "demolish", "new"],
  wallBuild: ["brick", "lightweight"],
  doorStage: ["keep", "new", "replace", "demolish"],
  doorSpec: ["wood", "slide", "bath"],
  doorType: ["swing", "slide", "open"],
  floorFinish: ["keep", "tile", "laminate", "spc"],
  ceilingType: ["none", "flat"],
  wallFinish: ["keep", "paint", "tile"],
  itemBuild: ["carpentry", "system", "kitchen"],
  facing: ["up", "down", "left", "right"],
  pointKind: ["power", "power220", "net", "light", "water", "drain"],
  pointStage: ["keep", "new", "move"],
};

const TOP = ["name", "note", "ceiling", "project", "walls", "windows", "rooms", "doors", "items", "points", "beams"];

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPt = (v) => Array.isArray(v) ? v.length === 2 && v.every(isNum) : v && isNum(v.x) && isNum(v.y);

export function validatePlan(doc) {
  const errors = [];
  const warnings = [];
  const err = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });
  const oneOf = (path, v, list, { required = false, level = err } = {}) => {
    if (v === undefined || v === null) { if (required) err(path, "必填"); return; }
    if (!list.includes(v)) level(path, `「${v}」不是可用的值，可用：${list.join("、")}`);
  };
  const posNum = (path, v, { required = false } = {}) => {
    if (v === undefined || v === null) { if (required) err(path, "必填"); return; }
    if (!isNum(v) || v <= 0) err(path, "要是大於 0 的數字");
  };
  const list = (path, v, { required = false } = {}) => {
    if (v === undefined) { if (required) err(path, "必填，至少一筆"); return []; }
    if (!Array.isArray(v)) { err(path, "要是陣列"); return []; }
    if (required && !v.length) err(path, "至少一筆");
    return v;
  };

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { ok: false, errors: [{ path: "", message: "平面圖要是 JSON 物件" }], warnings };
  for (const k of Object.keys(doc)) if (!TOP.includes(k)) warn(k, "不認得這個欄位，會被忽略");
  posNum("ceiling", doc.ceiling);

  if (doc.project !== undefined) {
    const p = doc.project;
    if (!p || typeof p !== "object") err("project", "要是物件");
    else {
      if (p.management !== undefined && !(isNum(p.management) && p.management >= 0 && p.management < 1)) err("project.management", "比例，介於 0 和 1 之間（10% 寫 0.1）");
      if (p.tax !== undefined && typeof p.tax !== "boolean") err("project.tax", "要是 true 或 false");
      for (const k of ["region", "grade"]) if (p[k] !== undefined && typeof p[k] !== "string") err(`project.${k}`, "要是字串");
    }
  }

  const ids = new Map();
  const claim = (path, id) => {
    if (id === undefined) return;
    if (typeof id !== "string" || !id) return err(`${path}.id`, "要是非空字串");
    if (ids.has(id)) err(`${path}.id`, `「${id}」和 ${ids.get(id)} 重複`);
    else ids.set(id, path);
  };

  list("walls", doc.walls, { required: true }).forEach((w, i) => {
    const p = `walls[${i}]`;
    claim(p, w?.id);
    if (!isPt(w?.a)) err(`${p}.a`, "要是 [x, y]");
    if (!isPt(w?.b)) err(`${p}.b`, "要是 [x, y]");
    posNum(`${p}.t`, w?.t);
    posNum(`${p}.height`, w?.height);
    oneOf(`${p}.stage`, w?.stage, ENUMS.wallStage);
    oneOf(`${p}.build`, w?.build, ENUMS.wallBuild);
    if (w?.stage === "new" && !w.build) warn(`${p}.build`, "新作牆沒有指定工法，這面牆會列為待補資料、不計價");
  });

  list("rooms", doc.rooms, { required: true }).forEach((r, i) => {
    const p = `rooms[${i}]`;
    claim(p, r?.id);
    if (!Array.isArray(r?.poly) || r.poly.length < 3 || !r.poly.every(isPt)) err(`${p}.poly`, "要是至少 3 個 [x, y] 點");
    if (r?.floor) {
      oneOf(`${p}.floor.finish`, r.floor.finish, ENUMS.floorFinish);
      if (r.floor.demolish !== undefined && typeof r.floor.demolish !== "boolean") err(`${p}.floor.demolish`, "要是 true 或 false");
    }
    if (r?.ceiling) { oneOf(`${p}.ceiling.type`, r.ceiling.type, ENUMS.ceilingType); posNum(`${p}.ceiling.height`, r.ceiling.height); }
    if (r?.walls) {
      oneOf(`${p}.walls.finish`, r.walls.finish, ENUMS.wallFinish);
      posNum(`${p}.walls.tileHeight`, r.walls.tileHeight);
      posNum(`${p}.walls.waterproofHeight`, r.walls.waterproofHeight);
    }
  });

  for (const key of ["doors", "windows"]) {
    list(key, doc[key]).forEach((d, i) => {
      const p = `${key}[${i}]`;
      claim(p, d?.id);
      if (!isPt(d?.a)) err(`${p}.a`, "要是 [x, y]");
      if (!isPt(d?.b)) err(`${p}.b`, "要是 [x, y]");
      posNum(`${p}.height`, d?.height);
      if (key === "doors") {
        oneOf(`${p}.stage`, d?.stage, ENUMS.doorStage);
        oneOf(`${p}.spec`, d?.spec, ENUMS.doorSpec);
        oneOf(`${p}.type`, d?.type, ENUMS.doorType);
        if ((d?.stage === "new" || d?.stage === "replace") && !d.spec) warn(`${p}.spec`, "新門沒有指定種類，會列為待補資料、不計價");
      }
    });
  }

  list("items", doc.items).forEach((it, i) => {
    const p = `items[${i}]`;
    claim(p, it?.id);
    if (!Array.isArray(it?.box) || it.box.length !== 4 || !it.box.every(isNum)) err(`${p}.box`, "要是 [x1, y1, x2, y2]");
    oneOf(`${p}.facing`, it?.facing, ENUMS.facing);
    oneOf(`${p}.build`, it?.build, ENUMS.itemBuild, { level: warn });
    posNum(`${p}.height`, it?.height);
    if ((it?.build === "carpentry" || it?.build === "system") && it.height === undefined) warn(`${p}.height`, "櫃體沒有高度，會列為待補資料、不計價");
  });

  list("points", doc.points).forEach((pt, i) => {
    const p = `points[${i}]`;
    claim(p, pt?.id);
    if (!isPt(pt?.at)) err(`${p}.at`, "要是 [x, y]");
    oneOf(`${p}.kind`, pt?.kind, ENUMS.pointKind, { required: true });
    oneOf(`${p}.stage`, pt?.stage, ENUMS.pointStage);
  });

  return { ok: errors.length === 0, errors, warnings };
}
