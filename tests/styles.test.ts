import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";

const css = readFileSync("styles.css", "utf8");
// Kit-Vertrag: vendort wird das Verhalten, die Darstellung (`*_CSS`) ist eine Kopie in styles.css.
describe("Kit-CSS in styles.css", () => {
  it("der Wächter findet vendorte Konstanten", () => {
    expect(findVendoredCss("src/vendor/kit-obsidian").length).toBeGreaterThan(0);
  });
  it("jede steht wortgleich in styles.css", () => {
    // Der Wächter des Kits (ab 0.89.0) löst eingesetzte Konstanten auf; svg-studio 0.1.3 trug ein rohes `${COPY_BUTTON_CSS}` (Scorecard: Unknown word).
    expect(missingKitCss("src/vendor/kit-obsidian", css)).toEqual([]);
  });
  it("kein Platzhalter `${…}` im Stylesheet (ungültiges CSS, die Scorecard meldet „Unknown word“)", () => {
    expect(css).not.toMatch(/\$\{/);
  });
});

// Eigene Klassen: nur Theme-Variablen (kein fester Farbwert, UI-STANDARD).
describe("eigene Regeln", () => {
  const own = css.slice(css.indexOf("/* ── SVG Studio"));
  it("kein fester Farbwert", () => {
    expect(own.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
  });
  it("alle Selektoren tragen die Namensräume des Plugins oder der Einbettung", () => {
    const selectors = [...own.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(",").map((s) => s.trim()));
    for (const s of selectors) expect(s, s).toMatch(/svg-studio|\.internal-embed|\.is-mobile/);
  });
  it("die Knöpfe sind auf Touch-Geräten sichtbar", () => {
    expect(own).toMatch(/\.is-mobile \.svg-studio-block > \.svg-studio-edit[\s\S]*?opacity:\s*1/);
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
  it("die Knöpfe an Block und Einbettung sind am Handy mindestens 44 × 44 (40 + 4 aus Theme-Größen, Plan M2)", () => {
    const rule = own.replace(/\/\*[\s\S]*?\*\//g, "").match(/\.is-mobile \.svg-studio-block > \.svg-studio-edit,\s*\.is-mobile \.internal-embed > \.svg-studio-embed-button\s*\{([^}]*)\}/);
    expect(rule, "Regel für Block- und Einbettungsknopf unter .is-mobile").not.toBeNull();
    const body = rule![1]!;
    expect(body).toMatch(/min-width:\s*calc\(var\(--size-4-10\)\s*\+\s*var\(--size-4-1\)\)/);
    expect(body).toMatch(/min-height:\s*calc\(var\(--size-4-10\)\s*\+\s*var\(--size-4-1\)\)/);
  });
});
