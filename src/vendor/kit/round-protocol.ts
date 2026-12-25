// vendored from code-kit@0.145.0, src/ts/pure/round-protocol.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The protocol side of `review-rounds`: what a format tells the run (`FormatAdapter`), the feedback block of the next request, the
 *  document inside a model answer, and the order in which an answer is checked. Prompts stay with the caller (measured prompts must
 *  not change with a kit release).
 *
 *  Origin: obsidian-kit `apps/svg-studio/core/protocol.ts` (wave 49), generalised. Pure. */

import type { TextMessage } from "./answer-retry";
import type { RoundEngine, RoundProblem } from "./review-rounds";
import { stripThinkBlocks } from "./think-splitter";

export interface Feedback {
  label: string;
  decision: "rejected" | "comment";
  comment?: string;
}

export interface FeedbackWords { heading: string; rejected: string }
/** German defaults, as svg-studio measured them. */
const GERMAN: FeedbackWords = { heading: "Rückmeldung zur letzten Runde:", rejected: "abgelehnt" };

/** The block appended to the user message of a refinement; `""` without anything to say. */
export function feedbackBlock(feedback: readonly Feedback[], words: FeedbackWords = GERMAN): string {
  const lines = feedback.flatMap((f) => {
    const comment = f.comment?.trim() ?? "";
    if (f.decision === "rejected") return [comment !== "" ? `- ${f.label}: ${words.rejected} (${comment})` : `- ${f.label}: ${words.rejected}`];
    return comment !== "" ? [`- ${f.label}: ${comment}`] : [];
  });
  return lines.length === 0 ? "" : `\n\n${words.heading}\n${lines.join("\n")}`;
}

export interface DocumentBounds {
  /** The opening tag (first match). */
  open: RegExp;
  /** The closing tag (last occurrence). */
  close: string | RegExp;
}

function lastEnd(text: string, close: string | RegExp): number {
  if (typeof close === "string") {
    const at = text.lastIndexOf(close);
    return at < 0 ? -1 : at + close.length;
  }
  let end = -1;
  for (const m of text.matchAll(new RegExp(close.source, close.flags.includes("g") ? close.flags : `${close.flags}g`))) end = m.index + m[0].length;
  return end;
}

/** The document in a raw answer: thought removed (`<think>`, a loose `</think>`, gemma's channel), from the opening tag to the last
 *  closing tag (fence and prose fall away). Gemma sometimes writes the document into the channel and leaves the answer empty: then
 *  the text before the channel tag counts. `null`: no document. */
export function extractDocument(raw: string, bounds: DocumentBounds): string | null {
  const find = (text: string): string | null => {
    const start = text.search(bounds.open);
    const end = lastEnd(text, bounds.close);
    return start < 0 || end <= start ? null : text.slice(start, end);
  };
  const opts = { dropStrayClose: true, dropUnclosed: true } as const;
  return find(stripThinkBlocks(raw, { ...opts, channel: true })) ?? find(stripThinkBlocks(raw, opts));
}

/** Everything a format tells the run. `F` is the caller's cause of an invalid answer (a value, no sentence). */
export interface FormatAdapter<E, F = unknown, Rule extends string = string, P extends RoundProblem = RoundProblem> extends RoundEngine<E, Rule, P> {
  extract(raw: string): string | null;
  /** Is the document well formed and allowed? */
  check(doc: string): F | null;
  /** Are the anchors the entries need there? */
  anchorsMissing?(doc: string): F | null;
  /** May this text be refined at all? `reason` is shown to the user. */
  canRefine?(base: string): { ok: true } | { ok: false; reason: string };
  /** Finishing touches on a created document (ids, units). */
  created?(doc: string, prompt: string): string;
  faults: { noDocument: F; unchanged: F };
  /** The sentence for the model in the retry. */
  faultLine(fault: F): string;
  messages: {
    create(prompt: string): TextMessage[];
    refine(base: string, instruction: string, feedback: readonly Feedback[]): TextMessage[];
    repair(doc: string, problem: string): TextMessage[];
  };
  retryInstruction: string;
  /** Card title and feedback label of an entry. */
  label(entry: E): string;
}

export type AnswerVerdict<V, F = unknown> = { ok: true; value: V } | { ok: false; problem: string; fault: F };
export interface RefineAnswer<E> { doc: string; diff: ReturnType<RoundEngine<E>["diff"]> }

type Checked<F> = { doc: string } | { fault: F };

function checked<E, F, Rule extends string, P extends RoundProblem>(a: FormatAdapter<E, F, Rule, P>, raw: string): Checked<F> {
  const doc = a.extract(raw);
  if (doc === null) return { fault: a.faults.noDocument };
  const fault = a.check(doc);
  return fault === null ? { doc } : { fault };
}

const failWith = <E, F, Rule extends string, P extends RoundProblem>(a: FormatAdapter<E, F, Rule, P>, fault: F): { ok: false; problem: string; fault: F } =>
  ({ ok: false, problem: a.faultLine(fault), fault });

export function validateCreateWith<E, F, Rule extends string, P extends RoundProblem>(
  a: FormatAdapter<E, F, Rule, P>, raw: string, prompt: string,
): AnswerVerdict<{ doc: string }, F> {
  const c = checked(a, raw);
  if ("fault" in c) return failWith(a, c.fault);
  return { ok: true, value: { doc: a.created?.(c.doc, prompt) ?? c.doc } };
}

/** A repair of a broken text: it may be unreadable, so "unchanged" is not asked. */
export function validateRepairWith<E, F, Rule extends string, P extends RoundProblem>(
  a: FormatAdapter<E, F, Rule, P>, raw: string, o: { base: string },
): AnswerVerdict<RefineAnswer<E>, F> {
  const c = checked(a, raw);
  if ("fault" in c) return failWith(a, c.fault);
  const missing = a.anchorsMissing?.(c.doc) ?? null;
  if (missing !== null) return failWith(a, missing);
  return { ok: true, value: { doc: c.doc, diff: a.diff(o.base, c.doc) } };
}

export function validateRefineWith<E, F, Rule extends string, P extends RoundProblem>(
  a: FormatAdapter<E, F, Rule, P>, raw: string, o: { base: string },
): AnswerVerdict<RefineAnswer<E>, F> {
  const c = checked(a, raw);
  if ("fault" in c) return failWith(a, c.fault);
  const missing = a.anchorsMissing?.(c.doc) ?? null;
  if (missing !== null) return failWith(a, missing);
  if (a.sameStand(o.base, c.doc)) return failWith(a, a.faults.unchanged);
  const diff = a.diff(o.base, c.doc);
  if (diff.decomposable && diff.unchanged === true) return failWith(a, a.faults.unchanged);
  return { ok: true, value: { doc: c.doc, diff } };
}
