// vendored from obsidian-kit@0.169.0, src/apps/svg-studio/obsidian/cli-run.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Modell-Aktionen am CLI (`create`, `refine`, `repair`): sie STARTEN einen Lauf wie der Senden-Knopf und antworten sofort; `status` zeigt, ob er läuft und wie er endete, `cancel-run` bricht ab.
// Das Ergebnis ist eine Runde im Fenster, nie ein Schreiben in den Vault: übernommen wird weiterhin in SVG Studio.
import { CliActionError, cliCount, cliRequiredParam, type CliOutcome, type CliParamSpec } from "../../../kit/cli-contract";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import type { HostRunCall, HostRunResult, PanelHost } from "../../../kit/panel-host";
import type { Target } from "../../../kit/panel-session";
import { checkSvg } from "../../../kit/svg-guard";
import type { SvgSession } from "../core/session";
import { bestandProblems, repairProblem } from "./panel/bestand";
import { runSvgRepair, type SvgRunDeps } from "./panel/run";
import { BLOCK_PARAM, svgSource } from "./cli-target";

export interface SvgCliControl {
  host: PanelHost<SvgSession>;
  run: SvgRunDeps;
  /** Der Lauf für `create` und `refine`: ohne die Bildwahl des Fensters (ein dort gewähltes Foto geht nie vom CLI aus an ein Modell) und als eigener Lauf, damit der halb getippte Auftrag im Feld bleibt. */
  prompt: (call: HostRunCall<SvgSession>) => Promise<HostRunResult<SvgSession>>;
}

/** Wie der letzte vom CLI gestartete Lauf endete (`status`: `last_run`), je Sitzung des Plugins. */
export const lastRun = new WeakMap<SvgCliControl, "ok" | "failed" | "cancelled">();

const RUNS = { state: "run_under_way", cancel: "cancel-run", last: "last_run" } as const;
const INSTRUCTION: CliParamSpec = { name: "instruction", value: "<text>", description: "What to draw or change (required)." };

function idle(c: SvgCliControl): void {
  if (c.host.busy()) throw new CliActionError("refused", "a run or a write is under way", "Ask again when svg-studio:status shows run_under_way and write_under_way as false.");
}

const body = (text: string): string => text.replace(/\r\n/g, "\n").trimEnd();
/** Bei Blöcken zählt auch der Inhalt: an derselben Zeile kann inzwischen ein anderer Block stehen. */
const sameTarget = (a: Target, b: Target): boolean =>
  a.kind === "file" && b.kind === "file" ? a.path === b.path : a.kind === "block" && b.kind === "block" && a.path === b.path && a.lineStart === b.lineStart && body(a.body) === body(b.body);

/** Offene Runden gehören ihrem Ziel: ein anderes Ziel verwirft nichts, es wird abgelehnt. */
function free(c: SvgCliControl, target: Target | null): void {
  const s = c.host.session();
  if (s.rounds.rounds.length > 0 && (target === null || !sameTarget(s.target, target))) {
    throw new CliActionError("refused", "the session holds rounds for another target", "Apply or discard them in SVG Studio first.");
  }
}

function watch(c: SvgCliControl): void {
  void c.host.settled().then(() => {
    const phase = c.host.live().status.phase;
    lastRun.set(c, phase === "ok" ? "ok" : phase === "idle" ? "cancelled" : "failed");
  });
}

const started = (what: string): CliOutcome => ({ summary: `Started: ${what}. The result becomes a round in SVG Studio; nothing is written to the vault.`, effect: "started" });
const would = (what: string): CliOutcome => ({ summary: `Would start: ${what}. Nothing is sent in a dry run.`, effect: "started" });

function begin(c: SvgCliControl, start: () => boolean, what: string): CliOutcome {
  if (!start()) throw new CliActionError("refused", "SVG Studio did not accept the run", "Look at the window of SVG Studio.");
  watch(c);
  return started(what);
}

export function svgRunActions(c: SvgCliControl): CliAction[] {
  const base = { writes: true, stateOnly: true, dryRun: true, runs: RUNS } as const;
  /** Was die Aktion täte: prüft alles, startet nichts. */
  const plan = async (call: CliCall, kind: "create" | "refine" | "repair"): Promise<{ what: string; go: () => boolean }> => {
    idle(c);
    if (kind === "create") {
      const instruction = cliRequiredParam(call.values, "instruction");
      free(c, null);
      return { what: "a new SVG", go: () => c.host.startNew() && c.host.start(instruction, c.prompt) };
    }
    const source = await svgSource(call);
    free(c, source.target);
    const prepare = (): void => {
      if (c.host.session().rounds.rounds.length === 0) c.host.offer(source.target);
    };
    if (kind === "refine") {
      const instruction = cliRequiredParam(call.values, "instruction");
      return { what: `changing ${source.label}`, go: () => { prepare(); return c.host.start(instruction, c.prompt); } };
    }
    const b = bestandProblems(source.text, checkSvg);
    const count = b.guard.length + (b.parse === null ? 0 : 1);
    if (count === 0) throw new CliActionError("refused", `${source.label} has nothing to repair`, "svg-studio:check names the findings.");
    const problem = repairProblem(b);
    return {
      what: `repairing ${source.label} (${cliCount(count, "finding")})`,
      go: () => { prepare(); return c.host.start("Repair", (run) => runSvgRepair(run, c.run, { text: source.text, problem, instruction: "Repair" })); },
    };
  };
  const action = (kind: "create" | "refine" | "repair", description: string): CliAction => ({
    name: kind,
    description,
    ...base,
    ...(kind === "create" ? {} : { scope: ["path", "file"] as const }),
    params: kind === "create" ? [INSTRUCTION] : kind === "refine" ? [INSTRUCTION, BLOCK_PARAM] : [BLOCK_PARAM],
    preview: async (call: CliCall) => would((await plan(call, kind)).what),
    run: async (call: CliCall) => { const p = await plan(call, kind); return begin(c, p.go, p.what); },
  });
  return [
    action("create", "Start generating a new SVG from an instruction. Answers as soon as the run has started; status shows run_under_way and last_run. Refused while the session holds rounds."),
    action("refine", "Start changing an SVG file or a code block (with block=) as instructed. The result is a round to review in SVG Studio."),
    action("repair", "Start repairing an SVG file or a code block (with block=) that does not show. The result is a round to review in SVG Studio."),
    {
      name: "cancel-run",
      description: "Cancel the run that is under way in SVG Studio.",
      writes: true,
      stateOnly: true,
      dryRun: true,
      preview: () => (c.host.running() ? { summary: "Would cancel the run.", effect: "changed" } : { summary: "No run is under way.", effect: "unchanged" }),
      run: () => {
        if (!c.host.running()) return { summary: "No run is under way.", effect: "unchanged" };
        c.host.abort();
        return { summary: "Cancelled the run.", effect: "changed" };
      },
    },
  ];
}
