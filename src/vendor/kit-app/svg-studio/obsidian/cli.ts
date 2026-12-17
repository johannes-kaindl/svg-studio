// vendored from obsidian-kit@0.159.1, src/apps/svg-studio/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Die Aktionen des Plugins am Obsidian-CLI (`svg-studio:<name>`), unter dem Vertrag des Kits (`cli-actions`).
// Jede Aktion übersetzt Parameter in den Aufruf, den auch die Oberfläche macht, und dessen Ergebnis in eine Antwort; die Arbeit steht in
// `panel/bestand.ts`, `export-image.ts`, `core/session.ts`, `core/format.ts` und `core/editor-metadata.ts`. Antworten sind Englisch und gehen nicht durch das i18n.
// Anwenden bleibt in der Oberfläche: die Regelrunden („Namen vergeben“, „Editor-Angaben entfernen“) tragen `review`, geschrieben wird nur beim Export (neue Datei).
import type { App, TFile } from "obsidian";
import { applyChanges, type SvgChange } from "../core/changes";
import { stripEditorMetadata } from "../core/editor-metadata";
import type { Problem } from "../core/problem";
import { distinctGuardProblems } from "../core/protocol";
import { assignMissingIds } from "../core/format";
import { acceptText, type SvgSession } from "../core/session";
import type { SvgStudioSettings } from "../core/settings";
import type { PanelHost } from "../../../kit/panel-host";
import type { Target } from "../../../kit/panel-session";
import { checkSvg, type SvgProblem } from "../../../kit/svg-guard";
import { CliActionError, cliNumberParam, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import type { CliAction, CliCall } from "../../../kit-obsidian/cli-actions";
import { resolveExportPath } from "../../../kit-obsidian/export-output";
import { planSvgImage, writeSvgImage, type ImageFormat, type ImagePlan } from "./export-image";
import { planSvgPdf, writeSvgPdf, type ExportPdfDeps, type PdfPlan } from "./export-pdf";
import { bestandProblems } from "./panel/bestand";
import { readTargetText } from "../../../kit-obsidian/panel-accept";
import { BLOCK_LANG } from "./entry";

export interface SvgCliDeps {
  settings: () => SvgStudioSettings;
  host: () => Pick<PanelHost<SvgSession>, "session" | "running" | "applying" | "busy" | "kept">;
  /** Das Modell, das die nächste Anfrage nennen würde; leer, solange das Plugin in dieser Sitzung keinen Endpunkt gefragt hat. */
  model: () => string;
  panelOpen: () => boolean;
  /** Für Tests: Zeichnen, Drucken und Schreiben des Bildes ohne Canvas und Druckansicht. */
  image?: Pick<ExportPdfDeps, "rasterize" | "write" | "print" | "desktop">;
}

/** Was `svg-studio:status` zeigt: Schalter und Stand der Sitzung. Keine Endpunkt-Adresse, kein Schlüssel, kein Text aus Notizen, Aufträgen oder Antworten. */
export function cliState(d: SvgCliDeps): Record<string, unknown> {
  const s = d.settings();
  const host = d.host();
  const session = host.session();
  return {
    run_under_way: host.running(),
    write_under_way: host.applying(),
    rounds: session.rounds.rounds.length,
    active_round: session.rounds.active + 1,
    session_target: session.target.kind,
    offered_target_waiting: host.kept(),
    panel_open: d.panelOpen(),
    model: cliStateText(d.model()),
    local_endpoints: s.llm.endpoints.length,
    apply_new_svg_as: s.acceptAs,
    show_status_bar: s.showStatusBar,
    show_svg_in_notes_automatically: s.autoShow,
  };
}

const LIMIT_PARAM = { name: "limit", value: "<n>", description: "At most this many entries per list (default 50)." };
const limitOf = (call: CliCall): number => cliNumberParam(call.values, "limit", { fallback: 50, min: 1, max: 500, whole: true });

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function svgFile(call: CliCall): TFile {
  if (call.target?.kind !== "file") throw new CliActionError("usage", "this action needs one SVG file", "Give path= or file=.");
  const file = call.target.file;
  if (file.extension.toLowerCase() !== "svg") {
    throw new CliActionError("usage", `${file.path} is not an SVG file`, "Give a .svg file. svg-studio blocks in notes are not reachable from the command line.");
  }
  return file;
}

async function textOf(app: App, file: TFile): Promise<string> {
  const text = await readTargetText(app, { kind: "file", path: file.path, label: file.name }, BLOCK_LANG);
  if (text === null) throw new CliActionError("failed", `${file.path} cannot be read`);
  return text;
}

/** Die Befunde des Bereinigers als Werte, gekürzt auf `limit`. */
function problemData(problems: readonly SvgProblem[], limit: number): { count: number; list: Record<string, unknown>[] } {
  return {
    count: problems.length,
    list: problems.slice(0, limit).map((p) => ({
      code: p.code, ...(p.element === undefined ? {} : { element: p.element }), ...(p.attribute === undefined ? {} : { attribute: p.attribute }), detail: p.detail,
    })),
  };
}

/** Nimmt der Bereiniger den Text an? Nur das lässt Übernehmen schreiben. */
function verdict(text: string, limit: number): { accepted: boolean; problems: { count: number; list: Record<string, unknown>[] } } {
  const g = checkSvg(text);
  return g.ok ? { accepted: true, problems: { count: 0, list: [] } } : { accepted: false, problems: problemData(distinctGuardProblems(g.problems), limit) };
}

const problemLines = (list: readonly Record<string, unknown>[]): string[] => list.map((p) => `${String(p.code)}: ${String(p.detail)}`);

async function checkAction(call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const file = svgFile(call);
  const b = bestandProblems(await textOf(call.app, file), checkSvg);
  const guard = problemData(b.guard, limit);
  const duplicates = b.duplicateIds ?? [];
  const readable = b.parse === null;
  const clean = readable && guard.count === 0 && b.unnamed === 0 && !b.editorMetadata && duplicates.length === 0;
  const found = !readable
    ? [`not well-formed (near character ${b.parse?.offset ?? 0})`]
    : [
      ...(guard.count > 0 ? [`rejected by the sanitizer (${plural(guard.count, "finding")})`] : []),
      ...(b.unnamed > 0 ? [`${plural(b.unnamed, "element")} without a name`] : []),
      ...(b.editorMetadata ? ["editor data"] : []),
      ...(duplicates.length > 0 ? [plural(duplicates.length, "duplicate name")] : []),
    ];
  return {
    summary: clean ? `${file.path}: nothing to report.` : `${file.path}: ${found.join(", ")}.`,
    details: [...problemLines(guard.list), ...duplicates.slice(0, limit).map((id) => `duplicate name: ${id}`)],
    effect: "none",
    data: {
      path: file.path,
      well_formed: readable,
      parse_error_offset: b.parse?.offset ?? null,
      // `null`: ein Text, der nicht wohlgeformt ist, erreicht den Bereiniger nicht.
      sanitizer_accepts: readable ? guard.count === 0 : null,
      sanitizer_findings: guard.count,
      findings: guard.list,
      unnamed_elements: readable ? b.unnamed : null,
      editor_data: readable ? b.editorMetadata : null,
      duplicate_names: duplicates.length,
      duplicates: duplicates.slice(0, limit),
    },
  };
}

const targetData = (t: Target): Record<string, unknown> => ({ kind: t.kind, ...(t.kind === "file" || t.kind === "block" || t.kind === "selection" ? { path: t.path } : {}) });

const targetName = (t: Target): string => (t.kind === "file" ? t.path : t.kind === "block" ? `the block in ${t.path}` : t.kind === "new" ? "a new SVG" : "the target of the session");

/** Ein Problem des Kerns auf Englisch: Code und Runde; die Parameter tragen teils deutschen Text aus tieferen Schichten und bleiben weg. */
const problemCode = (p: Problem): string => (p.round === undefined ? p.code : `${p.code} (round ${p.round})`);

const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** Was „Übernehmen“ mit den Runden der Sitzung auf den Text von JETZT ergäbe: dieselben beiden Schritte wie `accept.ts` (`acceptText`, dann der Bereiniger). */
async function applyPreview(d: SvgCliDeps, call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const host = d.host();
  if (host.busy()) throw new CliActionError("refused", "a run or a write is under way", "Ask again when svg-studio:status shows run_under_way and write_under_way as false.");
  const session = host.session();
  const target = session.target;
  const base = { target: targetData(target), rounds: session.rounds.rounds.length, active_round: session.rounds.active + 1 };
  if (session.rounds.rounds.length === 0) {
    return { summary: "The session has no round: there is nothing to apply.", effect: "none", data: { ...base, applicable: false, reason: "nothing-to-apply" } };
  }
  const current = await readTargetText(call.app, target, BLOCK_LANG);
  if (current === null && target.kind !== "new") {
    return { summary: `${targetName(target)} is gone or has changed: nothing could be applied.`, effect: "none", data: { ...base, applicable: false, reason: "target-gone" } };
  }
  const step = acceptText(session, current);
  if (!step.ok) {
    return {
      summary: `The rounds cannot be applied to ${targetName(target)}: ${problemCode(step.problem)}.`,
      effect: "none",
      data: { ...base, applicable: false, reason: step.problem.code, failed_round: step.problem.round ?? null },
    };
  }
  const checked = verdict(step.text, limit);
  const changes = current === null || step.text !== current;
  const outcome = !checked.accepted ? "the sanitizer rejects the result, so nothing would be written" : changes ? "the result differs from what is there" : "the result is what is there already";
  return {
    summary: `${plural(session.rounds.active + 1, "round")} for ${targetName(target)}: ${outcome}.`,
    details: problemLines(checked.problems.list),
    effect: "none",
    data: {
      ...base,
      applicable: checked.accepted && changes,
      reason: !checked.accepted ? "rejected" : changes ? null : "unchanged",
      changes_text: changes,
      current_bytes: current === null ? null : bytes(current),
      result_bytes: bytes(step.text),
      sanitizer_accepts: checked.accepted,
      sanitizer_findings: checked.problems.count,
      findings: checked.problems.list,
    },
  };
}

const IMAGE_FORMATS: Readonly<Record<string, ImageFormat>> = { png: "png", jpg: "jpeg" };

/** Der Wert von `as`, geprüft, bevor eine Datei gesucht wird. */
function exportFormat(call: CliCall): ImageFormat | "pdf" {
  const as = call.values.as ?? "";
  if (as === "pdf") return "pdf";
  const format = Object.prototype.hasOwnProperty.call(IMAGE_FORMATS, as) ? IMAGE_FORMATS[as] : undefined;
  if (format === undefined) throw new CliActionError("usage", `parameter "as" has to be png, jpg or pdf, got "${as.slice(0, 40)}"`);
  return format;
}

const rejected = (file: TFile, problems: readonly SvgProblem[]): CliActionError =>
  new CliActionError("refused", `the sanitizer rejects ${file.path} (${[...new Set(problems.map((p) => p.code))].join(", ")}); nothing is saved`, "svg-studio:check names the findings.");

async function plannedImage(call: CliCall, format: ImageFormat): Promise<{ file: TFile; plan: Extract<ImagePlan, { ok: true }> }> {
  const file = svgFile(call);
  const plan = await planSvgImage(call.app, { kind: "file", path: file.path, label: file.name }, format);
  if (plan.ok) return { file, plan };
  if (plan.reason === "gone") throw new CliActionError("failed", `${file.path} cannot be read; nothing was written`);
  throw rejected(file, plan.problems);
}

async function plannedPdf(call: CliCall): Promise<{ file: TFile; plan: Extract<PdfPlan, { ok: true }> }> {
  const file = svgFile(call);
  const plan = await planSvgPdf(call.app, { kind: "file", path: file.path, label: file.name });
  if (plan.ok) return { file, plan };
  if (plan.reason === "gone") throw new CliActionError("failed", `${file.path} cannot be read; nothing was written`);
  if (plan.reason === "rejected") throw rejected(file, plan.problems);
  throw new CliActionError(
    "refused",
    plan.reason === "no-size"
      ? `${file.path} has neither width and height nor a viewBox, so the page size is unknown; nothing is saved`
      : `${file.path} is larger than a PDF page can be (about 5 m per side); nothing is saved`,
  );
}

async function outputPath(call: CliCall, output: Parameters<typeof resolveExportPath>[1]): Promise<string> {
  const { path } = await resolveExportPath(call.app, output);
  if (path === null) throw new CliActionError("failed", "no output path");
  return path;
}

async function previewExport(call: CliCall): Promise<CliOutcome> {
  const format = exportFormat(call);
  if (format === "pdf") {
    const { file, plan } = await plannedPdf(call);
    const path = await outputPath(call, plan.output);
    return {
      summary: `Would save ${file.path} as ${path} (one page in the size of the drawing). Nothing is printed in a dry run.`,
      effect: "created",
      paths: [path],
      data: { source: file.path, format: "pdf" },
    };
  }
  const { file, plan } = await plannedImage(call, format);
  const path = await outputPath(call, plan.output);
  return {
    summary: `Would save ${file.path} as ${path} (longer side ${plan.long} px). The picture is not drawn in a dry run.`,
    effect: "created",
    paths: [path],
    data: { source: file.path, format: call.values.as, long_side: plan.long },
  };
}

async function exportPdf(d: SvgCliDeps, call: CliCall): Promise<CliOutcome> {
  const { file, plan } = await plannedPdf(call);
  const result = await writeSvgPdf({ app: call.app, ...d.image }, plan);
  if (!result.ok) throw new CliActionError("failed", `the PDF of ${file.path} could not be ${result.step === "write" ? "written" : "made"}: ${result.message}`);
  // Das Ziel ist fest `besideNote`; „share“ kommt hier nicht vor.
  if (result.written.destination === "share") throw new CliActionError("failed", "the PDF was shared instead of written");
  const path = result.written.path;
  return {
    summary: `Saved ${file.path} as ${path} (page ${result.widthMm} × ${result.heightMm} mm, ${result.vector ? "vector" : "as an image"}).`,
    effect: "created",
    paths: [path],
    data: { source: file.path, format: "pdf", width_mm: result.widthMm, height_mm: result.heightMm, vector: result.vector },
  };
}

async function exportFile(d: SvgCliDeps, call: CliCall): Promise<CliOutcome> {
  const format = exportFormat(call);
  if (format === "pdf") return exportPdf(d, call);
  const { file, plan } = await plannedImage(call, format);
  const result = await writeSvgImage({ app: call.app, ...d.image }, plan);
  if (!result.ok) {
    if (result.step === "write") throw new CliActionError("failed", `the picture could not be written: ${result.message}`);
    const code = result.kind === "decode-failed" || result.kind === "encode-failed" ? "failed" : "refused";
    throw new CliActionError(code, `the picture of ${file.path} could not be drawn (${result.kind}): ${result.detail}`);
  }
  // Das Ziel ist fest `besideNote`; „share“ kommt hier nicht vor.
  if (result.written.destination === "share") throw new CliActionError("failed", "the picture was shared instead of written");
  const path = result.written.path;
  return {
    summary: `Saved ${file.path} as ${path} (${result.width} × ${result.height} px).`,
    effect: "created",
    paths: [path],
    data: { source: file.path, format: call.values.as, long_side: plan.long, width: result.width, height: result.height },
  };
}

/** „Namen vergeben“ als Vorschau: dieselbe Regel (`assignMissingIds`), die die Regelrunde anwendet. */
async function namesPreview(call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const file = svgFile(call);
  const text = await textOf(call.app, file);
  const named = assignMissingIds(text);
  if (named.issues !== undefined) throw new CliActionError("refused", `${file.path} cannot be read as SVG, so no names can be assigned`, "svg-studio:check says where.");
  const count = named.assigned.length;
  if (count === 0) return { summary: `${file.path}: every element has a name already.`, effect: "unchanged", data: { path: file.path, assigned_count: 0, assigned: [] } };
  const checked = verdict(named.text, limit);
  const shown = named.assigned.slice(0, limit);
  return {
    summary: `${file.path}: ${plural(count, "element")} would get a name${checked.accepted ? "" : "; the sanitizer would still reject the result"}.`,
    details: [...shown, ...(count > shown.length ? [`… and ${count - shown.length} more`] : []), ...problemLines(checked.problems.list)],
    effect: "changed",
    paths: [file.path],
    data: {
      path: file.path, assigned_count: count, assigned: shown, current_bytes: bytes(text), result_bytes: bytes(named.text),
      sanitizer_accepts_result: checked.accepted, findings: checked.problems.list,
    },
  };
}

const changeData = (c: SvgChange): Record<string, unknown> =>
  c.op === "change" ? { op: c.op, element: c.id, attributes: Object.keys(c.attrs) } : { op: c.op, element: c.op === "add" ? null : c.id };

/** „Editor-Angaben entfernen“ als Vorschau: dieselbe Änderungsliste (`stripEditorMetadata`, `applyChanges`) wie die Regelrunde. */
async function stripPreview(call: CliCall): Promise<CliOutcome> {
  const limit = limitOf(call);
  const file = svgFile(call);
  const text = await textOf(call.app, file);
  const strip = stripEditorMetadata(text);
  if (!strip.ok) {
    throw new CliActionError(
      "refused",
      `the editor data of ${file.path} cannot be removed (${strip.problem.code}); nothing was planned`,
      strip.problem.code === "editor-unnamed" ? "Elements without a name carry editor data: assign names in SVG Studio first." : "svg-studio:check names the findings.",
    );
  }
  const count = strip.changes.length;
  if (count === 0) return { summary: `${file.path} carries no editor data.`, effect: "unchanged", data: { path: file.path, change_count: 0, changes: [] } };
  const out = applyChanges(text, strip.changes);
  if (!out.ok) throw new CliActionError("refused", `the editor data of ${file.path} cannot be removed (apply-failed); nothing was planned`);
  const checked = verdict(out.text, limit);
  const shown = strip.changes.slice(0, limit).map(changeData);
  return {
    summary: `${file.path}: ${plural(count, "change")} would remove the editor data${checked.accepted ? "" : "; the sanitizer would still reject the result"}.`,
    details: problemLines(checked.problems.list),
    effect: "changed",
    paths: [file.path],
    data: {
      path: file.path, change_count: count, changes: shown, current_bytes: bytes(text), result_bytes: bytes(out.text),
      sanitizer_accepts_result: checked.accepted, findings: checked.problems.list,
    },
  };
}

/** Die Aktionen dieses Plugins. */
export function svgCliActions(d: SvgCliDeps): CliAction[] {
  // `run` einer Prüf-Aktion ruft die Kit-Hilfe nie; riefe sie doch, bliebe es eine Absage.
  const appOnly = (): never => { throw new CliActionError("needs-review", "applying is only possible in SVG Studio"); };
  return [
    {
      name: "check",
      description: "Check one SVG file: well-formed, accepted by the sanitizer, elements without a name, duplicate names, editor data.",
      writes: false,
      scope: ["path", "file"],
      params: [LIMIT_PARAM],
      run: checkAction,
    },
    {
      name: "apply-preview",
      description: "Say what Apply in SVG Studio would do now with the rounds of the open session, against the current text of its target.",
      writes: false,
      params: [LIMIT_PARAM],
      run: (call) => applyPreview(d, call),
    },
    {
      name: "export",
      description: "Save one SVG file as a PNG or JPG picture or as a one-page PDF beside it, under a free name; no existing file is overwritten.",
      writes: true,
      dryRun: true,
      scope: ["path", "file"],
      params: [{ name: "as", value: "png|jpg|pdf", description: "The file format.", required: true }],
      preview: previewExport,
      run: (call) => exportFile(d, call),
    },
    {
      name: "assign-names",
      description: "Preview which elements of one SVG file would get a name. Applying is only possible in SVG Studio.",
      writes: true,
      dryRun: true,
      review: true,
      scope: ["path", "file"],
      params: [LIMIT_PARAM],
      preview: namesPreview,
      run: appOnly,
    },
    {
      name: "strip-editor-data",
      description: "Preview how the editor data (Inkscape, RDF metadata) of one SVG file would be removed. Applying is only possible in SVG Studio.",
      writes: true,
      dryRun: true,
      review: true,
      scope: ["path", "file"],
      params: [LIMIT_PARAM],
      preview: stripPreview,
      run: appOnly,
    },
  ];
}
