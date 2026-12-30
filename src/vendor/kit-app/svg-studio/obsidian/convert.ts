// vendored from obsidian-kit@0.172.0, src/apps/svg-studio/obsidian/convert.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Zwei Befehle (gemeldet 2026-12-23): eine eingebettete SVG-Datei in einen ```svg-studio-Block umwandeln und umgekehrt, beides an derselben Stelle der Notiz.
// Geschrieben wird immer zuerst, gelöscht nur danach und nur nach Rückfrage: die Datei geht nach der Einstellung „Gelöschte Dateien“ von Obsidian weg (`fileManager.trashFile`), und nur, wenn KEINE andere
// Stelle im Vault (Notizen, Canvas-Karten, weitere Vorkommen in dieser Notiz) noch auf sie zeigt.
import { TFile, type App, type Editor, type MarkdownView } from "obsidian";
import { editConfirmed } from "../../../kit/edit-confirmed";
import { readNoteText } from "../../../kit/note-edit";
import { errorMessage } from "../../../kit/error-message";
import { replaceLinesIfUnchanged } from "../../../kit/fence-body";
import { findFenceAt, wrapInFence } from "../../../kit/fences";
import { slugify } from "../../../kit/slug";
import type { checkSvg } from "../../../kit/svg-guard";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { NoteNotSavedError } from "../../../kit-obsidian/edit-note";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { saveSeen } from "../../../kit-obsidian/note-settled";
import { createAttachmentFile } from "../../../kit-obsidian/panel-accept";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { quietMarks, unquietMarks } from "../../../kit/quiet-marks";
import { distinctGuardProblems } from "../core/protocol";
import { guardProblemText, t } from "../strings";
import { fileNameFor } from "./accept";
import { BLOCK_LANG } from "./entry";

export interface ConvertDeps {
  app: App;
  guard: typeof checkSvg;
  notify: (message: string) => void;
  confirm?: typeof confirmAction;
}

interface Here { note: TFile; editor: Editor; view: MarkdownView }

/** Nach einem `await`: zeigt der Editor noch dieselbe Notiz? Das Blatt kann inzwischen eine andere tragen, deren Zeile zufällig gleich lautet. */
const stillOn = (h: Here): boolean => h.view.file === h.note;

type Swapped = { ok: true } | { ok: false; why: "closed" } | { ok: false; why: "moved" } | { ok: false; why: "error"; message: string };

/** Tauscht die Zeilen `from` bis `to`, solange dort noch `was` steht, über den gemeinsamen Schreibweg: Er wartet, bis Obsidian die Notiz geladen und gesichert hat, und sichert danach. `ok` heißt, die
 *  Änderung steht in der Notiz auf der Platte. In der Leseansicht oder nach einem Wechsel wird nichts geschrieben. */
async function swapLines(app: App, h: Here, from: number, to: number, was: string, by: string): Promise<Swapped> {
  if (!stillOn(h) || h.view.getMode() !== "source") return { ok: false, why: "closed" };
  const r = await editConfirmed(obsidianWritePorts(app), h.note.path, (text) => {
    const next = replaceLinesIfUnchanged(text, from, to, was, by);
    return { outcome: next !== null, next };
  });
  if (r.kind === "error") return { ok: false, why: "error", message: errorMessage(r.error) };
  if (!r.outcome) return { ok: false, why: "moved" };
  return r.persisted ? { ok: true } : { ok: false, why: "error", message: new NoteNotSavedError(h.note.path).message };
}

/** Steht `block` in der Notiz auf der Platte? Vorher wird die Ansicht gesichert. Im Zweifel nein. */
async function onDisk(app: App, h: Here, block: string): Promise<boolean> {
  try {
    if (stillOn(h)) await saveSeen(app, h.view);
    return (await app.vault.read(h.note)).replace(/\r\n/g, "\n").includes(block);
  } catch {
    return false;
  }
}

function here(app: App): Here | null {
  const main = mainMarkdownView(app);
  return main?.editor ? { note: main.file, editor: main.editor, view: main.view } : null;
}

const LINK = /!?\[\[[^\]\n]+\]\]|!?\[[^\]\n]*\]\([^)\n]+\)/g;

/** Verweise in `text` (Wikilink und Markdown-Link, auch ohne `!`), die auf `file` auflösen. Zu viel zählen (etwa in einem Code-Block) ist sicher: dann bleibt die Datei liegen. */
function linksTo(app: App, text: string, sourcePath: string, file: TFile): number {
  let n = 0;
  for (const m of text.matchAll(LINK)) {
    const r = resolveLinkTarget(app, m[0], sourcePath, { extensions: ["svg"] });
    if (r.ok && r.file.path === file.path) n++;
  }
  return n;
}

/** Kommt der Dateiname (roh oder %-kodiert) noch im Text vor? Das Netz unter `linksTo`: Klammern, `<…>`, eckige Klammern im Alternativtext oder fremde Schreibweisen übersieht ein Muster; im Zweifel bleibt die Datei. */
function mentions(text: string, file: TFile): boolean {
  const decoded = text.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => { try { return decodeURIComponent(run); } catch { return run; } }).toLowerCase();
  const name = file.name.toLowerCase();
  for (let at = decoded.indexOf(name); at >= 0; at = decoded.indexOf(name, at + 1)) {
    // „halfmoon.svg“ ist nicht „moon.svg“.
    if (!/[\p{L}\p{N}_-]/u.test(decoded.charAt(at - 1))) return true;
  }
  return false;
}

/** Verweise in der offenen Notiz, ohne den neuen Block (dessen SVG darf den Namen nennen). */
function inNote(app: App, text: string, note: TFile, file: TFile, block: string): number {
  const rest = text.replace(block, "");
  return linksTo(app, rest, note.path, file) || (mentions(rest, file) ? 1 : 0);
}

/** Wie viele Stellen AUSSERHALB der offenen Notiz und in ihr auf die Datei zeigen. Die offene Notiz wird aus dem Editor gezählt (der Cache hinkt nach), alles andere aus `resolvedLinks`; Canvas-Karten
 *  stehen dort nicht, sie werden gelesen. */
async function references(app: App, file: TFile, note: TFile, noteText: string, block: string): Promise<number> {
  let n = inNote(app, noteText, note, file, block);
  for (const [source, targets] of Object.entries(app.metadataCache.resolvedLinks ?? {})) {
    if (source !== note.path) n += targets[file.path] ?? 0;
  }
  for (const canvas of app.vault.getFiles().filter((f) => f.extension === "canvas")) {
    const raw = await app.vault.cachedRead(canvas);
    try {
      const data = JSON.parse(raw) as { nodes?: Array<{ file?: unknown; text?: unknown; background?: unknown }> };
      // Datei-Karten, Hintergrundbild einer Gruppe und Verweise in Textkarten; steht der Name sonst noch irgendwo, zählt das als eine Stelle.
      let here = 0;
      for (const node of data.nodes ?? []) here += (node.file === file.path ? 1 : 0) + (node.background === file.path ? 1 : 0) + (typeof node.text === "string" ? linksTo(app, node.text, canvas.path, file) : 0);
      n += here || (mentions(raw, file) ? 1 : 0);
    } catch {
      // Nicht lesbar: sobald der Name vorkommt, gilt die Datei als benutzt.
      if (raw.includes(file.name)) n++;
    }
  }
  return n;
}

/** Die SVG-Einbettung in der Zeile des Cursors: die unter dem Cursor, sonst die einzige der Zeile. */
function embedAt(app: App, h: Here): { file: TFile; line: number; text: string; raw: string } | null {
  const cursor = h.editor.getCursor();
  const line = h.editor.getLine(cursor.line);
  if (findFenceAt(h.editor.getValue(), cursor.line) !== null) return null;
  const hits = [...line.matchAll(/!\[\[[^\]\n]+\]\]|!\[[^\]\n]*\]\([^)\n]+\)/g)].flatMap((m) => {
    const r = resolveLinkTarget(app, m[0], h.note.path, { extensions: ["svg"] });
    return r.ok && r.file instanceof TFile ? [{ file: r.file, from: m.index, raw: m[0] }] : [];
  });
  const hit = hits.find((x) => cursor.ch >= x.from && cursor.ch <= x.from + x.raw.length) ?? (hits.length === 1 ? hits[0] : undefined);
  return hit === undefined ? null : { file: hit.file, line: cursor.line, text: line, raw: hit.raw };
}

export const canEmbedToBlock = (app: App): boolean => {
  const h = here(app);
  return h !== null && embedAt(app, h) !== null;
};

/** Eingebettete Datei → Codeblock an derselben Stelle, danach auf Rückfrage die Datei löschen. */
export async function embedToBlock(d: ConvertDeps): Promise<void> {
  const h = here(d.app);
  const found = h === null ? null : embedAt(d.app, h);
  if (h === null || found === null) return;
  // Die Einbettung muss allein in einer nicht eingerückten Zeile stehen: ein Block mitten in Text, Liste oder Zitat wäre keiner.
  if (found.text.trimEnd() !== found.raw) { d.notify(t("convert.alone")); return; }
  const source = await d.app.vault.read(found.file);
  // Kein UTF-8: die Umwandlung verdürbe Zeichen, und danach würde das Original zum Löschen angeboten.
  if (source.includes("\uFFFD")) { d.notify(t("convert.encoding")); return; }
  const svg = source.replace(/^\uFEFF/, "");
  const checked = d.guard(svg);
  if (!checked.ok) {
    d.notify(t("convert.rejected", distinctGuardProblems(checked.problems).map((p) => guardProblemText(p)).join("; ")));
    return;
  }
  // Woher die Datei kommt, weiß hier niemand: In der Notiz bleibt ihr Text Text, wie bei „Als Block“ im Fenster.
  const block = wrapInFence(BLOCK_LANG, quietMarks(svg.replace(/\r\n?/g, "\n")));
  const put = await swapLines(d.app, h, found.line, found.line, found.text, block);
  if (!put.ok) { d.notify(put.why === "closed" ? t("convert.notOpen", h.note.path) : put.why === "moved" ? t("convert.moved") : put.message); return; }

  const file = found.file;
  // Der Reiter kann inzwischen eine andere Notiz zeigen, der Text kommt deshalb aus der Notiz und nicht aus seinem Editor.
  const text = await readNoteText(obsidianWritePorts(d.app), h.note.path).catch(() => null);
  if (text === null) { d.notify(t("convert.keptChanged", file.path)); return; }
  const others = await references(d.app, file, h.note, text, block);
  if (others > 0) { d.notify(t("convert.keptUsed", file.path, others)); return; }
  const yes = await (d.confirm ?? confirmAction)(d.app, {
    title: t("convert.delete.title"),
    message: [t("convert.delete.message", file.path), t("convert.delete.trash")],
    confirmLabel: t("convert.delete.confirm"),
    cancelLabel: t("convert.delete.cancel"),
  });
  if (!yes) return;
  // Nach der Rückfrage noch einmal: derselbe Inhalt, der Block noch da und auf der Platte, kein neuer Verweis.
  // `getAbstractFileByPath`: reiner Identitätsvergleich (liegt noch dasselbe Objekt am Pfad?), kein Holen einer Datei.
  if (d.app.vault.getAbstractFileByPath(file.path) !== file) return;
  // Alle `await` zuerst, dann synchron prüfen: ein Strg+Z, während die Canvas-Dateien gelesen werden, darf die Datei nicht mehr kosten.
  const written = await onDisk(d.app, h, block);
  const again = await references(d.app, file, h.note, h.editor.getValue(), block);
  const unchanged = (await d.app.vault.read(file)) === source;
  const value = h.editor.getValue();
  if (!written || !unchanged || again > 0 || !stillOn(h) || !value.includes(block) || inNote(d.app, value, h.note, file, block) > 0) {
    d.notify(t("convert.keptChanged", file.path));
    return;
  }
  await d.app.fileManager.trashFile(file);
  d.notify(t("convert.deleted", file.path));
}

/** Der geschlossene ```svg-studio-Block um den Cursor. */
function blockAt(h: Here): { open: number; close: number; body: string; text: string } | null {
  const full = h.editor.getValue();
  const fence = findFenceAt(full, h.editor.getCursor().line);
  if (fence === null || fence.lang !== BLOCK_LANG || !fence.closed) return null;
  const lines = full.split("\n").slice(fence.openLine, fence.closeLine + 1);
  // Ein eingerückter Block (Liste) würde beim Ersetzen die Einrückung verlieren.
  if (/^\s/.test(lines[0] ?? "")) return null;
  return { open: fence.openLine, close: fence.closeLine, body: fence.body, text: lines.join("\n") };
}

export const canBlockToFile = (app: App): boolean => {
  const h = here(app);
  return h !== null && blockAt(h) !== null;
};

/** Codeblock → neue `.svg`-Datei im Anhangordner, die Einbettung an derselben Stelle. Es wird nie eine Datei überschrieben. */
export async function blockToFile(d: ConvertDeps): Promise<void> {
  const h = here(d.app);
  const block = h === null ? null : blockAt(h);
  if (h === null || block === null) return;
  // Die Datei bekommt den Text ohne das Zeichen, das ihn in der Notiz Text bleiben lässt.
  const body = unquietMarks(block.body);
  const checked = d.guard(body);
  if (!checked.ok) {
    d.notify(t("convert.rejected", distinctGuardProblems(checked.problems).map((p) => guardProblemText(p)).join("; ")));
    return;
  }
  const title = checked.svg.querySelector(":scope > title")?.textContent?.trim() ?? "";
  const name = fileNameFor(title !== "" ? title : slugify(h.note.basename, { maxLength: 60 }));
  const created = await createAttachmentFile(d.app, { name, notePath: h.note.path, content: `${body}\n` });
  if (!created.ok) { d.notify(t("convert.createFailed", created.message)); return; }
  const link = `![[${d.app.metadataCache.fileToLinktext(created.file, h.note.path, false)}]]`;
  const put = await swapLines(d.app, h, block.open, block.close, block.text, link);
  if (put.ok) d.notify(t("convert.created", created.path));
  else if (put.why === "closed") d.notify(t("convert.fileOnlyNotOpen", created.path, h.note.path));
  else if (put.why === "moved") d.notify(t("convert.fileOnly", created.path));
  else d.notify(t("convert.fileOnlyError", created.path, put.message));
}
