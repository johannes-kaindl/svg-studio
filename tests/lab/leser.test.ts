// @vitest-environment happy-dom
// Der Leser der App gegen den Leser des Messlabors (`scripts/lab/analyse.ts`) auf den Rohantworten der Messung: er hängt an den Laborskripten und bleibt deshalb im Plugin.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkSvg } from "../../src/vendor/kit/svg-guard";
import { extractSvg as labExtract } from "../../scripts/lab/analyse";
import { extractSvg, validateCreate, type GuardFn } from "../../src/vendor/kit-app/svg-studio/core/protocol";

/** Der Bereiniger als Prüfer des Protokolls (die Obsidian-Schicht baut dieselbe Hülle). */
const guard: GuardFn = (svg) => {
  const r = checkSvg(svg);
  return r.ok ? { ok: true } : { ok: false, problems: r.problems.map((p) => ({ code: p.code, detail: p.detail })) };
};

// Messnote 2026-11-02 und ihre Korrektur vom 2026-11-04: die Gemma-Rohantworten haben die Form „Entwurf im Zaun, `<channel|>`, Antwort“.
// Der Leser der Messung (`kanal: false`) nahm den Entwurf; der Leser des Plugins nimmt die Antwort (und, wo dahinter nichts steht, den Text davor).
// Beide Zahlen stehen hier, damit keine still die andere ersetzt. qwen ist die Kontrolle: es hat keinen Denkkanal und muss gleich bleiben.
describe("Rohantworten → Zahlen (Messnote, Korrektur der Auswertung 2026-11-04)", () => {
  const load = (file: string, kind: "E" | "V"): Array<{ case: string; raw: string }> =>
    readFileSync(join(process.cwd(), "tests", "fixtures", "lab", file), "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as { case: string; raw: string })
      .filter((r) => r.case.startsWith(kind));
  const guarded = (svg: string | null): boolean => svg !== null && checkSvg(svg).ok;
  const alt = (rs: Array<{ raw: string }>): number => rs.filter((r) => guarded(labExtract(r.raw, { kanal: false }).value)).length;
  const neu = (rs: Array<{ raw: string }>): number => rs.filter((r) => guarded(labExtract(r.raw).value)).length;
  const protokoll = (rs: Array<{ raw: string }>): number => rs.filter((r) => guarded(extractSvg(r.raw))).length;

  it("qwen (Kontrolle): Erzeugen 10 von 10, Verfeinern 8 von 8, mit jedem Leser", () => {
    const e = load("qwen-qwen3.8-27b-4bit-svg.jsonl", "E");
    const v = load("qwen-qwen3.8-27b-4bit-svg.jsonl", "V");
    expect([alt(e), neu(e), protokoll(e)]).toEqual([10, 10, 10]);
    expect([alt(v), neu(v), protokoll(v)]).toEqual([8, 8, 8]);
  });

  it("gemma Erzeugen: alter Leser 7 von 10 (Messnote), Leser des Plugins 9 von 10; der Laborleser ist der des Plugins", () => {
    const e = load("google-gemma-4-e4b-svg.jsonl", "E");
    expect(e).toHaveLength(10);
    expect(alt(e)).toBe(7);
    expect(neu(e)).toBe(9);
    expect(protokoll(e)).toBe(9);
    expect(e.filter((r) => validateCreate(r.raw, { guard, prompt: "x" }).ok)).toHaveLength(9);
    expect(e.filter((r) => extractSvg(r.raw) !== null)).toHaveLength(10);
  });

  it("gemma Verfeinern (SVG-Form): alter Leser 5 von 8 (Messnote), Leser des Plugins 8 von 8", () => {
    const v = load("google-gemma-4-e4b-svg.jsonl", "V");
    expect(v).toHaveLength(8);
    expect(alt(v)).toBe(5);
    expect(neu(v)).toBe(8);
    expect(protokoll(v)).toBe(8);
  });

  it("steht hinter dem Kanal-Tag nichts (V1 in der SVG-Form), gilt der Text davor", () => {
    const v1 = load("google-gemma-4-e4b-svg.jsonl", "V").find((r) => r.case === "V1")!;
    expect(v1.raw.endsWith("<channel|>")).toBe(true);
    expect(extractSvg(v1.raw)).not.toBeNull();
  });
});
