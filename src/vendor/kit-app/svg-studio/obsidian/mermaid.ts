// vendored from obsidian-kit@0.169.0, src/apps/svg-studio/obsidian/mermaid.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// „Mermaid-Diagramm ins SVG Studio“: das Diagramm unter dem Cursor wird ohne Modell gezeichnet (Kit `mermaid-svg`) und liegt als ungespeicherter Entwurf im Fenster; übernommen wird wie bei jedem neuen Bild
// (Datei oder Codeblock), der Mermaid-Block bleibt stehen.
import type { App } from "obsidian";
import { findFenceAt } from "../../../kit/fences";
import type { PanelHost } from "../../../kit/panel-host";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { renderMermaidSvg, type MermaidSvgResult } from "../../../kit-obsidian/mermaid-svg";
import { applySvgBackground, type SvgBackground } from "../core/background-fill";
import { assignMissingIds } from "../core/format";
import { addRound, type SvgSession } from "../core/session";
import { problemText, t } from "../strings";

export interface MermaidDeps {
  app: App;
  host: Pick<PanelHost<SvgSession>, "session" | "setSession" | "startNew" | "busy" | "setStatus">;
  openPanel: () => Promise<void>;
  notify: (message: string) => void;
  background: () => SvgBackground;
  render?: (source: string) => Promise<MermaidSvgResult>;
}

/** Der Rumpf des Mermaid-Blocks um den Cursor (Bearbeiten-Modus), sonst `null`. */
export function mermaidAt(app: App): string | null {
  const main = mainMarkdownView(app);
  if (!main?.editor) return null;
  const fence = findFenceAt(main.editor.getValue(), main.editor.getCursor().line);
  return fence !== null && fence.lang === "mermaid" && fence.body.trim() !== "" ? fence.body : null;
}

export async function mermaidToDraft(d: MermaidDeps): Promise<void> {
  const source = mermaidAt(d.app);
  if (source === null) return;
  // Offene Runden gehören einem anderen Bild: erst übernehmen oder verwerfen, nichts still ersetzen.
  const free = (): boolean => !d.host.busy() && d.host.session().rounds.rounds.length === 0;
  if (!free()) { d.notify(t("mermaid.busy")); await d.openPanel(); return; }
  const result = await (d.render ?? renderMermaidSvg)(source);
  if (!result.ok) { d.notify(t("mermaid.failed", result.detail)); return; }
  // Nach dem Zeichnen noch einmal: inzwischen kann ein Lauf begonnen haben.
  if (!free()) { d.notify(t("mermaid.busy")); return; }
  const named = assignMissingIds(result.svg);
  if (named.issues !== undefined) { d.notify(t("mermaid.failed", t("problem.names-unreadable"))); return; }
  d.host.startNew();
  const next = addRound(d.host.session(), {
    art: "create",
    instruction: t("mermaid.round"),
    basedOn: null,
    body: { form: "whole", text: applySvgBackground(named.text, d.background()), decision: "accepted" },
  });
  if ("problem" in next) { d.notify(t("mermaid.failed", problemText(next.problem))); return; }
  d.host.setSession(next);
  d.host.setStatus("ok", t("mermaid.done", result.strippedClicks));
  await d.openPanel();
}
