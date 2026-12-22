// vendored from obsidian-kit@0.160.0, src/apps/svg-studio/core/session.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Rundenmodell des Panels (Spec § 6.3): die SVG-Seite des Runden-Kerns (`review-rounds`) und die Handänderungen. Pure.
// Eine Runde speichert, was geschah (`art`, `instruction`, `body`) und das Ergebnis (`result`: der Text nach den angenommenen Einträgen). Das Modell bekommt beim
// Verfeinern den Text der aktiven Runde; Übernehmen wendet die angenommenen Einträge aller Runden bis zur aktiven, in Reihenfolge, auf den Text an, der JETZT dasteht:
// Handänderungen dazwischen bleiben erhalten, ein Eintrag, dessen Element sich seither geändert hat, bricht ab (alles oder nichts).
import { buildCanonTree, canonDocument, canonNode, normalizeValue } from "./canon";
import { applyChanges, type SvgChange } from "./changes";
import { changesFor, diffSvg, type DiffEntry } from "./diff";
import { stripEditorMetadata } from "./editor-metadata";
import { attr, isUnnamedKey, scanElements } from "./elements";
import { assignMissingIds } from "./format";
import type { Problem } from "./problem";
import {
  acceptText as acceptRounds, addRound as appendRound, applyRound as applyEngineRound, baseTextOfRound, decide as decideRound,
  type Decision, type ReviewRound, type ReviewSession, type RoundBody as ReviewBody, type RoundEngine,
} from "../../../kit/review-rounds";
import { activeRound, pushRound } from "../../../kit/rounds";

export { baseTextOfRound, type Decision };
export { feedbackOf, refineBaseText } from "../../../kit/review-rounds";

export type RoundArt = "create" | "prompt" | "hand" | "repair" | "names" | "cleanup";
export type SvgRule = "assign-ids" | "strip-editor-metadata";
export type RoundBody = ReviewBody<DiffEntry, SvgRule>;
export type SvgRound = ReviewRound<DiffEntry, RoundArt, SvgRule>;
export type SvgSession = ReviewSession<DiffEntry, RoundArt, SvgRule>;

/** Ergebnis eines Schritts, der einen Text liefert: der Text oder ein Problem als Wert (Code und Parameter, nie ein Satz). */
export type SvgStep = { ok: true; text: string } | { ok: false; problem: Problem };
type Failed = { problem: Problem };
const problem = (code: Problem["code"], ...params: Problem["params"]): Problem => ({ code, params });
const fail = (code: Problem["code"], ...params: Problem["params"]): { ok: false; problem: Problem } => ({ ok: false, problem: problem(code, ...params) });

/** Wert des Attributs im Text, `null` wenn das Element oder das Attribut fehlt (Vergleichsform). */
function attrNow(text: string, key: string, name: string): string | null | undefined {
  const hits = scanElements(text).elements.filter((e) => e.key === key);
  if (hits.length !== 1) return undefined; // fehlt oder mehrdeutig: das meldet applyChanges
  const v = attr(hits[0]!, name);
  return v === null ? null : normalizeValue(v);
}

/** Vorabprüfung der beiden Fälle, die ein Übernehmen nach einer Handänderung wirklich trifft (Review-Fokus 2): ein Element, das die Liste anfasst, ist weg, oder eines, das sie
 *  entfernen will, hat sich verändert. `applyChanges` meldet beides auch, aber auf Deutsch und als Satz; hier wird es ein Wert. Alles Übrige bleibt bei `applyChanges`. */
function preflight(text: string, changes: readonly SvgChange[]): Problem | null {
  const tree = buildCanonTree(text);
  if (tree === null) return null; // nicht lesbar: das meldet applyChanges
  const index = (key: string): number[] => tree.elements.flatMap((e, i) => (e.key === key ? [i] : []));
  for (const c of changes) {
    const keys = c.op === "add" ? [c.parent, c.after] : c.op === "move" ? [c.id, c.parent, c.after] : [c.id];
    for (const k of keys) if (k !== null && index(k).length === 0) return problem("element-missing", k);
    if (c.op === "remove" && c.expect !== undefined) {
      const hits = index(c.id);
      if (hits.length === 1 && canonNode(tree, hits[0]!) !== c.expect) return problem("element-changed", c.id);
    }
  }
  return null;
}

/** Die angenommenen Einträge auf den Text, der gerade gilt: alles oder nichts. */
function applyEntries(text: string, entries: readonly DiffEntry[], accepted: ReadonlySet<number>): SvgStep {
  // Ein Attribut, das seit der Runde von Hand geändert wurde, wird nicht still überschrieben (Spec § 3: eine Handänderung geht nie verloren).
  for (const i of accepted) {
    const e = entries[i]!;
    if (e.kind !== "attr") continue;
    const now = attrNow(text, e.key, e.attr);
    const was = e.from === null ? null : normalizeValue(e.from);
    if (now !== undefined && now !== was) return fail("attr-changed", e.key, e.attr, now, was);
  }
  const changes = changesFor([...entries], new Set(accepted));
  if (changes.length === 0) return { ok: true, text };
  const gone = preflight(text, changes);
  if (gone !== null) return { ok: false, problem: gone };
  const out = applyChanges(text, changes);
  return out.ok ? { ok: true, text: out.text } : fail("apply-failed", out.problems.join("; "));
}

/** Einträge für Handänderungen: dieselbe Form wie die des Diffs, damit Anzeige und Entscheidungen gleich laufen. Ein `remove` mit `expect`, gefolgt von einem `add` desselben Elements, ist ein Ersetzen (Text eines `<text>`). */
function entriesFromChanges(base: string, changes: readonly SvgChange[]): DiffEntry[] {
  const els = scanElements(base).elements;
  const find = (key: string) => els.find((e) => e.key === key);
  const out: DiffEntry[] = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i]!;
    const next = changes[i + 1];
    if (c.op === "remove" && c.expect !== undefined && next !== undefined && next.op === "add" && scanElements(next.markup).elements[0]?.id === c.id) {
      out.push({ kind: "replace", key: c.id, tag: find(c.id)?.tag ?? "", reason: "text", changes: [c, next] });
      i++;
    } else if (c.op === "change") {
      const el = find(c.id);
      for (const [name, to] of Object.entries(c.attrs)) {
        out.push({ kind: "attr", key: c.id, tag: el?.tag ?? "", attr: name, from: el === undefined ? null : attr(el, name), to, changes: [{ op: "change", id: c.id, attrs: { [name]: to } }] });
      }
    } else if (c.op === "remove") out.push({ kind: "remove", key: c.id, tag: find(c.id)?.tag ?? "", changes: [c] });
    else if (c.op === "move") out.push({ kind: "move", key: c.id, tag: find(c.id)?.tag ?? "", parentKey: c.parent, changes: [c] });
    else {
      const top = scanElements(c.markup).elements[0];
      out.push({ kind: "add", key: top?.key ?? "", tag: top?.tag ?? "", changes: [c] });
    }
  }
  return out;
}

/** Das Ersetzen eines Elements und jede weitere Handänderung an ihm (Attribut oder noch ein Ersetzen) werden EIN Eintrag: alle Einträge einer Handrunde gelten gegen den Ausgang,
 *  dort gäbe `change` plus `remove` desselben Elements einen Widerspruch und das zweite `remove` verfehlte sein `expect`. Das Entfernen bleibt das des Ausgangs, der neue Inhalt kommt vom jetzigen Stand. */
function foldReplaced(entries: DiffEntry[], fresh: DiffEntry, base: string, after: string | null): DiffEntry[] {
  const same = entries.flatMap((x, k) => (x.key === fresh.key ? [k] : []));
  const old = same.map((k) => entries[k]).find((x) => x!.kind === "replace");
  const baseTree = buildCanonTree(base);
  const baseEl = scanElements(base).elements;
  const bi = baseEl.findIndex((e) => e.key === fresh.key);
  const remove = old !== undefined && old.kind === "replace" ? old.changes[0]! : baseTree !== null && bi >= 0 ? ({ op: "remove", id: fresh.key, expect: canonNode(baseTree, bi) } as SvgChange) : null;
  const add = fresh.kind === "replace" ? fresh.changes[1]! : old !== undefined && old.kind === "replace" ? old.changes[1]! : null;
  if (remove === null || add === null || add.op !== "add") return [...entries, fresh];
  let markup = add.markup;
  if (fresh.kind === "attr" && after !== null) {
    const el = scanElements(after).elements.find((e) => e.key === fresh.key);
    if (el !== undefined) markup = after.slice(el.start, el.end);
  }
  const merged: DiffEntry = { kind: "replace", key: fresh.key, tag: fresh.tag, reason: "text", changes: [remove, { ...add, markup }] };
  return entries.flatMap((x, k) => (k === same[0] ? [merged] : same.includes(k) ? [] : [x]));
}

const labelOfEntry = (e: DiffEntry): string => {
  switch (e.kind) {
    case "attr": return `${e.key} ${e.attr} ${e.to ?? "–"}`;
    case "add": return `+${e.key}`;
    case "remove": return `−${e.key}`;
    case "move": return `${e.key} ↕`;
    case "replace": return e.key;
  }
};

/** Handänderungen (Zahlenfelder, Knoten) sammeln sich in EINER Runde, solange sie die letzte und aktive ist; jede andere Runde schließt sie. */
export function addHandChange(s: SvgSession, changes: SvgChange[], label: string): SvgSession | Failed {
  const active = activeRound(s.rounds);
  const last = s.rounds.rounds.length - 1;
  const merge = active !== null && active.art === "hand" && active.body.form === "list" && s.rounds.active === last;
  const basedOn = merge ? active.basedOn : s.rounds.active >= 0 ? s.rounds.active : null;
  const startFrom = baseTextOfRound(s, { basedOn });
  if (startFrom === null) return { problem: problem("hand-no-text") };
  // Neue Einträge gegen den Text bis zur Runde davor (merge) bzw. die aktive (neue Runde) berechnen.
  const before = merge ? active.result : startFrom;
  const fresh = entriesFromChanges(before, changes);
  let entries: DiffEntry[] = merge && active.body.form === "list" ? [...active.body.entries] : [];
  const afterFresh = applyChanges(before, changes);
  for (const e of fresh) {
    // Ersetzen und jede weitere Änderung desselben Elements: ein Eintrag.
    const touched = entries.some((x) => x.key === e.key);
    if (touched && (e.kind === "replace" || entries.some((x) => x.key === e.key && x.kind === "replace"))) {
      entries = foldReplaced(entries, e, startFrom, afterFresh.ok ? afterFresh.text : null);
      continue;
    }
    const i = e.kind === "attr" ? entries.findIndex((x) => x.kind === "attr" && x.key === e.key && x.attr === e.attr) : -1;
    if (i < 0) {
      entries.push(e);
      continue;
    }
    const old = entries[i]!;
    if (old.kind !== "attr" || e.kind !== "attr") continue;
    const from = old.from;
    const same = (from === null ? null : normalizeValue(from)) === (e.to === null ? null : normalizeValue(e.to));
    entries = entries.filter((_, k) => k !== i || !same).map((x, k) => (k === i && !same ? { ...e, from, changes: e.changes } : x));
  }
  const instruction = `${label}: ${entries.map(labelOfEntry).join(", ")}`;
  const body: RoundBody = { form: "list", entries, decisions: entries.map((): Decision => ({ state: "accepted" })) };
  const step = applyRound(startFrom, { art: "hand", instruction, basedOn, body, result: "" });
  if (!step.ok) return { problem: step.problem };
  if (merge) {
    const rounds = s.rounds.rounds.map((x, k) => (k === last ? { ...x, instruction, body, result: step.text } : x));
    return { ...s, rounds: { rounds, active: s.rounds.active } };
  }
  return { ...s, rounds: pushRound(s.rounds, { art: "hand", instruction, basedOn, body, result: step.text }) };
}

/** Zwei Texte, die für die Runde derselbe Ausgang sind: byte-gleich oder kanonisch gleich (Einzug und Zeilenumbruch zählen nicht). Ist einer nicht lesbar, zählt nur Byte-Gleichheit. */
function sameStand(a: string, b: string): boolean {
  if (a === b) return true;
  const ca = canonDocument(a);
  return ca !== null && ca === canonDocument(b);
}

/** Die Elemente, denen `assign-ids` auf `text` Namen gibt, samt ihrer kanonischen Form (ohne `id`-Unterschied nach Vergabe); `null`: der Text ist nicht lesbar. */
function nameAssignment(text: string): Map<string, string> | null {
  const r = assignMissingIds(text);
  if (r.issues !== undefined) return null;
  const tree = buildCanonTree(r.text);
  if (tree === null) return null;
  const out = new Map<string, string>();
  for (const id of r.assigned) {
    const i = tree.elements.findIndex((e) => e.key === id);
    if (i >= 0) out.set(id, canonNode(tree, i));
  }
  return out;
}

/** Tragen die Elemente, denen die Runde Namen gab (`then`), jetzt (`now`) dieselben Namen? Nur dann hängen die Einträge späterer Runden (sie nennen `rect-2`) noch am gemeinten
 *  Element. Ein Element ohne Namen, das seither hinzukam und hinter allen steht, schadet nicht; davor eingefügt verschiebt es die Namen, und der Vergleich fällt auf. */
function sameNaming(now: Map<string, string> | null, then: Map<string, string> | null): boolean {
  if (now === null || then === null) return false;
  for (const [id, canon] of then) if (now.get(id) !== canon) return false;
  return true;
}

/** Die SVG-Seite des Runden-Kerns: Diff, Anwenden, Vergleich und Regeln. Zwei Runden hängen an dem Stand, den sie sahen, und prüfen ihn: ein ganzes Bild (`sameStand`) und
 *  „Namen vergeben“ mit einer Folgerunde (`ruleConflict`): deren Einträge nennen die vergebenen Namen, und die leitet die Regel auf dem Text von JETZT ab; ein Element ohne
 *  Namen mehr oder weniger davor verschöbe die Namen auf andere Elemente. Als letzte Runde der Kette bleibt die Regel frei (ein neues Element bekommt auch einen Namen).
 *  Einträge von Runden mit Regel `strip-editor-metadata` hängen an ids, nicht an Nummern: dort genügt die Neuableitung. */
export const svgEngine: RoundEngine<DiffEntry, SvgRule, Problem> = {
  diff: diffSvg,
  apply: applyEntries,
  sameStand,
  rules: {
    "assign-ids": (text) => {
      const r = assignMissingIds(text);
      return r.issues !== undefined ? fail("names-unreadable") : { ok: true, text: r.text };
    },
    "strip-editor-metadata": (text) => {
      const s = stripEditorMetadata(text);
      if (!s.ok) return s;
      const out = applyChanges(text, s.changes);
      return out.ok ? { ok: true, text: out.text } : fail("apply-failed", out.problems.join("; "));
    },
  },
  ruleConflict: (rule, now, then) =>
    rule === "assign-ids" && !sameNaming(nameAssignment(now), nameAssignment(then)) ? problem("names-changed") : null,
};

/** Die Runde auf den Text anwenden, der gerade gilt (`null`: es gibt keinen). */
export function applyRound(text: string | null, r: SvgRound): SvgStep {
  return applyEngineRound(svgEngine, text, r);
}

export function addRound(s: SvgSession, r: Omit<SvgRound, "result">): SvgSession | Failed {
  return appendRound<DiffEntry, RoundArt, SvgRule, Problem, SvgSession>(svgEngine, s, r);
}

/** Entscheidung zu einem Eintrag. Gesperrt, sobald eine andere Runde auf dieser aufbaut (deren Ergebnis hinge am alten Stand). */
export function decide(s: SvgSession, round: number, entry: number, d: Decision): SvgSession | Failed {
  return decideRound<DiffEntry, RoundArt, SvgRule, Problem, SvgSession>(svgEngine, s, round, entry, d);
}

/** Der Text, den Übernehmen schreibt: die angenommenen Einträge aller Runden bis zur aktiven, in Reihenfolge, auf den Text, der jetzt gilt. */
export function acceptText(s: SvgSession, current: string | null): SvgStep {
  return acceptRounds(svgEngine, s, current);
}

/** Darf verfeinert werden? Elemente ohne `id` kann keine Änderungsliste ansprechen: dann erst „Namen vergeben“ (Review-Fokus 5 des Plans). */
export function canRefine(base: string): { ok: true } | { ok: false; unnamed: number } {
  const unnamed = scanElements(base).elements.filter((e) => isUnnamedKey(e.key)).length;
  return unnamed === 0 ? { ok: true } : { ok: false, unnamed };
}
