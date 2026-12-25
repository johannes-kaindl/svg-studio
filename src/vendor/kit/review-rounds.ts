// vendored from code-kit@0.145.0, src/ts/pure/review-rounds.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Rounds with a decision per entry: a model proposes changes, each can be accepted, rejected or commented, and accepting the
 *  session applies what was accepted to the text that is there NOW. The format is the caller's (`RoundEngine<E>`: how two texts
 *  differ and how entries are applied); this module owns the round bookkeeping.
 *
 *  Origin: obsidian-kit `apps/svg-studio/core/session.ts` (wave 49), without its SVG parts. Built on `panel-session` and `rounds`.
 *  Hand rounds (entries made from field edits) stay with the caller: build the round and use `applyRound` / `baseTextOfRound`.
 *
 *  A round stores what happened (`art`, `instruction`, `body`) and `result`, the text after its accepted entries. A round another one
 *  builds on is locked. Problems are values (code and parameters, never a sentence).
 *
 *  Pure: no I/O, no clock. */

import { baseTextForRefine, chainOf, type PanelSession } from "./panel-session";
import type { Feedback } from "./round-protocol";
import { pushRound } from "./rounds";

export type Decision = { state: "accepted" | "rejected"; comment?: string };

export type RoundBody<E, Rule extends string = string> =
  | { form: "list"; entries: E[]; decisions: Decision[] } // decisions[i] belongs to entries[i]; missing means accepted
  | { form: "whole"; text: string; decision: "accepted" | "rejected" } // a creation, or an answer that cannot be split into entries
  | { form: "rule"; rule: Rule }; // derived again on whatever text is current

export interface ReviewRound<E, Art extends string = string, Rule extends string = string> {
  art: Art;
  instruction: string;
  /** Index of the round this one builds on; `null`: it starts from the text at opening time. */
  basedOn: number | null;
  body: RoundBody<E, Rule>;
  result: string;
}

export interface ReviewSession<E, Art extends string = string, Rule extends string = string> extends PanelSession<ReviewRound<E, Art, Rule>> {
  /** Text at opening time; `null` for a new document. */
  startText: string | null;
}

export interface RoundProblem<Code extends string = string> {
  code: Code;
  params: ReadonlyArray<string | number | null>;
  /** 1-based number of the round at which accepting failed. */
  round?: number;
}

/** The codes this module raises itself; an engine adds its own. */
export type CoreProblemCode =
  | "no-base" | "target-changed" | "round-missing" | "round-unknown" | "round-locked"
  | "entry-unknown" | "entry-single" | "entry-none" | "chain-broken" | "nothing-to-apply";

export type RoundStep<P extends RoundProblem = RoundProblem> = { ok: true; text: string } | { ok: false; problem: P };

export interface RoundEngine<E, Rule extends string = string, P extends RoundProblem = RoundProblem> {
  /** `unchanged`: there is nothing to decide, the answer counts as no change (`validateRefineWith` asks again). */
  diff(base: string, answer: string): { decomposable: true; entries: E[]; unchanged?: boolean } | { decomposable: false; why: string };
  /** `text` with the entries whose index is in `accepted`. All or nothing. */
  apply(text: string, entries: readonly E[], accepted: ReadonlySet<number>): RoundStep<P>;
  /** Two texts that count as the same starting point. */
  sameStand(a: string, b: string): boolean;
  rules?: Partial<Record<Rule, (text: string) => RoundStep<P>>>;
  /** A rule round that is not the active one is applied to a changed text (`now`, it saw `then`): a problem if later entries would
   *  then point at the wrong things. */
  ruleConflict?(rule: Rule, now: string, then: string): P | null;
}

type Problem<P> = P | RoundProblem<CoreProblemCode>;
export type RoundFailure<P extends RoundProblem = RoundProblem> = { problem: Problem<P> };

const core = (code: CoreProblemCode, ...params: RoundProblem["params"]): RoundProblem<CoreProblemCode> => ({ code, params });
const stepFail = (code: CoreProblemCode): { ok: false; problem: RoundProblem<CoreProblemCode> } => ({ ok: false, problem: core(code) });

/** The round applied to the text that is current (`null`: there is none). */
export function applyRound<E, Rule extends string, P extends RoundProblem>(
  engine: RoundEngine<E, Rule, P>, text: string | null, r: { body: RoundBody<E, Rule> },
): RoundStep<Problem<P>> {
  const b = r.body;
  if (b.form === "whole") {
    if (b.decision === "accepted") return { ok: true, text: b.text };
    return text === null ? stepFail("no-base") : { ok: true, text };
  }
  if (text === null) return stepFail("no-base");
  if (b.form === "rule") return engine.rules?.[b.rule]?.(text) ?? stepFail("chain-broken");
  return engine.apply(text, b.entries, new Set(b.entries.flatMap((_, i) => (b.decisions[i]?.state === "accepted" ? [i] : []))));
}

/** The text this round sits on: the result of the round it is based on, else the text at opening time. */
export function baseTextOfRound<E, Art extends string, Rule extends string>(s: ReviewSession<E, Art, Rule>, r: { basedOn: number | null }): string | null {
  return r.basedOn === null ? s.startText : (s.rounds.rounds[r.basedOn]?.result ?? null);
}

function withDecisions<E, Rule extends string>(b: RoundBody<E, Rule>): RoundBody<E, Rule> {
  if (b.form !== "list") return b;
  return { ...b, decisions: b.entries.map((_, i): Decision => b.decisions[i] ?? { state: "accepted" }) };
}

export function addRound<E, Art extends string, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, Art, Rule>>(
  engine: RoundEngine<E, Rule, P>, s: S, r: Omit<ReviewRound<E, Art, Rule>, "result">,
): S | RoundFailure<P> {
  if (r.basedOn !== null && (!Number.isInteger(r.basedOn) || r.basedOn < 0 || r.basedOn >= s.rounds.rounds.length)) {
    return { problem: core("round-missing", r.basedOn + 1) };
  }
  const body = withDecisions(r.body);
  const step = applyRound(engine, baseTextOfRound(s, r), { body });
  if (!step.ok) return { problem: step.problem };
  return { ...s, rounds: pushRound(s.rounds, { ...r, body, result: step.text }) };
}

/** The decision on one entry. Locked once another round builds on this one. */
export function decide<E, Art extends string, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, Art, Rule>>(
  engine: RoundEngine<E, Rule, P>, s: S, round: number, entry: number, d: Decision,
): S | RoundFailure<P> {
  const r = s.rounds.rounds[round];
  if (r === undefined) return { problem: core("round-unknown", round + 1) };
  if (s.rounds.rounds.some((x) => x.basedOn === round)) return { problem: core("round-locked", round + 1) };
  let body: RoundBody<E, Rule>;
  if (r.body.form === "list") {
    if (!Number.isInteger(entry) || entry < 0 || entry >= r.body.entries.length) return { problem: core("entry-unknown", entry + 1) };
    body = { ...r.body, decisions: r.body.decisions.map((x, i) => (i === entry ? d : x)) };
  } else if (r.body.form === "whole") {
    if (entry !== 0) return { problem: core("entry-single") };
    body = { ...r.body, decision: d.state };
  } else {
    return { problem: core("entry-none") };
  }
  const step = applyRound(engine, baseTextOfRound(s, r), { body });
  if (!step.ok) return { problem: step.problem };
  const rounds = s.rounds.rounds.map((x, k) => (k === round ? { ...x, body, result: step.text } : x));
  return { ...s, rounds: { rounds, active: s.rounds.active } };
}

/** How many entries a round offers for a decision (`whole`: one, a rule: none). */
export function entryCount<E, Rule extends string>(r: { body: RoundBody<E, Rule> }): number {
  return r.body.form === "list" ? r.body.entries.length : r.body.form === "whole" ? 1 : 0;
}

/** The current decision on an entry (to keep its comment while deciding again). */
export function decisionOf<E, Rule extends string>(r: { body: RoundBody<E, Rule> }, entry: number): Decision {
  const b = r.body;
  if (b.form === "list") return b.decisions[entry] ?? { state: "accepted" };
  if (b.form === "whole") return { state: b.decision };
  return { state: "accepted" };
}

/** One round of the chain applied to the current text. A whole text and a rule with followers depend on the text they saw. */
function applyChained<E, Art extends string, Rule extends string, P extends RoundProblem>(
  engine: RoundEngine<E, Rule, P>, s: ReviewSession<E, Art, Rule>, text: string | null, r: ReviewRound<E, Art, Rule>, index: number,
  framed: ((t: string) => string) | null,
): RoundStep<Problem<P>> {
  const base = baseTextOfRound(s, r);
  const b = r.body;
  if (b.form === "whole" && b.decision === "accepted" && text !== null && base !== null && !engine.sameStand(text, base)) {
    return stepFail("target-changed");
  }
  if (b.form === "rule" && index !== s.rounds.active && text !== null && base !== null && !engine.sameStand(text, base)
    && !(framed !== null && engine.sameStand(text, framed(base)))) {
    const conflict = engine.ruleConflict?.(b.rule, text, base) ?? null;
    if (conflict !== null) return { ok: false, problem: conflict };
  }
  return applyRound(engine, text, r);
}

const BOM = "\uFEFF";

/** The line end of most lines of `text` (a tie counts as LF). **Decided (Welle 50):** an accepted whole-text round writes this one end on every line, so a
 *  file with mixed ends comes out uniform; keeping each line's own end would need a line diff in the round core, and no user has reported such a file. */
export function mainEol(text: string): "\n" | "\r\n" {
  const crlf = text.split("\r\n").length - 1;
  return crlf > text.split("\n").length - 1 - crlf ? "\r\n" : "\n";
}

/** `text` without the newlines it ends with. Cut from the back: a pattern anchored at the end is quadratic on a long run. */
function withoutFinalNewlines(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === "\n") end -= text[end - 2] === "\r" ? 2 : 1;
  return text.slice(0, end);
}

/** The line ends and the final newline of `current`, which a whole text (a model answer) would change. */
function inFrameOf(current: string, text: string): string {
  if (current === "") return text;
  const eol = mainEol(current);
  const out = current.includes("\n") ? text.replace(/\r?\n/g, eol) : text;
  if (!current.endsWith("\n")) return withoutFinalNewlines(out);
  return out.endsWith("\n") ? out : out + eol;
}

/** The text accepting writes: the accepted entries of all rounds up to the active one, in order, on the text that is current.
 *  The text of the last accepted whole-text round gets the line ends and the final newline of the current text; later rounds
 *  work on that. */
export function acceptText<E, Art extends string, Rule extends string, P extends RoundProblem>(
  engine: RoundEngine<E, Rule, P>, s: ReviewSession<E, Art, Rule>, current: string | null,
): RoundStep<Problem<P>> {
  const resolved = chainOf(s.rounds, (r) => r.basedOn);
  if (!resolved.ok) return stepFail("chain-broken");
  if (resolved.chain.length === 0) return stepFail("nothing-to-apply");
  let text: string | null = current;
  const replacing = [...resolved.chain].reverse().find((i) => {
    const b = s.rounds.rounds[i]?.body;
    return b?.form === "whole" && b.decision === "accepted";
  });
  let framed: ((t: string) => string) | null = null;
  for (const index of resolved.chain) {
    const round = s.rounds.rounds[index];
    if (round === undefined) return stepFail("chain-broken");
    // A list round after the framed whole text was made on the unframed result: it is applied there and framed again.
    const base = baseTextOfRound(s, round);
    const onFrame = framed !== null && round.body.form === "list" && base !== null && text !== base && text === framed(base);
    const raw = applyChained(engine, s, onFrame ? base : text, round, index, framed);
    const step = raw.ok && onFrame && framed !== null ? { ok: true as const, text: framed(raw.text) } : raw;
    if (!step.ok) return { ok: false, problem: { ...step.problem, round: index + 1 } };
    text = step.text;
    if (index === replacing && current !== null && text !== null) {
      framed = (t) => inFrameOf(current, t);
      text = framed(text);
    }
  }
  if (text === null) return stepFail("nothing-to-apply");
  // A leading BOM of the file stays: a whole text would drop it.
  return { ok: true, text: current !== null && current.startsWith(BOM) && !text.startsWith(BOM) ? BOM + text : text };
}

/** The text the next refinement builds on: the active round's result, else the current text. */
export function refineBaseText<E, Art extends string, Rule extends string>(s: ReviewSession<E, Art, Rule>, current: string | null): string | null {
  return baseTextForRefine(s, current, { textOf: (r) => r.result });
}

/** What goes back with the next request: rejected and commented entries. */
export function feedbackOf<E, Rule extends string>(r: { instruction: string; body: RoundBody<E, Rule> }, labelOf: (e: E) => string): Feedback[] {
  const b = r.body;
  const out: Feedback[] = [];
  if (b.form === "list") {
    b.entries.forEach((e, i) => {
      const d = b.decisions[i];
      if (d === undefined) return;
      const comment = d.comment?.trim();
      if (d.state === "rejected") out.push({ label: labelOf(e), decision: "rejected", ...(comment ? { comment } : {}) });
      else if (comment) out.push({ label: labelOf(e), decision: "comment", comment });
    });
  } else if (b.form === "whole" && b.decision === "rejected") {
    out.push({ label: r.instruction, decision: "rejected" });
  }
  return out;
}
