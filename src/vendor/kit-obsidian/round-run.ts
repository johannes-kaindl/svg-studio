// vendored from obsidian-kit@0.173.1, src/obsidian/round-run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The run of a prompt panel with rounds: create or refine (and repair) over a `FormatAdapter`, with the retry on an invalid answer,
 *  the check against the model's context and the mapping of failures to the panel host. The result is a new round (`review-rounds`).
 *  Sampling, model and endpoint are set on the connection; prompts, checks and every sentence come from the caller.
 *
 *  Origin: svg-studio `obsidian/panel/run.ts` (wave 49), without its SVG parts. */

import type { AskUntilValidResult, TextMessage } from "../kit/answer-retry";
import { askUntilValid } from "../kit/answer-retry";
import { errorMessage } from "../kit/error-message";
import { CHARS_PER_TOKEN, contextOverflow, estimateTokens } from "../kit/model-context";
import type { HostRunCall, HostRunResult } from "../kit/panel-host";
import { taskKind, type Target } from "../kit/panel-session";
import { addRound, feedbackOf, refineBaseText, type ReviewSession, type RoundBody, type RoundFailure, type RoundProblem } from "../kit/review-rounds";
import { validateCreateWith, validateRefineWith, validateRepairWith, type AnswerVerdict, type FormatAdapter, type RefineAnswer } from "../kit/round-protocol";
import { activeRound } from "../kit/rounds";
import { askFor, LlmAskError } from "./llm-ask";
import type { LlmConnection } from "./llm-connection";
import { isManagerErrorCode, noEndpointText, resolveLlmConnectionStrings } from "./llm-connection-strings";
import { transportErrorSentence } from "./transport-error-texts";

/** The first request plus at most this many retries. */
export const ROUND_MAX_RETRIES = 2;
/** Below this estimate the endpoint is not asked for its context: no model that drives a panel has less. */
const CONTEXT_CHECK_FROM_TOKENS = 1000;

export type RoundTask = "create" | "refine" | "repair";

export interface RoundRunStrings<F, P> {
  /** Language of the kit's own sentence about an endpoint of the endpoint manager. */
  lang: NonNullable<Parameters<typeof resolveLlmConnectionStrings>[0]>["lang"];
  targetGone: string;
  noEndpoint(detail: string): string;
  error(detail: string): string;
  inputTooBig(tokens: number, limit: number): string;
  /** Status from the second attempt on; `problem` is `fault(…)` of the last answer. */
  attempt(n: number, max: number, problem: string): string;
  /** The cause of an invalid answer in the interface language. */
  fault(fault: F): string;
  /** The answer was cut off (`length` characters arrived). */
  truncated(length: number): string;
  /** Every attempt was invalid. */
  failed(problem: string, task: RoundTask, model: string): string;
  noRound(problem: P | RoundProblem): string;
  done: Record<RoundTask, string>;
}

export interface RoundRunDeps<E, F, Rule extends string, P extends RoundProblem> {
  llm: Pick<LlmConnection, "complete" | "source">;
  adapter: FormatAdapter<E, F, Rule, P>;
  strings: RoundRunStrings<F, P>;
  readTargetText: (t: Target) => Promise<string | null>;
  /** The context the model has at the endpoint now (tokens), `null` if unknown. Absent or throwing: not checked. */
  contextLimit?: () => Promise<number | null>;
}

const error = <S>(message: string): HostRunResult<S> => ({ ok: false, kind: "error", message });

/** A message if even the optimistic estimate does not fit into the context (`max_tokens` not counted). Never throws. */
async function overflowMessage<E, F, Rule extends string, P extends RoundProblem>(messages: readonly TextMessage[], d: RoundRunDeps<E, F, Rule, P>): Promise<string | null> {
  if (d.contextLimit === undefined) return null;
  const chars = messages.reduce((n, m) => n + m.content.length, 0);
  if (chars < CONTEXT_CHECK_FROM_TOKENS * CHARS_PER_TOKEN.optimistic) return null;
  let limit: number | null;
  try {
    limit = await d.contextLimit();
  } catch {
    return null;
  }
  const over = contextOverflow(estimateTokens(chars, "optimistic"), limit);
  return over === null ? null : d.strings.inputTooBig(over.tokens, over.limit);
}

/** Request, verdict wrapper and retry options: every attempt clears the answer area, from the second on the status says why. */
function asking<S, E, F, Rule extends string, P extends RoundProblem>(call: HostRunCall<S>, d: RoundRunDeps<E, F, Rule, P>) {
  const { io } = call;
  let lastProblem = "";
  const wrap = <V>(verdict: AnswerVerdict<V, F>): AnswerVerdict<V, F> => {
    if (!verdict.ok) lastProblem = d.strings.fault(verdict.fault);
    return verdict;
  };
  const ask = askFor(d.llm, {
    signal: call.signal,
    // The answer writes a document back: non-breaking hyphens and narrow spaces stay.
    normalizeChars: false,
    onToken: (text) => { io.onToken(text); },
    onReasoning: (text) => { io.onReasoning(text); },
    onContentReset: () => { io.onContentReset(); },
    onAttempt: (n) => {
      if (n === 1) return;
      io.clearAnswer();
      io.setStatus("checking", d.strings.attempt(n, ROUND_MAX_RETRIES + 1, lastProblem));
    },
  });
  const opts = (messages: TextMessage[]) => ({ messages, instruction: d.adapter.retryInstruction, maxRetries: ROUND_MAX_RETRIES, stopOnTruncated: true });
  return { ask, wrap, opts, shownProblem: () => lastProblem };
}

function failedRun<S, E, F, Rule extends string, P extends RoundProblem>(e: unknown, call: HostRunCall<S>, d: RoundRunDeps<E, F, Rule, P>): HostRunResult<S> {
  if (call.signal.aborted) return { ok: false, kind: "aborted" };
  const shown = (detail: string): string => transportErrorSentence(detail, d.strings.lang) ?? detail;
  if (e instanceof LlmAskError) {
    if (e.kind === "aborted") return { ok: false, kind: "aborted" };
    if (e.kind === "no-endpoint") {
      const manager = e.sourceKind === "manager" && isManagerErrorCode(e.detail);
      const detail = manager ? noEndpointText(resolveLlmConnectionStrings({ lang: d.strings.lang }), { kind: "manager" }, e.detail) : d.strings.noEndpoint(e.detail);
      return { ok: false, kind: "no-endpoint", detail };
    }
    return error(d.strings.error(shown(e.detail)));
  }
  return error(d.strings.error(shown(errorMessage(e))));
}

/** The answer stayed invalid. Cut off means a budget, not the model; the raw text stays in the answer area. */
function failed<S, E, F, Rule extends string, P extends RoundProblem>(
  res: Extract<AskUntilValidResult<unknown>, { ok: false }>, call: HostRunCall<S>, task: RoundTask, d: RoundRunDeps<E, F, Rule, P>, shown: string,
): HostRunResult<S> {
  return error(res.truncated ? d.strings.truncated(res.raw.length) : d.strings.failed(shown, task, call.model));
}

/** A list of entries, or one whole text if the answer cannot be split: never silently lost. */
function bodyOf<E, Rule extends string>(answer: RefineAnswer<E>): RoundBody<E, Rule> {
  return answer.diff.decomposable ? { form: "list", entries: answer.diff.entries, decisions: [] } : { form: "whole", text: answer.doc, decision: "accepted" };
}

/** Appends the round; `create`, `prompt` and `repair` must be among the arts of the session. */
function added<E, F, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, string, Rule>>(
  d: RoundRunDeps<E, F, Rule, P>, session: S, r: { art: "create" | "prompt" | "repair"; instruction: string; basedOn: number | null; body: RoundBody<E, Rule> }, message: string,
): HostRunResult<S> {
  const next: S | RoundFailure<P> = addRound<E, string, Rule, P, S>(d.adapter, session, r);
  return "problem" in next ? error(d.strings.noRound(next.problem)) : { ok: true, session: next, message };
}

const basedOnActive = <E, Art extends string, Rule extends string>(s: ReviewSession<E, Art, Rule>): number | null => (s.rounds.active >= 0 ? s.rounds.active : null);

/** Create or refine, then one new round. Never throws. */
export async function runRoundPrompt<E, F, Art extends string, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, Art, Rule>>(
  call: HostRunCall<S>, d: RoundRunDeps<E, F, Rule, P>,
): Promise<HostRunResult<S>> {
  const { session, instruction, io } = call;
  const { adapter, strings } = d;
  const task = taskKind(session);
  let start = session;
  let base = "";

  if (task === "refine") {
    // The target is read only for the first refinement; later ones build on the active round's result.
    const current = session.rounds.rounds.length === 0 ? await d.readTargetText(session.target) : null;
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    const text = refineBaseText(session, current);
    if (text === null) return error(strings.targetGone);
    const can = adapter.canRefine?.(text);
    if (can !== undefined && !can.ok) return error(can.reason);
    base = text;
    if (session.rounds.rounds.length === 0) start = { ...session, startText: text };
  }

  const { ask, wrap, opts, shownProblem } = asking(call, d);
  io.start();
  try {
    if (task === "create") {
      const res = await askUntilValid(ask, (raw) => wrap(validateCreateWith(adapter, raw, instruction)), opts(adapter.messages.create(instruction)));
      if (!res.ok) return failed(res, call, task, d, shownProblem());
      return added(d, start, { art: "create", instruction, basedOn: null, body: { form: "whole", text: res.value.doc, decision: "accepted" } }, strings.done.create);
    }
    // Rejections and comments of the active round; without any the measured template stays untouched.
    const last = activeRound(session.rounds);
    const feedback = last === null ? [] : feedbackOf(last, (e) => adapter.label(e));
    const messages = adapter.messages.refine(base, instruction, feedback);
    const tooBig = await overflowMessage(messages, d);
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    if (tooBig !== null) return error(tooBig);
    const res = await askUntilValid(ask, (raw) => wrap(validateRefineWith(adapter, raw, { base })), opts(messages));
    if (!res.ok) return failed(res, call, task, d, shownProblem());
    return added(d, start, { art: "prompt", instruction, basedOn: basedOnActive(start), body: bodyOf(res.value) }, strings.done.refine);
  } catch (e) {
    return failedRun(e, call, d);
  }
}

/** A broken text and its finding go to the model; the result is a round `repair`. Never throws. */
export async function runRoundRepair<E, F, Art extends string, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, Art, Rule>>(
  call: HostRunCall<S>, d: RoundRunDeps<E, F, Rule, P>, o: { text: string; problem: string; instruction: string },
): Promise<HostRunResult<S>> {
  const { ask, wrap, opts, shownProblem } = asking(call, d);
  const { session } = call;
  const start = session.rounds.rounds.length === 0 ? { ...session, startText: o.text } : session;
  call.io.start();
  try {
    const messages = d.adapter.messages.repair(o.text, o.problem);
    const tooBig = await overflowMessage(messages, d);
    if (call.signal.aborted) return { ok: false, kind: "aborted" };
    if (tooBig !== null) return error(tooBig);
    const res = await askUntilValid(ask, (raw) => wrap(validateRepairWith(d.adapter, raw, { base: o.text })), opts(messages));
    if (!res.ok) return failed(res, call, "repair", d, shownProblem());
    return added(d, start, { art: "repair", instruction: o.instruction, basedOn: basedOnActive(start), body: bodyOf(res.value) }, d.strings.done.repair);
  } catch (e) {
    return failedRun(e, call, d);
  }
}
