// vendored from obsidian-kit@0.173.1, src/apps/svg-studio/obsidian/vision.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Bilder an ein Vision-Modell (DrawPad-Brücke 5 und 8, Selbstprüfung): ein Foto oder eine Skizze geht mit dem Auftrag hinaus, Striche über dem gezeigten Bild gehen als Änderungswunsch, und „Prüfen und
// verbessern“ schickt das gerasterte eigene Ergebnis. Immer mit der Fähigkeit „vision“; das Ergebnis ist wie jedes andere eine Runde, die man prüft und übernimmt.
import type { App } from "obsidian";
import { binaryToDataUrl } from "../../../kit/data-url";
import { imageMessage } from "../../../kit/image-message";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { sketchForModel } from "../../../kit-obsidian/model-image";
import type { NoticeCtx } from "../../../kit-obsidian/prompt-panel";
import { rasterizeSvg } from "../../../kit-obsidian/rasterize-svg";
import { kitSketchHost } from "../../../kit-obsidian/sketch-host";
import { scanElements, attr } from "../core/elements";
import type { SvgSession } from "../core/session";
import { t } from "../strings";
import { runSvgPrompt, type SvgRunDeps } from "./panel/run";

/** Längste Seite des Bildes, das an das Modell geht. */
const SIDE = 1024;

export interface PictureDeps {
  app: App;
  run: SvgRunDeps;
  /** Was gerade im Auftragsfeld steht (wird mit den Strichen geschickt). */
  draft: () => string;
  raster?: typeof rasterizeSvg;
  sketch?: typeof sketchForModel;
}

/** Das SVG als PNG mit `SIDE` an der längeren Seite, `null` wenn es sich nicht zeichnen lässt. Der Grund ist weiß: Modelle sehen Transparenz uneinheitlich. */
async function toPng(svg: string, raster: typeof rasterizeSvg): Promise<{ bytes: Uint8Array; width: number; height: number } | null> {
  const root = scanElements(svg).elements.find((e) => e.key === "#wurzel");
  const box = (root === undefined ? "" : attr(root, "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const tall = box.length === 4 && (box[3] ?? 0) > (box[2] ?? 0);
  const r = await raster(svg, { ...(tall ? { height: SIDE } : { width: SIDE }), background: "#ffffff" });
  return r.ok ? { bytes: r.bytes, width: r.width, height: r.height } : null;
}

/** Zwei Knöpfe unter den Hinweisen: über das Bild zeichnen, und das Bild vom Modell prüfen lassen. */
export function renderPictureActions(host: HTMLElement, ctx: NoticeCtx<SvgSession>, text: string, d: PictureDeps): void {
  const row = host.createDiv({ cls: "svg-studio-picture-actions" });
  const button = (label: string, onClick: () => Promise<void>): void => {
    const b = row.createEl("button", { text: label, attr: { type: "button" } });
    b.disabled = ctx.busy();
    b.addEventListener("click", () => {
      if (ctx.busy()) return;
      void onClick().catch(() => { ctx.setStatus("error", t("vision.failed")); });
    });
  };
  /** Ein Lauf mit Bild; nicht, wenn inzwischen ein anderes Bild im Fenster steht. */
  const send = (at: SvgSession, instruction: string, dataUrl: string): void => {
    if (ctx.busy() || ctx.session() !== at) { ctx.setStatus("error", t("vision.stale")); return; }
    ctx.run(instruction, (call) => runSvgPrompt(call, { ...d.run, images: () => [dataUrl] }));
  };

  button(t("vision.draw"), async () => {
    const at = ctx.session();
    const png = await toPng(text, d.raster ?? rasterizeSvg);
    if (png === null) { ctx.setStatus("error", t("vision.failed")); return; }
    const image = await (d.sketch ?? sketchForModel)(d.app, { caller: "svg-studio", save: false, frame: { width: png.width, height: png.height }, background: { png: png.bytes } }, kitSketchHost());
    if (image === null) return;
    if (!("ok" in image) || !image.ok) {
      if (!("error" in image && image.error === "aborted")) ctx.setStatus("error", t("vision.failed"));
      return;
    }
    const typed = d.draft().trim();
    send(at, typed === "" ? t("vision.drawDefault") : `${typed}\n\n${t("vision.drawDefault")}`, image.dataUrl);
  });
  button(t("vision.improve"), async () => {
    const at = ctx.session();
    const png = await toPng(text, d.raster ?? rasterizeSvg);
    if (png === null) { ctx.setStatus("error", t("vision.failed")); return; }
    send(at, t("vision.improveDefault"), binaryToDataUrl(png.bytes, "png"));
  });
}

/** Die Verbindung, deren erste Nutzer-Nachricht die Bilder trägt; die Rückfragen darauf bleiben Text. */
export function withImages(llm: Pick<LlmConnection, "complete" | "source">, dataUrls: readonly string[]): Pick<LlmConnection, "complete" | "source"> {
  return {
    source: () => llm.source(),
    complete: (request, handlers) => {
      const messages = request.messages ?? [];
      const first = messages.findIndex((m) => m.role === "user");
      return llm.complete({
        ...request,
        messages: messages.map((m, i) => (i === first && typeof m.content === "string" ? imageMessage(m.content, dataUrls) : m)),
      }, handlers);
    },
  };
}
