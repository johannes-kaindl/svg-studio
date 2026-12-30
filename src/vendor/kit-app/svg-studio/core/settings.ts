// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/core/settings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einstellungen des Plugins. Pure.
// `loadSettings` liest, was in `data.json` steht, und gibt Vorgaben für alles Fehlende oder Ungültige; unbekannte Schlüssel melden sich in `dropped`
// (das Plugin schreibt sie beim nächsten Speichern nicht zurück, sagt es aber nicht still: der Aufrufer darf sie loggen).
import { isHexColor } from "../../../kit/css-color";
import type { SvgBackground } from "./background-fill";
import { DEFAULT_BACKGROUND, sanitizeBackground, type BackgroundState } from "./background";
import { defaultLlmSettings, loadLlmSettings, type LlmSettings } from "../../../kit/llm-settings";
import { isPlainObject as isRecord } from "../../../kit/settings_schema";

/** Welcher Weg beim neuen SVG der Hauptknopf ist; beide Wege bleiben als Knöpfe. Ein gespeichertes `"ask"` (bis 0.1.5 „Jedes Mal fragen“) gilt als `"file"`. */
export type AcceptAs = "file" | "block";

export interface SvgStudioSettings {
  acceptAs: AcceptAs;
  /** Eintrag in der Statusleiste, solange ein Lauf ohne Fenster läuft oder sein Ergebnis wartet (Kit `prompt-panel-host`). */
  showStatusBar: boolean;
  /** Notausschalter „SVG in Notizen automatisch anzeigen“: aus, zeigt ein Block erst nach Klick sein Bild (ein SVG, das Obsidian einfriert, lässt sich so lösen). */
  autoShow: boolean;
  background: BackgroundState;
  /** Den Vorschau-Hintergrund (`background`) auch hinter die SVG-Bilder in Notizen legen; nur Anzeige. */
  noteBackground: boolean;
  /** Kontur in der Textfarbe des Themes um Bilder ohne eigene Fläche in Notizen (hell: Schatten, dunkel: Schein); nur Anzeige. */
  noteOutline: boolean;
  /** Fläche, die das Plugin in neu erzeugte Bilder einsetzt (`background-fill`); der Vorschau-Hintergrund steht nie im Bild. */
  svgBackground: SvgBackground;
  /** Freie Stilvorgaben (Farben, Strichstärken, Schrift); nur bei Inhalt an Erzeugen und Verfeinern angehängt, die gemessenen Grundtexte bleiben unberührt. */
  styleHints: string;
  /** Auftrags-Verlauf (Kit `prompt-history`): Ordner im Vault (leer = Vorgabe) und Anzahl; 0 = aus, dann wird nichts geschrieben. */
  historyFolder: string;
  historyKeep: number;
  /** Die LLM-Anbindung (Kit `createLlmConnection`): lokale Endpunkt-Zeilen (Schlüssel liegen im Schlüsselbund, nie hier), die Wahl bei einem Endpunkt-Manager und die Anfrage-Einstellungen (Denkstufe, Überschreibungen). */
  llm: LlmSettings;
}

/** Kennung der Läufe mit Bild in `llm.functions` („Modell je Funktion“). */
export const FUNCTION_IMAGE = "image";

/** Mehr hält die Anfrage nicht aus, ohne das Bild zu verdrängen. */
export const STYLE_HINTS_MAX = 2000;

export const DEFAULT_SETTINGS: SvgStudioSettings = {
  // Datei, nicht Codeblock (3d-codeblocks: umgekehrt, bewusst; Einstellungs-Spec E9): Obsidian zeigt eine SVG-Datei auch ohne dieses Plugin an, der Hauptweg legt also eine Datei an.
  acceptAs: "file",
  showStatusBar: true,
  autoShow: true,
  background: { ...DEFAULT_BACKGROUND },
  noteBackground: false,
  noteOutline: false,
  svgBackground: "none",
  styleHints: "",
  historyFolder: "",
  historyKeep: 50,
  llm: defaultLlmSettings({ defaultEndpoints: [] }),
};

// Eigener Lader statt `validateSettings` (code-kit): er nennt jeden verworfenen Wert (`dropped`), das leistet `validateSettings` nicht.
export function loadSettings(raw: unknown): { settings: SvgStudioSettings; dropped: string[] } {
  const dropped: string[] = [];
  const src = isRecord(raw) ? raw : {};
  for (const k of Object.keys(src)) if (!(k in DEFAULT_SETTINGS)) dropped.push(k);

  // „ask“ gab es bis 0.1.5; der Rahmen hat dafür zwei Knöpfe, der Wert gilt als der Standard und wird nicht als verworfen gemeldet.
  const acceptAs: AcceptAs = src.acceptAs === "block" ? "block" : src.acceptAs === "file" || src.acceptAs === "ask" ? "file" : DEFAULT_SETTINGS.acceptAs;
  if ("acceptAs" in src && src.acceptAs !== "ask" && acceptAs !== src.acceptAs) dropped.push("acceptAs");

  const showStatusBar = typeof src.showStatusBar === "boolean" ? src.showStatusBar : DEFAULT_SETTINGS.showStatusBar;
  if ("showStatusBar" in src && typeof src.showStatusBar !== "boolean") dropped.push("showStatusBar");

  const autoShow = typeof src.autoShow === "boolean" ? src.autoShow : DEFAULT_SETTINGS.autoShow;
  if ("autoShow" in src && typeof src.autoShow !== "boolean") dropped.push("autoShow");

  const rawBackground = isRecord(src.background) ? src.background : {};
  if (typeof rawBackground.hex === "string" && !isHexColor(rawBackground.hex)) dropped.push("background.hex");
  const background: BackgroundState = sanitizeBackground(rawBackground);

  const noteBackground = typeof src.noteBackground === "boolean" ? src.noteBackground : DEFAULT_SETTINGS.noteBackground;
  if ("noteBackground" in src && typeof src.noteBackground !== "boolean") dropped.push("noteBackground");
  const noteOutline = typeof src.noteOutline === "boolean" ? src.noteOutline : DEFAULT_SETTINGS.noteOutline;
  if ("noteOutline" in src && typeof src.noteOutline !== "boolean") dropped.push("noteOutline");

  const svgBackground: SvgBackground = src.svgBackground === "white" ? "white" : DEFAULT_SETTINGS.svgBackground;
  if ("svgBackground" in src && src.svgBackground !== svgBackground) dropped.push("svgBackground");

  const styleHints = typeof src.styleHints === "string" ? src.styleHints.slice(0, STYLE_HINTS_MAX) : DEFAULT_SETTINGS.styleHints;
  if ("styleHints" in src && typeof src.styleHints !== "string") dropped.push("styleHints");

  const historyFolder = typeof src.historyFolder === "string" ? src.historyFolder : DEFAULT_SETTINGS.historyFolder;
  if ("historyFolder" in src && typeof src.historyFolder !== "string") dropped.push("historyFolder");
  const historyKeep = typeof src.historyKeep === "number" && Number.isInteger(src.historyKeep) && src.historyKeep >= 0 && src.historyKeep <= 500 ? src.historyKeep : "historyKeep" in src ? 0 : DEFAULT_SETTINGS.historyKeep;
  if ("historyKeep" in src && src.historyKeep !== historyKeep) dropped.push("historyKeep");

  const l = isRecord(src.llm) ? src.llm : {};
  // `functions` (Modell je Funktion) fehlt in den Vorgaben, solange nichts gewählt ist.
  for (const k of Object.keys(l)) if (k !== "functions" && !(k in DEFAULT_SETTINGS.llm)) dropped.push(`llm.${k}`);
  // Ohne eigenen Endpunkt läuft das Plugin über den Endpoint Manager: die Vorgabe der Liste ist leer (Kit `llm-settings`).
  const read = loadLlmSettings(l, {}, { defaultEndpoints: [] });
  for (const d of read.dropped) dropped.push(`llm.${d}`);
  return { settings: { acceptAs, showStatusBar, autoShow, background, noteBackground, noteOutline, svgBackground, styleHints, historyFolder, historyKeep, llm: read.llm }, dropped };
}
