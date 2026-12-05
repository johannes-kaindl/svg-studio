// Die Prompts der App sind wortgleich mit dem gemessenen Prompt des Labors (`scripts/lab/system-prompt.md`, `loadSystem` in scripts/svg-lab.ts).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CREATE_SYSTEM, REFINE_SYSTEM } from "../../src/vendor/kit-app/svg-studio/core/protocol";

// So setzt `loadSystem` in scripts/svg-lab.ts die Prompts der Messung zusammen.
function labSystem(): { create: string; refine: string } {
  const md = readFileSync(new URL("../../scripts/lab/system-prompt.md", import.meta.url), "utf8");
  const sec = new Map<string, string>();
  const parts = md.split(/^## (.+)$/m);
  for (let i = 1; i < parts.length; i += 2) sec.set(parts[i].trim(), parts[i + 1].trim());
  const common = sec.get("Gemeinsam")!;
  return { create: `${common}\n\n${sec.get("Erzeugen")!}`, refine: `${common}\n\n${sec.get("Verfeinern (vollständiges SVG)")!}` };
}

describe("Prompts der Messung", () => {
  it("CREATE_SYSTEM und REFINE_SYSTEM sind wortgleich mit dem gemessenen Prompt", () => {
    const lab = labSystem();
    expect(CREATE_SYSTEM).toBe(lab.create);
    expect(REFINE_SYSTEM).toBe(lab.refine);
  });
});
