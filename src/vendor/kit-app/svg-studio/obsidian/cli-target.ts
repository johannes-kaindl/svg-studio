// vendored from obsidian-kit@0.173.1, src/apps/svg-studio/obsidian/cli-target.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Das Ziel eines CLI-Befehls: eine `.svg`-Datei oder mit `block=<n>` der n-te ```svg-studio-Block einer Notiz (ab 1 gezählt).
import { unquietMarks } from "../../../kit/quiet-marks";
import { cliTargetFile, type CliCall } from "../../../kit-obsidian/cli-actions";
import type { TFile } from "obsidian";
import { listFences } from "../../../kit/fences";
import { CliActionError, cliNumberParam, type CliParamSpec } from "../../../kit/cli-contract";
import type { Target } from "../../../kit/panel-session";
import { readTargetText } from "../../../kit-obsidian/panel-accept";
import { BLOCK_LANG } from "./entry";

export const BLOCK_PARAM: CliParamSpec = { name: "block", value: "<n>", description: "With a note as target: the n-th svg-studio code block in it, counted from 1." };

export interface SvgSource {
  file: TFile;
  target: Extract<Target, { kind: "file" | "block" }>;
  text: string;
  /** `path` oder `block n of path`. */
  label: string;
}

/** Liest das Ziel und seinen Text; wirft `CliActionError`, wenn es keines gibt. */
export async function svgSource(call: CliCall): Promise<SvgSource> {
  const block = call.values.block === undefined ? null : cliNumberParam(call.values, "block", { fallback: 1, min: 1, whole: true });
  const file = cliTargetFile(call, {
    noun: block === null ? "an SVG file" : "a note",
    extensions: block === null ? ["svg"] : ["md"],
    hint: block === null ? "Give a .svg file, or a note together with block=<n>." : "block=<n> needs a note (.md).",
  });
  if (block === null) {
    const target = { kind: "file" as const, path: file.path, label: file.name };
    const text = await readTargetText(call.app, target, BLOCK_LANG);
    if (text === null) throw new CliActionError("failed", `${file.path} cannot be read`);
    return { file, target, text, label: file.path };
  }
  const note = await call.app.vault.read(file);
  const blocks = listFences(note).filter((f) => f.lang === BLOCK_LANG && f.closed);
  const hit = blocks[block - 1];
  if (hit === undefined) throw new CliActionError("not-found", `${file.path} has ${blocks.length} svg-studio block(s), there is no block ${block}`);
  const target = { kind: "block" as const, path: file.path, lineStart: hit.openLine, lineEnd: hit.closeLine, label: `${file.basename}:${String(hit.openLine + 1)}`, body: hit.body, seen: note };
  return { file, target, text: unquietMarks(hit.body), label: `block ${block} of ${file.path}` };
}
