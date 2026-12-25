// vendored from code-kit@0.145.0, src/ts/pure/stroke.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** stroke — the arithmetic of a pen stroke: pressure normalisation, minimum distance, outline path, hit test for the eraser, bounding box, quantising.
 *  Pure, no I/O, no DOM; the outline polygon comes from `freehand.ts` (perfect-freehand 1.2.3). The data model (`SketchStroke`) is the one `sketch-svg.ts`
 *  writes into the `drawpad/1` file.
 *
 *  **Pressure (measured at the iPad, 2026-11-28; DrawPad design § 4.2).** The Apple Pencil in Obsidian's webview reported pressure only between 0 and 0.24
 *  (`druckMin` 0, `druckMax` 0.23999999463558197 in all three runs of `stift-prototyp/ipad-ergebnisse/`), and the FIRST sample of every stroke reports 0.
 *  Used raw, the stroke would be thin everywhere and start with a needle. So `normalizeStrokePressure` maps the used range onto 0..1: the ceiling is the highest
 *  raw pressure seen on the device (a sliding ceiling that only grows; start 0.25, `PRESSURE_CEILING_START`; the CALLER keeps it per device and passes it back,
 *  this module stores nothing), the first point takes the pressure of the second, and a stroke whose samples (after the first) are all equal — a mouse, a
 *  finger with a constant 0 or 0.5 — has no pressure and draws with the fixed `FIXED_PRESSURE` 0.5. Not measured: how another pen or device reports.
 *  **The raw samples of that run were not recorded** (the prototype wrote only the minimum and maximum and the number of points per stroke), so
 *  `tests/stroke.test.ts` uses the measured range and the real stroke lengths of the three files (`tests/fixtures/ipad-druck.json`) with a synthetic series;
 *  stage 3 should log raw samples once to replace it.
 *
 *  **Quantising.** A stroke is saved with x and y to one decimal and the pressure to two (`quantizeStroke`); the surface quantises when a stroke ends, so what
 *  is drawn is what the file holds, and reading the file back gives the same strokes (the outline path is computed from the quantised points). The outline
 *  path itself is written to one decimal (`fmtOutline`, Welle 45), the widths of the `simple` kind and its coordinates to two (`fmt`).
 *
 *  Origin: `stift-prototyp/src/strich.ts` (obsidian-plugins, 2026-11-28; `druckNachKurve`, `punktAnhaengen`, `umrissPfad`, `freehandPfad`, `glaetten`,
 *  `einfacheSegmente`, `trifft`, `abstandZurStrecke`), made English and given the pressure normalisation; the prototype's `Regler` that are no stroke property
 *  (coalesced, predicted, fingerZeichnet) stay with the surface. `naehte_suche.py` (2026-12-02) found no neighbour in either kit. */
import { getStroke, type Vec2 } from "./freehand";

/** One sample: x and y in CSS pixels of the surface, pressure 0..1 (already normalised and through the pressure curve). */
export type SketchPoint = [number, number, number];

/** `freehand`: a filled outline with pressure-dependent width (perfect-freehand). `simple`: quadratic curves through the midpoints, one stroked path per piece. */
export type StrokeKind = "freehand" | "simple";

/** The dials a stroke was drawn with; saved with the stroke, because the outline is computed from them. */
export interface SketchStyle {
  /** Base width in px (the radius at pressure 0.5). */
  width: number;
  /** 0..1: smoothing (freehand: smoothing and streamline; simple: moving average). */
  smoothing: number;
  /** 0..1: how strongly the pressure changes the width. */
  pressureInfluence: number;
  kind: StrokeKind;
}

export interface SketchStroke {
  points: SketchPoint[];
  /** A colour as written into the file; the format only accepts `#rgb`, `#rrggbb` (see `sketch-svg`). */
  color: string;
  style: SketchStyle;
}

/** The start values of the iPad run ("the starting settings were great", DrawPad design § 4.1). */
export const DEFAULT_SKETCH_STYLE: Readonly<SketchStyle> = Object.freeze({ width: 4, smoothing: 0.5, pressureInfluence: 0.6, kind: "freehand" });

/** The ceiling a device starts with, before it has shown a higher pressure. */
export const PRESSURE_CEILING_START = 0.25;
/** The pressure of an input without pressure (mouse, finger). */
export const FIXED_PRESSURE = 0.5;

/** A number as the file writes it: two decimals, never `-0` (`toString` writes it as 0), no exponent for the sizes of a surface, `NaN` and `Infinity` become 0 (they would corrupt a path). */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return (Math.round(n * 100) / 100).toString(); // `(-0).toString()` is "0"
}

/** A coordinate of the `freehand` outline as the file writes it: one decimal, otherwise like `fmt`. One tenth of a CSS pixel is below what a screen or
 *  a raster at 2400 px shows, and the outline is most of the file (6.4 corners per input point). Measured at Welle 45 (DrawPad format decision, 2026-12-10,
 *  chrome-headless-shell): the synthetic iPad page of 69 strokes (`tests/fixtures/drawpad-sketch.mjs`) shrinks from 1 240 412 to 1 057 031 bytes (15 %, not
 *  the 25 % estimated), the real Pencil outlines of 2026-11-28 by 15.7 %; at 2400 px only anti-aliased edge pixels change (mean 0.3 of 255, no visible
 *  difference at threefold magnification). The metadata keep x and y at one decimal as before (`quantizeStroke`). */
export function fmtOutline(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 10) / 10;
  return (Object.is(r, -0) ? 0 : r).toString();
}

/** Round to `digits` decimals as a clean double (`12.3`, not `12.299999999999999`), so a value written and read again is the same double. */
function roundTo(n: number, digits: number): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** digits;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

// ── pressure ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The result of `normalizeStrokePressure`: the pressure per sample (0..1) and the ceiling to keep for the device. */
export interface NormalizedPressure {
  pressure: number[];
  ceiling: number;
}

/**
 * Normalise the raw pressures of ONE finished stroke (see the module head). `ceiling` is the device's sliding ceiling (`PRESSURE_CEILING_START` when
 * unknown or not a positive number); the returned `ceiling` is `max(ceiling, highest raw value of this stroke)`, capped at 1, for the caller to keep.
 * A raw value that is not a finite non-negative number counts as 0. Empty input gives empty output.
 */
export function normalizeStrokePressure(raw: readonly number[], ceiling: number = PRESSURE_CEILING_START): NormalizedPressure {
  const start = Number.isFinite(ceiling) && ceiling > 0 ? Math.min(1, ceiling) : PRESSURE_CEILING_START;
  const clean = raw.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  if (clean.length === 0) return { pressure: [], ceiling: start };
  let top = start;
  for (const v of clean) if (v > top) top = v;
  const next = Math.min(1, top);
  // After the first sample (which reports 0 on the iPad) all equal: no pressure information, a fixed pressure.
  const second = clean[1];
  const varies = clean.length > 2 && clean.slice(2).some((v) => v !== second);
  if (second === undefined || !varies) return { pressure: clean.map(() => FIXED_PRESSURE), ceiling: next };
  const p = clean.map((v) => Math.min(1, v / next));
  p[0] = p[1] ?? FIXED_PRESSURE;
  return { pressure: p, ceiling: next };
}

/** The pressure curve: exponent below 1 makes light pressure stronger, above 1 weaker (the exponent is held at 0.05 or more). Input and output 0..1. */
export function pressureCurve(pressure: number, exponent: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(pressure) ? pressure : FIXED_PRESSURE));
  return Math.pow(p, Math.max(0.05, Number.isFinite(exponent) ? exponent : 1));
}

// ── points ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Take the point if it is at least `minDistance` from the last one; returns true if taken. A point that is too close still lends its pressure
 *  (the larger one counts), so a pen that stands still can get thicker. */
export function appendPoint(points: SketchPoint[], p: SketchPoint, minDistance: number): boolean {
  const last = points[points.length - 1];
  if (last !== undefined && Math.hypot(p[0] - last[0], p[1] - last[1]) < minDistance) {
    last[2] = Math.max(last[2], p[2]);
    return false;
  }
  points.push(p);
  return true;
}

/** x and y to one decimal, pressure to two (clamped 0..1); the form a stroke has in the file. */
export function quantizePoint(p: readonly number[]): SketchPoint {
  return [roundTo(p[0] ?? 0, 1), roundTo(p[1] ?? 0, 1), Math.min(1, Math.max(0, roundTo(p[2] ?? FIXED_PRESSURE, 2)))];
}

/** A copy of the stroke with every point quantised (`quantizePoint`); the style is copied as it is. */
export function quantizeStroke(stroke: SketchStroke): SketchStroke {
  return { points: stroke.points.map(quantizePoint), color: stroke.color, style: { ...stroke.style } };
}

// ── outline ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The outline polygon of a `freehand` stroke: the prototype's mapping of the dials onto perfect-freehand (size = twice the width, thinning 0.9 × influence,
 *  streamline 0.8 × smoothing, no simulated pressure because the pressure comes from the pen). `done` handles the points as a finished stroke. */
export function strokeOutline(points: readonly SketchPoint[], style: SketchStyle, done: boolean): Vec2[] {
  if (points.length === 0) return [];
  return getStroke(points, {
    size: style.width * 2,
    thinning: style.pressureInfluence * 0.9,
    smoothing: style.smoothing,
    streamline: style.smoothing * 0.8,
    simulatePressure: false,
    last: done,
  });
}

/** A closed polygon as an SVG path with quadratic curves through the midpoints, coordinates to one decimal (`fmtOutline`); `""` for fewer than two points. */
export function outlinePath(outline: readonly (readonly number[])[]): string {
  const n = outline.length;
  const p0 = outline[0];
  if (n < 2 || p0 === undefined) return "";
  let d = `M${fmtOutline(p0[0] ?? 0)} ${fmtOutline(p0[1] ?? 0)}Q`;
  for (let i = 0; i < n; i++) {
    const a = outline[i] ?? p0;
    const b = outline[(i + 1) % n] ?? p0;
    const ax = a[0] ?? 0;
    const ay = a[1] ?? 0;
    d += `${fmtOutline(ax)} ${fmtOutline(ay)} ${fmtOutline((ax + (b[0] ?? 0)) / 2)} ${fmtOutline((ay + (b[1] ?? 0)) / 2)} `;
  }
  return d.trimEnd() + "Z";
}

/** Moving average for the `simple` kind (smoothing 0 = raw); the end does not lag behind. */
export function smoothPoints(points: readonly SketchPoint[], smoothing: number): SketchPoint[] {
  const a = Math.min(0.9, Math.max(0, smoothing) * 0.8);
  const out: SketchPoint[] = [];
  let x = 0;
  let y = 0;
  points.forEach((p, i) => {
    if (i === 0) {
      x = p[0];
      y = p[1];
    } else {
      x = a * x + (1 - a) * p[0];
      y = a * y + (1 - a) * p[1];
    }
    out.push([x, y, p[2]]);
  });
  const last = points[points.length - 1];
  if (last !== undefined && out.length > 1) out[out.length - 1] = [last[0], last[1], last[2]];
  return out;
}

/** The width of a `simple` piece: at pressure 0.5 the base width, at influence 1 between 0 and twice the width (at least 0.3). */
export function widthAtPressure(width: number, pressure: number, influence: number): number {
  return Math.max(0.3, width * (1 - influence + influence * pressure * 2));
}

/** One stroked piece of a `simple` stroke. */
export interface SimpleSegment {
  d: string;
  width: number;
}

/** The `simple` kind: quadratic curves through the midpoints, one path per piece with its own width (round ends), so the pressure works here too.
 *  One point becomes a dot path, two points a line. */
export function simpleSegments(raw: readonly SketchPoint[], style: SketchStyle): SimpleSegment[] {
  const p = smoothPoints(raw, style.smoothing);
  const first = p[0];
  if (first === undefined) return [];
  const w = (i: number): number => widthAtPressure(style.width, p[i]?.[2] ?? FIXED_PRESSURE, style.pressureInfluence);
  if (p.length === 1) return [{ d: `M${fmt(first[0])} ${fmt(first[1])}l0 0`, width: w(0) }];
  const second = p[1] ?? first;
  if (p.length === 2) return [{ d: `M${fmt(first[0])} ${fmt(first[1])}L${fmt(second[0])} ${fmt(second[1])}`, width: w(1) }];
  const seg: SimpleSegment[] = [];
  const mid = (i: number): [number, number] => {
    const a = p[i] ?? first;
    const b = p[i + 1] ?? a;
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  let start: [number, number] = [first[0], first[1]];
  const m0 = mid(0);
  seg.push({ d: `M${fmt(start[0])} ${fmt(start[1])}L${fmt(m0[0])} ${fmt(m0[1])}`, width: w(0) });
  start = m0;
  for (let i = 1; i < p.length - 1; i++) {
    const c = p[i] ?? first;
    const m = mid(i);
    seg.push({ d: `M${fmt(start[0])} ${fmt(start[1])}Q${fmt(c[0])} ${fmt(c[1])} ${fmt(m[0])} ${fmt(m[1])}`, width: w(i) });
    start = m;
  }
  const l = p[p.length - 1] ?? first;
  seg.push({ d: `M${fmt(start[0])} ${fmt(start[1])}L${fmt(l[0])} ${fmt(l[1])}`, width: w(p.length - 1) });
  return seg;
}

/** The path of a finished `freehand` stroke (`""` without points). For the `simple` kind use `simpleSegments`. */
export function freehandPath(stroke: Pick<SketchStroke, "points" | "style">, done = true): string {
  return outlinePath(strokeOutline(stroke.points, stroke.style, done));
}

// ── eraser and bounds ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The distance of the point (px, py) from the segment a–b. */
export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Does the eraser (centre x, y; radius) hit the stroke? Roughly: the samples and the segments between them, within `radius` plus the stroke's width. */
export function strokeHit(stroke: Pick<SketchStroke, "points" | "style">, x: number, y: number, radius: number): boolean {
  const limit = radius + stroke.style.width;
  const pts = stroke.points;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    if (a === undefined) continue;
    if (Math.hypot(a[0] - x, a[1] - y) <= limit) return true;
    const b = pts[i + 1];
    if (b !== undefined && distanceToSegment(x, y, a[0], a[1], b[0], b[1]) <= limit) return true;
  }
  return false;
}

export interface SketchBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The bounding box of all strokes, grown by twice each stroke's width on every side (the widest a pressure-thick stroke gets is below that); `null` for no
 *  point at all. A conservative box, not the exact outline: the file adds its own margin on top. */
export function strokesBounds(strokes: readonly Pick<SketchStroke, "points" | "style">[]): SketchBounds | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const s of strokes) {
    const m = 2 * s.style.width;
    for (const p of s.points) {
      x0 = Math.min(x0, p[0] - m);
      y0 = Math.min(y0, p[1] - m);
      x1 = Math.max(x1, p[0] + m);
      y1 = Math.max(y1, p[1] + m);
    }
  }
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
