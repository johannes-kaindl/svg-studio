// vendored from obsidian-kit@0.169.0, src/obsidian/model-image.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Ein Bild für ein Vision-Modell vorbereiten (DrawPad-Brücke 5 und 6): Foto oder Skizze als Daten-URL, die `imageMessage` (`pure/image-message`) in die Nachricht setzt.
 *
 *  `modelImage(bytes)` nimmt PNG, JPEG, WebP oder GIF (erkannt am Inhalt, nicht am Dateinamen). Ist die längere Seite höchstens `maxEdge`, gehen die Bytes unverändert hinaus; sonst wird verkleinert
 *  (JPEG bleibt JPEG, alles andere wird PNG). SVG nimmt der Baustein nicht an (erst rastern, `rasterize-svg`).
 *
 *  `sketchForModel(app, request, host)` fragt eine Skizze an (`requestSketch`, mit DrawPad oder der Kit-Fläche) und liefert sie samt Vorlage (`withBackground`) als Daten-URL; `null` heißt abgebrochen.
 *  Ob das gewählte Modell Bilder liest, entscheidet die Verbindung (`capability: "vision"`), nicht dieser Baustein. */
import type { App } from "obsidian";
import { binaryToDataUrl } from "../kit/data-url";
import { errorMessage } from "../kit/error-message";
import { encodeCanvas, openRasterCanvas, type RasterError, type RasterPorts } from "./raster-canvas";
import { requestSketch } from "./sketch-request";
import type { SketchHost } from "./sketch-types";
import type { SketchError, SketchRequest } from "../kit/drawpad-provider";

/** Längste Seite, die ohne Angabe an das Modell geht. */
export const MODEL_IMAGE_MAX_EDGE = 2048;

export interface ModelImagePorts extends RasterPorts {
  /** Voreinstellung `createImageBitmap`. */
  decode?: (bytes: Uint8Array) => Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }>;
}

export interface ModelImageOptions {
  maxEdge?: number;
  ports?: ModelImagePorts;
}

export interface ModelImage { ok: true; dataUrl: string; width: number; height: number }

function kindOf(b: Uint8Array): "png" | "jpg" | "gif" | "webp" | null {
  const at = (offset: number, text: string): boolean => [...text].every((c, i) => b[offset + i] === c.charCodeAt(0));
  if (at(0, "\x89PNG")) return "png";
  if (at(0, "\xff\xd8\xff")) return "jpg";
  if (at(0, "GIF8")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
  return null;
}

async function defaultDecode(bytes: Uint8Array): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

/** Wirft nie: was kein lesbares Rasterbild ist, kommt als `RasterError` zurück. */
export async function modelImage(bytes: Uint8Array, options: ModelImageOptions = {}): Promise<ModelImage | RasterError> {
  const kind = kindOf(bytes);
  if (kind === null) return { ok: false, kind: "decode-failed", detail: "modelImage: the bytes are not a PNG, JPEG, GIF or WebP image" };
  const maxEdge = options.maxEdge ?? MODEL_IMAGE_MAX_EDGE;
  const ports = options.ports ?? {};
  try {
    const image = await (ports.decode ?? defaultDecode)(bytes);
    try {
      const { width, height } = image;
      if (Math.max(width, height) <= maxEdge) return { ok: true, dataUrl: binaryToDataUrl(bytes, kind), width, height };
      const scale = maxEdge / Math.max(width, height);
      const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
      const opened = openRasterCanvas(w, h, undefined, ports);
      if (!opened.ok) return opened;
      opened.ctx.drawImage(image.source, 0, 0, w, h);
      const encoded = await encodeCanvas(opened.canvas, kind === "jpg" ? { format: "jpeg", quality: 0.9 } : { format: "png" });
      if (!encoded.ok) return encoded;
      return { ok: true, dataUrl: binaryToDataUrl(encoded.bytes, encoded.mime === "image/jpeg" ? "jpg" : "png"), width: w, height: h };
    } finally {
      image.close?.();
    }
  } catch (e) {
    return { ok: false, kind: "decode-failed", detail: `modelImage: ${errorMessage(e)}` };
  }
}

/** Eine Skizze anfragen und für das Modell vorbereiten. `null`: abgebrochen. Ein Fehler der Skizze kommt als `SketchError` zurück. */
export async function sketchForModel(app: App, request: SketchRequest, host: SketchHost, options: ModelImageOptions = {}): Promise<ModelImage | RasterError | SketchError | null> {
  const sketch = await requestSketch(app, request, host);
  if (sketch === null) return null;
  const png = await sketch.toPng({ withBackground: true });
  return png instanceof Uint8Array ? modelImage(png, options) : png;
}
