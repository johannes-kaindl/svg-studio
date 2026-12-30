// vendored from obsidian-kit@0.172.0, src/apps/svg-studio/obsidian/panel/run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Lauf des Panels (Spec § 8 „In der Runde“): Erzeugen und Verfeinern mit Rückfrage bei ungültiger Antwort, dann eine Runde im Rundenmodell.
// Formatgebunden (SVG); der Halter (Kit `panel-host`, in `main.ts` mit `run` verdrahtet) ruft ihn. Sampling (Modus `transform`, Temperatur 0,2, Denken aus, `max_tokens` 16384) setzt
// die Verbindung in `main.ts`; hier steht nur, was zum Protokoll gehört.
import { describeEntry } from "../../core/diff-labels";
import type { SvgBackground } from "../../core/background-fill";
import type { Problem } from "../../core/problem";
import { svgAdapter, type AnswerFault, type GuardFn } from "../../core/protocol";
import { svgFailureHint } from "../../core/quality";
import { addRound, canRefine, type SvgSession } from "../../core/session";
import { refineBaseText } from "../../../../kit/review-rounds";
import { faultText, getLang, labelTexts, problemText, qualityTexts, t } from "../../strings";
import { taskKind, type Target } from "../../../../kit/panel-session";
import { withImages } from "../vision";
import { checkSvg } from "../../../../kit/svg-guard";
import type { FunctionModelConnection } from "../../../../kit-obsidian/function-model-connection";
import type { LlmConnection } from "../../../../kit-obsidian/llm-connection";
import { runRoundPrompt, runRoundRepair, type RoundRunStrings } from "../../../../kit-obsidian/round-run";
import type { HostRunCall as RunCall, HostRunResult as RunResult } from "../../../../kit/panel-host";

/** Der Bereiniger als Prüfer des Protokolls; der Kern kennt kein DOM. */
const svgGuard: GuardFn = (svg) => {
  const r = checkSvg(svg);
  return r.ok ? { ok: true } : { ok: false, problems: r.problems.map((p) => ({ code: p.code, detail: p.detail })) };
};

export interface SvgRunDeps {
  llm: Pick<LlmConnection, "complete" | "source">;
  readTargetText: (t: Target) => Promise<string | null>;
  guard?: GuardFn;
  /** Einstellung „Bildhintergrund“, gelesen beim Lauf. */
  background?: () => SvgBackground;
  /** Einstellung „Stilvorgaben“, gelesen beim Lauf. */
  styleHints?: () => string;
  /** Der Kontext, den das Modell am Endpunkt jetzt hat (Token), `null` wenn der Endpunkt ihn nicht nennt. Fehlt die Abhängigkeit oder wirft sie, wird nicht geprüft. */
  contextLimit?: () => Promise<number | null>;
  /** Dasselbe für die Läufe mit Bild (Verbindung und Modell dürfen andere sein); fehlt es, gilt `contextLimit`. */
  imageContextLimit?: () => Promise<number | null>;
  /** Die Bilder des Auftrags als Daten-URLs (Bildwahl, Skizze, Selbstprüfung), gelesen beim Lauf. */
  images?: () => readonly string[];
  /** Die Verbindung mit der Fähigkeit „vision“; mit Bildern geht die Anfrage über sie, auf Wunsch mit eigenem Modell (`withFunctionModel`). */
  vision?: () => FunctionModelConnection;
}

/** Die Texte des Laufs in der Sprache der Oberfläche. Für die Reparatur gibt es keine Messung: kein Hinweis auf ein einfacheres Wort oder ein größeres Modell,
 *  nur der Satz, dass nichts geändert wurde. */
function runStrings(d: SvgRunDeps): RoundRunStrings<AnswerFault, Problem> {
  return {
    lang: getLang(),
    targetGone: t("run.targetGone"),
    noEndpoint: (detail) => t("panel.noEndpointDetail", detail),
    error: (detail) => t("run.error", detail),
    inputTooBig: (tokens, limit) => t("run.inputTooBig", tokens, limit),
    attempt: (n, max, problem) => t("run.attempt", n, max, problem),
    fault: faultText,
    truncated: (length) => t("run.tooBig", length),
    failed: (shown, task, model) => `${t("run.failed", shown)} ${task === "repair" ? t("run.repairFailed") : svgFailureHint(model, task, { family: d.llm.source().family, texts: qualityTexts() })}`,
    noRound: (problem) => t("run.noRound", problemText(problem as Problem)),
    done: { create: t("run.doneCreate"), refine: t("run.doneRefine"), repair: t("run.doneRepair") },
  };
}

/** Adapter und Texte für den Runden-Lauf. */
function roundDeps(d: SvgRunDeps) {
  const texts = labelTexts();
  const adapter = {
    ...svgAdapter(d.guard ?? svgGuard, (e) => describeEntry(e, texts).title, { ...(d.background === undefined ? {} : { background: d.background() }), ...(d.styleHints === undefined ? {} : { styleHints: d.styleHints() }) }),
    // Elemente ohne `id` kann keine Änderungsliste ansprechen (Review-Fokus 5): es geht keine Anfrage hinaus.
    canRefine: (base: string): { ok: true } | { ok: false; reason: string } => {
      const can = canRefine(base);
      return can.ok ? can : { ok: false, reason: t("run.unnamed", can.unnamed) };
    },
  };
  return { ...d, adapter, strings: runStrings(d) };
}

/** Ändern, auch wenn dem Stand Namen fehlen: dann kommt zuerst eine Runde „Namen vergeben“ dazu (eine Regel, ohne Anfrage), und die Änderung baut darauf auf. In die Datei kommen
 *  die Namen erst mit dem Übernehmen; scheitert die Anfrage, bleibt die Sitzung wie vorher. Lassen sich keine vergeben, meldet `canRefine`, woran es liegt. */
async function runNamedPrompt(call: RunCall<SvgSession>, d: SvgRunDeps): Promise<RunResult<SvgSession>> {
  const session = call.session;
  if (taskKind(session) !== "refine") return runRoundPrompt(call, roundDeps(d));
  const fresh = session.rounds.rounds.length === 0;
  const text = refineBaseText(session, fresh ? await d.readTargetText(session.target) : null);
  const can = text === null ? null : canRefine(text);
  if (text === null || can === null || can.ok) return runRoundPrompt(call, roundDeps(d));
  const named = addRound(fresh ? { ...session, startText: text } : session, {
    art: "names", instruction: t("round.names"), basedOn: session.rounds.active >= 0 ? session.rounds.active : null, body: { form: "rule", rule: "assign-ids" },
  });
  if ("problem" in named) return runRoundPrompt(call, roundDeps(d));
  const result = await runRoundPrompt({ ...call, session: named }, roundDeps(d));
  return result.ok ? { ...result, message: `${t("run.named", can.unnamed)} ${result.message}` } : result;
}

export async function runSvgPrompt(call: RunCall<SvgSession>, d: SvgRunDeps): Promise<RunResult<SvgSession>> {
  const images = d.images?.() ?? [];
  if (images.length === 0) return runNamedPrompt(call, d);
  // Mit Bild darf das Feld leer sein: dann sagt ein Satz, was mit dem Bild geschehen soll.
  const instruction = call.instruction.trim() === "" ? t(taskKind(call.session) === "create" ? "vision.createDefault" : "vision.refineDefault") : call.instruction;
  const vision = d.vision?.();
  // Am Auftrag selbst: Verlauf und Fehlerhinweis nennen dann das Modell, das antwortet, nicht das des Fensters.
  call.model = (await vision?.modelName()) || call.model;
  const limit = d.imageContextLimit ?? d.contextLimit;
  return runNamedPrompt({ ...call, instruction }, { ...d, llm: withImages(vision ?? d.llm, images), ...(limit === undefined ? {} : { contextLimit: limit }) });
}

/** Reparatur am Bestand (Spec § 8): das fehlerhafte SVG samt Befund geht ans Modell, mit derselben Rückfrage wie beim Erzeugen; das Ergebnis ist eine Runde `repair`.
 *  Ist der Ausgang unlesbar, ist der Diff nicht zerlegbar und die Runde steht als „ganzes Bild“. Wirft nicht. */
export function runSvgRepair(call: RunCall<SvgSession>, d: SvgRunDeps, o: { text: string; problem: string; instruction: string }): Promise<RunResult<SvgSession>> {
  return runRoundRepair(call, roundDeps(d), o);
}
