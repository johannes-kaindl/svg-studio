// vendored from code-kit@0.115.0, src/ts/pure/measured-quality.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Origin: obsidian-plugins `3d-codeblocks/src/core/shapes/quality.ts` (`findMeasurement`, `qualityLine`, `failureHint`, `smallReference`, `best`;
// the table `MEASUREMENTS` and the English sentences stay with the carrier), 2026-10; widened for svg-studio's table (model aliases, an extra
// field, any task and mode string). Since Welle 39 (K19) the sentences have EN/DE defaults (`QUALITY_TEXTS_EN/DE`, `resolveQualityTexts`, at the end of
// this file), after svg-studio `src/i18n/strings.ts` (`quality.*`); the carrier keeps only the words of each task.

import { sha256HexUtf8 } from "./sha256";

/** What this module says (nothing but the ranking and the lookup): the panel tells the user what was measured and does not guess. The table is
 *  the caller's; a row belongs to a model, a task (any string: "create", "refine", …) and the prompt it was measured with. Binding a row to its prompt
 *  (a fingerprint that retires the row when the prompt changes) is the caller's test: this module does not know the prompts. */
export interface Measurement {
  /** Exact model name as the endpoint reports it. */
  model: string;
  /** Other names that stand for the same model; compared like `model`. */
  aliases?: readonly string[];
  /** The sampling mode the numbers were measured with (the panel must send the same, or measure again). */
  mode: string;
  task: string;
  good: number;
  of: number;
  /** Free text the caller's sentence may add ("floor plans 1 of 3"). */
  extra?: string;
  /** Date of the recorded run. */
  measuredAt: string;
  /** Fingerprint of the measured prompt. */
  promptSha: string;
  /** Where the numbers come from (fixtures, run note). */
  source: string;
}

/** The sentences, in the caller's language and nouns ("test prompts gave a plausible model", "test change requests were applied correctly"). Kit
 *  defaults: `resolveQualityTexts({ lang, tasks })` below. */
export interface QualityTexts {
  /** The line for a measured model. */
  measured(m: Measurement): string;
  /** The line when there is nothing to say, and for a family that is not measured at all. */
  notMeasured: string;
  /** The line for an unmeasured model that points to the one small model that was measured (`shortName`: the part of its name after the last "/"). */
  smallReference(ref: Measurement, shortName: string): string;
  /** The bare failure sentence for the task ("The answer could not be turned into a model."). */
  failureBase(task: string): string;
  /** Appended after `failureBase` when the failing model IS the best measured one ("In the test this model got … — try a simpler wording"). */
  failureOwn(m: Measurement): string;
  /** Appended after `failureBase` when another model measured better ("A larger model may do better — measured best: …"). */
  failureBest(top: Measurement): string;
  /** Appended to the measured line and to the reference line (never to `notMeasured`) when `QualityOptions.thinking` is on: the numbers were measured with thinking
   *  off ("measured with thinking off; with thinking up to 50 times longer"). Empty or missing: nothing is appended. */
  thinkingNote?: string;
}

export interface QualityOptions {
  texts: QualityTexts;
  /** Name of the one small model whose numbers serve as a reference for unmeasured models (no reference sentence without it). */
  smallModel?: string;
  /** The family of the model in question (the caller's classification, e.g. from the endpoint). */
  family?: string | null;
  /** Families the table says nothing about (cloud models): they get the plain sentences, with no pointer to a local model. The family wins over a model name that is in the table. */
  unmeasuredFamilies?: readonly string[];
  /** The panel runs with thinking ON while the table was measured with it off: `texts.thinkingNote` is appended to the measured and the reference line.
   *  A structure instead of a text comparison on the caller's side; the family rule still wins (`unmeasuredFamilies` gets the plain sentence). */
  thinking?: boolean;
}

const fold = (s: string): string => s.trim().toLowerCase();

const isUnmeasured = (o: QualityOptions): boolean => o.family != null && (o.unmeasuredFamilies ?? []).includes(o.family);

const withThinkingNote = (line: string, o: QualityOptions): string => (o.thinking === true && o.texts.thinkingNote ? `${line} ${o.texts.thinkingNote}` : line);

/** The row of a model for a task: by name or alias, ignoring case and surrounding blanks; never a guess from a similar name or another task. */
export function findMeasurement(model: string, task: string, table: readonly Measurement[]): Measurement | null {
  const wanted = fold(model);
  if (wanted === "") return null;
  return table.find((m) => m.task === task && (fold(m.model) === wanted || (m.aliases ?? []).some((a) => fold(a) === wanted))) ?? null;
}

/** The quality line for the panel. `measured` tells whether the numbers are the model's own. An unmeasured model gets the reference of the small
 *  model only from the SAME task (a number from creating says nothing about refining). */
export function qualityLine(model: string, task: string, table: readonly Measurement[], o: QualityOptions): { measured: boolean; text: string } {
  const none = { measured: false, text: o.texts.notMeasured };
  if (isUnmeasured(o)) return none;
  const m = findMeasurement(model, task, table);
  if (m !== null) return { measured: true, text: withThinkingNote(o.texts.measured(m), o) };
  if (o.smallModel === undefined) return none;
  const small = fold(o.smallModel);
  const ref = table.find((x) => x.task === task && fold(x.model) === small);
  if (ref === undefined) return none;
  return { measured: false, text: withThinkingNote(o.texts.smallReference(ref, ref.model.slice(ref.model.lastIndexOf("/") + 1)), o) };
}

/** The best measured row of a task: highest `good / of`, a tie goes to the name that sorts first (deterministic). Rows with `of <= 0` measured nothing. */
function best(task: string, table: readonly Measurement[]): Measurement | null {
  return table
    .filter((m) => m.task === task && m.of > 0)
    .sort((a, b) => b.good / b.of - a.good / a.of || a.model.localeCompare(b.model))[0] ?? null;
}

/** What to say when a model's answer failed: the bare sentence, plus — if the task has a measured best model — a pointer to it, or (for the best
 *  model itself) its own numbers. A family in `unmeasuredFamilies` gets the bare sentence only: "a larger model" is no advice for a cloud model. */
export function failureHint(model: string, task: string, table: readonly Measurement[], o: QualityOptions): string {
  const base = o.texts.failureBase(task);
  if (isUnmeasured(o)) return base;
  const top = best(task, table);
  if (top === null) return base;
  const own = findMeasurement(model, task, table);
  return own !== null && own.model === top.model ? `${base} ${o.texts.failureOwn(own)}` : `${base} ${o.texts.failureBest(top)}`;
}

/** Binds a measurement row to the prompt it was measured with: the first 16 hex characters of `sha256(system + NUL + template)`. `template` is the
 *  user-message template (or the user message of a FIXED input); a NUL separates the two, so `"ab" + "c"` and `"a" + "bc"` give different values.
 *  The caller keeps the row's `promptSha` equal to this value in a test: change one word of the prompt and the row is no longer covered. */
export function promptFingerprint(system: string, template: string): string {
  return sha256HexUtf8(`${system}\u0000${template}`).slice(0, 16);
}

/** The words of one task in the measured line and its failure sentence: what was counted ("test descriptions gave an SVG the sanitizer accepted"),
 *  per what ("description": "n = 1 per description") and the bare failure sentence ("The answer could not be turned into an SVG."). */
export interface QualityTaskWords {
  counted: string;
  unit: string;
  failure: string;
}

/** Kit defaults for `QualityTexts` (Welle 39, K19): the sentences of svg-studio `src/i18n/strings.ts` (`quality.*`, the better exemplar: count, verdict,
 *  thinking hint), without its nouns where the sentence does not need one. What stays the carrier's: the words of each task (`tasks`), the reading of
 *  `Measurement.extra` (`extra`) and a measured thinking figure (override `thinkingNote`). 3d-codeblocks (`src/core/shapes/quality.ts`) repeated the
 *  task noun in `failureOwn`/`failureBest`; that is drift and goes. A task without words falls back to neutral ones ("test cases passed"). */
export interface QualityTextsOverride extends Partial<QualityTexts> {
  lang?: "en" | "de";
  /** The words per task string (`"create"`, `"refine"`, …). */
  tasks?: Readonly<Record<string, QualityTaskWords>>;
  /** Turns `Measurement.extra` into text appended to the counted words (with its own leading separator, e.g. `"; floor plans 1 of 3"`). Default: nothing. */
  extra?: (extra: string | undefined, m: Measurement) => string;
}

interface QualityLang {
  measured: (good: number, of: number, counted: string, extra: string, model: string, at: string, unit: string) => string;
  notMeasured: string;
  smallReference: (short: string, good: number, of: number) => string;
  failureOwn: (good: number, of: number) => string;
  failureBest: (model: string, good: number, of: number) => string;
  thinkingNote: string;
  fallback: QualityTaskWords;
}

const QUALITY_EN: QualityLang = {
  measured: (good, of, counted, extra, model, at, unit) => `Measured: ${good} of ${of} ${counted}${extra} (${model}, ${at}, n = 1 per ${unit}).`,
  notMeasured: "Not measured for this model.",
  smallReference: (short, good, of) => `Not measured for this model; the small model ${short} managed ${good} of ${of} on the same task, bigger models usually do better.`,
  failureOwn: (good, of) => `In the test this model got ${good} of ${of} — try a simpler wording or fewer details.`,
  failureBest: (model, good, of) => `A larger model may do better — measured best: ${model} (${good} of ${of}).`,
  thinkingNote: "Measured with thinking off; with thinking on, answers can take much longer.",
  fallback: { counted: "test cases passed", unit: "case", failure: "The answer could not be used." },
};

const QUALITY_DE: QualityLang = {
  measured: (good, of, counted, extra, model, at, unit) => `Gemessen: ${good} von ${of} ${counted}${extra} (${model}, ${at}, n = 1 je ${unit}).`,
  notMeasured: "Für dieses Modell nicht gemessen.",
  smallReference: (short, good, of) => `Für dieses Modell nicht gemessen; das kleine Modell ${short} schaffte ${good} von ${of} bei derselben Aufgabe, größere Modelle schneiden meist besser ab.`,
  failureOwn: (good, of) => `Im Test schaffte dieses Modell ${good} von ${of} — versuche eine einfachere Formulierung oder weniger Details.`,
  failureBest: (model, good, of) => `Ein größeres Modell kann es besser — am besten gemessen: ${model} (${good} von ${of}).`,
  thinkingNote: "Gemessen mit Denken aus; mit Denken können Antworten deutlich länger dauern.",
  fallback: { counted: "Testfälle bestanden", unit: "Fall", failure: "Die Antwort ließ sich nicht verwenden." },
};

function buildQualityTexts(l: QualityLang, tasks: Readonly<Record<string, QualityTaskWords>>, extra: QualityTextsOverride["extra"]): QualityTexts {
  const words = (task: string): QualityTaskWords => (Object.prototype.hasOwnProperty.call(tasks, task) ? tasks[task] : undefined) ?? l.fallback;
  return {
    measured: (m) => { const w = words(m.task); return l.measured(m.good, m.of, w.counted, extra ? extra(m.extra, m) : "", m.model, m.measuredAt, w.unit); },
    notMeasured: l.notMeasured,
    smallReference: (ref, short) => l.smallReference(short, ref.good, ref.of),
    failureBase: (task) => words(task).failure,
    failureOwn: (m) => l.failureOwn(m.good, m.of),
    failureBest: (top) => l.failureBest(top.model, top.good, top.of),
    thinkingNote: l.thinkingNote,
  };
}

/** English defaults, with the neutral words for every task. */
export const QUALITY_TEXTS_EN: QualityTexts = buildQualityTexts(QUALITY_EN, {}, undefined);
/** German defaults, with the neutral words for every task. */
export const QUALITY_TEXTS_DE: QualityTexts = buildQualityTexts(QUALITY_DE, {}, undefined);

/** The texts of `lang` (default English) with the carrier's task words and `extra`, single fields replaced (`undefined` replaces nothing). */
export function resolveQualityTexts(override?: QualityTextsOverride): QualityTexts {
  if (!override) return QUALITY_TEXTS_EN;
  const { lang, tasks, extra, ...fields } = override;
  const base = buildQualityTexts(lang === "de" ? QUALITY_DE : QUALITY_EN, tasks ?? {}, extra);
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<QualityTexts>) };
}
