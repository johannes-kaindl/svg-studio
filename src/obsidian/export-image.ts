// Ein SVG (Datei oder Block) als PNG oder JPG neben seine Notiz legen. Rastern und Schreiben sind Kit-Bausteine (`rasterize-svg`: Bereiniger zuerst, der geprüfte Baum,
// Kosten- und Flächengrenze; `export-output`: freier Name, nichts wird überschrieben); hier stehen nur die Größe, die Texte und der Weg vom Ziel zum Namen.
import type { App } from "obsidian";
import { guardProblemText, t } from "../i18n/strings";
import { distinctGuardProblems } from "../core/protocol";
import type { Target } from "../vendor/kit/panel-session";
import { checkSvg } from "../vendor/kit/svg-guard";
import { vaultDirname } from "../vendor/kit/vault-path";
import { rasterizeSvg, svgIntrinsicSize } from "../vendor/kit-obsidian/rasterize-svg";
import { writeExportOutput } from "../vendor/kit-obsidian/export-output";
import { RASTER_MIME } from "../vendor/kit-obsidian/raster-canvas";
import { readTargetText } from "./read-target";

export type ImageFormat = "png" | "jpeg";

/** Die längere Seite wird mindestens so groß: ein Symbol mit `viewBox="0 0 24 24"` wäre in Originalgröße ein Bild von 24 Pixeln. Größere Bilder behalten ihre Maße.
 *  1024 und nicht mehr, weil die Kostengrenze des Bereinigers mit der Fläche wächst (bei 1024 × 1024 rund das Dreifache): was das Fenster ohne Rückfrage zeichnet, lässt sich so auch speichern. */
const MIN_LONG_SIDE = 1024;

export interface ExportImageDeps {
  app: App;
  notify: (message: string) => void;
  rasterize?: typeof rasterizeSvg;
  write?: typeof writeExportOutput;
}

/** Der Dateiname ohne Endung: bei einer Datei ihr eigener, bei einem Block der der Notiz. */
function stemOf(path: string): string {
  const file = path.slice(path.lastIndexOf("/") + 1);
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(0, dot) : file;
}

/** Wirft nie: jeder Ausgang ist eine Meldung. */
export async function exportSvgImage(d: ExportImageDeps, target: Target, format: ImageFormat): Promise<void> {
  if (target.kind !== "file" && target.kind !== "block") return;
  const text = await readTargetText(d.app, target);
  if (text === null) {
    d.notify(t("export.gone"));
    return;
  }
  const checked = checkSvg(text);
  if (!checked.ok) {
    d.notify(t("export.rejected", distinctGuardProblems(checked.problems).map((p) => guardProblemText(p)).join("; ")));
    return;
  }
  const root = checked.svg;
  const size = svgIntrinsicSize({ width: root.getAttribute("width"), height: root.getAttribute("height"), viewBox: root.getAttribute("viewBox") });
  const long = size === null ? MIN_LONG_SIDE : Math.round(Math.max(MIN_LONG_SIDE, size.width, size.height));
  const raster = await (d.rasterize ?? rasterizeSvg)(text, { format, ...(size !== null && size.height > size.width ? { height: long } : { width: long }) });
  if (!raster.ok) {
    d.notify(raster.kind === "too-large" || raster.kind === "too-costly" ? t("export.tooBig", raster.detail) : t("export.failed", raster.detail));
    return;
  }
  const written = await (d.write ?? writeExportOutput)(d.app, raster.bytes, {
    destination: "besideNote",
    baseName: stemOf(target.path),
    extension: format === "png" ? ".png" : ".jpg",
    mime: RASTER_MIME[format],
    noteDir: vaultDirname(target.path),
    customFolder: "",
    attachmentPath: "",
    fallbackName: "svg",
    ifExists: "number",
  });
  if (!written.ok) d.notify(t("export.failed", written.message));
  else if (written.destination !== "share") d.notify(t("export.done", written.path, raster.width, raster.height));
}
