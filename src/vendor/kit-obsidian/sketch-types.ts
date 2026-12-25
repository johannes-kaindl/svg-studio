// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-types.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Typen der Skizzen-Anforderung (Spec DrawPad § 6): die Naht zwischen `requestSketch` (dieses Kit, `sketch-request`) und der Kit-Fläche, die `openSketch` öffnet.
 *  `openSketch` ist der Rückfall, wenn DrawPad nicht bereit ist (die Fläche selbst baut die Etappe 3; der Wirt dahinter ist austauschbar: Modal oder Ansicht, Spec § 4.4). Der Vertrag mit DrawPad steht in
 *  `pure/drawpad-provider`. */
import type { App } from "obsidian";
import type { SketchRequest, SketchResult } from "../kit/drawpad-provider";

/** Warum das Kit die Fläche öffnet: DrawPad fehlt oder ist nicht bereit (`no-drawpad`), oder DrawPad hat geworfen oder Unsinn geliefert (`drawpad-failed`; der Fehler steht im Protokoll des Wirts). `drawpad`: DrawPad selbst öffnet die Fläche (es ist der Anbieter, kein Rückfall). */
export type OpenSketchReason = "no-drawpad" | "drawpad-failed" | "drawpad";

/** Dieselben Felder wie die Anfrage, dazu der Grund. Die Fläche liest die Stift-Einstellungen des Geräts selbst (`loadSketchDevice`) und nimmt die Startwerte aus Spec § 4.1. */
export type OpenSketchOptions = SketchRequest & { reason: OpenSketchReason };

/** Öffnet die Kit-Fläche; `null`: abgebrochen. Sie baut ihr Ergebnis mit `makeSketchResult`. Fehler als Wert oder `null`, nie ein Wurf, die Naht fängt trotzdem. */
export type OpenSketch = (app: App, opts: OpenSketchOptions) => Promise<SketchResult | null>;

/** Was der Wirt der Naht gibt (kein Global, damit der Test ohne Oberfläche läuft). */
export interface SketchHost {
  openSketch: OpenSketch;
  /** Protokoll für einen Fehler von DrawPad oder der Kit-Fläche; ohne Rückruf bleibt er still. */
  log?: (message: string, error?: unknown) => void;
}
