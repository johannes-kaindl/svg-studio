// vendored from obsidian-kit@0.155.0, src/apps/svg-studio/obsidian/export-pdf.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein SVG (Datei oder Block) als PDF neben seine Notiz legen. Die Seite hat genau die Maße des SVG (CSS-Längen, 96 px je Zoll), also 1:1.
// Am Desktop bleibt es Vektor: Chromiums Druck (Kit `print-to-pdf`), gemessen 2026-12-10 in Obsidian 1.15.1: Linien bekannter Länge weichen höchstens 0,04 % ab, die Seite höchstens 0,2 mm (Raster von 0,24 pt).
// Auf Mobilgeräten gibt es kein `<webview>`: dort wird gerastert (Kit `rasterize-svg`, JPEG mit 300 dpi) und das Bild in eine Seite derselben Größe gelegt (Kit `pure/pdf/writer`).
// Der Bereiniger läuft vor beiden Wegen. Gedruckt wird der geprüfte Baum als `<img>` mit Data-URL (darin führt Chromium keine Skripte aus und lädt nichts nach), nie als Markup.
import { PdfWriter } from "../../../kit/pdf/writer";
import { isDesktopPrintAvailable, printHtmlToPdf } from "../../../kit-obsidian/print-to-pdf";
import { rasterizeSvg, svgIntrinsicSize } from "../../../kit-obsidian/rasterize-svg";
import { writeExportOutput } from "../../../kit-obsidian/export-output";
import { DEFAULT_MAX_PX } from "../../../kit-obsidian/raster-canvas";
import { errorMessage } from "../../../kit/error-message";
import { splitFileName } from "../../../kit/rel-path";
import { checkSvg } from "../../../kit/svg-guard";
import { vaultDirname } from "../../../kit/vault-path";
import { distinctGuardProblems } from "../core/protocol";
import { guardProblemText, t } from "../strings";
import type { ExportImageDeps, ImageSource } from "./export-image";
import { readTargetText } from "../../../kit-obsidian/panel-accept";
import { BLOCK_LANG } from "./entry";

const MM_PER_PX = 25.4 / 96;
const PT_PER_PX = 72 / 96;
/** Eine PDF-Seite endet bei 200 Zoll je Seite. */
const MAX_PAGE_PX = 200 * 96;
const RASTER_DPI = 300;
/** Wie beim Bildexport: auch ein Symbol bekommt mindestens so viele Bildpunkte an der längeren Seite. */
const MIN_LONG_SIDE = 1024;

export interface ExportPdfDeps extends ExportImageDeps {
  /** Voreinstellung: Chromiums Druck über das Kit. */
  print?: (html: string) => Promise<Uint8Array>;
  /** Voreinstellung: `true` in der Desktop-App. */
  desktop?: () => boolean;
}

// `minBytes: 1`: eine reine Vektorzeichnung ergibt rund 1 KB und läge unter der Schwelle für leere Seiten.
const printWithKit = (html: string): Promise<Uint8Array> => printHtmlToPdf(activeDocument, html, { pageSize: "A4", printBackground: true, minBytes: 1 });

/** Das Druckdokument: eine Seite in der Größe des Bildes, ohne Rand. `overflow:hidden` nur am `html` (geht an den Viewport): am `body` schnitte er für den Fühler von `print-to-pdf`
 *  ein SVG über 1588 px Breite ab (Mitte außerhalb des body-Rahmens im 794 px breiten Druckfenster, `media: 0`, Ablehnung als leer); gemessen 2026-12-10 in chrome-headless-shell, eine Seite in beiden Fassungen. */
function printHtml(root: SVGSVGElement, width: number, height: number): string {
  const copy = root.cloneNode(true) as SVGSVGElement;
  if (copy.getAttribute("viewBox") === null) copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  const w = `${(width * MM_PER_PX).toFixed(4)}mm`;
  const h = `${(height * MM_PER_PX).toFixed(4)}mm`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:${w} ${h};margin:0}html{overflow:hidden}html,body{margin:0;padding:0}img{display:block;width:${w};height:${h}}</style></head><body><img alt="" src="${src}"></body></html>`;
}

/** Ein PDF mit dem gerasterten Bild auf einer Seite von `width` × `height` CSS-Pixeln. Wird das Bild dem Bereiniger zu teuer oder der Fläche zu groß, halbiert sich die Auflösung bis zur Mindestgröße. */
async function rasterPdf(d: ExportPdfDeps, text: string, width: number, height: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; detail: string }> {
  const long = Math.max(width, height);
  const floor = MIN_LONG_SIDE / long;
  let scale = Math.min(Math.max(RASTER_DPI / 96, floor), Math.sqrt(DEFAULT_MAX_PX / (width * height)) * 0.999);
  for (;;) {
    const raster = await (d.rasterize ?? rasterizeSvg)(text, { format: "jpeg", quality: 0.92, width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) });
    if (raster.ok) {
      const writer = new PdfWriter(width * PT_PER_PX, height * PT_PER_PX);
      writer.addPage().image(writer.addJpeg(raster.bytes, raster.width, raster.height), 0, 0, width * PT_PER_PX, height * PT_PER_PX);
      return { ok: true, bytes: writer.build() };
    }
    const smaller = scale / 2;
    if ((raster.kind !== "too-costly" && raster.kind !== "too-large") || smaller < floor) return { ok: false, detail: raster.detail };
    scale = smaller;
  }
}

/** Wirft nie: jeder Ausgang ist eine Meldung. */
export async function exportSvgPdf(d: ExportPdfDeps, target: ImageSource): Promise<void> {
  try {
    const text = await readTargetText(d.app, target, BLOCK_LANG);
    if (text === null) return d.notify(t("export.gone"));
    const checked = checkSvg(text);
    if (!checked.ok) return d.notify(t("export.pdfRejected", distinctGuardProblems(checked.problems).map((p) => guardProblemText(p)).join("; ")));
    const root = checked.svg;
    const size = svgIntrinsicSize({ width: root.getAttribute("width"), height: root.getAttribute("height"), viewBox: root.getAttribute("viewBox") });
    if (size === null) return d.notify(t("export.pdfNoSize"));
    if (Math.max(size.width, size.height) > MAX_PAGE_PX) return d.notify(t("export.pdfTooBig"));
    const vector = (d.desktop ?? isDesktopPrintAvailable)();
    let bytes: Uint8Array;
    if (vector) bytes = await (d.print ?? printWithKit)(printHtml(root, size.width, size.height));
    else {
      const made = await rasterPdf(d, text, size.width, size.height);
      if (!made.ok) return d.notify(t("export.pdfFailed", made.detail));
      bytes = made.bytes;
    }
    const written = await (d.write ?? writeExportOutput)(d.app, bytes, {
      destination: "besideNote",
      baseName: splitFileName(target.path).stem,
      extension: ".pdf",
      mime: "application/pdf",
      noteDir: vaultDirname(target.path),
      customFolder: "",
      attachmentPath: "",
      fallbackName: "svg",
      ifExists: "number",
    });
    if (!written.ok) return d.notify(t("export.pdfFailed", written.message));
    if (written.destination !== "share") d.notify(t(vector ? "export.pdfVector" : "export.pdfRaster", written.path, Math.round(size.width * MM_PER_PX), Math.round(size.height * MM_PER_PX)));
  } catch (e) {
    d.notify(t("export.pdfFailed", errorMessage(e)));
  }
}
