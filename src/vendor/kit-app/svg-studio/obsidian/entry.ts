// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/obsidian/entry.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einstiege (Spec § 7.1): welche Stelle meint der Nutzer, wenn er „SVG bearbeiten“ wählt? Die aktive `.svg`-Datei; sonst im Quellmodus der Block am
// Cursor oder die `![[….svg]]`-Einbettung am Cursor. Im Lesemodus gibt es keinen Cursor (und `view.editor` zeigt dort nicht den angezeigten Puffer):
// dort ist die Antwort `null`, der Weg läuft über den Knopf am Block bzw. an der Einbettung.
import { TFile, type App, type Plugin } from "obsidian";
import type { Target } from "../../../kit/panel-session";
import type { BlockTarget } from "../../../kit-obsidian/panel-accept";
import { findFenceAt } from "../../../kit/fences";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { t } from "../strings";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";

export const BLOCK_LANG = "svg-studio";

const EMBED = /!\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g;

function isSvg(file: unknown): file is TFile {
  return file instanceof TFile && file.extension.toLowerCase() === "svg";
}

export function fileTarget(file: TFile): Target {
  return { kind: "file", path: file.path, label: file.name };
}

export function targetFromContext(app: App): Target | null {
  const active = app.workspace.getActiveFile();
  if (isSvg(active)) return fileTarget(active);
  // Auch mit Fokus in der Seitenleiste gemeint ist die Notiz daneben (Kit `mainMarkdownView`; `editor` gibt es nur im Bearbeiten-Modus).
  const main = mainMarkdownView(app);
  if (!main?.editor) return null;
  const note = main.file;
  const editor = main.editor;
  const cursor = editor.getCursor();
  const fence = findFenceAt(editor.getValue(), cursor.line);
  if (fence !== null && fence.lang === BLOCK_LANG) {
    const block: BlockTarget = { kind: "block", path: note.path, lineStart: fence.openLine, lineEnd: fence.closeLine, label: `${note.basename}:${String(fence.openLine + 1)}`, body: fence.body, seen: editor.getValue() };
    return block;
  }
  const line = editor.getLine(cursor.line);
  for (const m of line.matchAll(EMBED)) {
    const from = m.index;
    if (cursor.ch < from || cursor.ch > from + m[0].length) continue;
    // Kit `resolveLinkTarget` auf den ganzen Link (wie der Einbettungsknopf in `main.ts`), nicht auf eine eigene Zerlegung.
    const r = resolveLinkTarget(app, m[0], note.path, { extensions: ["svg"] });
    if (r.ok && isSvg(r.file)) return fileTarget(r.file);
  }
  return null;
}

/** „SVG bearbeiten“ und die drei Exportwege im Kontextmenü einer `.svg`-Datei (Dateiexplorer, Tab). */
export function registerFileMenu(plugin: Plugin, onEdit: (file: TFile) => void, onExport: (file: TFile, format: "png" | "jpeg" | "pdf") => void): void {
  plugin.registerEvent(
    plugin.app.workspace.on("file-menu", (menu, file) => {
      if (!isSvg(file)) return;
      menu.addItem((item) => item.setTitle(t("menu.edit")).setIcon("pencil").onClick(() => { onEdit(file); }));
      menu.addItem((item) => item.setTitle(t("menu.exportPng")).setIcon("image-down").onClick(() => { onExport(file, "png"); }));
      menu.addItem((item) => item.setTitle(t("menu.exportJpg")).setIcon("image-down").onClick(() => { onExport(file, "jpeg"); }));
      menu.addItem((item) => item.setTitle(t("menu.exportPdf")).setIcon("file-down").onClick(() => { onExport(file, "pdf"); }));
    }),
  );
}
