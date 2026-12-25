// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-strings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Texte der Skizzen-Fläche und des Skizzen-Fensters (EN/DE), nach dem Muster von `panel-accept-strings` (Teil-Merge über dem Standard der Sprache, UI-STANDARD § 10).
 *  Die Sprache kommt aus `lang`, sonst aus Obsidian (`readObsidianLanguage`, `pickLang`); fehlt beides, gilt Englisch. Ein ausdrückliches `undefined` überschreibt nichts.
 *  Die Farb- und Breitennamen stehen als Text am Knopf (nie nur Farbe, Johannes ist rot-grün-schwach: die Knöpfe tragen den Namen). */
import { pickLang } from "../kit/i18n";
import { readObsidianLanguage } from "./plugin-language";

export interface SketchStrings {
  title: string;
  toolbarLabel: string;
  pen: string;
  eraser: string;
  colorBlack: string;
  colorBlue: string;
  colorRed: string;
  widthThin: string;
  widthMedium: string;
  widthThick: string;
  colorGroup: string;
  widthGroup: string;
  undo: string;
  redo: string;
  done: string;
  discard: string;
  /** `aria-label` der Zeichenfläche; `n` = Zahl der Striche. */
  canvasLabel: (n: number) => string;
  /** Statuszeile ab 90 % des Platzes. */
  almostFull: string;
  /** Statuszeile, wenn ein Strich nicht mehr hineinpasst (er wurde zurückgenommen). */
  full: string;
  /** Statuszeile der Fläche, wenn die Vorlage (der Hintergrund) abgelehnt wurde. */
  backgroundRejected: string;
  /** Statuszeile des Fensters: Zustand der Datei. */
  statusEmpty: string;
  statusUnsaved: string;
  statusSaved: string;
  statusSaving: string;
  statusNotSaved: string;
  discardTitle: string;
  discardMessage: string;
  discardConfirm: string;
  discardCancel: string;
  /** Datei, die nicht von DrawPad stammt oder verändert wurde: es wird nicht darauf weitergezeichnet. */
  foreignFile: string;
  saveFailed: string;
  /** Die Datei wurde während der Sitzung anderswo geändert oder ersetzt: der Stand liegt als neue Datei (`path`). */
  changedElsewhere: (path: string) => string;
  /** Der gewählte Ordner (`folder`) ließ sich nicht benutzen; die Datei liegt stattdessen unter `path`. */
  folderUnusable: (folder: string, path: string) => string;
  keptChangedElsewhere: (path: string) => string;
}

export type SketchStringsOverride = Partial<SketchStrings> & { lang?: "en" | "de" };

export const SKETCH_STRINGS_EN: SketchStrings = {
  title: "Sketch",
  toolbarLabel: "Sketch tools",
  pen: "Pen",
  eraser: "Eraser",
  colorBlack: "Black",
  colorBlue: "Blue",
  colorRed: "Red",
  widthThin: "Thin",
  widthMedium: "Medium",
  widthThick: "Thick",
  colorGroup: "Colour",
  widthGroup: "Line width",
  undo: "Undo",
  redo: "Redo",
  done: "Done",
  discard: "Discard",
  canvasLabel: (n) => `Drawing area, ${n} ${n === 1 ? "stroke" : "strokes"}`,
  almostFull: "Sketch almost full",
  full: "Sketch full — this stroke no longer fits. Save with “Done” and start a new sketch.",
  backgroundRejected: "Template too large or not allowed — it is not shown.",
  statusEmpty: "Empty",
  statusUnsaved: "Not saved yet",
  statusSaved: "Saved",
  statusSaving: "Saving…",
  statusNotSaved: "Not saved",
  discardTitle: "Discard sketch?",
  discardMessage: "The changes since opening are lost.",
  discardConfirm: "Discard",
  discardCancel: "Keep drawing",
  foreignFile: "This file was not written by DrawPad or was changed since. It is not drawn on; it can serve as a template.",
  saveFailed: "The sketch could not be saved.",
  folderUnusable: (folder, path) => `The folder "${folder}" can’t be used, so the sketch was saved as ${path}`,
  changedElsewhere: (path) => `The sketch was changed elsewhere in the meantime. Your version is saved as a new file: ${path}`,
  keptChangedElsewhere: (path) => `The sketch was changed elsewhere in the meantime, so it is kept: ${path}`,
};

export const SKETCH_STRINGS_DE: SketchStrings = {
  title: "Skizze",
  toolbarLabel: "Skizzen-Werkzeuge",
  pen: "Stift",
  eraser: "Radierer",
  colorBlack: "Schwarz",
  colorBlue: "Blau",
  colorRed: "Rot",
  widthThin: "Dünn",
  widthMedium: "Mittel",
  widthThick: "Dick",
  colorGroup: "Farbe",
  widthGroup: "Strichbreite",
  undo: "Rückgängig",
  redo: "Wiederholen",
  done: "Fertig",
  discard: "Verwerfen",
  canvasLabel: (n) => `Zeichenfläche, ${n} ${n === 1 ? "Strich" : "Striche"}`,
  almostFull: "Skizze fast voll",
  full: "Skizze voll — dieser Strich passt nicht mehr hinein. Mit „Fertig“ speichern und eine neue Skizze beginnen.",
  backgroundRejected: "Vorlage zu groß oder nicht zulässig — sie wird nicht angezeigt.",
  statusEmpty: "Leer",
  statusUnsaved: "Noch nicht gespeichert",
  statusSaved: "Gespeichert",
  statusSaving: "Speichert …",
  statusNotSaved: "Nicht gespeichert",
  discardTitle: "Skizze verwerfen?",
  discardMessage: "Die Änderungen seit dem Öffnen gehen verloren.",
  discardConfirm: "Verwerfen",
  discardCancel: "Weiterzeichnen",
  foreignFile: "Diese Datei stammt nicht von DrawPad oder wurde seither verändert. Es wird nicht darauf weitergezeichnet; sie kann als Vorlage dienen.",
  saveFailed: "Die Skizze konnte nicht gespeichert werden.",
  folderUnusable: (folder, path) => `Der Ordner „${folder}“ lässt sich nicht benutzen, die Skizze liegt als ${path}`,
  changedElsewhere: (path) => `Die Skizze wurde inzwischen anderswo geändert — dein Stand liegt als neue Datei: ${path}`,
  keptChangedElsewhere: (path) => `Die Skizze wurde inzwischen anderswo geändert und bleibt deshalb erhalten: ${path}`,
};

/** Grundsprache aus `lang`, sonst Obsidians; Feld für Feld von `override` überlagert. */
export function resolveSketchStrings(override?: SketchStringsOverride): SketchStrings {
  const lang = override?.lang ?? pickLang(readObsidianLanguage());
  const base = lang === "de" ? SKETCH_STRINGS_DE : SKETCH_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<SketchStrings>) };
}
