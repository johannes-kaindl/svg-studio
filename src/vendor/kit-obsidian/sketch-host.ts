// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-host.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sketch-host — der Standard-Port von `requestSketch`: der Kit-Rückfall öffnet das Skizzen-Fenster (`sketch-modal`). Eigene Datei, damit `sketch-request` (das `makeSketchResult` liefert, das das Fenster braucht)
 *  und `sketch-modal` einander nicht importieren. Ein Abnehmer ruft `requestSketchWithKit(app, req)`; DrawPad übernimmt, wenn es bereit ist, sonst öffnet dieses Fenster mit den Startwerten.
 *  Die erweiterten Optionen des Wirts (Callbacks, Strings) gehen als drittes Argument durch. */
import type { App } from "obsidian";
import type { SketchRequest, SketchResult } from "../kit/drawpad-provider";
import { requestSketch } from "./sketch-request";
import { openSketch, type OpenSketchModalOptions } from "./sketch-modal";
import type { SketchHost } from "./sketch-types";

/** Der Wirt der Kit-Fläche; `extra` (Strings, Callbacks, Test-Grenzen) wird jedem Aufruf beigelegt. */
export function kitSketchHost(extra: Omit<OpenSketchModalOptions, keyof SketchRequest | "reason"> = {}, log?: SketchHost["log"]): SketchHost {
  return {
    openSketch: (app, opts) => openSketch(app, { ...extra, ...opts }),
    ...(log !== undefined ? { log } : {}),
  };
}

/** `requestSketch` mit der Kit-Fläche als Rückfall. Wirft nie; `null` heißt abgebrochen. */
export function requestSketchWithKit(app: App, req: SketchRequest, extra: Omit<OpenSketchModalOptions, keyof SketchRequest | "reason"> = {}, log?: SketchHost["log"]): Promise<SketchResult | null> {
  return requestSketch(app, req, kitSketchHost(extra, log));
}
