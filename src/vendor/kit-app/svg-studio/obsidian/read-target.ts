// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/obsidian/read-target.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Stelle eines Block-Ziels in seiner Notiz (nach einem Zurückholen neu bestimmen). Den Text eines Ziels liest `readTargetText` aus `obsidian/panel-accept` des Kits.
import { type App } from "obsidian";
import type { Target } from "../../../kit/panel-session";
import type { BlockTarget } from "../../../kit-obsidian/panel-accept";
import { listFences } from "../../../kit/fences";
import { BLOCK_LANG } from "./entry";

/** Die Stelle eines Block-Ziels in seiner Notiz: der wievielte SVG-Block (`index`) und die Rümpfe ALLER SVG-Blöcke der Notiz in Reihenfolge. */
export interface BlockPlace {
  path: string;
  lineStart: number;
  index: number;
  bodies: readonly string[];
}

async function svgBlocks(app: App, path: string): Promise<{ note: string; blocks: ReturnType<typeof listFences> } | null> {
  const file = app.vault.getFileByPath(path);
  if (!file) return null;
  const note = await app.vault.read(file);
  return { note, blocks: listFences(note).filter((f) => f.lang === BLOCK_LANG && f.closed) };
}

/** Merkt die Stelle, solange das Ziel noch passt (Öffnungszeile UND Rumpf). `null`: kein Block-Ziel oder die Notiz steht schon anders. Wirft nie. */
export async function blockPlace(app: App, target: Target): Promise<BlockPlace | null> {
  if (target.kind !== "block") return null;
  try {
    const blocks = (await svgBlocks(app, target.path))?.blocks ?? [];
    const index = blocks.findIndex((f) => f.openLine === target.lineStart && f.body === target.body);
    return index < 0 ? null : { path: target.path, lineStart: target.lineStart, index, bodies: blocks.map((f) => f.body) };
  } catch {
    return null;
  }
}

/** Das Ziel nach „Stände dieser Datei“ > Zurückholen neu bestimmen (Kit `deps.retarget`): ein Block-Ziel trägt den Rumpf von davor als Fingerabdruck, Übernehmen
 *  meldete sonst „Block geändert“. Gelesen wird die Notiz aus dem Vault (ein offener Editor zieht erst nach). Gemeint ist der Block an derselben STELLE wie vor dem
 *  Zurückholen (`place`), und nur, wenn der Stand gleich viele SVG-Blöcke hat und jeder ANDERE Block unverändert ist — die Öffnungszeile trügt (mehr Text darüber),
 *  „der einzige übrige Block“ kann ein anderer sein, und bei gleicher Zahl kann an der Stelle ein anderer stehen. `null` (das Ziel bleibt, der Rahmen schreibt dann nicht):
 *  Datei-Ziel, keine gemerkte Stelle, Notiz weg, andere Blockzahl, ein anderer Block verändert (nichts raten). */
export async function rereadTarget(app: App, target: Target, place: BlockPlace | null): Promise<Target | null> {
  if (target.kind !== "block" || place === null || place.path !== target.path || place.lineStart !== target.lineStart) return null;
  const now = await svgBlocks(app, target.path);
  if (now === null || now.blocks.length !== place.bodies.length) return null;
  const { note, blocks } = now;
  if (blocks.some((f, i) => i !== place.index && f.body !== place.bodies[i])) return null;
  const hit = blocks[place.index];
  if (hit === undefined) return null;
  const label = `${target.label.replace(/:\d+$/, "")}:${String(hit.openLine + 1)}`;
  const block: BlockTarget = { kind: "block", path: target.path, lineStart: hit.openLine, lineEnd: hit.closeLine, label, body: hit.body, seen: note };
  return block;
}
