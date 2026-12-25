// vendored from code-kit@0.145.0, src/ts/pure/sketch-svg.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sketch-svg — the file format `drawpad/1`: a sketch is ONE SVG file that carries its own strokes. `writeSketchSvg` makes the text, `readSketchSvg` reads it
 *  back. Pure and without any DOM API (a regular expression and `JSON.parse`, never an XML parser), so it runs the same in tests and in every plugin; errors
 *  come back as a value, nothing throws.
 *
 *  **Why a SVG that holds its data (DrawPad design § 3).** Obsidian Sync carries only known file types: the SVGs of the prototype arrived on the other
 *  device, the JSON files next to them did not. So the drawing and the editable strokes live in one file: a `<metadata id="drawpad">` with the strokes as JSON,
 *  and the same strokes drawn as paths (a filled outline per `freehand` stroke, a stroked group per `simple` stroke) so that the file is a picture in
 *  Obsidian's `<img>`, in svg-studio and in Inkscape. DrawPad continues from the METADATA, never from the paths.
 *
 *  **Layout (LF, exactly this; the checksum covers every byte):**
 *  ```
 *  <svg xmlns="http://www.w3.org/2000/svg" width="W" height="H" viewBox="X Y W H">
 *  <metadata id="drawpad">{"format":"drawpad/1","frame":null,"paper":"#fbfaf5","strokes":[…],"checksum":"<64 hex>"}</metadata>
 *  <rect x= y= width= height= fill="#fbfaf5"/>        (only with a paper colour)
 *  <g id="drawpad-strokes">
 *  <path d="…" fill="#1d1d1f"/>                        (kind freehand, one line per stroke)
 *  <g fill="none" stroke="#1d1d1f" stroke-linecap="round" stroke-linejoin="round"><path d="…" stroke-width="4"/>…</g>   (kind simple)
 *  </g>
 *  </svg>
 *  ```
 *  `viewBox` is the bounding box of all strokes plus 24 px (whole numbers), or the fixed `frame` when there is one; an empty sketch without a frame is 320 × 240.
 *  A stroke in the JSON: `{"color","width","smoothing","influence","kind","points":[[x,y,pressure],…]}`; x and y have one decimal, pressure two (`quantizeStroke`:
 *  the writer quantises, and what is read back is what was written). No script, no link, no font, no `<image>`; `checkSvg` accepts the file
 *  with `SKETCH_GUARD_OPTIONS`, because the writer refuses (`limit`) what would exceed them (`tests/sketch-svg-guard.test.ts`); those options are for the
 *  writer's own files only, which `sketchGuardOptions(text)` decides.
 *
 *  **Checksum.** `checksum` is the SHA-256 (hex) of the whole file text with the 64 hex digits of the checksum itself replaced by 64 zeros. A file that another
 *  program touched (svg-studio, Inkscape: other path text, other whitespace, an added declaration, a changed stroke in the JSON) no longer matches, and
 *  `readSketchSvg` answers `checksum-mismatch`: the caller must not continue drawing on it, it can offer the file as a template for a NEW sketch (foreign content
 *  is never overwritten). The checksum is no signature: anyone can compute it. What guards a hostile file is the strict schema and the limits below, and the
 *  caller's `checkSvg` before it shows a file that is not its own. CRLF line ends are read as LF before the check (a sync tool may convert them).
 *
 *  **Errors (`SketchError.kind`):** `too-large` (more characters than `maxChars`), `not-svg`, `foreign` (an SVG without DrawPad metadata, e.g. a drawing from
 *  elsewhere or the prototype's files), `damaged` (the metadata is there but cut off), `unsupported-format` (`drawpad/` with another number: a newer version
 *  wrote it, do not touch), `invalid-metadata` (JSON or schema; `detail` names the place; an unknown field is a violation, so a format change needs a new
 *  version number and cannot be lost on a rewrite), `limit` (strokes, points, coordinates), `checksum-mismatch`, and on writing `invalid-input`. A stroke is never
 *  dropped silently: it is in the file or the call is an error.
 *
 *  **Deviations from the design text, decided here (Welle 40, ck40c):** the JSON stands as plain text in `<metadata>`, not in a CDATA section: it holds only
 *  numbers, lower-case colours and fixed words, so no character needs escaping, and a CDATA section made `checkSvg` answer `parse-error` under happy-dom (the
 *  guard's own case list marks CDATA as Chromium-only). The "origin of the world coordinates" is the `viewBox` origin (points keep their coordinates), so no
 *  extra field. The strokes carry smoothing and pressure influence besides colour, width and kind: the outline cannot be drawn again without them.
 *
 *  **Budget while drawing (Welle 45, DrawPad stage 3).** The surface must know whether `writeSketchSvg` will still take the sketch without writing the file
 *  (1 to 3.5 MB) at every stroke. `sketchStrokeBudget(stroke)` measures ONE finished stroke once (its characters, elements, path vertices, edge rows, extent);
 *  `sumSketchBudget(parts)` adds the parts of the strokes on the page (keep one part per stroke next to it, so an undo or an erased stroke just leaves the
 *  list); `sketchBudgetVerdict(total, { frame, paper })` answers `{ fits, ratio, limiting }` with the writer's own limits and formulas. It is the writer's
 *  arithmetic split in parts, not a second opinion: `chars` is the exact length of the file, elements and drawing cost are exact, and `fits` agrees with
 *  `writeSketchSvg` in `tests/sketch-budget.test.ts` for random and for the fixture documents. The one place where it may say "full" while the writer would
 *  still accept: a `simple` stroke counts its joins with the miter limit uncapped by the picture's diagonal (the writer caps by it), and the raster cost
 *  carries a margin of 1e-9. It never says "fits" for a document the writer refuses. Not checked here: colours, `NaN` (gives `fits: false` like the writer's
 *  `invalid-input`), and the form of a point.
 *
 *  Origin: `stift-prototyp/src/strich.ts` (`alsSvg`, 2026-11-28) and the DrawPad design § 3. */
import { isRecord } from "./is-record";
import { sha256HexUtf8 } from "./sha256";
import { MEETING_MIN_VERTICES, RASTER_COST_REFERENCE_WIDTH_PX, meetingCost, rasterRenderCost, strokeEdgeRows, svgPathLength, svgPathMeasure } from "./svg-size";
import {
  fmt,
  freehandPath,
  quantizeStroke,
  simpleSegments,
  strokesBounds,
  type SketchBounds,
  type SketchStroke,
  type StrokeKind,
} from "./stroke";

export const SKETCH_FORMAT = "drawpad/1";
/** The margin around the strokes in the `viewBox`, in px. */
export const SKETCH_MARGIN = 24;
/** The size of an empty sketch without a frame. */
export const SKETCH_EMPTY_SIZE = Object.freeze({ width: 320, height: 240 });

/** A fixed frame (the sketch is part of a note with a given size): the `viewBox` is exactly this. */
export interface SketchFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SketchDocument {
  strokes: SketchStroke[];
  /** A fixed frame, or `null` for the bounding box of the strokes. */
  frame: SketchFrame | null;
  /** The paper colour as a `<rect>` behind the strokes, or `null` for a transparent sketch. In the file it is content, not a theme colour. */
  paper: string | null;
}

export interface SketchLimits {
  /** Characters of the file text. */
  maxChars: number;
  maxStrokes: number;
  maxPointsPerStroke: number;
  maxPoints: number;
  /** Largest absolute value of a coordinate and of a frame origin. */
  maxCoordinate: number;
  /** Writing only: elements in the file (the root, the metadata, the paper, the group and one or more per stroke). */
  maxElements: number;
  /** Writing only: the drawing cost of the file as `checkSvg` estimates it for these elements (one per element, one per number and command letter of a
   *  path), so that a written file stays under the guard's default `maxRenderCost` (1 000 000) with room to spare. */
  maxDrawCost: number;
  /** Writing only: the width (px) a written file must still rasterise at under `maxRasterCost`, as `rasterRenderCost` estimates it for a canvas
   *  (`rasterizeSvg`); the height follows the `viewBox`. */
  rasterWidthPx: number;
  /** Writing only: the limit of that estimate, the guard's `DEFAULT_MAX_RENDER_COST` (pinned by a test). */
  maxRasterCost: number;
}

/** The limits of reading and writing. Since the Fable review d1 (Welle 44) the writer also accepts only what rasterises at `rasterWidthPx` 2400 under
 *  `maxRasterCost`: a dense page of 450 strokes of 65 points (cost 922 796, under `maxDrawCost`) drew at 2400 px in 50 ms, but `rasterizeSvg` refused it
 *  (estimate 1 376 664), and a file DrawPad saves must not be one it cannot rasterise. That holds about 300 such strokes on one A4 page; a real iPad page
 *  (69 strokes) estimates 254 000 at 2400 px, a full A4 page of handwriting (250 strokes) 774 000. Tuned in Welle 44 (Linie d) against `checkSvg`, measured with `writeSketchSvg` in chrome-headless-shell: a page written on
 *  the iPad on 2026-11-28 (61 to 69 strokes, 3 200 to 4 300 points) is 0.8 to 1.2 MB with a cost of 112 000 to 170 000; a full A4 page of handwriting
 *  (250 strokes of 65 points) 3.8 MB and 516 000, drawn at 2400 px in 59 ms; about 7.5 bytes per cost unit. So 8 MiB and a cost of 950 000 hold about two
 *  full pages, and every file the writer accepts passes `checkSvg` with `SKETCH_GUARD_OPTIONS` (`tests/sketch-svg-guard.test.ts`). Before Welle 44 the
 *  file could have 24 MB, and already a real iPad page failed the guard's default of 1 MB. */
export const DEFAULT_SKETCH_LIMITS: Readonly<SketchLimits> = Object.freeze({
  maxChars: 8 * 1024 * 1024,
  maxStrokes: 5000,
  maxPointsPerStroke: 20000,
  maxPoints: 400000,
  maxCoordinate: 1_000_000,
  maxElements: 5000,
  maxDrawCost: 950_000,
  rasterWidthPx: 2400,
  maxRasterCost: 1_000_000,
});

/** The guard options for a file this module wrote (`maxBytes` and `maxElements` of `checkSvg`; `maxRenderCost` stays at the guard's default). The file is
 *  ASCII only (numbers, `#rgb` colours, fixed words), so characters are bytes. Never pass them for an SVG from elsewhere: ask `sketchGuardOptions(text)`,
 *  which gives them only for a file that is exactly what `writeSketchSvg` makes of its own metadata, and the guard's strict defaults for anything else. */
export const SKETCH_GUARD_OPTIONS: Readonly<{ maxBytes: number; maxElements: number }> = Object.freeze({
  maxBytes: DEFAULT_SKETCH_LIMITS.maxChars,
  maxElements: DEFAULT_SKETCH_LIMITS.maxElements,
});

export type SketchErrorKind =
  | "too-large"
  | "not-svg"
  | "foreign"
  | "damaged"
  | "unsupported-format"
  | "invalid-metadata"
  | "limit"
  | "checksum-mismatch"
  | "invalid-input";

export interface SketchError {
  kind: SketchErrorKind;
  detail: string;
}

export type SketchReadResult = { ok: true; document: SketchDocument } | { ok: false; error: SketchError };
export type SketchWriteResult = { ok: true; svg: string } | { ok: false; error: SketchError };

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/;
const ZEROS = "0".repeat(64);
const CHECKSUM_RE = /"checksum":"([0-9a-f]{64})"/;
const NS = "http://www.w3.org/2000/svg";
const KINDS: readonly StrokeKind[] = ["freehand", "simple"];
const MIN_WIDTH = 0.1;
const MAX_WIDTH = 200;
const MAX_FRAME_SIZE = 100000;

const fail = (kind: SketchErrorKind, detail: string): { ok: false; error: SketchError } => ({ ok: false, error: { kind, detail } });
const num = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** Reject a key that is not in `allowed`: an unknown field is a violation, never ignored (a rewrite would lose it). */
function unknownKey(o: Record<string, unknown>, allowed: readonly string[]): string | null {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) return k;
  return null;
}

/** Check a document against the schema and the limits; the same check serves reading (`from` = "metadata") and writing. Returns the error or `null`. */
function checkDocument(d: SketchDocument, limits: SketchLimits, kindOnBad: "invalid-input" | "invalid-metadata"): SketchError | null {
  const bad = (detail: string): SketchError => ({ kind: kindOnBad, detail });
  const lim = (detail: string): SketchError => ({ kind: "limit", detail });
  if (d.paper !== null && !(typeof d.paper === "string" && COLOR_RE.test(d.paper))) return bad("paper is no lower-case #rgb or #rrggbb colour");
  if (d.frame !== null) {
    const f = d.frame;
    if (!isRecord(f) || !num(f.x, -limits.maxCoordinate, limits.maxCoordinate) || !num(f.y, -limits.maxCoordinate, limits.maxCoordinate)) return bad("frame origin is no finite number in range");
    if (!num(f.width, 0.01, MAX_FRAME_SIZE) || !num(f.height, 0.01, MAX_FRAME_SIZE)) return bad(`frame width and height must be between 0.01 and ${MAX_FRAME_SIZE}`);
  }
  if (!Array.isArray(d.strokes)) return bad("strokes is no array");
  if (d.strokes.length > limits.maxStrokes) return lim(`${d.strokes.length} strokes, at most ${limits.maxStrokes}`);
  let total = 0;
  for (let i = 0; i < d.strokes.length; i++) {
    const s = d.strokes[i];
    if (!isRecord(s) || !isRecord(s.style) || !Array.isArray(s.points)) return bad(`stroke ${i} has no shape of a stroke`);
    if (typeof s.color !== "string" || !COLOR_RE.test(s.color)) return bad(`stroke ${i}: colour is no lower-case #rgb or #rrggbb`);
    const st = s.style;
    if (!num(st.width, MIN_WIDTH, MAX_WIDTH)) return bad(`stroke ${i}: width must be between ${MIN_WIDTH} and ${MAX_WIDTH}`);
    if (!num(st.smoothing, 0, 1)) return bad(`stroke ${i}: smoothing must be between 0 and 1`);
    if (!num(st.pressureInfluence, 0, 1)) return bad(`stroke ${i}: influence must be between 0 and 1`);
    if (!KINDS.includes(st.kind)) return bad(`stroke ${i}: kind must be one of ${KINDS.join(", ")}`);
    if (s.points.length === 0) return bad(`stroke ${i} has no point`);
    if (s.points.length > limits.maxPointsPerStroke) return lim(`stroke ${i} has ${s.points.length} points, at most ${limits.maxPointsPerStroke}`);
    total += s.points.length;
    if (total > limits.maxPoints) return lim(`more than ${limits.maxPoints} points in all`);
    for (let j = 0; j < s.points.length; j++) {
      const p = s.points[j] as unknown;
      if (!Array.isArray(p) || p.length !== 3) return bad(`stroke ${i}, point ${j}: expected [x, y, pressure]`);
      if (!num(p[0], -limits.maxCoordinate, limits.maxCoordinate) || !num(p[1], -limits.maxCoordinate, limits.maxCoordinate)) return bad(`stroke ${i}, point ${j}: x and y must be finite and within ±${limits.maxCoordinate}`);
      if (!num(p[2], 0, 1)) return bad(`stroke ${i}, point ${j}: pressure must be between 0 and 1`);
    }
  }
  return null;
}

interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function viewBoxOf(strokes: readonly SketchStroke[], frame: SketchFrame | null): ViewBox {
  return viewBoxOfBounds(strokesBounds(strokes), frame);
}

function viewBoxOfBounds(b: SketchBounds | null, frame: SketchFrame | null): ViewBox {
  if (frame !== null) return { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  if (b === null) return { x: 0, y: 0, width: SKETCH_EMPTY_SIZE.width, height: SKETCH_EMPTY_SIZE.height };
  const x0 = Math.floor(b.x - SKETCH_MARGIN);
  const y0 = Math.floor(b.y - SKETCH_MARGIN);
  return { x: x0, y: y0, width: Math.ceil(b.x + b.width + SKETCH_MARGIN) - x0, height: Math.ceil(b.y + b.height + SKETCH_MARGIN) - y0 };
}

/** The picture of one stroke as SVG lines (one line per stroke). */
function strokeMarkup(s: SketchStroke): string {
  if (s.style.kind === "freehand") return `<path d="${freehandPath(s, true)}" fill="${s.color}"/>\n`;
  const seg = simpleSegments(s.points, s.style);
  return `<g fill="none" stroke="${s.color}" stroke-linecap="round" stroke-linejoin="round">${seg.map((g) => `<path d="${g.d}" stroke-width="${fmt(g.width)}"/>`).join("")}</g>\n`;
}

/** One number as `checkSvg` reads it in path data (its `NUMBER` pattern), for the drawing cost below. */
const PATH_NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

/** Elements and drawing cost of the markup, counted the way `checkSvg` estimates them for what this module writes: every element 1 (`SVG_RENDER_COST.element`),
 *  every number and every command letter of a path 1 (`vertex`, `pathVertices`). A copy of the counting rule, pinned by `tests/sketch-svg-guard.test.ts`,
 *  which sends a file at the limit through the guard. */
function drawCost(markup: string): { elements: number; cost: number } {
  const elements = (markup.match(/<[a-zA-Z]/g) ?? []).length;
  let vertices = 0;
  for (const m of markup.matchAll(/ d="([^"]*)"/g)) {
    const d = m[1] ?? "";
    const count = (d.match(PATH_NUMBER) ?? []).length + (d.match(/[A-Za-z]/g) ?? []).length;
    vertices += count;
    // only a filled outline gets this long (the paths of a `simple` stroke have two vertices each), so there is no stroke to reach with
    if (count >= MEETING_MIN_VERTICES) {
      const segments: number[] = [];
      svgPathMeasure(d, 0, segments);
      vertices += meetingCost(segments, 0);
    }
  }
  return { elements, cost: elements + vertices };
}

/** The pixel rows the edges of the written strokes cross at `RASTER_COST_REFERENCE_WIDTH_PX`, counted as `checkSvg` counts `edgeRows` for this markup (the
 *  same `svgPathLength` and `strokeEdgeRows`; the paper is a rect without a stroke, a `freehand` stroke a filled path, a `simple` stroke stroked paths with
 *  the default miter limit). Pinned against the guard by `tests/sketch-svg-guard.test.ts`. */
function edgeRowsOf(strokes: readonly SketchStroke[], vb: { width: number; height: number }, paper: boolean): number {
  const px = RASTER_COST_REFERENCE_WIDTH_PX / vb.width;
  const diag = Math.hypot(vb.width, vb.height);
  let rows = paper ? 2 * (vb.width + vb.height) : 0;
  for (const s of strokes) rows += strokeRows(s, diag);
  return rows * px;
}

/** The edge rows (user units, before the pixels per unit) one stroke adds; `diag` caps the miter of a `simple` stroke's joins (`Infinity`: not capped, an upper bound). */
function strokeRows(s: SketchStroke, diag: number): number {
  if (s.style.kind === "freehand") return svgPathLength(freehandPath(s, true));
  let rows = 0;
  for (const g of simpleSegments(s.points, s.style)) {
    const { length, vertices } = svgPathMeasure(g.d);
    rows += length + strokeEdgeRows(length, vertices, Number(fmt(g.width)), 4, diag);
  }
  return rows;
}

/** One stroke as the metadata hold it. */
function strokeRecord(s: SketchStroke): Record<string, unknown> {
  return { color: s.color, width: s.style.width, smoothing: s.style.smoothing, influence: s.style.pressureInfluence, kind: s.style.kind, points: s.points };
}

/** The metadata object in the order of the file. */
function metadataJson(d: Pick<SketchDocument, "frame" | "paper">, strokes: readonly SketchStroke[], checksum: string): string {
  return JSON.stringify({
    format: SKETCH_FORMAT,
    frame: d.frame === null ? null : { x: d.frame.x, y: d.frame.y, width: d.frame.width, height: d.frame.height },
    paper: d.paper,
    strokes: strokes.map(strokeRecord),
    checksum,
  });
}

/** The root element and the part after the metadata for a picture, without strokes in the group; the writer puts the strokes in between, the budget
 *  measures the file without them. */
function layout(d: Pick<SketchDocument, "paper">, vb: ViewBox, strokesMarkup: string): { head: string; tail: string } {
  const paper = d.paper === null ? "" : `<rect x="${fmt(vb.x)}" y="${fmt(vb.y)}" width="${fmt(vb.width)}" height="${fmt(vb.height)}" fill="${d.paper}"/>\n`;
  const head = `<svg xmlns="${NS}" width="${fmt(vb.width)}" height="${fmt(vb.height)}" viewBox="${fmt(vb.x)} ${fmt(vb.y)} ${fmt(vb.width)} ${fmt(vb.height)}">\n`;
  return { head, tail: `${paper}<g id="drawpad-strokes">\n${strokesMarkup}</g>\n</svg>\n` };
}

/**
 * The text of the file for a document (see the module head for the layout). The strokes are quantised first (`quantizeStroke`), so reading the text gives
 * the quantised strokes back, and writing a document that was read gives the same text again. The same text for the same input, always. Returns
 * `invalid-input`/`limit` as a value for a document the format cannot hold (a colour that is no `#rgb`, a non-finite number, too many points).
 */
export function writeSketchSvg(doc: SketchDocument, limits: SketchLimits = DEFAULT_SKETCH_LIMITS): SketchWriteResult {
  // Check the raw input first: quantising would turn NaN into 0, and a stroke must not change silently.
  const early = checkDocument(doc, limits, "invalid-input");
  if (early !== null) return { ok: false, error: early };
  const strokes = doc.strokes.map(quantizeStroke);
  const vb = viewBoxOf(strokes, doc.frame);
  const { head, tail } = layout(doc, vb, strokes.map(strokeMarkup).join(""));
  const blank = `${head}<metadata id="drawpad">${metadataJson(doc, strokes, ZEROS)}</metadata>\n${tail}`;
  if (blank.length > limits.maxChars) return fail("limit", `the file would have ${blank.length} characters, at most ${limits.maxChars}`);
  const drawn = drawCost(`${head}<metadata/>${tail}`);
  if (drawn.elements > limits.maxElements) return fail("limit", `the file would have ${drawn.elements} elements, at most ${limits.maxElements}`);
  if (drawn.cost > limits.maxDrawCost) return fail("limit", `the file would have a drawing cost of ${drawn.cost}, at most ${limits.maxDrawCost}`);
  const estimate = { cost: drawn.cost, lineCost: drawn.cost - drawn.elements, edgeRows: edgeRowsOf(strokes, vb, doc.paper !== null) };
  const raster = rasterRenderCost(estimate, { width: limits.rasterWidthPx, height: (limits.rasterWidthPx * vb.height) / vb.width }, { w: vb.width, h: vb.height });
  if (raster > limits.maxRasterCost) return fail("limit", `the file would have a raster cost of ${Math.round(raster)} at ${limits.rasterWidthPx} px, at most ${limits.maxRasterCost}`);
  const checksum = sha256HexUtf8(blank);
  return { ok: true, svg: blank.replace(ZEROS, checksum) };
}

/** Read a file written by `writeSketchSvg`. Never throws; see the module head for the error kinds. The paths are never parsed or trusted: the strokes come from
 *  the metadata, and the checksum says that the paths still are what the writer made of them. */
export function readSketchSvg(input: string, limits: SketchLimits = DEFAULT_SKETCH_LIMITS): SketchReadResult {
  if (typeof input !== "string") return fail("not-svg", "the input is no text");
  if (input.length > limits.maxChars) return fail("too-large", `${input.length} characters, at most ${limits.maxChars}`);
  const text = input.includes("\r\n") ? input.replace(/\r\n/g, "\n") : input;
  if (!/<svg[\s>]/.test(text)) return fail("not-svg", "no <svg> element found");
  const marked = text.includes('id="drawpad"');
  const m = /<metadata id="drawpad">([^<]*)<\/metadata>/.exec(text);
  if (m === null) return marked ? fail("damaged", "the DrawPad metadata is cut off or malformed") : fail("foreign", "an SVG without DrawPad metadata");
  let meta: unknown;
  try {
    meta = JSON.parse(m[1] ?? "");
  } catch {
    return fail("invalid-metadata", "the metadata is no JSON");
  }
  if (!isRecord(meta)) return fail("invalid-metadata", "the metadata is no object");
  if (meta.format !== SKETCH_FORMAT) {
    return typeof meta.format === "string" && /^drawpad\/\d+$/.test(meta.format)
      ? fail("unsupported-format", `format ${meta.format}, this version reads ${SKETCH_FORMAT}`)
      : fail("invalid-metadata", "format is missing or no drawpad/N");
  }
  const extra = unknownKey(meta, ["format", "frame", "paper", "strokes", "checksum"]);
  if (extra !== null) return fail("invalid-metadata", `unknown field "${extra}"`);
  if (typeof meta.checksum !== "string" || !/^[0-9a-f]{64}$/.test(meta.checksum)) return fail("invalid-metadata", "checksum is no 64-digit hex string");
  if (!Array.isArray(meta.strokes)) return fail("invalid-metadata", "strokes is no array");
  // Unknown keys per stroke here; the values (colour, ranges, the form of a point, the limits) are checked by `checkDocument` below.
  const strokes: SketchStroke[] = [];
  for (let i = 0; i < meta.strokes.length; i++) {
    const s = meta.strokes[i] as unknown;
    if (!isRecord(s)) return fail("invalid-metadata", `stroke ${i} is no object`);
    const k = unknownKey(s, ["color", "width", "smoothing", "influence", "kind", "points"]);
    if (k !== null) return fail("invalid-metadata", `stroke ${i}: unknown field "${k}"`);
    strokes.push({
      color: s.color as string,
      style: { width: s.width as number, smoothing: s.smoothing as number, pressureInfluence: s.influence as number, kind: s.kind as StrokeKind },
      points: s.points as SketchStroke["points"],
    });
  }
  const doc: SketchDocument = { strokes, frame: (meta.frame ?? null) as SketchFrame | null, paper: (meta.paper ?? null) as string | null };
  if (isRecord(doc.frame)) {
    const fk = unknownKey(doc.frame, ["x", "y", "width", "height"]);
    if (fk !== null) return fail("invalid-metadata", `frame: unknown field "${fk}"`);
  }
  const bad = checkDocument(doc, limits, "invalid-metadata");
  if (bad !== null) return { ok: false, error: bad };
  const blank = text.replace(CHECKSUM_RE, `"checksum":"${ZEROS}"`);
  if (sha256HexUtf8(blank) !== meta.checksum) return fail("checksum-mismatch", "the file was changed after DrawPad wrote it");
  return { ok: true, document: doc };
}

/** The options for `checkSvg` when DrawPad shows or rasterises `text`: `SKETCH_GUARD_OPTIONS` only if `text` is exactly what `writeSketchSvg` makes of the
 *  strokes in its own metadata (read, written again, the same characters); otherwise `{}`, the guard's strict defaults. The checksum alone does not decide:
 *  anyone can compute it, and a file with valid metadata could carry other markup next to it. A file this module wrote cannot be larger than its limits allow
 *  and holds nothing but its own paths, so the larger limits are safe for it and for nothing else. Never throws. */
export function sketchGuardOptions(text: string, limits: SketchLimits = DEFAULT_SKETCH_LIMITS): { maxBytes?: number; maxElements?: number } {
  const read = readSketchSvg(text, limits);
  if (!read.ok) return {};
  const again = writeSketchSvg(read.document, limits);
  if (!again.ok || again.svg !== text) return {};
  return { maxBytes: limits.maxChars, maxElements: limits.maxElements };
}

/** So many characters from the start of a file are enough to see the metadata: `writeSketchSvg` puts it right behind the head of the file. */
export const DRAWPAD_HEAD_CHARS = 2048;

/** Does this start of a file carry the metadata of a DrawPad sketch (`<metadata id="drawpad">` with `"format":"drawpad/1"`)? Only the first
 *  {@link DRAWPAD_HEAD_CHARS} characters are looked at. A cheap preselection for a surface (a button on an embed), not a verdict: whether the file is
 *  unchanged and readable is `readSketchSvg`'s answer. Origin: the DrawPad app in obsidian-kit (`apps/drawpad/core/markers`, Welle 46). */
export function carriesDrawPadMetadata(head: string): boolean {
  const text = head.length > DRAWPAD_HEAD_CHARS ? head.slice(0, DRAWPAD_HEAD_CHARS) : head;
  const at = text.indexOf('<metadata id="drawpad">');
  return at >= 0 && text.indexOf(`"format":"${SKETCH_FORMAT}"`, at) > at;
}

// ── budget while drawing ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** What one finished stroke adds to a sketch, measured once by `sketchStrokeBudget` (see the module head). Plain numbers, so a surface can keep it next to the stroke. */
export interface SketchBudgetPart {
  strokes: number;
  /** Points of the stroke as given (before quantising). */
  points: number;
  /** The most points one stroke of the sum has (a sum takes the maximum). */
  maxPointsOfAStroke: number;
  /** The largest absolute x or y of the points as given (a sum takes the maximum). */
  maxAbs: number;
  /** Characters the stroke adds to the file: its entry in the metadata, the comma before it and its markup. */
  chars: number;
  /** Elements its markup adds (one `<path>` for `freehand`, a group and one path per piece for `simple`). */
  elements: number;
  /** Path numbers and command letters its markup adds (the `lineCost` of the raster estimate). */
  vertices: number;
  /** Edge rows (user units, before the pixels per unit), `simple` joins counted with the uncapped miter limit. */
  edgeRows: number;
  /** The extent of the quantised stroke grown by twice its width, like `strokesBounds`; `null` in the sum of no strokes. */
  extent: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** The limits a verdict named as the tightest. */
export type SketchBudgetLimit = "chars" | "strokes" | "pointsPerStroke" | "points" | "coordinate" | "elements" | "drawCost" | "rasterCost";

export interface SketchBudgetVerdict {
  /** `writeSketchSvg` takes the sketch (never true for a sketch it would refuse; see the module head for the one careful case). */
  fits: boolean;
  /** The use of the tightest limit: 1 is the limit, above 1 the writer refuses; `Infinity` for a `NaN` (what the writer calls `invalid-input`). */
  ratio: number;
  /** The tightest limit. */
  limiting: SketchBudgetLimit;
  /** The measured values, for a display ("page 63 % full") and for tests: `chars` is the exact length of the file the writer would make. */
  used: { chars: number; strokes: number; points: number; elements: number; drawCost: number; rasterCost: number };
}

const NO_BUDGET: SketchBudgetPart = Object.freeze({ strokes: 0, points: 0, maxPointsOfAStroke: 0, maxAbs: 0, chars: 0, elements: 0, vertices: 0, edgeRows: 0, extent: null });

/** The budget of no stroke (the identity of `sumSketchBudget`). */
export function emptySketchBudget(): SketchBudgetPart {
  return { ...NO_BUDGET };
}

/** Measure one finished stroke. It computes the outline once (as much as writing the stroke would), so call it when the stroke ends, not per sample. */
export function sketchStrokeBudget(stroke: SketchStroke): SketchBudgetPart {
  const q = quantizeStroke(stroke);
  const drawn = drawCost(strokeMarkup(q));
  let maxAbs = 0;
  for (const p of stroke.points) maxAbs = Math.max(maxAbs, Math.abs(p[0]), Math.abs(p[1]));
  const m = 2 * q.style.width;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of q.points) { x0 = Math.min(x0, p[0] - m); y0 = Math.min(y0, p[1] - m); x1 = Math.max(x1, p[0] + m); y1 = Math.max(y1, p[1] + m); }
  const finite = [x0, y0, x1, y1].every(Number.isFinite);
  return {
    strokes: 1,
    points: stroke.points.length,
    maxPointsOfAStroke: stroke.points.length,
    maxAbs,
    chars: JSON.stringify(strokeRecord(q)).length + 1 + strokeMarkup(q).length,
    elements: drawn.elements,
    vertices: drawn.cost - drawn.elements,
    edgeRows: strokeRows(q, Number.POSITIVE_INFINITY),
    extent: finite ? { x0, y0, x1, y1 } : null,
  };
}

/** The budget of several strokes together (the order changes only the last digits of the edge rows, which the verdict's margin covers). */
export function sumSketchBudget(parts: readonly SketchBudgetPart[]): SketchBudgetPart {
  const t = emptySketchBudget();
  for (const p of parts) {
    t.strokes += p.strokes;
    t.points += p.points;
    t.maxPointsOfAStroke = Math.max(t.maxPointsOfAStroke, p.maxPointsOfAStroke);
    t.maxAbs = Math.max(t.maxAbs, p.maxAbs);
    t.chars += p.chars;
    t.elements += p.elements;
    t.vertices += p.vertices;
    t.edgeRows += p.edgeRows;
    if (p.extent !== null) {
      const e = t.extent;
      t.extent = e === null ? { ...p.extent } : { x0: Math.min(e.x0, p.extent.x0), y0: Math.min(e.y0, p.extent.y0), x1: Math.max(e.x1, p.extent.x1), y1: Math.max(e.y1, p.extent.y1) };
    }
  }
  return t;
}

/** Would `writeSketchSvg` take a sketch with this total (`sumSketchBudget` of its strokes) in this frame and paper (`doc.frame`, `doc.paper`)? The same limits and
 *  formulas as the writer, on the sums; see the module head. A stroke with a `NaN` coordinate or point count gives `fits: false`. The comma and the base of the
 *  file (root, metadata frame, paper) are counted here, so a total of no stroke is the size of an empty sketch. */
export function sketchBudgetVerdict(total: SketchBudgetPart, context: Pick<SketchDocument, "frame" | "paper">, limits: SketchLimits = DEFAULT_SKETCH_LIMITS): SketchBudgetVerdict {
  const e = total.extent;
  const bounds = e === null ? null : { x: e.x0, y: e.y0, width: e.x1 - e.x0, height: e.y1 - e.y0 };
  const vb = viewBoxOfBounds(bounds, context.frame);
  const { head, tail } = layout(context, vb, "");
  const base = drawCost(`${head}<metadata/>${tail}`);
  const chars = head.length + `<metadata id="drawpad">${metadataJson(context, [], ZEROS)}</metadata>\n`.length + tail.length + total.chars - (total.strokes > 0 ? 1 : 0);
  const elements = base.elements + total.elements;
  const cost = base.cost + total.elements + total.vertices;
  const lineCost = cost - elements;
  const px = RASTER_COST_REFERENCE_WIDTH_PX / vb.width;
  const edgeRows = ((context.paper === null ? 0 : 2 * (vb.width + vb.height)) + total.edgeRows) * px;
  const rasterCost = rasterRenderCost({ cost, lineCost, edgeRows }, { width: limits.rasterWidthPx, height: (limits.rasterWidthPx * vb.height) / vb.width }, { w: vb.width, h: vb.height }) * (1 + 1e-9);
  const rows: [SketchBudgetLimit, number, number][] = [
    ["chars", chars, limits.maxChars],
    ["strokes", total.strokes, limits.maxStrokes],
    ["pointsPerStroke", total.maxPointsOfAStroke, limits.maxPointsPerStroke],
    ["points", total.points, limits.maxPoints],
    ["coordinate", total.maxAbs, limits.maxCoordinate],
    ["elements", elements, limits.maxElements],
    ["drawCost", cost, limits.maxDrawCost],
    ["rasterCost", rasterCost, limits.maxRasterCost],
  ];
  let limiting: SketchBudgetLimit = "chars";
  let ratio = -Infinity;
  let fits = true;
  for (const [name, used, max] of rows) {
    const r = Number.isNaN(used) ? Number.POSITIVE_INFINITY : used / max;
    if (!(used <= max)) fits = false;
    if (r > ratio) { ratio = r; limiting = name; }
  }
  return { fits, ratio, limiting, used: { chars, strokes: total.strokes, points: total.points, elements, drawCost: cost, rasterCost } };
}
