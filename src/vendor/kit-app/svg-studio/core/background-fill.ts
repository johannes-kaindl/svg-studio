// vendored from obsidian-kit@0.169.0, src/apps/svg-studio/core/background-fill.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Hintergrundfläche IM SVG (Einstellung „Bildhintergrund“): das Plugin setzt sie selbst ein, nachdem das Modell geantwortet hat (gemeldet 2026-12-23: der Vorschau-Hintergrund steht nie im Bild, das Modell
// lässt ihn weg). Getrennt vom Vorschau-Hintergrund (`background.ts`), damit nicht jedes SVG ungefragt weiß wird. Pure.
import { attr, scanElements, type SvgElement } from "./elements";

/** `none`: das Bild bleibt, wie das Modell es liefert. */
export type SvgBackground = "none" | "white";

export const SVG_BACKGROUND_COLOR = "#ffffff";

/** Kinder der Wurzel, die nichts zeichnen: die Fläche steht dahinter, vor dem ersten gezeichneten Element. */
const HEAD_TAGS = new Set(["title", "desc", "style", "defs", "metadata"]);

/** Ist `el` schon eine Fläche über die ganze `viewBox` (oder 100 %)? Dann kommt keine zweite dazu (die Farbe des Modells bleibt). */
function coversAll(el: SvgElement, box: readonly number[] | null): boolean {
  if (el.tag !== "rect" || attr(el, "fill") === "none" || attr(el, "transform") !== null) return false;
  const w = attr(el, "width");
  const h = attr(el, "height");
  if (w === "100%" && h === "100%") return true;
  if (box === null) return false;
  const [bx = 0, by = 0, bw = 0, bh = 0] = box;
  return Number(attr(el, "x") ?? "0") <= bx && Number(attr(el, "y") ?? "0") <= by && Number(w) >= bw && Number(h) >= bh;
}

/** Das SVG mit weißer Fläche unter allem, oder unverändert (`none`, Syntaxbefunde, Fläche schon da). `style` statt `fill`, damit eine CSS-Regel im Bild (`rect { fill: … }`) sie nicht umfärbt. */
export function applySvgBackground(svg: string, choice: SvgBackground): string {
  if (choice === "none") return svg;
  const scan = scanElements(svg);
  if (scan.issues.some((i) => i.kind === "syntax")) return svg;
  const root = scan.elements.find((e) => e.key === "#wurzel");
  if (root === undefined) return svg;
  const parts = (attr(root, "viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  const box = parts.length === 4 && parts.every(Number.isFinite) && (parts[2] ?? 0) > 0 && (parts[3] ?? 0) > 0 ? parts : null;
  const drawn = scan.elements.filter((e) => e.parentKey === root.key && !HEAD_TAGS.has(e.tag));
  const first = drawn[0];
  if (first !== undefined && coversAll(first, box)) return svg;
  const taken = new Set(scan.elements.flatMap((e) => (e.id === null ? [] : [e.id])));
  let id = "background";
  for (let n = 2; taken.has(id); n++) id = `background-${n}`;
  const size = box === null ? `x="0" y="0" width="100%" height="100%"` : `x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}"`;
  const rect = `<rect id="${id}" ${size} style="fill:${SVG_BACKGROUND_COLOR};stroke:none"/>`;
  if (first === undefined) return svg.slice(0, root.openEnd) + rect + svg.slice(root.openEnd);
  const lineStart = svg.lastIndexOf("\n", first.start) + 1;
  const indent = svg.slice(lineStart, first.start);
  return svg.slice(0, first.start) + rect + (/^[ \t]*$/.test(indent) && lineStart > 0 ? `\n${indent}` : "") + svg.slice(first.start);
}
