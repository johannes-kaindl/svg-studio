// vendored from obsidian-kit@0.159.1, src/apps/svg-studio/obsidian/panel/run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Der Lauf des Panels (Spec § 8 „In der Runde“): Erzeugen und Verfeinern mit Rückfrage bei ungültiger Antwort, dann eine Runde im Rundenmodell.
// Formatgebunden (SVG); der Halter (Kit `panel-host`, in `main.ts` mit `run` verdrahtet) ruft ihn. Sampling (Modus `transform`, Temperatur 0,2, Denken aus, `max_tokens` 16384) setzt
// die Verbindung in `main.ts`; hier steht nur, was zum Protokoll gehört.
import { errorMessage } from "../../../../kit/error-message";
import { CHARS_PER_TOKEN, contextOverflow, estimateTokens } from "../../../../kit/model-context";
import { describeEntry } from "../../core/diff-labels";
import { buildCreateMessages, buildRefineMessages, buildRepairMessages, RETRY_INSTRUCTION, validateCreate, validateRefine, validateRepair, type AnswerVerdict, type GuardFn } from "../../core/protocol";
import { svgFailureHint } from "../../core/quality";
import { addRound, canRefine, feedbackOf, refineBaseText, type SvgRound, type SvgSession } from "../../core/session";
import { faultText, getLang, labelTexts, problemText, qualityTexts, t } from "../../strings";
import { activeRound } from "../../../../kit/rounds";
import { askUntilValid, type AskUntilValidResult } from "../../../../kit/answer-retry";
import { taskKind, type Target } from "../../../../kit/panel-session";
import { checkSvg } from "../../../../kit/svg-guard";
import { isManagerErrorCode, noEndpointText, resolveLlmConnectionStrings } from "../../../../kit-obsidian/llm-connection-strings";
import type { LlmConnection } from "../../../../kit-obsidian/llm-connection";
import { askFor, LlmAskError } from "../../../../kit-obsidian/llm-ask";
import type { HostRunCall as RunCall, HostRunResult as RunResult } from "../../../../kit/panel-host";

/** Wie oft gefragt wird: die erste Anfrage plus höchstens zwei Rückfragen (Spec § 8). */
export const MAX_RETRIES = 2;

/** Der Bereiniger als Prüfer des Protokolls; der Kern kennt kein DOM. */
export const svgGuard: GuardFn = (svg) => {
  const r = checkSvg(svg);
  return r.ok ? { ok: true } : { ok: false, problems: r.problems.map((p) => ({ code: p.code, detail: p.detail })) };
};

export interface SvgRunDeps {
  llm: Pick<LlmConnection, "complete" | "source">;
  readTargetText: (t: Target) => Promise<string | null>;
  guard?: GuardFn;
  /** Der Kontext, den das Modell am Endpunkt jetzt hat (Token), `null` wenn der Endpunkt ihn nicht nennt. Fehlt die Abhängigkeit oder wirft sie, wird nicht geprüft. */
  contextLimit?: () => Promise<number | null>;
}

/** Unter dieser geschätzten Größe lohnt die Abfrage beim Endpunkt nicht: kein Modell, das ein Panel antreibt, hat weniger Kontext. */
const CONTEXT_CHECK_FROM_TOKENS = 1000;

/** Passt die Eingabe in den Kontext des Modells? Eine Meldung, wenn selbst die optimistische Schätzung nicht passt (Gesamtreview Befund 9), sonst `null`. Wirft nicht. */
async function overflowMessage(messages: ReadonlyArray<{ content: string }>, d: SvgRunDeps): Promise<string | null> {
  if (d.contextLimit === undefined) return null;
  const chars = messages.reduce((n, m) => n + m.content.length, 0);
  if (chars < CONTEXT_CHECK_FROM_TOKENS * CHARS_PER_TOKEN.optimistic) return null;
  let limit: number | null;
  try {
    limit = await d.contextLimit();
  } catch {
    return null;
  }
  // Gesperrt wird, was selbst die optimistische Schätzung nicht passt; `max_tokens` zählt nicht mit (Kit-Standard, `contextOverflow`).
  const over = contextOverflow(estimateTokens(chars, "optimistic"), limit);
  return over === null ? null : t("run.inputTooBig", over.tokens, over.limit);
}

const error = (message: string): RunResult<SvgSession> => ({ ok: false, kind: "error", message });

/** Der Text zu einem fehlenden Endpunkt: bei einem Manager-Grund der Kit-Text, sonst der Grund als Satz. */
function noEndpointMessage(e: LlmAskError): string {
  if (e.sourceKind === "manager" && isManagerErrorCode(e.detail)) return noEndpointText(resolveLlmConnectionStrings({ lang: getLang() }), { kind: "manager" }, e.detail);
  return t("panel.noEndpointDetail", e.detail);
}

export async function runSvgPrompt(call: RunCall<SvgSession>, d: SvgRunDeps): Promise<RunResult<SvgSession>> {
  const { session, instruction, io } = call;
  const guard = d.guard ?? svgGuard;
  const task = taskKind(session);
  let start = session;
  let base = "";

  if (task === "refine") {
    // Der Text des Ziels wird nur beim ersten Verfeinern gebraucht; mit offenen Runden baut die Anfrage auf dem Ergebnis der aktiven auf.
    const current = session.rounds.rounds.length === 0 ? await d.readTargetText(session.target) : null;
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    const text = refineBaseText(session, current);
    if (text === null) return error(t("run.targetGone"));
    // Elemente ohne `id` kann keine Änderungsliste ansprechen (Review-Fokus 5): es geht keine Anfrage hinaus.
    const can = canRefine(text);
    if (!can.ok) return error(t("run.unnamed", can.unnamed));
    base = text;
    if (session.rounds.rounds.length === 0) start = { ...session, startText: text };
  }

  const { ask, wrap, opts, shownProblem } = asking(call, d);

  io.start();
  try {
    if (task === "create") {
      const res = await askUntilValid(ask, (raw) => wrap(validateCreate(raw, { guard, prompt: instruction })), opts(buildCreateMessages(instruction)));
      if (!res.ok) return failed(res, call, task, d, shownProblem());
      const added = addRound(start, { art: "create", instruction, basedOn: null, body: { form: "whole", text: res.value.svg, decision: "accepted" } });
      return "problem" in added ? error(t("run.noRound", problemText(added.problem))) : { ok: true, session: added, message: t("run.doneCreate") };
    }
    // Rückmeldungen der Runde, auf der diese aufbaut (die aktive): Ablehnungen und Kommentare, unter dem Titel ihrer Karte. Ohne sie bleibt die gemessene Vorlage unberührt (Entscheidung 16).
    const last = activeRound(session.rounds);
    const texts = labelTexts();
    const feedback = last === null ? [] : feedbackOf(last, (e) => describeEntry(e, texts).title);
    const messages = buildRefineMessages(base, instruction, feedback);
    const tooBig = await overflowMessage(messages, d);
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    if (tooBig !== null) return error(tooBig);
    const res = await askUntilValid(ask, (raw) => wrap(validateRefine(raw, { guard, base })), opts(messages));
    if (!res.ok) return failed(res, call, task, d, shownProblem());
    const diff = res.value.diff;
    // Zerlegbar: die Einträge der Prüfliste; sonst ein Eintrag „Ganzes Bild ersetzt“ (Spec Nr. 12), nie still verloren.
    const body: SvgRound["body"] = diff.decomposable ? { form: "list", entries: diff.entries, decisions: [] } : { form: "whole", text: res.value.svg, decision: "accepted" };
    const added = addRound(start, { art: "prompt", instruction, basedOn: start.rounds.active >= 0 ? start.rounds.active : null, body });
    return "problem" in added ? error(t("run.noRound", problemText(added.problem))) : { ok: true, session: added, message: t("run.doneRefine") };
  } catch (e) {
    return failedRun(e, call);
  }
}

/** Frage, Verdict-Umhüllung und Optionen der Rückfrage, gemeinsam für Erzeugen, Verfeinern und Reparatur: jeder Versuch leert den Antwortbereich, ab dem zweiten sagt der Status warum. */
function asking(call: RunCall<SvgSession>, d: SvgRunDeps) {
  const { io } = call;
  /** Die Ursache des letzten ungültigen Versuchs in der Sprache der Oberfläche (der Satz im Verdict ist für das Modell und deutsch). */
  let lastProblem = "";
  const wrap = <V>(verdict: AnswerVerdict<V>): AnswerVerdict<V> => {
    if (!verdict.ok) lastProblem = faultText(verdict.fault);
    return verdict;
  };
  const ask = askFor(d.llm, {
    signal: call.signal,
    // Die Antwort schreibt ein Dokument zurück: geschützte Bindestriche und schmale Leerzeichen bleiben stehen.
    normalizeChars: false,
    onToken: (text) => { io.onToken(text); },
    onReasoning: (text) => { io.onReasoning(text); },
    onContentReset: () => { io.onContentReset(); },
    onAttempt: (n) => {
      if (n === 1) return;
      io.clearAnswer();
      io.setStatus("checking", t("run.attempt", n, MAX_RETRIES + 1, lastProblem));
    },
  });
  const opts = (messages: ReturnType<typeof buildCreateMessages>) => ({ messages, instruction: RETRY_INSTRUCTION, maxRetries: MAX_RETRIES, stopOnTruncated: true });
  return { ask, wrap, opts, shownProblem: () => lastProblem };
}

/** Der Text zu einem Fehler des Laufs (Abbruch, kein Endpunkt, sonstiger Fehler) als Ergebnis des Kerns. */
function failedRun(e: unknown, call: RunCall<SvgSession>): RunResult<SvgSession> {
  if (call.signal.aborted) return { ok: false, kind: "aborted" };
  if (e instanceof LlmAskError) {
    if (e.kind === "aborted") return { ok: false, kind: "aborted" };
    if (e.kind === "no-endpoint") return { ok: false, kind: "no-endpoint", detail: noEndpointMessage(e) };
    return error(t("run.error", e.detail));
  }
  return error(t("run.error", errorMessage(e)));
}

/** Reparatur am Bestand (Spec § 8): das fehlerhafte SVG samt Befund geht ans Modell, mit derselben Rückfrage wie beim Erzeugen; das Ergebnis ist eine Runde `repair`.
 *  Ist der Ausgang unlesbar, ist der Diff nicht zerlegbar und die Runde steht als „ganzes Bild“. Wirft nicht. */
export async function runSvgRepair(call: RunCall<SvgSession>, d: SvgRunDeps, o: { text: string; problem: string; instruction: string }): Promise<RunResult<SvgSession>> {
  const guard = d.guard ?? svgGuard;
  const { ask, wrap, opts, shownProblem } = asking(call, d);
  const { session } = call;
  const start = session.rounds.rounds.length === 0 ? { ...session, startText: o.text } : session;
  call.io.start();
  try {
    const messages = buildRepairMessages(o.text, o.problem);
    const tooBig = await overflowMessage(messages, d);
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    if (tooBig !== null) return error(tooBig);
    const res = await askUntilValid(ask, (raw) => wrap(validateRepair(raw, { guard, base: o.text })), opts(messages));
    if (!res.ok) return failed(res, call, "repair", d, shownProblem());
    const diff = res.value.diff;
    const body: SvgRound["body"] = diff.decomposable ? { form: "list", entries: diff.entries, decisions: [] } : { form: "whole", text: res.value.svg, decision: "accepted" };
    const added = addRound(start, { art: "repair", instruction: o.instruction, basedOn: start.rounds.active >= 0 ? start.rounds.active : null, body });
    return "problem" in added ? error(t("run.noRound", problemText(added.problem))) : { ok: true, session: added, message: t("run.doneRepair") };
  } catch (e) {
    return failedRun(e, call);
  }
}

/** Die Antwort blieb ungültig. Abgeschnitten heißt: ein Budget, kein Modellfehler, und keine zweite Anfrage (Review-Fokus 1). Der Rohtext bleibt im Antwortbereich stehen. */
function failed(res: Extract<AskUntilValidResult<unknown>, { ok: false }>, call: RunCall<SvgSession>, task: "create" | "refine" | "repair", d: SvgRunDeps, shown: string): RunResult<SvgSession> {
  if (res.truncated) return error(t("run.tooBig", res.raw.length));
  // Für die Reparatur gibt es keine Messung: kein Hinweis auf ein einfacheres Wort oder ein größeres Modell, nur der Satz, dass nichts geändert wurde.
  if (task === "repair") return error(`${t("run.failed", shown)} ${t("run.repairFailed")}`);
  const hint = svgFailureHint(call.model, task, { family: d.llm.source().family, texts: qualityTexts() });
  return error(`${t("run.failed", shown)} ${hint}`);
}
