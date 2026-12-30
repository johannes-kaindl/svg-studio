// Bundle-Groessenschranke: faengt versehentliche Zusatz-Deps ab. Schranke bewusst anheben, wenn eine Dependency gewollt ist.
import { readFileSync, statSync } from "node:fs";

// 2026-11-05 von 300 auf 400 angehoben (gewollt): das Panel trägt die LLM-Verbindung, Modellzeile, Prüfliste, Texteingabe und Zahlenfelder aus dem Kit (main.js 297 KB bei Plan 2 D2).
// 2026-12-01 von 400 auf 440 angehoben (gewollt, Welle 39): Kit-Endstand obsidian-kit 0.115.0 und code-kit 0.96.0 mit resolve-link, link-target, main-markdown-view,
// plugin-settings und path-reservation; main.js 393 → 403 KB, keine neue Dependency.
// 2026-12-04 von 440 auf 480 angehoben (gewollt): die Befehle am Obsidian-CLI (code-kit `cli-contract` 22 KB, obsidian-kit `cli-actions` 6 KB, `obsidian/cli.ts` 9 KB);
// main.js 418 → 455 KB, keine neue Dependency.
// 2026-12-05 von 480 auf 560 angehoben (gewollt, Welle 42): das Auftrags-Fenster aus obsidian-kit 0.129.0 trägt „Stände dieser Datei“ (run-snapshot, snapshot-browser, run-manifest,
// run-restore-modal) und den wählbaren Prüfschritt change-review, zusammen 56 KB; main.js 462 → 518 KB, keine neue Dependency.
// 2026-12-11 von 560 auf 600 angehoben (gewollt, Welle 46): obsidian-kit 0.149.0 und code-kit 0.123.0 (Härtung von svg-guard und safe-markdown, Klartext-Schlüssel in den
// Schlüsselbund, llm-answer, unknown-overrides); main.js 558 → 567 KB, keine neue Dependency.
// 2026-12-24 von 600 auf 760 angehoben (gewollt, Welle 50): obsidian-kit 411c35d35 und code-kit 0.133.0 mit Skizze und Foto an das Modell (sketch-*, prompt-images),
// Auftrags-Verlauf (chat-archive, prompt-history), Mermaid-Entwurf und Vision-Prüfung; main.js 567 → 713 KB, keine neue Dependency.
// 2026-12-30 von 760 auf 900 angehoben (gewollt, Welle 50): obsidian-kit 0.172.0 und code-kit 0.152.0 (Schutz der Einstellungsdatei, Schlüssel je Server, Modellprofile und
// Modell je Funktion, Fremdtext bleibt Text, gesichertes Schreiben in offene Notizen); main.js 713 → 848 KB, keine neue Dependency.
const LIMIT_KB = 900;
const sizeKb = statSync("main.js").size / 1024;

if (sizeKb > LIMIT_KB) {
  console.error(`main.js ist ${sizeKb.toFixed(0)} KB — Schranke ${LIMIT_KB} KB.`);
  console.error("Neue Dependency dazugekommen? Sonst Schranke bewusst anheben.");
  process.exit(1);
}
console.log(`main.js: ${sizeKb.toFixed(0)} KB (Schranke ${LIMIT_KB} KB)`);

// CodeMirror gehoert Obsidian: das Bundle darf keine eigene Kopie tragen
// (zwei EditorView-Klassen kennen die Erweiterungen des jeweils anderen nicht).
// Laufzeit-Klassennamen ueberleben die Minifizierung und stehen im Bundle, sobald CodeMirror mitgebuendelt ist.
const forbidden = "cm-scroller";
const bundle = readFileSync("main.js", "utf8");
if (bundle.includes(forbidden)) {
  console.error(`main.js enthaelt "${forbidden}" — eine eigene CodeMirror-Kopie ist im Bundle gelandet (external pruefen).`);
  process.exit(1);
}
console.log("main.js: kein eigenes CodeMirror im Bundle");
