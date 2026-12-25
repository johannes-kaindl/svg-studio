// vendored from obsidian-kit@0.169.0, src/obsidian/prompt-images.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** prompt-images — die Bildwahl im Auftrags-Fenster (DrawPad-Brücke 6): ein Foto oder eine Skizze geht als Bild mit dem Auftrag an ein Vision-Modell.
 *
 *  Vertrag: `createPromptImages({ caller, sketchHost? })` hält EIN Bild. Der Träger baut den Speicher neben seinem Halter (er überlebt das Schließen des Fensters), gibt `images.step` als
 *  `deps.images` an `buildPromptPanel` und liest im Lauf `images.dataUrls()` für `imageMessage(text, dataUrls)` (`pure/image-message`). Der Rahmen importiert von hier nur Typen: ohne diesen
 *  Aufruf kommt nichts davon ins Bundle. Die Verbindung braucht `capability: "vision"`; ob das gewählte Modell Bilder liest, prüft dieser Baustein nicht.
 *
 *  „Skizze zeichnen“ gibt es nur mit `sketchHost` (etwa `kitSketchHost()` aus `sketch-host`; DrawPad übernimmt, wenn es bereit ist). Die Skizze wird nicht im Vault abgelegt (`save: false`),
 *  nichts hier schreibt. Ein neues Bild ersetzt das alte; „Neu“ im Fenster leert es.
 *  CSS: `PROMPT_IMAGES_CSS` in die `styles.css` kopieren (mit Skizze dazu `SKETCH_MODAL_CSS` und `SKETCH_SURFACE_CSS`). */
import { setIcon } from "obsidian";
import { pickFile } from "./file-dialog";
import { modelImage, sketchForModel, type ModelImageOptions } from "./model-image";
import type { ImageInputStep } from "./prompt-images-types";
import type { SketchHost } from "./sketch-types";

export type { ImageInputEnv, ImageInputStep, ImageInputView } from "./prompt-images-types";

export interface PromptImagesStrings {
  pick: string;
  sketch: string;
  remove: string;
  /** Alternativtext der Vorschau. */
  preview: string;
  failed: string;
}

export const PROMPT_IMAGES_STRINGS_EN: PromptImagesStrings = {
  pick: "Add image",
  sketch: "Draw sketch",
  remove: "Remove image",
  preview: "Image sent with the instruction",
  failed: "This image could not be read.",
};

export const PROMPT_IMAGES_STRINGS_DE: PromptImagesStrings = {
  pick: "Bild wählen",
  sketch: "Skizze zeichnen",
  remove: "Bild entfernen",
  preview: "Bild, das mit dem Auftrag gesendet wird",
  failed: "Dieses Bild ließ sich nicht lesen.",
};

export interface PromptImagesOptions {
  /** Plugin-ID, für die Skizzen-Anfrage. */
  caller: string;
  sketchHost?: SketchHost;
  /** Längste Seite, die an das Modell geht, und Test-Ports (`model-image`). */
  image?: ModelImageOptions;
  strings?: Partial<PromptImagesStrings>;
}

export interface PromptImages {
  /** Die Daten-URLs für den Lauf: leer oder eine. */
  dataUrls(): string[];
  clear(): void;
  /** Für `deps.images` des Rahmens. */
  step: ImageInputStep;
}

export function createPromptImages(options: PromptImagesOptions): PromptImages {
  let dataUrl: string | null = null;
  /** Zählt jedes `clear`: ein Bild, das danach erst ankommt, verfällt. */
  let epoch = 0;
  const views = new Set<() => void>();
  const set = (next: string | null): void => {
    dataUrl = next;
    for (const render of views) render();
  };
  const clear = (): void => {
    epoch++;
    set(null);
  };

  const step: ImageInputStep = (parent, env) => {
    const st = { ...(env.lang === "de" ? PROMPT_IMAGES_STRINGS_DE : PROMPT_IMAGES_STRINGS_EN), ...options.strings };
    const root = parent.createDiv({ cls: "okit-prompt-images" });
    const preview = root.createDiv({ cls: "okit-prompt-images-preview" });
    const buttons: HTMLButtonElement[] = [];
    const button = (cls: string, text: string, onClick: () => Promise<void>): void => {
      const b = root.createEl("button", { cls, text, attr: { type: "button" } });
      b.addEventListener("click", () => {
        if (env.busy()) return;
        void onClick().catch(() => { env.onError(st.failed); });
      });
      buttons.push(b);
    };

    button("okit-prompt-images-pick", st.pick, async () => {
      const at = epoch;
      const file = await pickFile(root.ownerDocument, "image/png,image/jpeg,image/webp,image/gif");
      if (file === null) return;
      const image = await modelImage(new Uint8Array(await file.arrayBuffer()), options.image);
      if (at !== epoch) return;
      if (image.ok) set(image.dataUrl);
      else env.onError(st.failed);
    });
    const host = options.sketchHost;
    if (host !== undefined) {
      button("okit-prompt-images-sketch", st.sketch, async () => {
        const at = epoch;
        const image = await sketchForModel(env.app, { caller: options.caller, save: false }, host, options.image);
        if (image === null || at !== epoch) return;
        if ("ok" in image && image.ok) set(image.dataUrl);
        else if (!("error" in image && image.error === "aborted")) env.onError(st.failed);
      });
    }

    const render = (): void => {
      preview.empty();
      preview.toggleClass("is-hidden", dataUrl === null);
      for (const b of buttons) b.disabled = env.busy();
      if (dataUrl === null) return;
      preview.createEl("img", { cls: "okit-prompt-images-thumb", attr: { src: dataUrl, alt: st.preview } });
      const remove = preview.createEl("button", { cls: "clickable-icon okit-prompt-images-remove", attr: { type: "button", "aria-label": st.remove } });
      setIcon(remove, "x");
      remove.disabled = env.busy();
      remove.addEventListener("click", () => { if (!env.busy()) clear(); });
    };
    views.add(render);
    render();

    return {
      render,
      hasImage: () => dataUrl !== null,
      clear,
      destroy: () => { views.delete(render); root.remove(); },
    };
  };

  return { dataUrls: () => (dataUrl === null ? [] : [dataUrl]), clear, step };
}

export const PROMPT_IMAGES_CSS = `
/* Bildwahl im Auftrags-Fenster (prompt-images): nur Theme-Variablen und Obsidians Größenvariablen. */
.okit-prompt-images {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--size-4-2);
}
.okit-prompt-images-preview {
  display: flex;
  flex-basis: 100%;
  align-items: flex-start;
  gap: var(--size-4-1);
}
.okit-prompt-images .is-hidden,
.okit-prompt-images-preview.is-hidden {
  display: none;
}
.okit-prompt-images-thumb {
  max-width: 100%;
  max-height: 160px;
  border: var(--border-width) solid var(--background-modifier-border);
  border-radius: var(--radius-m);
}
`;
