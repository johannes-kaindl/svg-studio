// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-surface.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sketch-surface — die Zeichenfläche der Skizze (DrawPad Etappe 3, Spec § 4): `buildSketchSurface(parent, opts)` baut zwei Canvas-Ebenen (fertige Striche; Live-Ebene für den laufenden Strich, mit
 *  `desynchronized`, wenn eingeschaltet) und gibt ein Handle zurück (Muster `buildChatWindow`: `rootEl`, `destroy()`). Die Fläche kennt keine Datei und keine Leiste: sie hält die Striche, die Ansicht und den
 *  Verlauf; Speichern, Werkzeugleiste und Fenster gehören dem Wirt (`sketch-modal`). Rechnen tut der code-kit (`stroke`, `sketch-view`, `sketch-svg`, `history`, vendort).
 *
 *  **Zeichnen.** Weltkoordinaten, die Ansicht (`SketchView`) ist eine Canvas-Transformation; je Strich ein gecachter `Path2D` aus `freehandPath` (oder bei `simple` je Stück). Neuzeichnen nur per
 *  `requestAnimationFrame`, nie je Ereignis. Der laufende Strich liegt auf der Live-Ebene, samt den vorhergesagten Punkten (`getPredictedEvents`), die nie gespeichert werden.
 *
 *  **Eingabe.** Pointer Events; `getCoalescedEvents`/`getPredictedEvents` nur mit Feature-Erkennung und Schalter. Wohin ein Zeiger gehört, entscheidet `routePointer` (Stift zeichnet, Finger je nach
 *  Einstellung, zwei Finger zoomen, Maus links zeichnet, Leertaste oder mittlere Taste verschiebt; Strg/Cmd plus Rad zoomt, das Rad ohne Taste verschiebt). Der Rückfall `touchstart`/`touchmove` mit
 *  `touchType === "stylus"` (Prototyp `flaeche.ts`): die iPad-Webview kann den Stift als Touch melden; er hält Scrollen und Wischgesten an, setzt „Stift gesehen“ und macht aus einem Finger, der gerade
 *  verschiebt, einen Strich. `pointercancel` beendet den Strich und behält, was gezeichnet war. Zwei Finger über einem laufenden Fingerstrich nehmen diesen Strich zurück (er war der Anfang der Geste).
 *
 *  **Druck.** Pro Strich `normalizeStrokePressure` mit der gerätelokalen Obergrenze (`sketch-device`, über `device.pressureCeiling`), danach `pressureCurve`; der Strich wird bei Strichende quantisiert
 *  (`quantizeStroke`). Die erste Berührung eines Stifts meldet `onPenSeen`, die neue Obergrenze `onCeiling`.
 *
 *  **Budget („Skizze voll“).** Nach jedem Strichende wird das Budget über `sketchStrokeBudget`/`sumSketchBudget`/`sketchBudgetVerdict` nachgeführt (die Rechnung des Schreibers in Teilen). Ab 90 % zeigt die
 *  Statuszeile „fast voll“; ein Strich, der über 100 % ginge, wird NICHT still verworfen: er wird zurückgenommen und die Fläche zeigt sichtbar „Skizze voll“ (`aria-live="polite"`). Speichern scheitert so nie an
 *  `limit`. `limits` ist eine Option, damit der Test eine kleine Grenze setzen kann.
 *
 *  **Rahmen.** `frame` sichtbar, außen abgedunkelt (`--okit-sketch-scrim`); Zeichnen darüber hinaus ist erlaubt, gespeichert wird der Rahmen. **Hintergrund** (`background`): nur Ansicht; SVG zuerst durch
 *  `checkSvg` (strenge Voreinstellung), der geprüfte Baum wird als `<img>` aus einer Blob-URL gezeigt, nie als DOM; PNG ebenso. Die Blob-URLs gibt `destroy()` frei, nichts davon steht in der Datei.
 *
 *  **Zugänglichkeit** (CORE-META-20): die Fläche ist `role="img"` mit `aria-label` („Zeichenfläche, N Striche“); Tastatur: Cmd/Strg+Z, Umschalt+Cmd/Strg+Z, `P` Stift, `E` Radierer, Pfeiltasten verschieben,
 *  `+`/`-` zoomen, `0` einpassen. Pan und Zoom stehen als CSS-Variablen am Rahmen (`setCssProps`), keine gesetzten Stile. `SKETCH_SURFACE_CSS` gehört in die `styles.css` des Verbrauchers.
 *
 *  Herkunft: `stift-prototyp/src/flaeche.ts` (Wegwerf-Prototyp; zwei Ebenen, Coalesced/Predicted, `touchstart` mit `touchType`), neu gebaut auf dem code-kit (`stroke`, `sketch-view`). */
import { checkSvg } from "../kit/svg-guard";
import { History } from "../kit/history";
import { svgIntrinsicSize } from "../kit/svg-size";
import {
  DEFAULT_SKETCH_STYLE,
  appendPoint,
  freehandPath,
  normalizeStrokePressure,
  pressureCurve,
  quantizeStroke,
  simpleSegments,
  strokeHit,
  strokesBounds,
  type SketchPoint,
  type SketchStroke,
  type StrokeKind,
} from "../kit/stroke";
import {
  DEFAULT_SKETCH_VIEW,
  fitViewToRect,
  panView,
  pinchView,
  routePointer,
  screenToWorld,
  wheelZoomFactor,
  zoomViewAt,
  type FingerSetting,
  type SketchView,
} from "../kit/sketch-view";
import {
  DEFAULT_SKETCH_LIMITS,
  emptySketchBudget,
  sketchBudgetVerdict,
  sketchStrokeBudget,
  sumSketchBudget,
  writeSketchSvg,
  type SketchBudgetPart,
  type SketchBudgetVerdict,
  type SketchFrame,
  type SketchLimits,
  type SketchWriteResult,
} from "../kit/sketch-svg";
import type { SketchBackground } from "../kit/drawpad-provider";
import { resolveSketchStrings, type SketchStrings, type SketchStringsOverride } from "./sketch-strings";

export type SketchTool = "pen" | "eraser";

/** Die drei Farben (feste, geprüfte Hex-Werte in Kleinschreibung wie das Format sie verlangt; der Name steht als Text am Knopf). Die Werte des Prototyps. */
export const SKETCH_COLORS = [
  { id: "black", hex: "#1d1d1f" },
  { id: "blue", hex: "#1a56c4" },
  { id: "red", hex: "#c4281a" },
] as const;
export type SketchColorId = (typeof SKETCH_COLORS)[number]["id"];

/** Die drei Strichbreiten (Vorschlag der Planung: 2, 4, 8; Startwert 4 wie `DEFAULT_SKETCH_STYLE`). */
export const SKETCH_WIDTHS = [2, 4, 8] as const;
/** Das Papier einer neuen Skizze (Inhalt der Datei, keine UI-Farbe). */
export const DEFAULT_SKETCH_PAPER = "#fbfaf5";
/** Ab diesem Anteil des Platzes zeigt die Statuszeile „fast voll“. */
export const SKETCH_ALMOST_FULL = 0.9;
/** Radius des Radierers in Bildschirmpunkten. */
export const SKETCH_ERASER_RADIUS_PX = 12;

export interface SketchInputSettings {
  coalesced: boolean;
  predicted: boolean;
  desynchronized: boolean;
  /** Mindestabstand zweier Punkte in Weltpunkten. */
  minDistance: number;
  /** Exponent der Druckkurve (1 = linear). */
  pressureExponent: number;
}
/** Die Startwerte des iPad-Laufs (Spec § 4.1). */
export const DEFAULT_SKETCH_INPUT: Readonly<SketchInputSettings> = Object.freeze({ coalesced: true, predicted: true, desynchronized: true, minDistance: 0.5, pressureExponent: 1 });

/** Messhaken: nur Druck und Zählwerte eines fertigen Strichs, KEINE Koordinaten (keine Handschrift in Messdaten). */
export interface SketchRawSample {
  pointerType: string;
  rawPressure: number[];
  coalescedPerEvent: number[];
  durationMs: number;
}

export interface SketchSurfaceState {
  tool: SketchTool;
  color: SketchColorId;
  width: number;
  strokes: number;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  /** `almost` ab 90 %, `full`, wenn ein Strich zurückgenommen wurde und die Meldung steht. */
  fill: "ok" | "almost" | "full";
  /** Anteil des engsten Limits (1 = voll). */
  ratio: number;
}

export interface SketchSurfaceOptions {
  /** Feste Fläche (Rahmen); `null` oder fehlend: das Format schneidet auf die Striche zu. */
  frame?: SketchFrame | null;
  /** Papierfarbe als `#rgb`/`#rrggbb` in Kleinschreibung; `null` heißt durchsichtig. Standard `DEFAULT_SKETCH_PAPER`. */
  paper?: string | null;
  /** Vorhandene Striche (Weiterzeichnen). Sie gelten als gespeichert (`isDirty()` ist falsch). */
  strokes?: readonly SketchStroke[];
  background?: SketchBackground;
  /** Gerätelokaler Zustand (`loadSketchDevice`). */
  device?: { finger: FingerSetting; penSeen: boolean; pressureCeiling: number };
  input?: Partial<SketchInputSettings>;
  /** Der Stil neuer Striche (Startwerte aus `DEFAULT_SKETCH_STYLE`); `width` ist die Breite beim Öffnen, die drei Knöpfe der Leiste ändern sie danach. */
  style?: { width?: number; smoothing?: number; pressureInfluence?: number; kind?: StrokeKind };
  /** Grenzen des Schreibers; eine kleine Grenze ist eine Test-Option. */
  limits?: SketchLimits;
  strings?: SketchStringsOverride;
  /** Zusätzliche Klassen an der Wurzel, durch Leerraum getrennt. */
  cls?: string;
  onChange?: (state: SketchSurfaceState) => void;
  onPenSeen?: () => void;
  onCeiling?: (ceiling: number) => void;
  onRawStroke?: (sample: SketchRawSample) => void;
}

export interface SketchSurfaceHandle {
  rootEl: HTMLElement;
  getStrokes(): SketchStroke[];
  /** Die Datei als Text; ein Fehler ist ein Wert (`writeSketchSvg`). */
  toSvg(): SketchWriteResult;
  isDirty(): boolean;
  markSaved(): void;
  undo(): boolean;
  redo(): boolean;
  setTool(tool: SketchTool): void;
  setColor(id: SketchColorId): void;
  setWidth(width: number): void;
  getState(): SketchSurfaceState;
  /** Das Urteil über den Platz (`sketchBudgetVerdict`) für den jetzigen Stand. */
  budget(): SketchBudgetVerdict;
  /** Die Ansicht auf Rahmen oder Striche einpassen. */
  fit(): void;
  getView(): SketchView;
  /** Misst die Größe neu (der `ResizeObserver` tut es von selbst). */
  refresh(): void;
  /** Genau einmal; alle Listener ab, Blob-URLs frei. */
  destroy(): void;
}

interface PointerInfo { role: "draw" | "pan" | "pinch" | "ignore"; x: number; y: number; type: string }
interface ActiveStroke {
  id: number;
  type: string;
  erase: boolean;
  points: SketchPoint[];
  raw: number[];
  predicted: SketchPoint[];
  coalesced: number[];
  startedAt: number;
  erasePushed: boolean;
}
type PathEntry = { fill: Path2D | null } | { segments: { path: Path2D | null; width: number }[] };

const winOf = (el: Element): Window => (el as { win?: Window }).win ?? el.ownerDocument.defaultView ?? activeWindow;
const makePath = (d: string): Path2D | null => (typeof Path2D === "function" && d !== "" ? new Path2D(d) : null);
const px = (n: number): string => `${Math.round(n * 100) / 100}px`;

/** Baut die Fläche in `parent`; siehe den Kopf. */
export function buildSketchSurface(parent: HTMLElement, opts: SketchSurfaceOptions = {}): SketchSurfaceHandle {
  const strings: SketchStrings = resolveSketchStrings(opts.strings);
  const input: SketchInputSettings = { ...DEFAULT_SKETCH_INPUT, ...opts.input };
  const limits = opts.limits ?? DEFAULT_SKETCH_LIMITS;
  const frame: SketchFrame | null = opts.frame ?? null;
  const paper: string | null = opts.paper === undefined ? DEFAULT_SKETCH_PAPER : opts.paper;
  const styleBase = { smoothing: opts.style?.smoothing ?? DEFAULT_SKETCH_STYLE.smoothing, pressureInfluence: opts.style?.pressureInfluence ?? DEFAULT_SKETCH_STYLE.pressureInfluence, kind: opts.style?.kind ?? DEFAULT_SKETCH_STYLE.kind };
  const fingerSetting: FingerSetting = opts.device?.finger ?? "auto";
  let penSeen = opts.device?.penSeen ?? false;
  let ceiling = opts.device?.pressureCeiling ?? undefined;

  // ── Zustand ─────────────────────────────────────────────────────────────────────────────────────
  let strokes: SketchStroke[] = [...(opts.strokes ?? [])];
  let savedStrokes = strokes;
  const history = new History<SketchStroke[]>();
  const parts = new WeakMap<SketchStroke, SketchBudgetPart>();
  const paths = new WeakMap<SketchStroke, PathEntry>();
  let tool: SketchTool = "pen";
  let colorId: SketchColorId = "black";
  let width = typeof opts.style?.width === "number" && Number.isFinite(opts.style.width) && opts.style.width > 0 ? opts.style.width : DEFAULT_SKETCH_STYLE.width;
  let view: SketchView = { ...DEFAULT_SKETCH_VIEW };
  let fullNotice = false;
  /** Die Vorlage wurde abgelehnt (Wächter, Größe, nicht ladbar): die Statuszeile sagt es. */
  let backgroundNotice = false;
  let destroyed = false;
  let spaceHeld = false;
  let active: ActiveStroke | null = null;
  const pointers = new Map<number, PointerInfo>();
  let pinch: { ids: [number, number]; before: [{ x: number; y: number }, { x: number; y: number }] } | null = null;
  let panId: number | null = null;
  let size = { w: 0, h: 0 };
  let fitted = false;
  let raf: number | null = null;
  let needDone = true;
  let needLive = true;
  const cleanup: (() => void)[] = [];
  let background: { img: HTMLImageElement; w: number; h: number } | null = null;
  const blobUrls: string[] = [];

  // ── Gerüst ──────────────────────────────────────────────────────────────────────────────────────
  const rootEl = parent.createDiv({ cls: "okit-sketch" });
  for (const c of (opts.cls ?? "").split(/\s+/)) if (c !== "") rootEl.addClass(c);
  const stage = rootEl.createDiv({ cls: "okit-sketch-stage", attr: { tabindex: "0", role: "img", "aria-label": strings.canvasLabel(strokes.length) } });
  const doneCanvas = stage.createEl("canvas", { cls: "okit-sketch-canvas okit-sketch-done" });
  const liveCanvas = stage.createEl("canvas", { cls: "okit-sketch-canvas okit-sketch-live" });
  const frameEl = frame === null ? null : stage.createDiv({ cls: "okit-sketch-frame" });
  const statusEl = rootEl.createDiv({ cls: "okit-sketch-status okit-sketch-hidden", attr: { "aria-live": "polite", role: "status" } });
  const win = winOf(stage);
  const doneCtx = doneCanvas.getContext("2d");
  const liveCtx = liveCanvas.getContext("2d", { desynchronized: input.desynchronized } as CanvasRenderingContext2DSettings);

  const colorHex = (): string => SKETCH_COLORS.find((c) => c.id === colorId)?.hex ?? "#1d1d1f";
  const ensurePart = (s: SketchStroke): SketchBudgetPart => {
    let p = parts.get(s);
    if (p === undefined) { p = sketchStrokeBudget(s); parts.set(s, p); }
    return p;
  };
  const verdictOf = (list: readonly SketchStroke[]): SketchBudgetVerdict =>
    sketchBudgetVerdict(list.length === 0 ? emptySketchBudget() : sumSketchBudget(list.map(ensurePart)), { frame, paper }, limits);
  let verdict = verdictOf(strokes);

  const state = (): SketchSurfaceState => ({
    tool, color: colorId, width, strokes: strokes.length, canUndo: history.canUndo(), canRedo: history.canRedo(), dirty: strokes !== savedStrokes,
    fill: fullNotice ? "full" : verdict.ratio >= SKETCH_ALMOST_FULL ? "almost" : "ok", ratio: verdict.ratio,
  });

  function paintStatus(): void {
    const s = state();
    const text = s.fill === "full" ? strings.full : s.fill === "almost" ? strings.almostFull : backgroundNotice ? strings.backgroundRejected : "";
    statusEl.setText(text);
    statusEl.toggleClass("okit-sketch-hidden", text === "");
    statusEl.toggleClass("is-full", s.fill === "full");
  }
  function changed(): void {
    verdict = verdictOf(strokes);
    stage.setAttribute("aria-label", strings.canvasLabel(strokes.length));
    paintStatus();
    needDone = true;
    schedule();
    opts.onChange?.(state());
  }

  // ── Zeichnen ────────────────────────────────────────────────────────────────────────────────────
  const entryOf = (s: SketchStroke): PathEntry => {
    let e = paths.get(s);
    if (e === undefined) {
      e = s.style.kind === "simple" ? { segments: simpleSegments(s.points, s.style).map((g) => ({ path: makePath(g.d), width: g.width })) } : { fill: makePath(freehandPath(s, true)) };
      paths.set(s, e);
    }
    return e;
  };
  function paintStroke(ctx: CanvasRenderingContext2D, color: string, e: PathEntry): void {
    if ("segments" in e) {
      ctx.strokeStyle = color; ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const g of e.segments) if (g.path !== null) { ctx.lineWidth = g.width; ctx.stroke(g.path); }
    } else if (e.fill !== null) { ctx.fillStyle = color; ctx.fill(e.fill); }
  }
  function applyView(ctx: CanvasRenderingContext2D): void {
    const dpr = win.devicePixelRatio || 1;
    ctx.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, dpr * view.x, dpr * view.y);
  }
  function drawDone(): void {
    if (doneCtx === null) return;
    const ctx = doneCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, doneCanvas.width, doneCanvas.height);
    if (paper !== null) {
      ctx.fillStyle = paper;
      if (frame === null) ctx.fillRect(0, 0, doneCanvas.width, doneCanvas.height);
      else { applyView(ctx); ctx.fillRect(frame.x, frame.y, frame.width, frame.height); }
    }
    applyView(ctx);
    if (background !== null) {
      const k = frame === null ? 1 : Math.min(frame.width / background.w, frame.height / background.h);
      const ox = frame === null ? 0 : frame.x + (frame.width - background.w * k) / 2;
      const oy = frame === null ? 0 : frame.y + (frame.height - background.h * k) / 2;
      ctx.globalAlpha = Math.min(1, Math.max(0, opts.background?.opacity ?? 1));
      ctx.drawImage(background.img, ox, oy, background.w * k, background.h * k);
      ctx.globalAlpha = 1;
    }
    for (const s of strokes) paintStroke(ctx, s.color, entryOf(s));
  }
  function liveStroke(): SketchStroke | null {
    const a = active;
    if (a === null || a.erase || a.points.length === 0) return null;
    const norm = normalizeStrokePressure(a.raw, ceiling);
    const pts: SketchPoint[] = a.points.map((p, i) => [p[0], p[1], pressureCurve(norm.pressure[i] ?? 0.5, input.pressureExponent)]);
    // Vorhergesagte Punkte: nur zum Zeichnen, mit dem Druck des letzten echten Punkts; sie werden nie gespeichert.
    const last = pts[pts.length - 1];
    if (last !== undefined) for (const p of a.predicted) pts.push([p[0], p[1], last[2]]);
    return { points: pts, color: colorHex(), style: { width, ...styleBase } };
  }
  function drawLive(): void {
    if (liveCtx === null) return;
    const ctx = liveCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    const s = liveStroke();
    if (s === null) return;
    applyView(ctx);
    const e: PathEntry = s.style.kind === "simple" ? { segments: simpleSegments(s.points, s.style).map((g) => ({ path: makePath(g.d), width: g.width })) } : { fill: makePath(freehandPath(s, false)) };
    paintStroke(ctx, s.color, e);
  }
  function paintFrameEl(): void {
    if (frameEl === null || frame === null) return;
    frameEl.setCssProps({
      "--okit-sketch-frame-left": px(view.x + frame.x * view.scale),
      "--okit-sketch-frame-top": px(view.y + frame.y * view.scale),
      "--okit-sketch-frame-width": px(frame.width * view.scale),
      "--okit-sketch-frame-height": px(frame.height * view.scale),
    });
  }
  function schedule(): void {
    if (raf !== null || destroyed) return;
    raf = win.requestAnimationFrame(() => {
      raf = null;
      if (destroyed) return;
      if (needDone) { needDone = false; drawDone(); }
      if (needLive) { needLive = false; drawLive(); }
    });
  }
  function viewChanged(): void { paintFrameEl(); needDone = true; needLive = true; schedule(); }
  function setView(v: SketchView): void { view = v; fitted = true; viewChanged(); }

  function measure(): void {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (w === size.w && h === size.h) return;
    size = { w, h };
    const dpr = win.devicePixelRatio || 1;
    for (const c of [doneCanvas, liveCanvas]) { c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr)); }
    if (!fitted && w > 0 && h > 0) { fit(); return; }
    viewChanged();
  }
  function fit(): void {
    const bounds = frame ?? strokesBounds(strokes);
    if (size.w <= 0 || size.h <= 0) { fitted = false; return; }
    view = bounds === null ? { ...DEFAULT_SKETCH_VIEW, x: 24, y: 24 } : fitViewToRect(bounds, { width: size.w, height: size.h }, { padding: 24, maxScale: 1 });
    fitted = true;
    viewChanged();
  }

  // ── Eingabe ─────────────────────────────────────────────────────────────────────────────────────
  const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const world = (e: { clientX: number; clientY: number }): { x: number; y: number } => screenToWorld(view, local(e));
  const rawPressure = (e: PointerEvent): number => (e.pointerType === "mouse" ? 0 : Number.isFinite(e.pressure) ? e.pressure : 0);

  function notePen(): void {
    if (penSeen) return;
    penSeen = true;
    opts.onPenSeen?.();
  }
  function touchCount(): number {
    let n = 0;
    for (const p of pointers.values()) if (p.type === "touch") n++;
    return n;
  }
  function startDraw(e: PointerEvent): void {
    const w = world(e);
    const erase = tool === "eraser";
    active = { id: e.pointerId, type: e.pointerType, erase, points: [], raw: [], predicted: [], coalesced: [], startedAt: e.timeStamp, erasePushed: false };
    if (erase) { eraseAt(w.x, w.y); return; }
    addSample(active, e, w);
    needLive = true;
    schedule();
  }
  function addSample(a: ActiveStroke, e: PointerEvent, w: { x: number; y: number }): void {
    const p: SketchPoint = [w.x, w.y, 0.5];
    if (appendPoint(a.points, p, input.minDistance)) a.raw.push(rawPressure(e));
    else a.raw[a.raw.length - 1] = Math.max(a.raw[a.raw.length - 1] ?? 0, rawPressure(e));
  }
  function eraseAt(x: number, y: number): void {
    const a = active;
    const r = SKETCH_ERASER_RADIUS_PX / view.scale;
    const hit = strokes.filter((s) => strokeHit(s, x, y, r));
    if (hit.length === 0 || a === null) return;
    if (!a.erasePushed) { history.push(strokes); a.erasePushed = true; }
    strokes = strokes.filter((s) => !hit.includes(s));
    fullNotice = false;
    changed();
  }
  function finishStroke(): void {
    const a = active;
    active = null;
    needLive = true;
    schedule();
    if (a === null || a.erase || a.points.length === 0) return;
    const norm = normalizeStrokePressure(a.raw, ceiling);
    if (norm.ceiling !== ceiling) { ceiling = norm.ceiling; opts.onCeiling?.(norm.ceiling); }
    const points: SketchPoint[] = a.points.map((p, i) => [p[0], p[1], pressureCurve(norm.pressure[i] ?? 0.5, input.pressureExponent)]);
    const stroke = quantizeStroke({ points, color: colorHex(), style: { width, ...styleBase } });
    const sample: SketchRawSample = { pointerType: a.type, rawPressure: a.raw.slice(), coalescedPerEvent: a.coalesced.slice(), durationMs: Math.max(0, Math.round(win.performance.now() - a.startedAt)) };
    try { opts.onRawStroke?.(sample); } catch { /* ein Messhaken darf den Strich nicht verlieren */ }
    const next = [...strokes, stroke];
    const v = verdictOf(next);
    if (!v.fits) {
      // Nicht still verwerfen: zurücknehmen und sichtbar melden.
      fullNotice = true;
      paintStatus();
      opts.onChange?.(state());
      return;
    }
    history.push(strokes);
    strokes = next;
    fullNotice = false;
    changed();
  }

  const onDown = (e: PointerEvent): void => {
    if (e.pointerType === "pen") notePen();
    const pos = local(e);
    const info: PointerInfo = { role: "ignore", x: pos.x, y: pos.y, type: e.pointerType };
    pointers.set(e.pointerId, info);
    stage.focus({ preventScroll: true });
    const role = routePointer({ pointerType: e.pointerType, button: e.button, spaceHeld, fingerSetting, penSeen, activeTouches: touchCount() });
    info.role = role;
    if (role === "ignore") return;
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ }
    if (role === "draw") {
      if (active !== null) { info.role = "ignore"; return; }
      startDraw(e);
    } else if (role === "pan") {
      panId = e.pointerId;
    } else {
      // Zwei Finger: der erste war der Anfang der Geste, ein Fingerstrich darunter wird zurückgenommen.
      if (active !== null && active.type === "touch") { active = null; needLive = true; schedule(); }
      panId = null;
      const touches = [...pointers.entries()].filter(([, p]) => p.type === "touch");
      const a = touches[0];
      const b = touches[1];
      if (a !== undefined && b !== undefined && pinch === null) {
        a[1].role = "pinch"; b[1].role = "pinch";
        pinch = { ids: [a[0], b[0]], before: [{ x: a[1].x, y: a[1].y }, { x: b[1].x, y: b[1].y }] };
      } else info.role = "ignore";
    }
  };
  const onMove = (e: PointerEvent): void => {
    const info = pointers.get(e.pointerId);
    if (info === undefined) return;
    const pos = local(e);
    const dx = pos.x - info.x;
    const dy = pos.y - info.y;
    info.x = pos.x; info.y = pos.y;
    if (info.role === "pinch" && pinch !== null) {
      const pa = pointers.get(pinch.ids[0]);
      const pb = pointers.get(pinch.ids[1]);
      if (pa === undefined || pb === undefined) return;
      const after: [{ x: number; y: number }, { x: number; y: number }] = [{ x: pa.x, y: pa.y }, { x: pb.x, y: pb.y }];
      setView(pinchView(view, pinch.before, after));
      pinch.before = after;
      e.preventDefault();
    } else if (info.role === "pan" && panId === e.pointerId) {
      setView(panView(view, dx, dy));
      e.preventDefault();
    } else if (info.role === "draw" && active !== null && active.id === e.pointerId) {
      e.preventDefault();
      const co = input.coalesced && typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
      const list = co.length > 0 ? co : [e];
      active.coalesced.push(co.length);
      for (const s of list) {
        const w = world(s);
        if (active.erase) eraseAt(w.x, w.y);
        else addSample(active, s, w);
      }
      if (!active.erase) {
        active.predicted = [];
        if (input.predicted && typeof e.getPredictedEvents === "function") for (const p of e.getPredictedEvents()) { const w = world(p); active.predicted.push([w.x, w.y, 0.5]); }
        needLive = true;
        schedule();
      }
    }
  };
  const onUp = (e: PointerEvent): void => {
    const info = pointers.get(e.pointerId);
    if (info === undefined) return;
    pointers.delete(e.pointerId);
    if (info.role === "draw" && active !== null && active.id === e.pointerId) finishStroke();
    if (info.role === "pan" && panId === e.pointerId) panId = null;
    if (info.role === "pinch" && pinch !== null && pinch.ids.includes(e.pointerId)) {
      pinch = null;
      for (const p of pointers.values()) if (p.role === "pinch") p.role = "ignore";
    }
    try { stage.releasePointerCapture(e.pointerId); } catch { /* schon frei */ }
  };
  // Die iPad-Webview kann den Stift als Touch melden: Scrollen und Wischgesten anhalten, „Stift gesehen“ setzen, einen verschiebenden Finger zum Strich machen.
  const onTouch = (e: TouchEvent): void => {
    let stylus = false;
    for (const t of Array.from(e.changedTouches)) if ((t as Touch & { touchType?: string }).touchType === "stylus") stylus = true;
    if (!stylus) return;
    if (e.cancelable) e.preventDefault();
    notePen();
    if (e.type === "touchstart" && active === null) {
      const only = [...pointers.entries()].filter(([, p]) => p.type === "touch");
      const first = only[0];
      if (only.length === 1 && first !== undefined && first[1].role !== "draw") {
        panId = null;
        first[1].role = "draw";
        const r = stage.getBoundingClientRect();
        startDraw({ clientX: first[1].x + r.left, clientY: first[1].y + r.top, pointerId: first[0], pointerType: "touch", pressure: 0, timeStamp: win.performance.now() } as PointerEvent);
      }
    }
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) setView(zoomViewAt(view, local(e), wheelZoomFactor(e.deltaY)));
    else setView(panView(view, -e.deltaX, -e.deltaY));
  };
  const centre = (): { x: number; y: number } => ({ x: size.w / 2, y: size.h / 2 });
  const onKey = (e: KeyboardEvent): void => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (k === " ") { spaceHeld = true; e.preventDefault(); return; }
    if (mod && (k === "z" || k === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && (k === "y" || k === "Y")) { e.preventDefault(); redo(); return; }
    if (mod) return;
    const step = e.shiftKey ? 160 : 40;
    if (k === "p" || k === "P") setTool("pen");
    else if (k === "e" || k === "E") setTool("eraser");
    else if (k === "ArrowLeft") setView(panView(view, step, 0));
    else if (k === "ArrowRight") setView(panView(view, -step, 0));
    else if (k === "ArrowUp") setView(panView(view, 0, step));
    else if (k === "ArrowDown") setView(panView(view, 0, -step));
    else if (k === "+" || k === "=") setView(zoomViewAt(view, centre(), 1.25));
    else if (k === "-" || k === "_") setView(zoomViewAt(view, centre(), 0.8));
    else if (k === "0") fit();
    else return;
    e.preventDefault();
  };
  const onKeyUp = (e: KeyboardEvent): void => { if (e.key === " ") spaceHeld = false; };

  const on = <T extends Event>(target: EventTarget, type: string, fn: (e: T) => void, o?: AddEventListenerOptions): void => {
    target.addEventListener(type, fn as EventListener, o);
    cleanup.push(() => { target.removeEventListener(type, fn as EventListener, o); });
  };
  on<PointerEvent>(stage, "pointerdown", onDown);
  on<PointerEvent>(stage, "pointermove", onMove);
  on<PointerEvent>(stage, "pointerup", onUp);
  on<PointerEvent>(stage, "pointercancel", onUp);
  on<PointerEvent>(stage, "lostpointercapture", onUp);
  on<TouchEvent>(stage, "touchstart", onTouch, { passive: false });
  on<TouchEvent>(stage, "touchmove", onTouch, { passive: false });
  on<WheelEvent>(stage, "wheel", onWheel, { passive: false });
  on<KeyboardEvent>(stage, "keydown", onKey);
  on<KeyboardEvent>(stage, "keyup", onKeyUp);
  on<Event>(stage, "contextmenu", (e) => { e.preventDefault(); });
  on<Event>(stage, "blur", () => { spaceHeld = false; });

  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => { measure(); });
    ro.observe(stage);
    cleanup.push(() => { ro.disconnect(); });
  }

  // ── Hintergrund (nur Ansicht) ───────────────────────────────────────────────────────────────────
  function rejectBackground(): void {
    if (destroyed) return;
    backgroundNotice = true;
    paintStatus();
  }
  function loadBackground(): void {
    const bg = opts.background;
    if (bg === undefined) return;
    let blob: Blob | null = null;
    if (bg.svg !== undefined) {
      const checked = checkSvg(bg.svg);
      if (!checked.ok) { rejectBackground(); return; }
      const intrinsic = svgIntrinsicSize({ width: checked.svg.getAttribute("width"), height: checked.svg.getAttribute("height"), viewBox: checked.svg.getAttribute("viewBox") });
      if (intrinsic === null) { rejectBackground(); return; }
      const copy = checked.svg.cloneNode(true) as SVGSVGElement;
      copy.setAttribute("width", String(intrinsic.width));
      copy.setAttribute("height", String(intrinsic.height));
      blob = new Blob([new XMLSerializer().serializeToString(copy)], { type: "image/svg+xml" });
    } else if (bg.png !== undefined) {
      blob = new Blob([bg.png as BlobPart], { type: "image/png" });
    }
    if (blob === null) { rejectBackground(); return; }
    const url = URL.createObjectURL(blob);
    blobUrls.push(url);
    const img = createEl("img");
    img.addEventListener("load", () => {
      if (destroyed) return;
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) { rejectBackground(); return; }
      background = { img, w: img.naturalWidth, h: img.naturalHeight };
      needDone = true;
      schedule();
    }, { once: true });
    img.addEventListener("error", () => { rejectBackground(); }, { once: true });
    img.src = url;
  }
  loadBackground();

  // ── Handle ──────────────────────────────────────────────────────────────────────────────────────
  function undo(): boolean {
    const prev = history.undo(strokes);
    if (prev === null) return false;
    strokes = prev; fullNotice = false; changed();
    return true;
  }
  function redo(): boolean {
    const next = history.redo(strokes);
    if (next === null) return false;
    strokes = next; fullNotice = false; changed();
    return true;
  }
  function setTool(t: SketchTool): void { tool = t; opts.onChange?.(state()); }

  paintFrameEl();
  paintStatus();
  measure();

  return {
    rootEl,
    getStrokes: () => strokes.slice(),
    toSvg: () => writeSketchSvg({ strokes, frame, paper }, limits),
    isDirty: () => strokes !== savedStrokes,
    markSaved: () => { savedStrokes = strokes; opts.onChange?.(state()); },
    undo,
    redo,
    setTool,
    setColor: (id) => { if (SKETCH_COLORS.some((c) => c.id === id)) { colorId = id; opts.onChange?.(state()); } },
    setWidth: (w) => { if (Number.isFinite(w) && w > 0) { width = w; opts.onChange?.(state()); } },
    getState: state,
    budget: () => verdict,
    fit,
    getView: () => ({ ...view }),
    refresh: measure,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      if (raf !== null) win.cancelAnimationFrame(raf);
      for (const fn of cleanup.splice(0)) fn();
      for (const u of blobUrls.splice(0)) URL.revokeObjectURL(u);
      background = null;
      pointers.clear();
      rootEl.remove();
    },
  };
}

/** Gehört in die `styles.css` des Verbrauchers (das Kit injiziert kein CSS). Nur Theme-Variablen; Tinte und Papier sind Dateiinhalt. Die Abdunklung außerhalb des Rahmens ist die Variable
 *  okit-sketch-scrim mit festem Rückfallwert (wie beim Ausschnitt-Fenster: eine Abdunklung ist unabhängig vom Theme dunkel). */
export const SKETCH_SURFACE_CSS = `
.okit-sketch { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; min-width: 0; }
.okit-sketch-stage { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; touch-action: none; user-select: none; background: var(--background-secondary); }
.okit-sketch-canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; touch-action: none; }
.okit-sketch-live { pointer-events: none; }
.okit-sketch-frame {
  position: absolute; box-sizing: border-box; pointer-events: none;
  left: var(--okit-sketch-frame-left, 0); top: var(--okit-sketch-frame-top, 0); width: var(--okit-sketch-frame-width, 100%); height: var(--okit-sketch-frame-height, 100%);
  border: 1px solid var(--interactive-accent);
  box-shadow: 0 0 0 9999px var(--okit-sketch-scrim, rgba(0, 0, 0, 0.45));
}
.okit-sketch-stage:focus-visible { outline: 2px solid var(--interactive-accent); outline-offset: -2px; }
.okit-sketch-status { position: absolute; left: var(--size-4-2); right: var(--size-4-2); bottom: var(--size-4-2); padding: var(--size-4-2) var(--size-4-3); border-radius: var(--radius-m); background: var(--background-primary); border: 1px solid var(--background-modifier-border); color: var(--text-normal); font-size: var(--font-ui-small); pointer-events: none; }
.okit-sketch-status.is-full { border-color: var(--text-error); color: var(--text-error); }
.okit-sketch-hidden { display: none; }
`;
