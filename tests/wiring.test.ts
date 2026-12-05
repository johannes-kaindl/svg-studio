// Verdrahtung der Plugin-Hülle: die Klasse ruft die App, und die styles.css ist die erzeugte Fassung der vendorten CSS-Konstanten. Die Fachtests laufen in obsidian-kit (`tests/apps/svg-studio/`).
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
import SvgStudioPlugin from "../src/main";
import * as app from "../src/vendor/kit-app/svg-studio";
import { buildStyles } from "../scripts/build-styles.mjs";

vi.mock("../src/vendor/kit-app/svg-studio", async (original) => ({ ...(await original<typeof app>()), mountSvgStudio: vi.fn() }));

describe("Plugin-Hülle", () => {
  it("onload ruft mountSvgStudio mit dem Plugin", async () => {
    const plugin = Object.create(SvgStudioPlugin.prototype) as SvgStudioPlugin;
    await plugin.onload();
    expect(app.mountSvgStudio).toHaveBeenCalledWith(plugin);
  });
});

describe("styles.css", () => {
  const css = readFileSync("styles.css", "utf8");
  it("ist die erzeugte Fassung (nach jedem Neu-Vendoring: npm run styles)", () => {
    expect(css).toBe(buildStyles());
  });
  it("trägt jede *_CSS-Konstante der vendorten Bausteine wortgleich, ohne Einsetzungs-Rest", () => {
    for (const dir of ["src/vendor/kit-obsidian", "src/vendor/kit-app"]) {
      expect(findVendoredCss(dir).length).toBeGreaterThan(0);
      expect(missingKitCss(dir, css)).toEqual([]);
    }
    expect(css).not.toContain("${");
  });
  it("das Panel gibt am Handy unten Platz in Höhe der offenen Tastatur (Zahlentastatur ohne Fertig-Taste, Messung iPhone 2026-11-05)", () => {
    // Seit dem Umzug auf den Kit-Rahmen (K9, Welle 36) trägt die Regel `PROMPT_PANEL_CSS` (Kit-Block, wortgleich geprüft), nicht mehr ein eigener Block.
    const rule = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/([^{}]*\.okit-prompt-panel-host[^{}]*)\{([^}]*padding-bottom[^}]*)\}/g)?.find((r) => /\.is-mobile/.test(r));
    expect(rule, "Regel .is-mobile … .okit-prompt-panel-host mit padding-bottom").toBeDefined();
    // Seit obsidian-kit 0.112.0 steht die Safe-Area als drittes Glied dazwischen; die Aussage bleibt: mindestens Tastaturhöhe.
    expect(rule).toMatch(/padding-bottom:\s*max\(var\(--size-4-8\),(?:\s*var\(--safe-area-inset-bottom,\s*0px\),)?\s*var\(--keyboard-height,\s*0px\)\)/);
    // Obsidians eigene Regel (.workspace-leaf-content .view-content) trägt zwei Klassen, die Panel-Regel braucht mehr, sonst entscheidet die Reihenfolge der Stylesheets.
    const selector = rule!.slice(0, rule!.indexOf("{")).trim();
    expect(selector.match(/\.[\w-]+/g)!.length).toBeGreaterThan(2);
  });
});
