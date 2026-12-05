// vendored from obsidian-kit@0.126.0, src/obsidian/rasterize-svg.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * `rasterizeSvg`: SVG-Text zu PNG-, JPEG- oder WebP-Bytes über `Image` und Canvas. Fehler sind ein Wert (`RasterError`), die Funktion wirft nie (Spec DrawPad 2.3, Etappe 2, Welle 40, kw40f).
 *
 * ## Sicherheitsbaustein für fremden Inhalt
 *
 * Jedes SVG geht **zuerst** durch `checkSvg` (code-kit `web/svg-guard`, vendort). Ein abgelehntes SVG wird nie in ein `img` oder Canvas geladen: `rasterizeSvg` gibt dann `kind: "rejected"` mit den Befunden zurück
 * (`problems`). Danach wird **nicht der Text** geladen, sondern der geprüfte Baum, den `checkSvg` geliefert hat, neu serialisiert (die Pflicht des Aufrufers laut Kopf von `svg-guard`: ein zweites Parsen des Textes
 * könnte etwas anderes sehen als das, was geprüft wurde). Das `img` bekommt eine Blob-URL; im `img`-Kontext führt der Browser keine Skripte aus und lädt nichts nach. Die Blob-URL wird in jedem Fall wieder freigegeben.
 *
 * ## Größe und Kosten
 *
 * - Zielgröße: `width` und/oder `height` des Aufrufers; fehlt eine Seite, folgt sie dem Seitenverhältnis der Quelle (`width`/`height` am Wurzelelement, sonst `viewBox`). Ohne beides die Maße der Quelle.
 *   Hat die Quelle weder Maße noch `viewBox` und nennt der Aufrufer nicht beide Seiten, ist es `unsupported` (kein erfundenes 300×150).
 * - `maxPx` (Standard 16 777 216 Bildpunkte, `DEFAULT_MAX_PX`) begrenzt Breite × Höhe; darüber `too-large`, **bevor** Speicher gebunden ist. Das Ergebnis wird nie still verkleinert.
 * - Der Zeichenaufwand, den `checkSvg` schätzt, gilt für ein 600 px breites Bild (`SVG_RENDER_COST.referenceWidthPx`); Filter und Masken wachsen mit der Fläche. Gegen die Grenze gilt `cost × rasterCostFactor` (Zielfläche ÷ 600 × 600·vbH/vbW, mindestens 1; bei `slice` zusätzlich der Maßstab zum Quadrat)
 *   (`maxRenderCost`, Standard 1 000 000 wie im Wächter), darüber `too-costly`. Eine Seite über 32 767 px ist `too-large` (`MAX_CANVAS_SIDE`); ein Bild, das nach `timeoutMs` (10 000) weder lädt noch scheitert, ist `decode-failed`, die Blob-URL wird in jedem Pfad freigegeben; ein ungültiges `background`, `width`/`height` ohne Zahl und ein unbekanntes `format` sind `unsupported`. Die Schätzung ist keine Garantie (siehe Kopf von `svg-guard`).
 * - Hintergrund: ohne Angabe transparent bei PNG und WebP, **weiß bei JPEG** (JPEG kennt keine Transparenz). `background` ist eine CSS-Farbe und wird als Canvas-Füllung gesetzt, nie in das Markup eingefügt.
 *
 * ## Ports statt Globals
 *
 * `check`, `serialize`, `loadImage` und `createCanvas` sind einspielbar, damit der Test im Node-Fake-DOM ohne `DOMParser` und ohne `Image` läuft; die echten Wege misst der Pilot `rasterize-svg` im echten Chromium.
 * Herkunft der Kodierung und Größenprüfung: `raster-canvas`.
 */

import { checkSvg, type SvgGuardOptions, type SvgGuardResult, type SvgProblem } from "../kit/svg-guard";
import { errorMessage } from "../kit/error-message";
import { DEFAULT_MAX_PX, checkRasterSize, encodeCanvas, isRasterFormat, openRasterCanvas, type RasterBytes, type RasterError, type RasterFormat, type RasterPorts } from "./raster-canvas";

export interface RasterizeSvgOptions {
  /** Zielbreite in Bildpunkten (ganze Zahl > 0). Fehlt sie, folgt sie der Höhe oder der Quelle. */
  width?: number;
  height?: number;
  /** CSS-Farbe der Fläche hinter dem SVG. Standard: keine (transparent), bei `jpeg` weiß. */
  background?: string;
  /** Obergrenze für Breite × Höhe. Standard `DEFAULT_MAX_PX`. */
  maxPx?: number;
  /** Standard `png`. */
  format?: RasterFormat;
  /** 0 bis 1, nur für `jpeg` und `webp`. */
  quality?: number;
  /** Frist des Bildladens in Millisekunden. Standard 10 000; danach `decode-failed`, die Blob-URL wird freigegeben. */
  timeoutMs?: number;
  /** Obergrenze der geschätzten Zeichenkosten bei der Zielgröße; Standard 1 000 000. */
  maxRenderCost?: number;
  /** Weitere Grenzen für `checkSvg` (Bytes, Elemente, Tiefe). */
  guard?: Omit<SvgGuardOptions, "maxRenderCost">;
}

export interface RasterizeSvgPorts extends RasterPorts {
  /** Voreinstellung `checkSvg`. */
  check?: (text: string, options?: SvgGuardOptions) => SvgGuardResult;
  /** Der geprüfte Baum mit gesetzter Größe als Text. Voreinstellung: Kopie, `width`/`height`/`viewBox` gesetzt, `XMLSerializer`. */
  serialize?: (svg: SVGSVGElement, width: number, height: number, viewBox: string) => string;
  /** SVG-Text zu einem zeichenbaren Bild. Voreinstellung: Blob-URL und `Image`, danach (auch bei Fehler und Frist) freigegeben. Wirft bei einem Bild, das sich nicht entschlüsseln lässt. */
  loadImage?: (svgText: string) => Promise<CanvasImageSource>;
  /** Die Uhr der Ladefrist. Voreinstellung `window` (Store-Regel `prefer-window-timers`); ein Test gibt eine eigene hinein. */
  clock?: { setTimeout(fn: () => void, ms: number): number; clearTimeout(handle: number): void };
}

export interface SvgRasterError extends RasterError {
  /** Nur bei `kind: "rejected"`: die Befunde von `checkSvg`. */
  problems?: SvgProblem[];
}

export type RasterizeSvgResult = (RasterBytes & { cost: number }) | SvgRasterError;

/** Die Grenze des Wächters (`DEFAULT_MAX_RENDER_COST` in `svg-guard`, nicht exportiert) und die Breite, für die seine Schätzung gilt (`SVG_RENDER_COST.referenceWidthPx`). */
const DEFAULT_COST_LIMIT = 1_000_000;
const COST_REFERENCE_WIDTH = 600;
const DEFAULT_LOAD_TIMEOUT_MS = 10_000;

/** Nimmt das Canvas die Farbe an? Eine ungültige lässt `fillStyle` unverändert (und es würde schwarz gefüllt). Zwei Wächterwerte, damit eine gewünschte Farbe, die gerade der Wächter ist, nicht abgewiesen wird. */
function acceptsColor(ctx: CanvasRenderingContext2D, color: unknown): boolean {
  if (typeof color !== "string") return false;
  return ["#010203", "#040506"].some((guard) => {
    ctx.fillStyle = guard;
    ctx.fillStyle = color;
    return ctx.fillStyle !== guard;
  });
}

/** Eine SVG-Länge als Bildpunkte (CSS: 96 je Zoll). Prozent, `em`, `ex` und alles Unlesbare sind `null` (hängen vom Umfeld ab). */
export function svgLengthToPx(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(value);
  if (!m) return null;
  const n = Number(m[1]);
  const factor = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 }[(m[2] ?? "px").toLowerCase() as "px"];
  const px = n * factor;
  return Number.isFinite(px) && px > 0 ? px : null;
}

/** `viewBox="x y w h"` zu Breite und Höhe; `null` bei allem anderen (auch bei 0 oder negativen Maßen). */
export function parseViewBoxSize(value: string | null | undefined): { w: number; h: number } | null {
  if (!value) return null;
  const parts = value.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) return null;
  const [, , w, h] = parts as [number, number, number, number];
  return w > 0 && h > 0 ? { w, h } : null;
}

/** Die Maße der Quelle: `width` und `height` des Wurzelelements, fehlt eine, folgt sie der `viewBox`; fehlen beide, die `viewBox` selbst. `null`, wenn nichts davon lesbar ist. */
export function svgIntrinsicSize(attrs: { width?: string | null; height?: string | null; viewBox?: string | null }): { width: number; height: number } | null {
  const w = svgLengthToPx(attrs.width);
  const h = svgLengthToPx(attrs.height);
  const vb = parseViewBoxSize(attrs.viewBox);
  if (w !== null && h !== null) return { width: w, height: h };
  if (!vb) return null;
  if (w !== null) return { width: w, height: (w * vb.h) / vb.w };
  if (h !== null) return { width: (h * vb.w) / vb.h, height: h };
  return { width: vb.w, height: vb.h };
}

const reject = (kind: SvgRasterError["kind"], detail: string): SvgRasterError => ({ ok: false, kind, detail });

function defaultSerialize(svg: SVGSVGElement, width: number, height: number, viewBox: string): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  copy.setAttribute("viewBox", viewBox);
  return new XMLSerializer().serializeToString(copy);
}

function defaultLoadImage(svgText: string, timeoutMs: number, clock: NonNullable<RasterizeSvgPorts["clock"]>): Promise<CanvasImageSource> {
  const url = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
  let timer: number | undefined;
  return new Promise<HTMLImageElement>((resolve, reject2) => {
    const img = new Image();
    timer = clock.setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      img.src = "";
      reject2(new Error(`the image did not load within ${timeoutMs} ms`));
    }, timeoutMs);
    img.onload = () => resolve(img);
    img.onerror = () => reject2(new Error("the image could not be decoded"));
    img.src = url;
  }).finally(() => {
    if (timer !== undefined) clock.clearTimeout(timer);
    URL.revokeObjectURL(url);
  });
}

/** Ein eingespielter Lader bekommt dieselbe Frist (die Voreinstellung räumt zusätzlich ihre Blob-URL selbst). */
function withDeadline<T>(work: Promise<T>, timeoutMs: number, clock: NonNullable<RasterizeSvgPorts["clock"]>): Promise<T> {
  let timer: number | undefined;
  const late = new Promise<never>((_, reject2) => { timer = clock.setTimeout(() => reject2(new Error(`the image did not load within ${timeoutMs} ms`)), timeoutMs); });
  return Promise.race([work, late]).finally(() => { if (timer !== undefined) clock.clearTimeout(timer); });
}

/** Der Faktor, um den die Schätzung des Wächters (gilt für ein Bild von 600 px Breite, also die Fläche 600 × 600·vbH/vbW) bei `width × height` wächst, mindestens 1.
 *  Nach der **Fläche**, nicht nur nach der Breite: eine schmale, hohe Fläche (auch mit `preserveAspectRatio="none"` oder Formen im Rand) kostete sonst ein Vielfaches (Opus-Review op40: 600 × 27 900 hielt Obsidian 28 bis 58 s an).
 *  Bei `slice` am Wurzelelement wird das Bild auf die größere Seite skaliert und beschnitten, dann zählt zusätzlich das Quadrat dieses Maßstabs; der größere Wert gilt. */
export function rasterCostFactor(target: { width: number; height: number }, viewBox: { w: number; h: number }, preserveAspectRatio: string | null = null): number {
  const reference = COST_REFERENCE_WIDTH * COST_REFERENCE_WIDTH * (viewBox.h / viewBox.w);
  let factor = (target.width * target.height) / reference;
  if (/\bslice\b/i.test(preserveAspectRatio ?? "")) {
    const scale = (Math.max(target.width / viewBox.w, target.height / viewBox.h) * viewBox.w) / COST_REFERENCE_WIDTH;
    factor = Math.max(factor, scale * scale);
  }
  return Math.max(1, factor);
}

/** SVG-Text zu Bildbytes. Siehe Kopf: erst `checkSvg`, dann der geprüfte Baum, Fehler als Wert. */
export async function rasterizeSvg(svgText: string, opts: RasterizeSvgOptions = {}, ports: RasterizeSvgPorts = {}): Promise<RasterizeSvgResult> {
  try {
    if (opts.format !== undefined && !isRasterFormat(opts.format)) return reject("unsupported", `format ${String(opts.format)} is not one of png, jpeg, webp`);
    for (const [name, value] of [["width", opts.width], ["height", opts.height]] as const) {
      if (value !== undefined && typeof value !== "number") return reject("unsupported", `${name} must be a number, got ${typeof value}`);
    }

    // 1. Wächter zuerst: bis hierher ist nichts geladen, nichts angelegt.
    const checked = (ports.check ?? checkSvg)(svgText, opts.guard);
    if (!checked.ok) {
      const codes = checked.problems.map((p) => p.code);
      return { ...reject("rejected", `checkSvg refused the SVG: ${[...new Set(codes)].join(", ")}`), problems: checked.problems };
    }
    const root = checked.svg;

    // 2. Zielgröße aus Aufrufer und Quelle.
    const intrinsic = svgIntrinsicSize({ width: root.getAttribute("width"), height: root.getAttribute("height"), viewBox: root.getAttribute("viewBox") });
    const askW = opts.width;
    const askH = opts.height;
    let width: number;
    let height: number;
    if (askW !== undefined && askH !== undefined) { width = askW; height = askH; }
    else if (askW !== undefined || askH !== undefined) {
      if (!intrinsic) return reject("unsupported", "the SVG has neither width/height nor a viewBox, so the missing side cannot follow its aspect ratio");
      if (askW !== undefined) { width = askW; height = Math.round((askW * intrinsic.height) / intrinsic.width); }
      else { height = askH!; width = Math.round((height * intrinsic.width) / intrinsic.height); }
    } else {
      if (!intrinsic) return reject("unsupported", "the SVG has neither width/height nor a viewBox and the caller gave no size");
      width = Math.round(intrinsic.width);
      height = Math.round(intrinsic.height);
    }
    const maxPx = opts.maxPx ?? DEFAULT_MAX_PX;
    const bad = checkRasterSize(width, height, maxPx);
    if (bad) return bad;

    // 3. Kosten bei der Zielgröße (die Schätzung des Wächters gilt für 600 px Breite): nach der Fläche.
    const box = parseViewBoxSize(root.getAttribute("viewBox")) ?? (intrinsic ? { w: intrinsic.width, h: intrinsic.height } : { w: width, h: height });
    const scaled = checked.cost * rasterCostFactor({ width, height }, box, root.getAttribute("preserveAspectRatio"));
    const limit = opts.maxRenderCost ?? DEFAULT_COST_LIMIT;
    if (scaled > limit) return reject("too-costly", `estimated drawing cost ${Math.round(scaled)} at ${width}×${height} px is over the limit of ${limit}`);

    // 4. Fläche öffnen (vor dem Laden: eine Plattform ohne Canvas soll nichts laden).
    const open = openRasterCanvas(width, height, maxPx, ports);
    if (!open.ok) return open;

    // Eine Farbe, die das Canvas nicht annimmt, ergäbe still Schwarz: vor dem Laden prüfen.
    if (opts.background !== undefined && !acceptsColor(open.ctx, opts.background)) return reject("unsupported", `background ${String(opts.background)} is not a colour the canvas accepts`);

    // 5. Der geprüfte Baum, nicht der Text, in ein Bild.
    const vb = root.getAttribute("viewBox") ?? `0 0 ${intrinsic ? intrinsic.width : width} ${intrinsic ? intrinsic.height : height}`;
    const serialized = (ports.serialize ?? defaultSerialize)(root, width, height, vb);
    let image: CanvasImageSource;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;
    try {
      const clock = ports.clock ?? window;
      image = ports.loadImage ? await withDeadline(ports.loadImage(serialized), timeoutMs, clock) : await defaultLoadImage(serialized, timeoutMs, clock);
    }
    catch (e) { return reject("decode-failed", `the SVG could not be decoded as an image: ${errorMessage(e)}`); }

    const format = opts.format ?? "png";
    const background = opts.background ?? (format === "jpeg" ? "#ffffff" : undefined);
    if (background !== undefined) { open.ctx.fillStyle = background; open.ctx.fillRect(0, 0, width, height); }
    open.ctx.drawImage(image, 0, 0, width, height);
    const out = await encodeCanvas(open.canvas, { format, quality: opts.quality });
    return out.ok ? { ...out, cost: checked.cost } : out;
  } catch (e) {
    // Der Vertrag: nie ein Wurf. Alles, was oben nicht abgefangen ist (ein Port, der wirft), ist ein Zeichenfehler.
    return reject("decode-failed", `unexpected failure while rasterizing: ${errorMessage(e)}`);
  }
}
