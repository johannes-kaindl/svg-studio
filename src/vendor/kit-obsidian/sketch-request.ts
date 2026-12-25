// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-request.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Skizze anfordern (Spec DrawPad § 6, Weiche 6): `requestSketch(app, req, host)` ist der EINE Aufruf für Abnehmer. Ist DrawPad installiert und bereit (`readDrawPadApi`), übernimmt es mit den Stift-Einstellungen
 *  und der Dateiablage des Nutzers; sonst öffnet das Kit dieselbe Fläche (`host.openSketch`, Typ `OpenSketch` in `sketch-types`) mit den Startwerten. Kein Abnehmer hängt von DrawPad ab (Muster
 *  `safeFileName` und `filename-sanitizer`); die gerätelokale Finger-Einstellung gilt in beiden Wegen (`sketch-device`).
 *
 *  **Nie ein Wurf an den Abnehmer.** Wirft DrawPad, liefert es etwas ohne die Form von `isSketchResult`, oder wirft die Kit-Fläche, wird der Fehler über `host.log` protokolliert; bei DrawPad folgt der Rückfall auf
 *  das Kit (`reason: "drawpad-failed"`), beim Kit endet der Aufruf mit `null`, was für den Abnehmer „abgebrochen“ heißt. `null` von DrawPad selbst ist der Abbruch des Nutzers und KEIN Anlass zum Rückfall;
 *  ebenso ein abgebrochenes `signal` (vor dem Aufruf oder danach): der Aufruf wartet auf DrawPad nur bis zum Abbruch (`null`), auch wenn DrawPad hängt; ebenso `toPng` des Ergebnisses (`SketchError` `aborted`). Ein Ergebnis von DrawPad wird geprüft
 *  und gehüllt: sein `svg` muss als `drawpad/1` lesbar sein (sonst Rückfall auf die Kit-Fläche mit Protokoll), `file` nur, wenn es im Vault eine SVG-Datei ist; `toPng` wirft dann nie, ein Wurf oder eine falsche Rückgabe wird ein `SketchError` (`failed`).
 *
 *  **`makeSketchResult(svg, file?, frame?, extras?)`** baut das Ergebnis für die Kit-Fläche (und Tests). `toPng` rastert über `rasterizeSvg` mit den Wächter-Optionen von `sketchGuardOptions(svg)` (nur für eine
 *  Datei, die `writeSketchSvg` selbst geschrieben hat, gelten die größeren Grenzen); ohne Größenangabe die des Rahmens, sonst des `viewBox`; mit Papier. `withBackground: true` legt die Vorlage der Anfrage
 *  (`extras.background`) unter die Striche: das Papier entfällt dafür (sonst deckte es sie zu), eine SVG-Vorlage wird gerastert (strenger Wächter, `rasterizeSvg`). **Lage:** ohne Rahmen liegt die Vorlage wie in der Fläche mit Ursprung (0, 0) der Welt in Eigengröße (Maßstab des PNG zum `viewBox` der Striche),
 *  mit Rahmen wird sie hineingepasst (Seitenverhältnis, zentriert); `opacity` (Standard 1) deckt nur die Vorlage. Die Vorlage steht nie in der Datei. Ohne Vorlage in den `extras` ist `withBackground` wirkungslos. Fehler als Wert. */
import { TFile, type App } from "obsidian";
import { readSketchSvg, sketchGuardOptions, writeSketchSvg, type SketchFrame } from "../kit/sketch-svg";
import { errorMessage } from "../kit/error-message";
import { isSketchError, isSketchResult, type SketchBackground, type SketchError, type SketchFileRef, type SketchPngOptions, type SketchRequest, type SketchResult } from "../kit/drawpad-provider";
import { readDrawPadApi } from "./capability-apis";
import { rasterizeSvg, type RasterizeSvgOptions, type RasterizeSvgResult } from "./rasterize-svg";
import { DEFAULT_MAX_PX, encodeCanvas, openRasterCanvas, type RasterError, type RasterPorts } from "./raster-canvas";
import type { OpenSketchReason, SketchHost } from "./sketch-types";

/** Ein entschlüsseltes Bild samt Maßen (für das Unterlegen der Vorlage). */
export interface DecodedImage { source: CanvasImageSource; width: number; height: number }

/** Einspielbare Teile von `toPng`, damit der Test ohne Browser läuft; die Voreinstellung sind `rasterizeSvg` und `createImageBitmap`. */
export interface SketchPngPorts extends RasterPorts {
  rasterize?: (svg: string, opts: RasterizeSvgOptions) => Promise<RasterizeSvgResult>;
  /** PNG-Bytes zu einem zeichenbaren Bild. Wirft bei Bytes, die sich nicht entschlüsseln lassen. */
  decodePng?: (bytes: Uint8Array) => Promise<DecodedImage>;
}

export interface MakeSketchResultExtras {
  /** Die Vorlage der Anfrage, nur für `toPng({ withBackground: true })`. */
  background?: SketchBackground;
  ports?: SketchPngPorts;
}

const failed = (error: SketchError["error"], message: string): SketchError => ({ error, message });
const fromRaster = (r: RasterError): SketchError => ({ error: r.kind, message: r.detail });

async function defaultDecodePng(bytes: Uint8Array): Promise<DecodedImage> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }));
  return { source: bitmap, width: bitmap.width, height: bitmap.height };
}

const clamp01 = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1);

/** Die Striche über der Vorlage als ein PNG; siehe den Kopf. */
async function pngOverBackground(svg: string, size: RasterizeSvgOptions, bg: SketchBackground, ports: SketchPngPorts): Promise<Uint8Array | SketchError> {
  const rasterize = ports.rasterize ?? rasterizeSvg;
  const read = readSketchSvg(svg);
  if (!read.ok) return failed("unsupported", `withBackground needs a drawpad/1 file to leave out the paper (${read.error.kind}: ${read.error.detail})`);
  const bare = writeSketchSvg({ ...read.document, paper: null });
  if (!bare.ok) return failed("failed", `the sketch could not be written without paper (${bare.error.kind}: ${bare.error.detail})`);
  const strokes = await rasterize(bare.svg, { ...size, guard: sketchGuardOptions(bare.svg) });
  if (!strokes.ok) return fromRaster(strokes);
  // Ohne Rahmen zeichnet die Fläche die Vorlage in Weltkoordinaten ab (0, 0) in Eigengröße (`sketch-surface`); das PNG zeigt den `viewBox` der Striche. Dieselbe Lage: Ursprung (0, 0) der Welt und Maßstab
  // „Bildpunkte je Weltpunkt“ des PNG. Mit Rahmen ist das PNG der Rahmen, und die Vorlage wird wie in der Fläche hineingepasst.
  const viewBox = read.document.frame === null ? /viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/.exec(bare.svg) : null;
  const vb = viewBox === null ? null : { x: Number(viewBox[1]), y: Number(viewBox[2]), w: Number(viewBox[3]), h: Number(viewBox[4]) };
  let under: Uint8Array;
  if (bg.svg !== undefined) {
    const t = await rasterize(bg.svg, vb !== null ? {} : { width: strokes.width, height: strokes.height });
    if (!t.ok) return fromRaster(t);
    under = t.bytes;
  } else if (bg.png !== undefined) under = bg.png;
  else return failed("unsupported", "the background has neither svg nor png");
  const decode = ports.decodePng ?? defaultDecodePng;
  let a: DecodedImage;
  let b: DecodedImage;
  try { a = await decode(under); b = await decode(strokes.bytes); }
  catch (e) { return failed("decode-failed", `the background could not be decoded: ${errorMessage(e)}`); }
  const open = openRasterCanvas(strokes.width, strokes.height, DEFAULT_MAX_PX, ports);
  if (!open.ok) return fromRaster(open);
  const { ctx } = open;
  ctx.globalAlpha = clamp01(bg.opacity);
  if (vb !== null && vb.w > 0 && vb.h > 0) {
    const sx = strokes.width / vb.w;
    const sy = strokes.height / vb.h;
    const { width, height } = a;
    // Eine SVG-Vorlage in Eigengröße würde beim Hochskalieren unscharf: in Zielgröße neu rastern. Scheitert das (Grenzen), bleibt die erste Fassung.
    if (bg.svg !== undefined && (sx > 1 || sy > 1)) {
      const again = await rasterize(bg.svg, { width: Math.ceil(width * sx), height: Math.ceil(height * sy) });
      if (again.ok) { try { a = await decode(again.bytes); } catch { /* die erste Fassung */ } }
    }
    ctx.drawImage(a.source, -vb.x * sx, -vb.y * sy, width * sx, height * sy);
  } else {
    const k = Math.min(strokes.width / a.width, strokes.height / a.height);
    ctx.drawImage(a.source, (strokes.width - a.width * k) / 2, (strokes.height - a.height * k) / 2, a.width * k, a.height * k);
  }
  ctx.globalAlpha = 1;
  ctx.drawImage(b.source, 0, 0, strokes.width, strokes.height);
  const out = await encodeCanvas(open.canvas, { format: "png" });
  return out.ok ? out.bytes : fromRaster(out);
}

/** Das Ergebnis einer Skizze für die Kit-Fläche; siehe den Kopf. Wirft nie. */
export function makeSketchResult(svg: string, file?: SketchFileRef, frame?: { width: number; height: number } | SketchFrame, extras: MakeSketchResultExtras = {}): SketchResult {
  const ports = extras.ports ?? {};
  const result: SketchResult = {
    svg,
    ...(file !== undefined ? { file } : {}),
    async toPng(o: SketchPngOptions = {}): Promise<Uint8Array | SketchError> {
      try {
        const noSize = o.width === undefined && o.height === undefined;
        const size: RasterizeSvgOptions = noSize && frame !== undefined
          ? { width: Math.max(1, Math.round(frame.width)), height: Math.max(1, Math.round(frame.height)) }
          : { ...(o.width !== undefined ? { width: o.width } : {}), ...(o.height !== undefined ? { height: o.height } : {}) };
        const bg = extras.background;
        if (o.withBackground === true && bg !== undefined && (bg.svg !== undefined || bg.png !== undefined)) return await pngOverBackground(svg, size, bg, ports);
        const r = await (ports.rasterize ?? rasterizeSvg)(svg, { ...size, guard: sketchGuardOptions(svg) });
        return r.ok ? r.bytes : fromRaster(r);
      } catch (e) {
        return failed("failed", `toPng failed: ${errorMessage(e)}`);
      }
    },
  };
  return result;
}

const ABORTED = Symbol("aborted");

/** Wartet auf `p` oder auf den Abbruch des `signal`, je nachdem, was zuerst kommt. Ein hängendes DrawPad hält den Abnehmer nie über `abort()` hinaus fest. Der Listener wird in jedem Fall wieder abgemeldet. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal | undefined): Promise<T | typeof ABORTED> {
  if (signal === undefined) return p;
  if (signal.aborted) { p.catch(() => undefined); return Promise.resolve(ABORTED); }   // eine spätere Ablehnung des Anbieters ist kein offener Fehler
  return new Promise<T | typeof ABORTED>((resolve, reject) => {
    const onAbort = (): void => { resolve(ABORTED); };
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => { signal.removeEventListener("abort", onAbort); resolve(v); },
      (e: unknown) => { signal.removeEventListener("abort", onAbort); reject(e instanceof Error ? e : new Error(String(e))); },
    );
  });
}

/** Ein Ergebnis von DrawPad, geprüft und gehüllt: `svg` muss als `drawpad/1` lesbar sein (sonst `null`, der Aufruf fällt auf die Kit-Fläche zurück: ein Anbieter kann Skript oder ein fremdes Bild liefern), `file`
 *  nur, wenn der Pfad im Vault eine SVG-Datei ist (sonst ohne `file`; ein Pfad wie `../../.obsidian/…` kommt nie beim Abnehmer an), und `toPng` wirft nie, hängt nicht über den Abbruch hinaus und liefert nur
 *  Bytes oder einen `SketchError`. */
function wrapForeign(app: App, r: SketchResult, signal: AbortSignal | undefined): SketchResult | null {
  if (!readSketchSvg(r.svg).ok) return null;
  const f = r.file !== undefined ? app.vault.getAbstractFileByPath(r.file.path) : null;
  const file = f instanceof TFile && /\.svg$/i.test(f.path) ? { path: f.path } : undefined;
  return {
    svg: r.svg,
    ...(file !== undefined ? { file } : {}),
    async toPng(o?: SketchPngOptions): Promise<Uint8Array | SketchError> {
      try {
        const out: unknown = await raceAbort(Promise.resolve(r.toPng(o)), signal);
        if (out === ABORTED) return failed("aborted", "the request was aborted");
        if (out instanceof Uint8Array || isSketchError(out)) return out;
        return failed("failed", "DrawPad answered toPng with neither bytes nor an error value");
      } catch (e) {
        return failed("failed", `DrawPad's toPng threw: ${errorMessage(e)}`);
      }
    },
  };
}

/** Skizze anfordern; siehe den Kopf. `null`: abgebrochen (oder die Kit-Fläche ist gescheitert, dann steht der Fehler im Protokoll). Wirft nie. */
export async function requestSketch(app: App, req: SketchRequest, host: SketchHost): Promise<SketchResult | null> {
  const log = (message: string, error?: unknown): void => { try { host.log?.(message, error); } catch { /* ein Protokoll darf den Aufruf nicht stören */ } };
  const aborted = (): boolean => req.signal?.aborted === true;
  if (aborted()) return null;
  let reason: OpenSketchReason = "no-drawpad";
  const api = readDrawPadApi(app);
  if (api !== null) {
    try {
      const r: unknown = await raceAbort(Promise.resolve(api.requestSketch(req)), req.signal);
      if (r === ABORTED || r === null) return null;
      if (isSketchResult(r)) {
        const wrapped = wrapForeign(app, r, req.signal);
        if (wrapped !== null) return wrapped;
        reason = "drawpad-failed";
        log("requestSketch: DrawPad's svg is not a readable drawpad/1 file; falling back to the kit surface");
      } else {
        reason = "drawpad-failed";
        log("requestSketch: DrawPad answered with something that is no SketchResult; falling back to the kit surface");
      }
    } catch (e) {
      if (aborted()) return null;
      reason = "drawpad-failed";
      log("requestSketch: DrawPad threw; falling back to the kit surface", e);
    }
  }
  if (aborted()) return null;
  try {
    const kit: unknown = await host.openSketch(app, { ...req, reason });
    if (kit === null) return null;
    if (isSketchResult(kit)) return kit;
    log("requestSketch: the kit surface answered with something that is no SketchResult");
    return null;
  } catch (e) {
    log("requestSketch: the kit surface failed", e);
    return null;
  }
}
