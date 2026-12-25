// vendored from obsidian-kit@0.169.0, src/apps/svg-studio/obsidian/history.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Auftrags-Verlauf von SVG Studio (Kit `prompt-history`): jeder gelungene Lauf liegt als `.json` im Vault, ein Knopf im Fenster holt Auftrag oder Ergebnis zurück. Aufbewahrung 0 (Vorgabe) heißt aus.
import type { App } from "obsidian";
import { createPromptHistory, type PromptHistory } from "../../../kit-obsidian/prompt-history";
import type { SvgRound } from "../core/session";
import { getLang } from "../strings";

export const DEFAULT_HISTORY_FOLDER = "SVG Studio/History";

export function createSvgHistory(o: { app: App; pluginId: string; folder: () => string; keep: () => number }): PromptHistory<SvgRound> {
  return createPromptHistory<SvgRound>({
    app: o.app,
    pluginId: o.pluginId,
    lang: getLang(),
    folder: o.folder,
    defaultFolder: DEFAULT_HISTORY_FOLDER,
    keep: o.keep,
    roundText: (r) => r.result,
    // Ein früheres Ergebnis ist ein ganzes Bild. Ohne eigene Runden gibt es dafür nur beim neuen Bild eine Grundlage; bei einem bestehenden SVG stünde nicht fest, was es ersetzt.
    toRound: (entry, session) => {
      const first = session.rounds.rounds.length === 0;
      if (first && session.target.kind !== "new") return null;
      return {
        art: first ? "create" : "prompt",
        instruction: entry.instruction,
        basedOn: first ? null : session.rounds.active,
        body: { form: "whole", text: entry.text, decision: "accepted" },
        result: entry.text,
      };
    },
  });
}
