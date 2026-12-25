// vendored from obsidian-kit@0.169.0, src/obsidian/round-review.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** The review list of the active round on `review-list`: one card per entry with accept, reject and comment, "all" buttons, and a
 *  whole round as one card. Every decision goes through `decide` and replaces the session. Cards of a round another one builds on are
 *  locked. A rule round has nothing to decide: it shows its changes as redline lines.
 *
 *  Origin: svg-studio `obsidian/panel/review.ts` (wave 49). The format parts are hooks: `card`, `jump`, `thumb`. Own classes are
 *  `<cls>-review`, `-card-comment`, `-card-comment-label`, `-compare`, `-compare-cell`, `-compare-label`, `-rule`, `-rule-head`,
 *  `-rule-line`; their styles belong to the plugin. */

import { errorMessage } from "../kit/error-message";
import {
  baseTextOfRound, decide, decisionOf, entryCount, type Decision, type ReviewRound, type ReviewSession, type RoundEngine, type RoundFailure, type RoundProblem,
} from "../kit/review-rounds";
import type { ChangesCtx } from "./prompt-panel";
import { renderRedline, type RedlineSegment } from "./redline";
import { buildReviewList, type ReviewChange, type ReviewListStrings } from "./review-list";

export interface RoundReviewStrings<P> {
  list: ReviewListStrings;
  author(art: string): string;
  round(n: number): string;
  /** Status after a decision that did not go through. */
  failed(detail: string): string;
  problem(problem: P | RoundProblem): string;
  /** Text of the single card of a whole round. */
  whole(art: string): string;
  before: string;
  after: string;
  commentLabel: string;
  ruleHead: string;
}

export interface RoundCard {
  changeKind: ReviewChange["changeKind"];
  segments: ReviewChange["segments"] & readonly RedlineSegment[];
}

export interface RoundReviewDeps<E, Rule extends string, P extends RoundProblem> {
  engine: RoundEngine<E, Rule, P>;
  cls: string;
  strings: RoundReviewStrings<P>;
  card(entry: E): RoundCard;
  /** Click on a card body. */
  jump?(entry: E): void;
  /** A small preview of a text; with it a whole round shows before and after. */
  thumb?(host: HTMLElement, text: string): void;
  /** Asks for the comment (prefilled with the current one), `null` = cancel. Without it there is no comment button. */
  comment?: (initial: string) => Promise<string | null>;
}

export function renderRoundReview<E, Art extends string, Rule extends string, P extends RoundProblem, S extends ReviewSession<E, Art, Rule>>(
  host: HTMLElement, round: ReviewRound<E, Art, Rule> | null, session: S, ctx: ChangesCtx<S>, d: RoundReviewDeps<E, Rule, P>,
): void {
  if (round === null) return;
  const index = session.rounds.active;
  const s = d.strings;
  const before = baseTextOfRound(session, round);
  const b = round.body;
  if (b.form === "rule") {
    if (before !== null) renderRule(host, round, before, d);
    return;
  }
  // A new document has no "before": nothing would be replaced.
  if (b.form === "whole" && before === null) return;
  const stale = session.rounds.rounds.some((x) => x.basedOn === index);
  const author = s.author(round.art);
  const when = s.round(index + 1);

  const items: ReviewChange[] =
    b.form === "list"
      ? b.entries.map((e, i): ReviewChange => ({ kind: "change", id: String(i), author, when, ...d.card(e), stale, decision: decisionOf(round, i).state }))
      : [{ kind: "change", id: "0", author, when, changeKind: "substitution", stale, decision: b.decision, segments: [{ kind: "same", text: s.whole(round.art) }] }];

  const fail = (p: P | RoundProblem): void => { ctx.setStatus("error", s.failed(s.problem(p))); };
  const decideWith = (now: S, entry: number, patch: Partial<Decision>): S | RoundFailure<P> =>
    decide(d.engine, now, index, entry, { ...decisionOf(now.rounds.rounds[index] ?? round, entry), ...patch });
  const apply = (next: S | RoundFailure<P>): void => {
    if ("problem" in next) fail(next.problem);
    else ctx.setSession(next);
  };

  /** The kit list is locked until the dialog closes; the card keeps its state, only the comment is added. */
  const askComment = async (entry: number): Promise<void> => {
    if (d.comment === undefined) return;
    const text = await d.comment(decisionOf(ctx.session().rounds.rounds[index] ?? round, entry).comment ?? "");
    if (text === null || ctx.busy()) return;
    apply(decideWith(ctx.session(), entry, { comment: text }));
  };

  const root = buildReviewList(host, {
    items,
    strings: s.list,
    onAction: (action, id) => {
      if (ctx.busy()) return;
      const entry = Number(id);
      if (action === "comment") return askComment(entry);
      if (action === "jump") {
        const e = b.form === "list" ? b.entries[entry] : undefined;
        if (e !== undefined) d.jump?.(e);
        return;
      }
      if (action !== "accept" && action !== "reject") return;
      apply(decideWith(ctx.session(), entry, { state: action === "accept" ? "accepted" : "rejected" }));
    },
    onBulk: (action) => {
      if (ctx.busy()) return;
      // All or nothing: if one entry fails, the session stays.
      let next = ctx.session();
      for (let i = 0; i < entryCount(round); i++) {
        const r = decideWith(next, i, { state: action === "accept-all" ? "accepted" : "rejected" });
        if ("problem" in r) { fail(r.problem); return; }
        next = r;
      }
      ctx.setSession(next);
    },
    onError: (e) => { ctx.setStatus("error", s.failed(errorMessage(e))); },
  });
  root.addClass(`${d.cls}-review`);
  // No comment button without a dialog, on a whole round (it keeps only the state) or behind a later round.
  if (d.comment === undefined || b.form !== "list" || stale) for (const btn of Array.from(root.querySelectorAll(".okit-review-comment"))) btn.remove();
  if (b.form === "list") {
    b.decisions.forEach((dec, i) => {
      const comment = dec.comment?.trim();
      if (comment === undefined || comment === "") return;
      const main = root.querySelector<HTMLElement>(`.okit-review-card[data-id="${String(i)}"] .okit-review-main`);
      if (main === null) return;
      const line = main.createDiv({ cls: `${d.cls}-card-comment` });
      line.createSpan({ cls: `${d.cls}-card-comment-label`, text: `${s.commentLabel}: ` });
      line.createSpan({ text: comment });
    });
  }
  // The kit locks stale cards but not the "all" buttons.
  if (stale) for (const btn of Array.from(root.querySelectorAll<HTMLButtonElement>(".okit-review-bulk button"))) btn.disabled = true;
  if (b.form === "whole" && before !== null && d.thumb !== undefined) {
    const main = root.querySelector<HTMLElement>(".okit-review-main");
    if (main === null) return;
    const grid = main.createDiv({ cls: `${d.cls}-compare` });
    for (const [label, text] of [[s.before, before], [s.after, b.text]] as const) {
      const cell = grid.createDiv({ cls: `${d.cls}-compare-cell` });
      cell.createDiv({ cls: `${d.cls}-compare-label`, text: label });
      d.thumb(cell, text);
    }
  }
}

function renderRule<E, Art extends string, Rule extends string, P extends RoundProblem>(
  host: HTMLElement, round: ReviewRound<E, Art, Rule>, before: string, d: RoundReviewDeps<E, Rule, P>,
): void {
  const box = host.createDiv({ cls: `${d.cls}-rule` });
  box.createDiv({ cls: `${d.cls}-rule-head`, text: d.strings.ruleHead });
  const diff = d.engine.diff(before, round.result);
  if (!diff.decomposable) {
    box.createDiv({ cls: `${d.cls}-rule-line`, text: d.strings.whole(round.art) });
    return;
  }
  for (const e of diff.entries) renderRedline(box.createDiv({ cls: `${d.cls}-rule-line` }), d.card(e).segments);
}
