// vendored from code-kit@0.145.0, src/ts/pure/render-marks.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Crash marks for risky rendering: the list, as a plain value. The watchdog is `web/render-guard`, the durable store `web/render-mark-store`.
 *
 *  Before something that may freeze the app is drawn (an SVG, a diagram, a 3D model), a mark with the fingerprint of its text is set. It does NOT fall
 *  on an event (`load` plus two frames come before the hang for raster costs, measured) but when the main thread was demonstrably responsive afterwards.
 *  A mark that is still there in a later session (the app froze and was killed) or that is `slow` means: do not draw this by itself again.
 *  Covered: hangs from about 1 s and permanent load (frames above about 450 ms) followed by a crash or a kill. Not covered: hangs under about a second that
 *  the user just sits out; a hang that begins after the watch window (a CSS animation with a long delay); a picture below the visible area that is only
 *  painted on scroll; pictures watched at the same time share every gap. A mark of the running session without `slow` is only a picture being drawn:
 *  a second block with the same text must not stay away because of it.
 *
 *  Origin: svg-studio `core/render-guard.ts` (obsidian-kit `src/apps/svg-studio`, Welle 48 E23). Its `COST_LIMIT` and `CLICK_COST` stay in the app
 *  (they belong to the SVG cost estimate). Fixed against the source: with `MAX_MARKS` marks of other sessions or slow ones (expired ones were never
 *  purged) `addMark` dropped the mark it had just set, so the protection was off for good; a second drawing begun on a full list dropped the mark of the
 *  first one while it was still running; rotating a long stored list was quadratic. */
import { isRecord } from "./is-record";

export interface Mark {
  /** Fingerprint of the text (SHA-256, hex). */
  fp: string;
  /** Time of the mark (wall clock, ms since the epoch): age and order. */
  at: number;
  /** Session of the consumer (random per load) that set the mark. */
  session: string;
  /** Drawing took too long: the mark stays, in its own session too. */
  slow?: true;
}

/** So many marks are kept beside the running drawings of the own session; those of other sessions and `slow` ones drop out, oldest first. A running
 *  drawing does not count: the list is longer while drawings run (a restart keeps the newest `MAX_MARKS + MAX_RUNNING`). Expired marks go first. */
export const MAX_MARKS = 50;
/** So many running drawings of the own session are marked at once; beyond that the oldest of them loses its mark (warned once per call). Without a
 *  bound every mark is written with all the others: 10,000 drawings begun and never settled took 19.6 s (gegenmessung W48). */
export const MAX_RUNNING = 200;
/** If `load` comes later than this many ms after the mark was set (style cost before loading), the picture is `slow` at once. */
export const SLOW_MS = 1500;
/** Beat of the watchdog. */
export const TICK_MS = 250;
/** A tick this many ms later than planned was a hang: the mark becomes `slow`. */
export const SLOW_GAP_MS = 1000;
/** A delay above this (but below `SLOW_GAP_MS`) is not calm: the calm window starts again. */
export const CALM_GAP_MS = 300;
/**
 * Permanent load: the share of late time in the observed time. One delay counts at most `CALM_GAP_MS` (a single spike below the hang is no permanent load);
 * from `SLOW_LOAD_FROM_MS` of observed time a share of `SLOW_LOAD_RATIO` makes the mark `slow`. Measured: frames of 450 to 530 ms give about 45 %,
 * of 600 to 700 ms about 46 %; an absolute sum already tipped over on one gap of 0.8 s.
 */
export const SLOW_LOAD_RATIO = 0.35;
export const SLOW_LOAD_FROM_MS = 1000;
/** The main thread has to stay calm this long before the mark falls (the measured hangs begin within 100 ms of setting it). */
export const CALM_MS = 2000;
/** Nobody waits longer: then the mark falls without calm (the app was only busy). */
export const MAX_WATCH_MS = 15000;
/** A mark older than this never prevents drawing (a stuck mark must not lock a block for good). A week, not an hour: the app freezes, is killed and
 *  reopened the next morning. */
export const MARK_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const expired = (m: Mark, now: number): boolean => now - m.at > MARK_MAX_AGE_MS;

/** Puts `mark` at the end in place of one with the same fingerprint; drops expired marks and the excess of those that are no running drawing. Linear. */
function append(marks: readonly Mark[], mark: Mark): Mark[] {
  const kept = marks.filter((m) => m.fp !== mark.fp && !expired(m, mark.at));
  const running = (m: Mark): boolean => m.session === mark.session && m.slow !== true;
  const count = kept.reduce((n, m) => (running(m) ? n + 1 : n), 0);
  let excess = kept.length - count - (MAX_MARKS - 1);
  let overRunning = count - (MAX_RUNNING - (running(mark) ? 1 : 0));
  if (overRunning > 0) console.warn(`render-marks: more than ${String(MAX_RUNNING)} drawings running, the oldest loses its mark`);
  const out = kept.filter((m) => (running(m) ? overRunning-- <= 0 : excess-- <= 0));
  out.push(mark);
  return out;
}

/** Reads the stored list; every invalid or expired (`now`: wall clock) entry drops on its own, anything unreadable gives an empty list. */
export function parseMarks(raw: unknown, now: number = Date.now()): Mark[] {
  if (!Array.isArray(raw)) return [];
  const out: Mark[] = [];
  for (const m of raw as unknown[]) {
    if (isRecord(m) && typeof m.fp === "string" && /^[0-9a-f]{64}$/.test(m.fp) && typeof m.at === "number" && Number.isFinite(m.at)) {
      const mark: Mark = { fp: m.fp, at: m.at, session: typeof m.session === "string" ? m.session : "", ...(m.slow === true ? { slow: true as const } : {}) };
      if (!expired(mark, now)) out.push(mark);
    }
  }
  // The running ones of the last session are stored too; cutting at `MAX_MARKS` would drop the slow marks in front of them.
  return out.slice(-(MAX_MARKS + MAX_RUNNING));
}

/** Sets the mark (one with the same fingerprint is replaced and moves to the end; a `slow` mark stays `slow`). */
export function addMark(marks: readonly Mark[], fp: string, at: number, session: string): Mark[] {
  // An expired slow mark is not renewed: it would lock again after every free drawing.
  const slow = marks.some((m) => m.fp === fp && m.slow === true && !expired(m, at));
  return append(marks, { fp, at, session, ...(slow ? { slow: true as const } : {}) });
}

/** Turns the mark into a `slow` mark (it stays until the user asks to draw anyway). Without a mark one stands afterwards. */
export function markSlow(marks: readonly Mark[], fp: string, at: number, session: string): Mark[] {
  return append(marks, { fp, at, session, slow: true });
}

/** Removes the mark of this fingerprint. With `onlyOwn` (the own session) only an own mark without `slow`. */
export function removeMark(marks: readonly Mark[], fp: string, onlyOwn?: string): Mark[] {
  return marks.filter((m) => m.fp !== fp || (onlyOwn !== undefined && (m.session !== onlyOwn || m.slow === true)));
}

/**
 * Does the mark block drawing? Yes if it is `slow` or from another session (the app was ended after it). A mark of the own session without `slow`
 * belongs to a picture being drawn. Never block: a mark without a known session (broken entry) and one older than `MARK_MAX_AGE_MS` (`now` is the wall
 * clock, like `Mark.at`).
 */
export function isBlocked(marks: readonly Mark[], fp: string, session: string, now: number): boolean {
  return marks.some((m) => m.fp === fp && m.session !== "" && !expired(m, now) && (m.slow === true || m.session !== session));
}
