// Types for reno-estimate. Units: cm for geometry, m² / 坪 / 台尺 / 樘 / 口 for quantities, NT$ for money.

export type XY = [number, number] | { x: number; y: number };

export interface PlanDoc {
  name?: string;
  note?: string;
  /** floor to slab, cm (default 280) */
  ceiling?: number;
  project?: { region?: string; grade?: string; /** 0.1 = 10% */ management?: number; /** add 5% VAT */ tax?: boolean };
  walls: Array<{ id?: string; a: XY; b: XY; t?: number; height?: number; stage?: "keep" | "demolish" | "new"; build?: "brick" | "lightweight" }>;
  rooms: Array<{
    id?: string; type?: string; name?: string; poly: XY[];
    floor?: { finish?: "keep" | "tile" | "laminate" | "spc"; demolish?: boolean };
    ceiling?: { type?: "none" | "flat"; height?: number };
    walls?: { finish?: "keep" | "paint" | "tile"; tileHeight?: number; demolishTile?: boolean; waterproofHeight?: number };
  }>;
  doors?: Array<{ id?: string; a: XY; b: XY; height?: number; entry?: boolean; name?: string;
    stage?: "keep" | "new" | "replace" | "demolish"; spec?: "wood" | "slide" | "bath"; type?: "swing" | "slide" | "open" }>;
  windows?: Array<{ id?: string; a: XY; b: XY; height?: number }>;
  items?: Array<{ id?: string; sym?: string; name?: string; box: [number, number, number, number];
    facing?: "up" | "down" | "left" | "right"; build?: "carpentry" | "system" | "kitchen"; height?: number }>;
  points?: Array<{ id?: string; kind: "power" | "power220" | "net" | "light" | "water" | "drain"; at: XY; stage?: "keep" | "new" | "move"; note?: string }>;
}

export interface RatesDoc {
  version?: string;
  note?: string;
  regions?: Record<string, { label: string; k: number }>;
  grades?: Record<string, { label: string; k: number }>;
  rows: Record<string, { unit?: string; low: number; high: number; withMaterial?: boolean; note?: string }>;
}

export interface Issue { path: string; message: string }
export interface Band { low: number; high: number }

export interface Source { id: string; part: "floor" | "walls" | "ceiling" | "wall" | "door" | "item" | "point" | "room" | string; qty?: number; missing?: string }

export interface Row {
  /** work-item key, e.g. "paint.wall"; see ITEMS */
  key: string;
  trade: string;
  label: string;
  unit: string;
  qty: number;
  /** quantity computed from the plan, before any override */
  qtyBase: number;
  overridden: boolean;
  /** objects in the plan this quantity came from */
  sources: Source[];
  notes: string[];
  status: "ok" | "estimate" | "needs_input";
  missing: string[];
  band: (Band & { unitLow: number; unitHigh: number; withMaterial: boolean }) | null;
  /** why there is no band */
  why?: string;
}

export interface EstimateOptions {
  /** price table; defaults to DEMO_RATES (illustrative, not market prices) */
  rates?: RatesDoc;
  region?: string;
  grade?: string;
  management?: number;
  tax?: boolean;
  /** work-item key → quantity typed by the user */
  qtyOverrides?: Record<string, number>;
}

export interface EstimateOk {
  ok: true;
  schemaVersion: 1;
  engine: string;
  name: string;
  settings: { region: string; grade: string; management: number; tax: boolean };
  rates: { version: string; note: string; /** true when DEMO_RATES was used */ demo: boolean; dropped: Array<{ key: string; why: string }> };
  rows: Row[];
  subtotal: Band;
  management: Band & { rate: number };
  tax: Band & { on: boolean };
  total: Band;
  /** number of priced rows */
  priced: number;
  unpriced: Array<{ key: string; label: string; why: string }>;
  flagged: Array<{ id: string; text: string; need?: string }>;
  stamp: string;
  warnings: Issue[];
  /** in-memory model for renderHTML(); dropped by toJSON() */
  model: unknown;
}
export interface EstimateFail { ok: false; schemaVersion: 1; engine: string; errors: Issue[]; warnings: Issue[] }
export type EstimateResult = EstimateOk | EstimateFail;

/** Plan → estimate. Never throws on bad input; check `ok`. */
export function estimate(plan: PlanDoc, options?: EstimateOptions): EstimateResult;
/** The result without the in-memory model, safe to serialise. */
export function toJSON<T extends EstimateResult>(result: T): Omit<T, "model">;
export function validatePlan(doc: unknown): { ok: boolean; errors: Issue[]; warnings: Issue[] };
/** Self-contained HTML page: plan on the left, estimate on the right, hover a row to see its sources. */
export function renderHTML(model: unknown, result: EstimateOk, opts?: { title?: string }): string;

export const ITEMS: Record<string, { trade: string; label: string; unit: string }>;
export const TRADES: string[];
export const ENUMS: Record<string, string[]>;
export const DEMO_RATES: RatesDoc;
export const VERSION: string;
export const RESULT_SCHEMA_VERSION: 1;
export const M2_PER_PING: number;
export const CM_PER_CHI: number;
export function fmtNT(v: number): string;
export function fmtBand(b: Band | null | undefined): string;

// lower-level steps, for callers that want to cache the takeoff and re-price it
export function loadModel(doc: PlanDoc): unknown;
export function takeoff(model: unknown): { rows: Row[]; flagged: Array<{ id: string; text: string; need?: string }> };
export function loadRates(raw: RatesDoc): unknown;
export function price(takeoffResult: ReturnType<typeof takeoff>, rates: unknown, options?: Omit<EstimateOptions, "rates">): unknown;
