// vendored from obsidian-kit@0.149.0, src/apps/svg-studio/obsidian/read-target.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Text des Ziels JETZT (Spec § 6.3: jede Runde setzt auf dem aktuellen Text auf, nicht auf einem gespeicherten).
import { TFile, type App } from "obsidian";
import type { Target } from "../../../kit/panel-session";
import { listFences } from "../../../kit/fences";
import { readBlockText } from "../../../kit-obsidian/panel-accept";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { BLOCK_LANG } from "./entry";

/** `null`: das Ziel hat keinen Text (neues SVG, Anzeige ohne Änderung) oder ist weg bzw. verändert (Block verschoben, Datei gelöscht). Wirft nie. */
export async function readTargetText(app: App, target: Target): Promise<string | null> {
  try {
    switch (target.kind) {
      case "file": {
        const file = app.vault.getAbstractFileByPath(target.path);
        return file instanceof TFile ? await app.vault.read(file) : null;
      }
      case "block":
        return await readBlockText(obsidianWritePorts(app), target, BLOCK_LANG);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** Die Stelle eines Block-Ziels in seiner Notiz: der wievielte SVG-Block (`index`) von wie vielen (`count`). */
export interface BlockPlace {
  path: string;
  lineStart: number;
  index: number;
  count: number;
}

async function svgBlocks(app: App, path: string): Promise<ReturnType<typeof listFences> | null> {
  const file = app.vault.getAbstractFileByPath(path);
  if (!(file instanceof TFile)) return null;
  return listFences(await app.vault.read(file)).filter((f) => f.lang === BLOCK_LANG && f.closed);
}

/** Merkt die Stelle, solange das Ziel noch passt (Öffnungszeile UND Rumpf). `null`: kein Block-Ziel oder die Notiz steht schon anders. Wirft nie. */
export async function blockPlace(app: App, target: Target): Promise<BlockPlace | null> {
  if (target.kind !== "block") return null;
  try {
    const blocks = (await svgBlocks(app, target.path)) ?? [];
    const index = blocks.findIndex((f) => f.openLine === target.lineStart && f.body === target.body);
    return index < 0 ? null : { path: target.path, lineStart: target.lineStart, index, count: blocks.length };
  } catch {
    return null;
  }
}

/** Das Ziel nach „Stände dieser Datei“ > Zurückholen neu bestimmen (Kit `deps.retarget`): ein Block-Ziel trägt den Rumpf von davor als Fingerabdruck, Übernehmen
 *  meldete sonst „Block geändert“. Gelesen wird die Notiz aus dem Vault (ein offener Editor zieht erst nach). Gemeint ist der Block an derselben STELLE wie vor dem
 *  Zurückholen (`place`), und nur, wenn der Stand gleich viele SVG-Blöcke hat — die Öffnungszeile trügt (mehr Text darüber), und „der einzige übrige Block“ kann
 *  ein anderer sein. `null` (das Ziel bleibt, der Rahmen schreibt dann nicht): Datei-Ziel, keine gemerkte Stelle, Notiz weg, andere Blockzahl (nichts raten). */
export async function rereadTarget(app: App, target: Target, place: BlockPlace | null): Promise<Target | null> {
  if (target.kind !== "block" || place === null || place.path !== target.path || place.lineStart !== target.lineStart) return null;
  const blocks = await svgBlocks(app, target.path);
  if (blocks === null || blocks.length !== place.count) return null;
  const hit = blocks[place.index];
  if (hit === undefined) return null;
  const label = `${target.label.replace(/:\d+$/, "")}:${String(hit.openLine + 1)}`;
  return { kind: "block", path: target.path, lineStart: hit.openLine, lineEnd: hit.closeLine, label, body: hit.body };
}
