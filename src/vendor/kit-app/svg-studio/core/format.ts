// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/core/format.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Formatierer: Werte, die nur beim ersten Erzeugen oder beim Öffnen gesetzt werden. Pure.
// Wie `changes.ts` rührt jede Funktion nur die betroffenen Spannen an; alles andere bleibt byte-gleich.
import { applySpans, attrAppendSpan, type TextSpan } from "./changes";
import { scanElements, type ScanIssue } from "./elements";

/**
 * Vergibt `<tag>-<n>` an Elemente ohne `id` (n zählt je Tag, belegte ids und Schlüssel werden übersprungen).
 * NUR für das erste Erzeugen: danach sind ids stabil und werden nie umnummeriert.
 * Wurzel, `style`, `title` und `desc` (feste Schlüssel) bekommen keine.
 * Ein Name, den der Text nur nennt (`url(#…)`, `href`, ein Selektor im Stilblatt, `begin="rect-1.click"`), gilt als belegt: das neu benannte Element sähe sonst anders aus.
 * Nicht erfasst sind Selektoren auf Namensanfänge (`[id^=…]`, `:not([id])`) und verschlüsselte Schreibweisen.
 * Hat der Text Syntax-Befunde (etwa ein unquotiertes `id=x`, das nicht in `attrs` steht), bleibt er unverändert und die
 * Befunde stehen in `issues`: sonst würde ein zweites `id` danebengesetzt.
 */
export function assignMissingIds(text: string): { text: string; assigned: string[]; issues?: ScanIssue[] } {
  const scan = scanElements(text);
  const elements = scan.elements;
  // Eine doppelte id blockiert nichts (Spec § 6.2); nur Syntaxbefunde: sonst würde ein zweites `id` danebengesetzt.
  const issues = scan.issues.filter((i) => i.kind === "syntax");
  if (issues.length > 0) return { text, assigned: [], issues };
  const taken = new Set<string>();
  for (const e of elements) {
    taken.add(e.key);
    if (e.id !== null) taken.add(e.id);
  }
  for (const word of text.match(/[\w-]+/g) ?? []) taken.add(word);
  const counters = new Map<string, number>();
  const assigned: string[] = [];
  const spans: TextSpan[] = [];
  for (const el of elements) {
    if (el.id !== null || el.key.startsWith("#")) continue;
    let n = counters.get(el.tag) ?? 0;
    let id: string;
    do {
      n++;
      id = `${el.tag}-${n}`;
    } while (taken.has(id));
    counters.set(el.tag, n);
    taken.add(id);
    assigned.push(id);
    // Ein vorhandenes `id=""` wird gefüllt, nicht gedoppelt.
    const empty = el.attrs.find((a) => a.name === "id");
    spans.push(empty !== undefined ? { from: empty.valueStart, to: empty.valueEnd, insert: id } : attrAppendSpan(text, el, "id", id));
  }
  return assigned.length === 0 ? { text, assigned } : { text: applySpans(text, spans), assigned };
}

/** Setzt `data-unit` an der Wurzel, wenn es fehlt; sonst (bei Syntaxbefunden im Text oder einer Einheit mit Steuerzeichen, die XML nicht darstellt) bleibt der Text unverändert. */
export function ensureUnit(text: string, unit: string): string {
  const scan = scanElements(text);
  if (scan.issues.some((i) => i.kind === "syntax")) return text;
  const root = scan.elements.find((e) => e.key === "#wurzel");
  if (root === undefined || root.attrs.some((a) => a.name === "data-unit")) return text;
  try {
    return applySpans(text, [attrAppendSpan(text, root, "data-unit", unit)]);
  } catch (e) {
    // `attrAppendSpan` wirft bei einem Steuerzeichen, das XML nicht darstellt: dann bleibt der Text, wie er ist.
    if (e instanceof RangeError) return text;
    throw e;
  }
}
