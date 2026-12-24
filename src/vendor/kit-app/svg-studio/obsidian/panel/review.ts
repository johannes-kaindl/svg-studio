// vendored from obsidian-kit@0.164.9, src/apps/svg-studio/obsidian/panel/review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Prüfliste (Spec § 7.2 Punkt 4, Plan 2 D1) auf dem Kit-Baustein `round-review`: die Einträge der aktiven Runde als Karten mit Annehmen und Ablehnen, einem Redline
// je Karte (Wort-Diff alt → neu) und „Alle annehmen / Alle ablehnen“. Vorgabe ist angenommen (E3); jede Entscheidung läuft über `decide` und ersetzt die Sitzung, die
// Vorschau zeigt danach das Ergebnis ohne den abgelehnten Eintrag. Karten einer Runde, auf der eine spätere aufbaut, sind gesperrt (`stale`).
// Eine `whole`-Runde („nicht zerlegbar“, Reparatur eines unlesbaren Bestands) ist EINE Karte mit zwei kleinen Vorschauen Vorher/Nachher, ganz annehmbar oder ablehnbar.
// Eine Regelrunde (Namen vergeben, Editor-Angaben entfernen) hat nichts zu entscheiden: sie zeigt ihre Änderungen als Redline-Zeilen.
// Der Kommentar: die Taste der Karte öffnet `promptText` (mehrzeilig, nicht leer), das Ergebnis wird `Decision.comment` des Eintrags (der Zustand,
// angenommen oder abgelehnt, bleibt), die Karte zeigt ihn unter dem Redline, und `feedbackOf` reicht ihn in die nächste Verfeinern-Anfrage. Eine Runde „ganzes Bild“ speichert nur den Zustand: dort entfällt die Taste.
import { backgroundColor } from "../../core/background";
import { describeEntry } from "../../core/diff-labels";
import { COST_LIMIT } from "../../core/render-guard";
import type { Problem } from "../../core/problem";
import { svgEngine, type SvgRound, type SvgSession } from "../../core/session";
import { labelTexts, problemText, t } from "../../strings";
import { checkSvg } from "../../../../kit/svg-guard";
import type { ReviewListStrings } from "../../../../kit-obsidian/review-list";
import { renderRoundReview, type RoundReviewStrings } from "../../../../kit-obsidian/round-review";
import { buildPreview } from "./preview";
import type { PreviewViewDeps } from "./preview-view";
import type { ChangesCtx } from "../../../../kit-obsidian/prompt-panel";

/** Gestrichener und eingefügter Wert stehen im Redline sonst ohne Trennung nebeneinander („x 165145“): ein Pfeil dazwischen (GUI-Smoke D3). Nur Darstellung, die Segmente des Diffs bleiben, wie sie sind. */
function withArrows<S extends { kind: string; text: string }>(segs: readonly S[]): S[] {
  return segs.flatMap((seg, i): S[] => (seg.kind === "ins" && segs[i - 1]?.kind === "del" ? [{ ...seg, kind: "same", text: " → " }, seg] : [seg]));
}

export interface ReviewDeps {
  /** Hintergrund der kleinen Vorschauen (dieselbe Wahl wie die große Vorschau). */
  background: PreviewViewDeps["background"];
  /** Absturzmarken (Laufzeit-Schutz): auch die kleinen Vorschauen zeichnen nicht, solange eine Marke steht. */
  renderGuard?: PreviewViewDeps["renderGuard"];
  /** Jede kleine Vorschau meldet hier, wie sie abgebaut wird: der Aufrufer ruft es beim Neuzeichnen und Schließen (sonst bliebe der Wächter ihrer Marke bis zum Fensterende). */
  track?: (destroy: () => void) => void;
  /** Die große Vorschau springt zu diesem Element (Klick auf den Kartenrumpf). */
  jump: (id: string) => void;
  /** Fragt den Kommentartext (mit dem bisherigen als Vorbelegung); `null` heißt Abbruch. Fehlt die Funktion, gibt es keine Kommentar-Taste. */
  comment?: (initial: string) => Promise<string | null>;
}

/** Die Texte des Kit-Bausteins in der Sprache des Plugins (nur hier gebraucht, deshalb nicht exportiert). */
function reviewStrings(): ReviewListStrings {
  return {
    accept: t("review.accept"),
    reject: t("review.reject"),
    comment: t("review.comment"),
    reply: t("review.reply"),
    resolve: t("review.resolve"),
    reopen: t("review.reopen"),
    acceptAll: t("review.acceptAll"),
    rejectAll: t("review.rejectAll"),
    openCount: (n) => t("review.open", n),
    empty: t("review.empty"),
    stale: t("review.stale"),
    orphan: t("review.orphan"),
    kind: { insertion: t("review.kind.insertion"), deletion: t("review.kind.deletion"), substitution: t("review.kind.substitution") },
    decided: { accepted: t("review.decided.accepted"), rejected: t("review.decided.rejected") },
  };
}

/** Alle Texte der Prüfliste. */
function roundStrings(): RoundReviewStrings<Problem> {
  return {
    list: reviewStrings(),
    author: (art) => t(art === "hand" ? "review.author.hand" : "review.author.model"),
    round: (n) => t("review.round", n),
    failed: (detail) => t("review.failed", detail),
    problem: (p) => problemText(p as Problem),
    whole: (art) => t(art === "repair" ? "review.wholeRepair" : "review.whole"),
    before: t("review.before"),
    after: t("review.after"),
    commentLabel: t("review.commentLabel"),
    ruleHead: t("review.ruleHead"),
  };
}

export function renderReview(host: HTMLElement, round: SvgRound | null, session: SvgSession, ctx: ChangesCtx<SvgSession>, d: ReviewDeps): void {
  const texts = labelTexts();
  renderRoundReview(host, round, session, ctx, {
    engine: svgEngine,
    cls: "svg-studio",
    strings: roundStrings(),
    card: (e) => {
      const text = describeEntry(e, texts);
      return { changeKind: text.changeKind, segments: withArrows(text.segments) };
    },
    jump: (e) => {
      const target = describeEntry(e, texts).jumpId;
      if (target !== null) d.jump(target);
    },
    thumb: (cell, text) => { drawCell(cell, text, d); },
    ...(d.comment === undefined ? {} : { comment: d.comment }),
  });
}

/** Eine Zelle: die Vorschau, bei einem teuren Text zuerst ein Platzhalter mit „Anzeigen“ (die Freigabe gilt für denselben Text im Block und in der Vorschau des Panels), bei einem abgelehnten der Hinweis. */
function drawCell(cell: HTMLElement, text: string, d: ReviewDeps): void {
  const preview = buildPreview(cell, { guard: checkSvg, onSelect: () => undefined, ...(d.renderGuard === undefined ? {} : { renderGuard: d.renderGuard }) });
  d.track?.(() => { preview.destroy(); });
  const shown = preview.show(text);
  if (shown.ok) { preview.setBackground(backgroundColor(d.background.get())); return; }
  preview.destroy();
  if (shown.costly !== undefined) {
    const held = cell.createDiv({ cls: "svg-studio-compare-none" });
    held.createSpan({ text: `${t("preview.costly", Math.round((shown.costly / COST_LIMIT) * 100))} ` });
    const button = held.createEl("button", { cls: "svg-studio-show", text: t("block.show"), attr: { type: "button" } });
    button.addEventListener("click", () => {
      d.renderGuard?.release(text);
      held.remove();
      drawCell(cell, text, d);
    });
    return;
  }
  cell.createDiv({ cls: "svg-studio-compare-none", text: t("review.notShown") });
}
