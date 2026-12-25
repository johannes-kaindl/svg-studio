// vendored from code-kit@0.145.0, src/ts/web/render-guard.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Watchdog around a risky drawing: sets a crash mark before, watches the main thread afterwards. List: `pure/render-marks`, store: `web/render-mark-store`.
 *
 *  Flow per picture: `begin` writes the mark (the store starts the durable write before the caller sets `src`); after `load` the caller calls `settle`, and
 *  a timer watchdog measures how late its ticks come. A delay above `SLOW_GAP_MS` or permanent load (share of late time above `SLOW_LOAD_RATIO`) makes the
 *  mark `slow` and it stays; `CALM_MS` of calm lets it fall. Why a watchdog and not an event: `load` and two frames come BEFORE the hang for raster costs
 *  (masks, strokes, filters), measured.
 *
 *  What it cannot do: hangs under about a second; permanent load under about 35 % late time; a hang that begins after the watch window; a picture below the
 *  visible area that is painted on scroll; pictures watched at the same time are not told apart (one gap hits all of them).
 *
 *  Origin: svg-studio `obsidian/render-guard.ts` (obsidian-kit `src/apps/svg-studio`, Welle 48 E23), behaviour unchanged. */
import { addMark, CALM_GAP_MS, CALM_MS, isBlocked, markSlow, MAX_WATCH_MS, removeMark, SLOW_GAP_MS, SLOW_LOAD_FROM_MS, SLOW_LOAD_RATIO, SLOW_MS, TICK_MS } from "./render-marks";
import { sha256HexUtf8 } from "./sha256";
import type { MarkStore } from "./render-mark-store";

/** A running drawing: `settle` after `load` (the watchdog starts), `abort` if the picture is never painted (load error) or the block is torn down. */
export interface RenderTicket {
  settle(): void;
  abort(): void;
}

/** What the watchdog needs of the window (a real `Window` fits); without `setTimeout` the mark falls at once. */
export type GuardWindow = Pick<Window, "setTimeout" | "clearTimeout"> & {
  document?: { visibilityState?: string; addEventListener?: (type: string, cb: () => void) => void; removeEventListener?: (type: string, cb: () => void) => void };
  addEventListener?: (type: string, cb: () => void) => void;
  removeEventListener?: (type: string, cb: () => void) => void;
};

export interface RenderGuard {
  /** Is there a mark for this text that blocks drawing (earlier session or `slow`)? */
  isMarked(text: string): boolean;
  /** Set the mark BEFORE the picture is inserted; the store starts the durable write at once, so the mark stands even if the main thread hangs afterwards. */
  begin(text: string, win: GuardWindow): RenderTicket;
  /** Delete the mark ("show anyway"); the click also counts as `release`. */
  clear(text: string): void;
  /** Has the user released this text in this session? All places that draw share the answer. */
  released(text: string): boolean;
  /** Remember the release: the text is drawn without another click until the app restarts. */
  release(text: string): void;
  /** End all running tickets (the plugin unloads); an open hang makes the mark `slow`, otherwise it falls. */
  dispose(): void;
}

/** Window events that end a ticket (popout closed, app quitting): with the gap check, like `abort`. */
const GONE_EVENTS = ["pagehide", "beforeunload", "unload"] as const;

/** Permanent load: enough observed time and a high share of late time (each delay is already capped at `CALM_GAP_MS`). */
const loadHigh = (visibleMs: number, lateMs: number): boolean => visibleMs >= SLOW_LOAD_FROM_MS && lateMs / visibleMs >= SLOW_LOAD_RATIO;

/** Monotonic clock for the gaps: `Date.now` jumps (NTP, standby, manual change) and would make every watched picture `slow`. */
const monotonic = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export function createRenderGuard(
  store: MarkStore,
  clock: () => number = monotonic,
  session: string = Math.random().toString(36).slice(2),
  wall: () => number = () => Date.now(),
): RenderGuard {
  /** Pictures watched right now per fingerprint: the mark falls only when the last one is done. */
  const inflight = new Map<string, number>();
  /** End functions of the running tickets (for `dispose`). */
  const running = new Set<() => void>();
  /** Fingerprints of the texts released in this session (memory only). */
  const freed = new Set<string>();
  return {
    released: (text) => freed.has(sha256HexUtf8(text)),
    release: (text) => { freed.add(sha256HexUtf8(text)); },
    dispose() { for (const end of [...running]) end(); },
    isMarked: (text) => isBlocked(store.read(), sha256HexUtf8(text), session, wall()),
    clear: (text) => { freed.add(sha256HexUtf8(text)); store.write(removeMark(store.read(), sha256HexUtf8(text))); },
    begin(text, win) {
      const fp = sha256HexUtf8(text);
      inflight.set(fp, (inflight.get(fp) ?? 0) + 1);
      store.write(addMark(store.read(), fp, wall(), session));
      const started = clock();
      let phase: "loading" | "watching" | "done" = "loading";
      let timer: number | null = null;
      /** Time of the last tick; the open gap since is `clock() - last - TICK_MS`. */
      let last = started;
      /** Since when the window is visible again (`visibilitychange`): a hang on becoming visible begins there, not at the last tick. */
      let visibleSince = started;
      /** Observed visible time and sum of the (capped) delays for permanent load. */
      let visibleMs = 0;
      let lateMs = 0;
      const onVisibility = (): void => { if (win.document?.visibilityState !== "hidden") visibleSince = clock(); };

      const finish = (slow: boolean): void => {
        if (phase === "done") return;
        phase = "done";
        if (timer !== null) win.clearTimeout(timer);
        timer = null;
        for (const e of GONE_EVENTS) win.removeEventListener?.(e, gone);
        win.document?.removeEventListener?.("visibilitychange", onVisibility);
        running.delete(end);
        const left = (inflight.get(fp) ?? 1) - 1;
        if (left > 0) inflight.set(fp, left);
        else inflight.delete(fp);
        const marks = store.read();
        if (slow) store.write(markSlow(marks, fp, wall(), session));
        // Only the own mark without `slow` falls, and only with the last picture of the same text: a `slow` mark and one of an earlier session stay.
        else if (left === 0) store.write(removeMark(marks, fp, session));
      };

      /** End without a regular close (block torn down, window closed): if a hang is open that the overdue timer could not report yet, or permanent load is
       *  reached, the picture is `slow`. Same measure as the tick. */
      const end = (): void => {
        if (phase === "done") return;
        let open: boolean;
        if (phase === "loading") {
          open = clock() - started > SLOW_MS;
        } else {
          const visibleNow = win.document?.visibilityState !== "hidden";
          const gap = clock() - Math.max(last, visibleSince) - TICK_MS;
          const counted = visibleNow ? Math.max(0, gap) : 0;
          open = visibleNow && (gap > SLOW_GAP_MS || loadHigh(visibleMs + Math.max(0, clock() - Math.max(last, visibleSince)), lateMs + Math.min(counted, CALM_GAP_MS)));
        }
        finish(open);
      };
      const gone = (): void => { end(); };
      for (const e of GONE_EVENTS) win.addEventListener?.(e, gone);
      win.document?.addEventListener?.("visibilitychange", onVisibility);
      running.add(end);

      return {
        // After a hang, input runs BEFORE the overdue timer: tearing down (other note, tab closed) is the usual reaction to a frozen window.
        abort: end,
        settle() {
          if (phase !== "loading") return;
          // A late `load` means the hang came before loading (style cost): `slow` at once.
          if (clock() - started > SLOW_MS) { finish(true); return; }
          if (typeof win.setTimeout !== "function") { finish(false); return; }
          phase = "watching";
          last = clock();
          let calmFrom = 0; // value of `visibleMs` from which the main thread was calm
          const tick = (): void => {
            if (phase !== "watching") return;
            const now = clock();
            // The hang begins at the last tick or, if the window became visible since, only there (a hidden window does not paint).
            const from = Math.max(last, visibleSince);
            const dt = now - from;
            const extra = dt - TICK_MS;
            last = now;
            const hidden = win.document?.visibilityState === "hidden";
            if (hidden) {
              calmFrom = visibleMs; // hidden time counts neither as calm nor towards `MAX_WATCH_MS`
            } else {
              visibleMs += dt;
              if (extra > 0) lateMs += Math.min(extra, CALM_GAP_MS);
              if (extra > SLOW_GAP_MS || loadHigh(visibleMs, lateMs)) { finish(true); return; }
              if (extra > CALM_GAP_MS) calmFrom = visibleMs;
            }
            if (visibleMs - calmFrom >= CALM_MS || visibleMs >= MAX_WATCH_MS) { finish(false); return; }
            timer = win.setTimeout(tick, TICK_MS);
          };
          timer = win.setTimeout(tick, TICK_MS);
        },
      };
    },
  };
}
