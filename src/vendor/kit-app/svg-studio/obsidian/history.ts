// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/obsidian/history.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Auftrags-Verlauf von SVG Studio (Kit `prompt-history`): jeder gelungene Lauf liegt als `.json` im Vault, ein Knopf im Fenster holt Auftrag oder Ergebnis zurück. Aufbewahrung 0 heißt aus.
import type { App } from "obsidian";
import { createPromptHistory, type PromptHistory } from "../../../kit-obsidian/prompt-history";
import type { SvgRound, SvgSession } from "../core/session";
import type { Target } from "../../../kit/panel-session";
import { getLang } from "../strings";

export const DEFAULT_HISTORY_FOLDER = "SVG Studio/History";

export function createSvgHistory(o: { app: App; pluginId: string; folder: () => string; keep: () => number; readTarget: (target: Target) => Promise<string | null> }): PromptHistory<SvgRound> {
  return createPromptHistory<SvgRound>({
    app: o.app,
    pluginId: o.pluginId,
    lang: getLang(),
    folder: o.folder,
    defaultFolder: DEFAULT_HISTORY_FOLDER,
    keep: o.keep,
    roundText: (r) => r.result,
    readTarget: o.readTarget,
    // Ein früheres Ergebnis ist ein ganzes Bild. Bei einem bestehenden SVG braucht es den gelesenen Stand (`startText`): an ihm erkennt das Übernehmen eine fremde Änderung.
    toRound: (entry, session) => {
      const first = session.rounds.rounds.length === 0;
      const fresh = session.target.kind === "new";
      if (!fresh && ((session as Partial<SvgSession>).startText ?? null) === null) return null;
      return {
        art: first && fresh ? "create" : "prompt",
        instruction: entry.instruction,
        basedOn: first ? null : session.rounds.active,
        body: { form: "whole", text: entry.text, decision: "accepted" },
        result: entry.text,
      };
    },
  });
}
