// vendored from obsidian-kit@0.169.0, src/apps/svg-studio/obsidian/export-image.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein SVG (Datei oder Block) als PNG oder JPG neben seine Notiz legen. Rastern und Schreiben sind Kit-Bausteine (`rasterize-svg`: Bereiniger zuerst, der geprüfte Baum,
// Kosten- und Flächengrenze; `export-output`: freier Name, nichts wird überschrieben); hier stehen nur die Größe, die Texte und der Weg vom Ziel zum Namen.
import type { App } from "obsidian";
import { guardProblemText, t } from "../strings";
import { distinctGuardProblems } from "../core/protocol";
import type { Target } from "../../../kit/panel-session";
import { splitFileName } from "../../../kit/rel-path";
import { checkSvg, type SvgProblem } from "../../../kit/svg-guard";
import { vaultDirname } from "../../../kit/vault-path";
import { rasterizeSvg, svgIntrinsicSize, type SvgRasterError } from "../../../kit-obsidian/rasterize-svg";
import { writeExportOutput, type ExportOutputOptions, type ExportOutputResult } from "../../../kit-obsidian/export-output";
import { RASTER_MIME } from "../../../kit-obsidian/raster-canvas";
import { readTargetText } from "../../../kit-obsidian/panel-accept";
import { BLOCK_LANG } from "./entry";

export type ImageFormat = "png" | "jpeg";
/** Die Ziele, aus denen ein Bild werden kann. */
export type ImageSource = Extract<Target, { kind: "file" | "block" }>;

/** Die längere Seite wird mindestens so groß: ein Symbol mit `viewBox="0 0 24 24"` wäre in Originalgröße ein Bild von 24 Pixeln. Größere Bilder behalten ihre Maße.
 *  1024 und nicht mehr, weil die Kostengrenze des Bereinigers mit der Fläche wächst (bei 1024 × 1024 rund das Dreifache): was das Fenster ohne Rückfrage zeichnet, lässt sich so auch speichern. */
const MIN_LONG_SIDE = 1024;

export interface ExportImageDeps {
  app: App;
  notify: (message: string) => void;
  rasterize?: typeof rasterizeSvg;
  write?: typeof writeExportOutput;
}

/** Was ein Export vorhat, noch ohne zu zeichnen oder zu schreiben. Auch der Probelauf am CLI (`cli.ts`) steht darauf. */
export type ImagePlan =
  | { ok: true; text: string; format: ImageFormat; /** Die Länge der längeren Seite des Bildes in Pixeln. */ long: number; side: { width: number } | { height: number }; output: ExportOutputOptions }
  | { ok: false; reason: "gone" }
  | { ok: false; reason: "rejected"; problems: SvgProblem[] };

/** Text des Ziels JETZT lesen, vom Bereiniger prüfen, Größe und Namen bestimmen. Schreibt nichts. */
export async function planSvgImage(app: App, target: ImageSource, format: ImageFormat): Promise<ImagePlan> {
  const text = await readTargetText(app, target, BLOCK_LANG);
  if (text === null) return { ok: false, reason: "gone" };
  const checked = checkSvg(text);
  if (!checked.ok) return { ok: false, reason: "rejected", problems: distinctGuardProblems(checked.problems) };
  const root = checked.svg;
  const size = svgIntrinsicSize({ width: root.getAttribute("width"), height: root.getAttribute("height"), viewBox: root.getAttribute("viewBox") });
  const long = size === null ? MIN_LONG_SIDE : Math.round(Math.max(MIN_LONG_SIDE, size.width, size.height));
  return {
    ok: true,
    text,
    format,
    long,
    side: size !== null && size.height > size.width ? { height: long } : { width: long },
    output: {
      destination: "besideNote",
      // Bei einer Datei ihr eigener Name, bei einem Block der der Notiz.
      baseName: splitFileName(target.path).stem,
      extension: format === "png" ? ".png" : ".jpg",
      mime: RASTER_MIME[format],
      noteDir: vaultDirname(target.path),
      customFolder: "",
      attachmentPath: "",
      fallbackName: "svg",
      ifExists: "number",
    },
  };
}

export type ImageWritten =
  | { ok: true; written: Extract<ExportOutputResult, { ok: true }>; width: number; height: number }
  | { ok: false; step: "draw"; kind: SvgRasterError["kind"]; detail: string }
  | { ok: false; step: "write"; message: string };

/** Den Plan zeichnen und schreiben. */
export async function writeSvgImage(d: Omit<ExportImageDeps, "notify">, plan: Extract<ImagePlan, { ok: true }>): Promise<ImageWritten> {
  const raster = await (d.rasterize ?? rasterizeSvg)(plan.text, { format: plan.format, ...plan.side });
  if (!raster.ok) return { ok: false, step: "draw", kind: raster.kind, detail: raster.detail };
  const written = await (d.write ?? writeExportOutput)(d.app, raster.bytes, plan.output);
  if (!written.ok) return { ok: false, step: "write", message: written.message };
  return { ok: true, written, width: raster.width, height: raster.height };
}

/** Wirft nie: jeder Ausgang ist eine Meldung. */
export async function exportSvgImage(d: ExportImageDeps, target: Target, format: ImageFormat): Promise<void> {
  if (target.kind !== "file" && target.kind !== "block") return;
  const plan = await planSvgImage(d.app, target, format);
  if (!plan.ok) {
    d.notify(plan.reason === "gone" ? t("export.gone") : t("export.rejected", plan.problems.map((p) => guardProblemText(p)).join("; ")));
    return;
  }
  const result = await writeSvgImage(d, plan);
  if (!result.ok) {
    if (result.step === "write") d.notify(t("export.failed", result.message));
    else d.notify(result.kind === "too-large" || result.kind === "too-costly" ? t("export.tooBig", result.detail) : t("export.failed", result.detail));
    return;
  }
  if (result.written.destination !== "share") d.notify(t("export.done", result.written.path, result.width, result.height));
}
