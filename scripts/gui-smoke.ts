/**
 * GUI-Smoke von svg-studio — fährt die Naht zum Host gegen ein LAUFENDES Obsidian (CORE-TEST-02 b, Plan 2 Task C5): Block als Bild, Knopf an der Einbettung,
 * Panel mit Lauf gegen einen Ersatz-Endpunkt (LLM-Stub hinter einem Fake-Manager), Rückfrage, Vorschau im Shadow Root, Übernehmen als Datei und als Block,
 * Lesemodus, Bestand (Inkscape, Namen, Reparatur), Schließen mit offener Runde. Das LLM ist immer der Stub: Antworten aus `tests/fixtures/lab/` (Fälle E8 Erzeugen,
 * V3 Verfeinern). Der Stub belegt Verdrahtung, Strom und Darstellung, nie die Qualität einer Modellantwort.
 *
 * ## Aufruf (Zweitinstanz, nie die reguläre; `--port` ist Pflicht)
 *
 * Alles in einem Zug (baut, stellt den Staging-Vault her, startet eine frische Zweitinstanz, fährt den Lauf, beendet nur die eigene Instanz):
 *
 *   export REPO=svg-studio PORT=9660 UD=/tmp/obs-test-svg-studio BILDER=<ordner> \
 *     && python3 ~/.claude/hooks/obsidian-cdp-lock.py acquire --label svg-studio --intent "GUI-Smoke" --exclusive focus --port 9660 --ttl 900 \
 *     && ../../tools/obsidian-cdp/messlauf.sh
 *
 * Von Hand: `npm run build && npm run smoke:gui -- --setup`, Zweitinstanz mit eigenem Profil starten (README der Brücke § Frisches Profil, `--lang=en-US`), dann
 * `npm run smoke:gui -- --port 9660 --bilder <ordner>`. Der Staging-Vault kommt aus `tests/fixtures/vault/` nach `$STAGING_VAULTS_DIR` (`buildVault`).
 *
 * `rest11-folgerunde-nach-namen-vergeben` fährt nur mit `SMOKE_LLM_URL` und `SMOKE_LLM_MODEL` (echter Endpunkt, Modell vorher geladen), sonst steht er als übersprungen.
 *
 * ## Prüfpunkte
 *
 * Die Soll-Liste `PUNKTE` ist der Nenner der Bilanz (CORE-TEST-19). Was nur von Hand oder am Gerät prüfbar ist, steht als `skipped` mit Grund darin.
 * Bilder (`--bilder <ordner>`): Panel hell und dunkel, Desktop und Mobil-Emulation 390 × 844; sie sind Beleg, keine README-Bilder, und wollen angesehen werden
 * (ein DOM-Smoke ist kein Layout-Beleg).
 *
 * Typen: `npm run typecheck:test` (sieht `scripts/`).
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { cwd } from "node:process";

import { stampedName } from "../src/vendor/kit/rotation";
import { Vorbedingung, createBilanz, parseArgs, runDriver } from "../../../tools/obsidian-cdp/bilanz.js";
import {
  AbbruchAusnahme,
  Cdp,
  attachTo,
  beimAbbruch,
  schliesseEinstellungen,
  bereiteInstanzVor,
  clearNotices,
  clickReal,
  entferneFakeManager,
  installFakeManager,
  istAbgebrochen,
  ladePluginNeu,
  oeffnePluginEinstellungen,
  openExisting,
  openNote,
  pollUntil,
  requireVisible,
  schliesseDialog,
  setPluginSetting,
} from "../../../tools/obsidian-cdp/cdp.js";
import { BREITE, HOEHE, mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import type { FakeEndpunkt } from "../../../tools/obsidian-cdp/fake-manager.js";
import { startLlmStub, type LlmStub, type StubAnfrage } from "../../../tools/obsidian-cdp/llm-stub.js";
import { gegenprobeErreichbarkeit, gegenprobeFokus, messeErreichbarkeit, messeFokusErhalt, mitHoehe, zeichnePflicht, type PflichtTeilurteil } from "../../../tools/obsidian-cdp/pflichtpunkte.js";
import { boxOf, capture, setWindowSize } from "../../../tools/obsidian-cdp/shot.js";
import { oeffneBereich } from "../../../tools/obsidian-cdp/uebersicht.js";
import { buildVault, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { baueZweitinstanzHome, lebendeImProfil, profilMuster, zweitinstanzUmgebung } from "../../../tools/obsidian-cdp/zweitinstanz.js";

const REPO_NAME = "svg-studio";
const PLUGIN_ID = "svg-studio";
const VIEW_TYPE = "svg-studio-panel";
const MANAGER_ID = "llm-endpoint-manager";
const REPO_ROOT = cwd();
const FIXTURE_DIR = join(REPO_ROOT, "tests/fixtures/vault");
const LAB_DATEI = join(REPO_ROOT, "tests/fixtures/lab/qwen-qwen3.8-27b-4bit-svg.jsonl");
const ANHANG = "Anhaenge";
/** Notizen, die der Treiber anlegt; sie werden vor und nach dem Lauf weggeräumt. */
const SMOKE_PRAEFIX = "_smoke-";

/** Soll-Liste aller Prüfpunkte — der Nenner der Bilanz (CORE-TEST-19). */
const PUNKTE = [
  "plugin-geladen",
  "panel-popout-runde-bleibt",
  "block-rendert-als-bild",
  "block-nur-viewbox-sichtbar",
  "einbettung-nur-viewbox-sichtbar",
  "einbettung-hat-knopf",
  "knopf-oeffnet-panel",
  "knopf-live-vorschau-oeffnet-panel",
  "einstellungen-ohne-display",
  "export-png-und-jpg",
  "export-pdf",
  "erzeugen-ersatzendpunkt",
  "rueckfrage-nach-ungueltiger-antwort",
  "schattenwurzel-isoliert",
  "fokus-erhalt",
  "fokus-erhalt-gegenprobe",
  "erreichbarkeit",
  "erreichbarkeit-gegenprobe",
  "modellzeile-gruppen-je-endpunkt",
  "modellzeile-gruppen-gegenprobe",
  "uebernehmen-als-datei",
  "uebernehmen-als-block",
  "c4a-bediente-notiz",
  "strg-z-nach-block-uebernehmen",
  "block-verschoben-uebernehmen-trifft-block",
  "c4h-quellmodus-crlf-uebernehmen",
  "c4h-quellmodus-crlf-strg-z",
  "c4h-quellmodus-weitergetippt-verweigert",
  "uebernehmen-lesemodus",
  "c4c-sperre-ohne-notiz",
  "c4d-schnappschuss",
  "k9-zwei-knoepfe",
  "k9-schnappschuss-block",
  "k9-lauf-ueberlebt-schliessen",
  "k9-hinweis-knopf-aus-dem-editor",
  "c4f-editor-angaben-entfernen",
  "c4f-namen-vergeben",
  "c4f-namen-vergeben-datei-geaendert",
  "w50-aendern-vergibt-namen-selbst",
  "w50-laufende-antwort-markierbar",
  "c4f-reparieren",
  "c4g-nichtzeichen-im-attribut",
  "laufzeit-marke-verhindert-wiederholung",
  "laufzeit-notausschalter",
  "block-bom-und-kosten-im-block",
  "panel-teurer-text-braucht-klick",
  "laufzeit-absturz-neustart",
  "laufzeit-beenden-im-wachfenster",
  "pruefliste-kartenbeschriftung",
  "pruefliste-ablehnen",
  "pruefliste-annehmen",
  "pruefliste-kommentar",
  "pruefliste-ablehnung-in-folgeanfrage",
  "pruefliste-sprung",
  "pruefliste-gesperrte-karten",
  "bestand-ohne-runde-vorschau",
  "zahlenfeld-genau-ein-attribut",
  "farbfeld-lehnt-unbekanntes-wort-ab",
  "handrunde-in-versionsliste",
  "drehmitte-in-gruppe",
  "schliessen-mit-offener-runde",
  "rest10a-behalten-waehrend-uebernehmen",
  "rest10b-angebotenes-ziel-waehrend-uebernehmen",
  "rest11-folgerunde-nach-namen-vergeben",
  "grosse-datei-oeffnet",
  "block-mindestgroesse-240",
  "weisser-hintergrund-einstellung",
  "einbettung-zu-block-loeschen-nach-rueckfrage",
  "einbettung-zu-block-bleibt-bei-zweitverweis",
  "einbettung-zu-block-bleibt-ohne-block-auf-platte",
  "einbettung-zu-block-wechsel-zur-leseansicht-haelt-an",
  "block-zu-datei",
  "mermaid-entwurf-ohne-modell",
  "verlauf-ab-werk-an",
  "verlauf-eintrag-und-dialog",
  "skizzenfenster-draw-sketch",
  "skizzenfenster-ueber-bild",
  "bild-modell-ohne-wahl",
  "bild-modell-eigene-wahl",
  "bild-modell-anderer-endpunkt",
  "w50-verlauf-ergebnis-auf-bestehendes-svg",
  "w50-neu-ohne-rueckfrage",
  "w50-darstellung-in-notizen",
  "w50-anfrage-abschnitt",
  "w50-bildmodell-zeile-ohne-endpunkt",
  "mobil-emulation",
  "mobil-trefflaeche-44px",
  "mobil-pruefliste-trefflaeche-44px",
  "mobil-felder",
  "mobil-tastaturabstand",
  "mobil-geraet-tastatur",
] as const;
type Name = (typeof PUNKTE)[number];

const bilanz = createBilanz({ punkte: PUNKTE });
const { record, skipped, unmeasured } = bilanz;

const q = (s: unknown): string => JSON.stringify(s);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const fehlerText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ── Stub-Antworten aus der Messung ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface LabFall { case: string; prompt: string; raw: string; input?: string }
function labFall(name: string): LabFall {
  for (const zeile of readFileSync(LAB_DATEI, "utf8").split("\n")) {
    if (zeile.trim() === "") continue;
    const f = JSON.parse(zeile) as LabFall;
    if (f.case === name) return f;
  }
  throw new Error(`Fall ${name} fehlt in ${LAB_DATEI}`);
}
const E8 = labFall("E8");
const V3 = labFall("V3");
/** Erzeugen: der Grundriss aus der Messung. */
const ANTWORT_ERZEUGEN = E8.raw;
/** Verfeinern: V3 baut auf E8 auf (`probe.svg` ist E8). */
const ANTWORT_VERFEINERN = V3.raw;
/** Ungültig für den Bereiniger: ein CSS-Kommentar in `<style>` (Kit-Vertrag von svg-guard). */
const ANTWORT_UNGUELTIG = E8.raw.replace("</desc>", "</desc>\n  <style>/* kommentar */ .x { fill: red }</style>");
/** Ein SVG, dessen `<style>` das ganze Dokument rot färben würde. */
const ANTWORT_STIL = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">`,
  `  <style>* { color: red }</style>`,
  `  <rect id="kasten" x="10" y="10" width="80" height="40" fill="currentColor"/>`,
  `  <circle id="punkt" cx="50" cy="30" r="8" fill="white"/>`,
  `</svg>`,
].join("\n");
/** Die Reparatur von `kaputt.svg`. */
const ANTWORT_REPARATUR = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">`,
  `  <rect id="kasten" x="10" y="10" width="80" height="40" fill="#e8e0d0"/>`,
  `  <circle id="punkt" cx="30" cy="30" r="8" fill="#8b7355"/>`,
  `</svg>`,
].join("\n");
/** Ersetzt genau eine Stelle; fehlt sie, ist die Fixture-Antwort veraltet (der Treiber bricht, statt still etwas anderes zu messen). */
function ersetze(text: string, von: string, nach: string): string {
  if (!text.includes(von)) throw new Error(`Stub-Antwort: „${von}“ steht nicht in der Vorlage`);
  return text.replace(von, nach);
}
/** Drei Änderungen in drei Elementen auf `probe.svg` (= E8): Tür nach links (x), Nordwand dicker (stroke-width), Südwand dunkelrot (stroke). Die Prüfliste zeigt drei Karten. */
const TUER: readonly [string, string] = [`x="165"`, `x="145"`];
const NORD: readonly [string, string] = [`<line id="wand-nord" x1="0" y1="0" x2="420" y2="0" stroke="black" stroke-width="2"`, `<line id="wand-nord" x1="0" y1="0" x2="420" y2="0" stroke="black" stroke-width="6"`];
const SUED: readonly [string, string] = [`<line id="wand-sued" x1="420" y1="385" x2="0" y2="385" stroke="black"`, `<line id="wand-sued" x1="420" y1="385" x2="0" y2="385" stroke="#8b0000"`];
const OST: readonly [string, string] = [`<line id="wand-ost" x1="420" y1="0" x2="420" y2="385" stroke="black" stroke-width="2"`, `<line id="wand-ost" x1="420" y1="0" x2="420" y2="385" stroke="black" stroke-width="4"`];
const mit = (text: string, ...aenderungen: (readonly [string, string])[]): string => aenderungen.reduce((t, [von, nach]) => ersetze(t, von, nach), text);
const ANTWORT_MEHRERE = mit(E8.raw, TUER, NORD, SUED);
const ANTWORT_OSTWAND = mit(ANTWORT_MEHRERE, OST);
/** Verfeinern auf `felder.svg`: der Mond bekommt eine wärmere Füllung (eine Änderung). */
const FELDER_FILL: readonly [string, string] = [`fill="#f5f5dc"`, `fill="#ffeecc"`];
const PROMPT_ERZEUGEN = "Grundriss 420 x 385 cm mit Tür";
const PROMPT_VERFEINERN = "Verschiebe die Tür um 20 cm nach links.";
const PROMPT_MEHRERE = "Tür 20 cm nach links, Nordwand dicker, Südwand dunkelrot.";
const KOMMENTAR = "Die Tür bitte nur 10 cm nach links.";

const fixtur = (name: string): string => readFileSync(join(FIXTURE_DIR, "notes", name), "utf8");

// ── Zustand des Treibers ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

let cdp: Cdp;
let stub: LlmStub;
let bilderDir: string | null = null;
let port = 0;
/** Konsole und Ausnahmen des Fensters (Mitschnitt der Brücke): bei einem Fehlschlag steht das Ende davon in der Meldung. */
const konsole: string[] = [];
/** `--nur a,b`: nur diese Punkte fahren, die übrigen stehen als übersprungen in der Bilanz (Entwicklung des Treibers; der volle Lauf ist die Baseline). */
let nur: Set<string> | null = null;
const gewaehlt = (...namen: Name[]): boolean => nur === null || namen.some((n) => nur!.has(n));

const chatAnfragen = (): StubAnfrage[] => stub.anfragen().filter((a) => a.route === "chat");
const nachrichten = (a: StubAnfrage): { role: string; content: string }[] => (a.json as { messages?: { role: string; content: string }[] } | null)?.messages ?? [];

/** Ein Punkt: Ausnahmen werden „nichts gemessen“ (ein Abbruch läuft durch), ein stiller Punkt ebenfalls. */
async function lauf(name: Name, fn: () => Promise<void>): Promise<void> {
  if (!gewaehlt(name)) return;
  console.log(`\n${name}`);
  try {
    await fn();
  } catch (e) {
    if (e instanceof AbbruchAusnahme || istAbgebrochen()) throw e;
    unmeasured(name, e instanceof Vorbedingung ? e.message : `Ausnahme im Treiber: ${fehlerText(e)}`);
  }
  if (!bilanz.eintraege().some((p) => p.name === name)) unmeasured(name, "der Punkt hat nichts aufgezeichnet");
}

function urteil(name: Name, u: PflichtTeilurteil): void {
  zeichnePflicht(bilanz, name, u);
}

// ── Panel lesen und bedienen ───────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Snap {
  target: string | null;
  status: string | null;
  statusClass: string;
  rounds: number;
  labels: string[];
  metas: string[];
  listRows: number;
  acceptDisabled: boolean | null;
  sendDisabled: boolean | null;
  running: boolean;
  hint: string | null;
  measure: string | null;
  /** Die Messzeile des Auftrags-Fensters ist eingeblendet (nur bei gemessenem Modell; der Stub ist ungemessen). */
  measureShown: boolean;
  caption: string | null;
  previewHidden: boolean;
  svgIds: string[] | null;
  cards: { id: string; text: string; cls: string; comment: string; del: string; ins: string }[];
  fields: { name: string; value: string; readOnly: boolean; disabled: boolean; inputmode: string | null }[];
  fieldsHead: string | null;
  fieldsHint: string | null;
  notices: { text: string; button: string }[];
  changes: string[];
  error: string | null;
}

const SNAP_JS = `
  const root = document.querySelector(".svg-studio-panel");
  if (!root) return null;
  const txt = (s) => { const e = root.querySelector(s); return e ? (e.textContent || "").trim() : null; };
  const stage = root.querySelector(".svg-studio-stage");
  const svg = stage && stage.shadowRoot ? stage.shadowRoot.querySelector("svg") : null;
  const accept = root.querySelector(".okit-prompt-panel-accept");
  const send = root.querySelector(".okit-prompt-panel-send");
  const stop = root.querySelector(".okit-prompt-panel-stop");
  const prev = root.querySelector(".okit-prompt-panel-preview");
  const status = root.querySelector(".okit-prompt-panel-status");
  // Die Rundenliste des Kits entsteht erst ab zwei Runden; die Zahl der Runden nennt die Sitzung der Ansicht (Testnaht state()).
  const leaf = app.workspace.getLeavesOfType("svg-studio-panel")[0];
  const sit = leaf && leaf.view && leaf.view.state ? leaf.view.state() : null;
  const rs = sit ? sit.rounds.rounds : [];
  return {
    target: txt(".okit-prompt-panel-target"),
    status: txt(".okit-prompt-panel-status"),
    statusClass: status ? status.className : "",
    rounds: rs.length,
    labels: rs.map((r) => r.instruction),
    metas: rs.map((r) => r.art + (r.body ? ":" + r.body.form : "")),
    listRows: root.querySelectorAll(".okit-vlist-row").length,
    acceptDisabled: accept ? accept.disabled : null,
    sendDisabled: send ? send.disabled : null,
    running: stop ? !stop.classList.contains("is-hidden") : false,
    hint: txt(".okit-prompt-panel-accept-hint"),
    measure: txt(".okit-prompt-panel-quality"),
    measureShown: Array.from(root.querySelectorAll(".okit-prompt-panel-quality")).some((e) => e.getBoundingClientRect().height > 0),
    caption: txt(".okit-prompt-panel-preview-caption"),
    previewHidden: prev ? prev.classList.contains("is-hidden") : true,
    svgIds: svg ? Array.from(svg.querySelectorAll("[id]")).map((e) => e.getAttribute("id")) : null,
    cards: Array.from(root.querySelectorAll(".okit-prompt-panel-changes .okit-review-card")).map((c) => ({
      id: c.getAttribute("data-id") || "",
      text: ((c.querySelector(".okit-review-main") || {}).innerText || "").replace(/\\s+/g, " ").trim(),
      cls: c.className,
      comment: ((c.querySelector(".svg-studio-card-comment") || {}).textContent || "").trim(),
      del: Array.from(c.querySelectorAll(".okit-redline-del")).map((e) => (e.textContent || "").trim()).join("|"),
      ins: Array.from(c.querySelectorAll(".okit-redline-ins")).map((e) => (e.textContent || "").trim()).join("|"),
    })),
    fields: Array.from(root.querySelectorAll(".svg-studio-fields .svg-studio-field-input")).map((i) => ({ name: i.getAttribute("data-field") || "", value: i.value, readOnly: i.readOnly, disabled: i.disabled, inputmode: i.getAttribute("inputmode") })),
    fieldsHead: txt(".svg-studio-fields-head"),
    fieldsHint: txt(".svg-studio-fields-hint"),
    notices: Array.from(root.querySelectorAll(".svg-studio-notice")).map((n) => ({
      text: ((n.querySelector(".svg-studio-notice-text") || {}).textContent || "").trim(),
      button: ((n.querySelector("button") || {}).textContent || "").trim(),
    })),
    changes: Array.from(root.querySelectorAll(".okit-prompt-panel-changes .okit-redline")).map((e) => e.textContent),
    error: txt(".svg-studio-error"),
  };
`;

const snap = (): Promise<Snap | null> => cdp.evaluate<Snap | null>(SNAP_JS);

async function warteSnap(ok: (s: Snap) => boolean, ms = 15000): Promise<Snap | null> {
  const ende = Date.now() + ms;
  while (Date.now() < ende) {
    const s = await snap();
    if (s !== null && ok(s)) return s;
    await sleep(150);
  }
  return null;
}

async function oeffneNeuesPanel(): Promise<Snap> {
  await cdp.evaluate(`app.commands.executeCommandById("${PLUGIN_ID}:new-svg"); return true;`);
  const s = await warteSnap((x) => x.target !== null, 10000);
  if (s === null) throw new Vorbedingung("Das Panel kam nach „New SVG“ nicht hoch");
  return s;
}

async function tippe(text: string): Promise<void> {
  await cdp.evaluate(`const el = document.querySelector(".okit-prompt-panel-input"); el.focus(); el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  await cdp.send("Input.insertText", { text });
  const wert = await cdp.evaluate<string>(`return document.querySelector(".okit-prompt-panel-input").value;`);
  if (wert !== text) {
    await cdp.evaluate(`const el = document.querySelector(".okit-prompt-panel-input"); el.value = ${q(text)}; el.dispatchEvent(new Event("input", { bubbles: true })); return true;`);
  }
}

/** Klick mit vorherigem Rollen OHNE Animation: `scrollIntoView` der Brücke rollt weich, die Lage wird mitten in der Bewegung gemessen und der Klick trifft den Behälter statt des Knopfs
 *  (gemessen in diesem Treiber: Ereignisse auf `svg-studio-actions` statt `svg-studio-send`). */
async function klick(ausdruck: string): Promise<boolean> {
  await cdp.evaluate(`const el = ${ausdruck}; if (el) el.scrollIntoView({ block: "center", behavior: "instant" }); return true;`);
  await sleep(250);
  return clickReal(cdp, ausdruck);
}

const klickSenden = async (): Promise<void> => {
  if (!(await klick(`document.querySelector(".okit-prompt-panel-send")`))) throw new Vorbedingung("Senden-Knopf nicht klickbar");
};

/** Prompt tippen, senden und auf die neue Runde (oder einen Fehler) warten. */
async function frage(text: string, ms = 30000): Promise<Snap> {
  const vorher = (await snap())?.rounds ?? 0;
  await tippe(text);
  await klickSenden();
  const s = await warteSnap((x) => x.rounds > vorher || (x.statusClass.includes("is-error") && !x.running), ms);
  if (s === null) {
    const d = await snap();
    const z = stub.zaehler();
    const e = await cdp.evaluate<string>(`const i = document.querySelector(".okit-prompt-panel-input"); return JSON.stringify({ wert: i ? i.value : null, fokus: document.activeElement ? document.activeElement.className : null });`);
    throw new Vorbedingung(`Keine neue Runde nach „${text}“ (Status: ${q(d?.status)}, Klasse ${q(d?.statusClass)}, Senden gesperrt ${d?.sendDisabled}, läuft ${d?.running}; Stub: ${q(z)} ${q(stub.alleAnfragen().map((a) => `${a.methode} ${a.pfad}`))}; Eingabe ${e}; Konsole ${q(konsole.slice(-6))})`);
  }
  if (s.rounds <= vorher) {
    const letzte = chatAnfragen().at(-1);
    const msgs = ((letzte?.json as { messages?: { role: string; content: string }[] } | null)?.messages ?? []);
    throw new Vorbedingung(`Der Lauf endete mit Fehler: ${s.status ?? "?"} · Runden vorher ${vorher}, danach ${s.rounds} · Chat-Anfragen ${chatAnfragen().length}, letzte mit ${msgs.length} Nachrichten, zuletzt ${q((msgs.at(-1)?.content ?? "").slice(0, 160))}`);
  }
  return s;
}

/** Übernehmen klicken; wartet, bis die Runden weg sind (Erfolg) oder der Status Fehler meldet. */
async function uebernimm(ms = 20000): Promise<{ ok: boolean; snap: Snap }> {
  await cdp.evaluate(`window.__acc = []; if (!window.__accL) { window.__accL = true; document.addEventListener("click", (e) => { window.__acc.push((e.target && e.target.className ? String(e.target.className) : String(e.target && e.target.tagName)).slice(0, 80)); }, true); } return true;`);
  if (!(await klick(`document.querySelector(".okit-prompt-panel-accept")`))) throw new Vorbedingung("Übernehmen-Knopf nicht klickbar");
  const s = await warteSnap((x) => x.rounds === 0 || (x.statusClass.includes("is-error") && !x.running && x.acceptDisabled === false), ms);
  if (s === null) {
    const d = await snap();
    const knoepfe = await cdp.evaluate<string>(`return JSON.stringify(Array.from(document.querySelectorAll(".okit-prompt-panel-accept")).map((b) => ({ t: (b.textContent || "").trim(), d: b.disabled })));`);
    throw new Vorbedingung(`Übernehmen endete nicht (Status: ${d?.status ?? "kein Panel"}; Klasse ${q(d?.statusClass)}, Runden ${d?.rounds}, läuft ${d?.running}, Knöpfe ${knoepfe}, Hinweis ${q(d?.hint)}, Ziel ${q(d?.target)}, Klicks ${await cdp.evaluate<string>("return JSON.stringify(window.__acc || []);")}, Treffer in der Knopfmitte ${await cdp.evaluate<string>(`const b = document.querySelector(".okit-prompt-panel-accept"); if (!b) return "kein Knopf"; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return JSON.stringify({ rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], treffer: e ? String(e.className || e.tagName).slice(0, 80) : null, fenster: [innerWidth, innerHeight] });`)})`);
  }
  return { ok: s.rounds === 0, snap: s };
}

const klickText = (bereich: string, re: RegExp): Promise<boolean> =>
  klick(`(Array.from(document.querySelectorAll(${q(`${bereich} button`)})).find((b) => new RegExp(${q(re.source)}, ${q(re.flags)}).test(b.textContent || "")))`);

interface Dlg { title: string; paras: string[]; buttons: string[] }
const DLG_JS = `
  const m = document.querySelector(".modal-container .modal");
  if (!m) return null;
  return {
    title: ((m.querySelector(".modal-title") || {}).textContent || "").trim(),
    paras: Array.from(m.querySelectorAll("p")).map((p) => (p.textContent || "").trim()),
    buttons: Array.from(m.querySelectorAll(".modal-button-container button")).map((b) => (b.textContent || "").trim()),
  };
`;
const warteDialog = (ms = 4000): Promise<Dlg | null> => pollUntil<Dlg>(cdp, DLG_JS, ms, 150);
const dialogKlick = (re: RegExp): Promise<boolean> =>
  klick(`(Array.from(document.querySelectorAll(".modal-container .modal-button-container button")).find((b) => new RegExp(${q(re.source)}, ${q(re.flags)}).test(b.textContent || "")))`);

// ── Vorschau, Felder und Prüfliste bedienen ────────────────────────────────────────────────────────────────────────────────────────────

const IM_BILD = (id: string): string =>
  `(() => { const st = document.querySelector(".svg-studio-stage"); const svg = st && st.shadowRoot ? st.shadowRoot.querySelector("svg") : null; return svg ? Array.from(svg.querySelectorAll("[id]")).find((e) => e.getAttribute("id") === ${q(id)}) : null; })()`;

/** Echter Mausklick auf ein Element im Shadow Root der Vorschau; wartet, bis die Zahlenfelder dieses Elements da sind. */
async function klickImBild(id: string): Promise<Snap> {
  if (!(await klick(IM_BILD(id)))) throw new Vorbedingung(`Element ${id} in der Vorschau nicht klickbar`);
  const s = await warteSnap((x) => (x.fieldsHead ?? "").includes(id), 5000);
  if (s === null) throw new Vorbedingung(`Nach dem Klick auf ${id} zeigt das Panel keine Felder (Kopf ${q((await snap())?.fieldsHead)}, Hinweis ${q((await snap())?.fieldsHint)})`);
  return s;
}

/** Ein Zahlenfeld: Fokus, Inhalt ersetzen, Enter (echte Tasten). */
async function setzeFeld(name: string, wert: string): Promise<void> {
  const da = await cdp.evaluate<boolean>(`const i = document.querySelector('.svg-studio-field-input[data-field="${name}"]'); if (!i || i.readOnly || i.disabled) return false; i.focus(); i.select(); return true;`);
  if (!da) throw new Vorbedingung(`Feld ${name} fehlt oder ist gesperrt`);
  await cdp.send("Input.insertText", { text: wert });
  const taste = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", ...taste });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...taste });
}

const vorschauAttr = (id: string, name: string): Promise<string | null> => cdp.evaluate<string | null>(`const e = ${IM_BILD(id)}; return e ? e.getAttribute(${q(name)}) : null;`);

/** Das Panel auf `probe.svg` über den Knopf an der Einbettung (wie ein Nutzer). */
async function oeffneProbeImPanel(): Promise<void> {
  if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert nicht");
  const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .internal-embed.image-embed .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
  await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
  if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Einbettungsknopf nicht klickbar");
  if ((await warteSnap((s) => (s.target ?? "").includes("probe.svg"), 8000)) === null) throw new Vorbedingung("Panel nicht auf probe.svg");
}

const kartenKnopf = (re: RegExp, knopf: string): string =>
  `(() => { const c = Array.from(document.querySelectorAll(".okit-prompt-panel-changes .okit-review-card")).find((x) => new RegExp(${q(re.source)}, ${q(re.flags)}).test((x.querySelector(".okit-review-main") || {}).innerText || "")); return c ? c.querySelector(${q(knopf)}) : null; })()`;

// ── Notizen und Dateien ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function schreibe(path: string, body: string): Promise<void> {
  await cdp.evaluate(`
    const f = app.vault.getAbstractFileByPath(${q(path)});
    if (f) await app.vault.modify(f, ${q(body)}); else await app.vault.create(${q(path)}, ${q(body)});
    return true;
  `);
}

async function stelleFixturenHer(): Promise<void> {
  for (const n of ["probe.svg", "inkscape.svg", "unbenannt.svg", "kaputt.svg", "felder.svg", "drehung.svg", "Block.md", "Einbettung.md"]) await schreibe(n, fixtur(n));
}

async function liesDatei(path: string): Promise<string | null> {
  return cdp.evaluate<string | null>(`const f = app.vault.getAbstractFileByPath(${q(path)}); return f ? await app.vault.read(f) : null;`);
}

/** Text einer Notiz so, wie Obsidian ihn hält: offener Quell-Editor, sonst Vault. */
async function notizText(path: string): Promise<string | null> {
  return cdp.evaluate<string | null>(`
    const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(path)} && x.view.getMode() === "source");
    if (l) return l.view.editor.getValue();
    const f = app.vault.getAbstractFileByPath(${q(path)});
    return f ? await app.vault.read(f) : null;
  `);
}

const anhaenge = (): Promise<string[]> => cdp.evaluate<string[]>(`return app.vault.getFiles().filter((f) => f.path.startsWith(${q(`${ANHANG}/`)})).map((f) => f.path);`);

/** Neue Notiz in einem neuen Tab (oder geteiltem Blatt) öffnen und aktiv machen. */
async function oeffneNotiz(path: string, body: string, mode: "source" | "preview", wie: "tab" | "split" | "aktuell" = "aktuell"): Promise<void> {
  if (wie === "aktuell") {
    await openNote(cdp, path, body, mode);
  } else {
    await schreibe(path, body);
    await cdp.evaluate(`
      const f = app.vault.getAbstractFileByPath(${q(path)});
      const leaf = ${wie === "split" ? `app.workspace.getLeaf("split", "vertical")` : `app.workspace.getLeaf("tab")`};
      await leaf.openFile(f, { state: { mode: ${q(mode)} } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
      return true;
    `);
  }
  await sleep(600);
}

async function setzeCursor(path: string, line: number): Promise<void> {
  await cdp.evaluate(`
    const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(path)});
    if (l && l.view.editor) { app.workspace.setActiveLeaf(l, { focus: true }); l.view.editor.setCursor({ line: ${line}, ch: 0 }); }
    return true;
  `);
}

const setzeAcceptAs = (v: "file" | "block" | "ask"): Promise<void> => setPluginSetting(cdp, PLUGIN_ID, "acceptAs", v);

async function schliesseNotizen(): Promise<void> {
  await cdp.evaluate(`const alle = []; app.workspace.iterateRootLeaves((l) => alle.push(l)); for (const l of alle) l.detach(); return true;`);
  await sleep(500);
}

/** Zurück auf einen sauberen Ausgang: Dialoge zu, Panel zu (offene Runden verworfen), Notizen zu, Übernehmen-Ziel Datei, Stub leer. */
async function raeume(): Promise<void> {
  await clearNotices(cdp);
  await schliesseDialog(cdp, { fristMs: 500 }).catch(() => undefined);
  await cdp.evaluate(`delete app.vault.create; for (const l of app.workspace.getLeavesOfType(${q(VIEW_TYPE)})) l.detach(); return true;`);
  const d = await warteDialog(1200);
  if (d !== null) {
    await dialogKlick(/discard|verwerfen/i);
    await sleep(300);
  }
  // Die Sitzung gehört dem Halter und überlebt das Schließen der Ansicht: für einen sauberen Ausgang verwerfen (ohne Rückfrage, der Lauf endet vorher).
  await cdp.evaluate(`const h = app.plugins.plugins[${q(PLUGIN_ID)}].host; if (h.running()) h.abort(); h.startNew(); return true;`);
  await schliesseNotizen();
  await setzeAcceptAs("file");
  await cdp.evaluate(`
    for (const f of app.vault.getFiles().filter((x) => x.path.startsWith(${q(`${ANHANG}/`)}) || x.name.startsWith(${q(SMOKE_PRAEFIX)}))) await app.fileManager.trashFile(f);
    return true;
  `);
  stub.antworten([]);
  stub.loescheMitschnitt();
}

async function schnappschussWurzel(): Promise<string> {
  return cdp.evaluate<string>(`return app.vault.configDir + "/plugins/${PLUGIN_ID}/snapshots";`);
}
async function loescheSchnappschuesse(): Promise<void> {
  const w = await schnappschussWurzel();
  await cdp.evaluate(`if (await app.vault.adapter.exists(${q(w)})) await app.vault.adapter.rmdir(${q(w)}, true); return true;`);
}

// ── Bilder ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

async function setzeThema(modus: "hell" | "dunkel"): Promise<void> {
  await cdp.evaluate(`document.body.classList.remove("theme-light", "theme-dark"); document.body.classList.add(${q(modus === "dunkel" ? "theme-dark" : "theme-light")}); app.workspace.trigger("css-change"); return true;`);
  await sleep(500);
}

async function bildSchreiben(name: string, png: Buffer): Promise<void> {
  if (bilderDir === null) return;
  mkdirSync(bilderDir, { recursive: true });
  writeFileSync(join(bilderDir, name), png);
  console.log(`    Bild: ${name} (${Math.round(png.length / 1024)} KB)`);
}

/** Das Panel in seinem jetzigen Zustand: ganzes Fenster und Panel allein, oben und unten, hell und dunkel. */
async function nimmBilder(tag: string): Promise<void> {
  if (bilderDir === null) return;
  const panel = `.workspace-leaf-content[data-type="${VIEW_TYPE}"]`;
  for (const modus of ["hell", "dunkel"] as const) {
    await setzeThema(modus);
    await bildSchreiben(`panel-${modus}-${tag}-fenster.png`, await capture(cdp, undefined, 1));
    const box = await boxOf(cdp, panel);
    if (box !== null) await bildSchreiben(`panel-${modus}-${tag}-oben.png`, await capture(cdp, box, 1));
    await cdp.evaluate(`const p = document.querySelector(".svg-studio-panel"); if (p) p.scrollTop = p.scrollHeight; return true;`);
    await sleep(300);
    const box2 = await boxOf(cdp, panel);
    if (box2 !== null) await bildSchreiben(`panel-${modus}-${tag}-unten.png`, await capture(cdp, box2, 1));
    await cdp.evaluate(`const p = document.querySelector(".svg-studio-panel"); if (p) p.scrollTop = 0; return true;`);
  }
  await setzeThema("hell");
}

// ── Aufbau ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function setup(): void {
  const vaultDir = stagingVaultDir(REPO_NAME);
  const log = buildVault({ repoRoot: REPO_ROOT, vaultDir, fixtureDir: FIXTURE_DIR, pluginId: PLUGIN_ID });
  console.log(`Staging-Vault gebaut: ${vaultDir}`);
  for (const l of log) console.log(`  · ${l}`);
}

interface Vorbereitet { hinweis: string; version: string | null; versionPasst: boolean | undefined; neu: string }

/** Der Endpunkt, den alle Punkte außer der Modellzeile sehen. */
const endpunktStub = (): FakeEndpunkt => ({ id: "smoke-stub", label: "Stub", url: stub.url, models: ["stub-modell"], defaultModel: "stub-modell", capabilities: ["chat"] });

async function bereiteVor(c: Cdp): Promise<Vorbereitet> {
  await requireVisible(c);
  const klar = await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en", erwarteteVersion: "1.16" });
  const neu = await ladePluginNeu(c, PLUGIN_ID, { repoMainJs: join(REPO_ROOT, "main.js"), sprache: "en", melde: (m) => console.log(`  ! ${m}`) });
  if (!neu.geladen) throw new Error(`Plugin nicht aktiv — ${neu.hinweis}`);
  if (!neu.aktuell) throw new Error(neu.hinweis);
  const fm = await installFakeManager(c, {
    pluginId: MANAGER_ID,
    invalidiere: [PLUGIN_ID],
    endpunkte: [endpunktStub()],
  });
  if (!fm.installiert) throw new Error(`Fake-Manager nicht eingebaut: ${fm.grund ?? "?"}`);
  return { hinweis: klar.hinweis, version: klar.version, versionPasst: klar.versionPasst, neu: neu.hinweis };
}

// ── Die Punkte ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const SICHTBAR = `const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };`;

async function punktBlock(): Promise<void> {
  await lauf("block-rendert-als-bild", async () => {
    await raeume();
    await stelleFixturenHer();
    const messe = (scope: string): Promise<{ n: number; nw: number; nh: number; complete: boolean; src: string; w: number; edit: boolean } | null> =>
      pollUntil(cdp, `
        ${SICHTBAR}
        const imgs = Array.from(document.querySelectorAll(${q(`${scope} img.svg-studio-img`)})).filter(vis);
        if (imgs.length === 0) return null;
        const i = imgs[0];
        return { n: imgs.length, nw: i.naturalWidth, nh: i.naturalHeight, complete: i.complete, src: i.src.slice(0, 26), w: Math.round(i.getBoundingClientRect().width), edit: !!i.closest(".svg-studio-block").querySelector(".svg-studio-edit") };
      `, 8000, 250);
    if (!(await openExisting(cdp, "Block.md", "preview"))) throw new Vorbedingung("Block.md (Lesemodus) rendert nicht");
    const lesen = await messe(".markdown-preview-view");
    if (!(await openExisting(cdp, "Block.md", "source"))) throw new Vorbedingung("Block.md (Live Preview) rendert nicht");
    const lp = await messe(".markdown-source-view");
    const modus = await cdp.evaluate<string>(`const l = app.workspace.getMostRecentLeaf(app.workspace.rootSplit); return JSON.stringify({ mode: l.view.getMode(), source: l.view.getState().source });`);
    const gut = (m: typeof lesen): boolean => m !== null && m.n === 1 && m.nw > 0 && m.nh > 0 && m.complete && m.src.startsWith("data:image/svg+xml") && m.edit;
    record("block-rendert-als-bild", gut(lesen) && gut(lp), `Lesemodus ${q(lesen)} · Live Preview ${q(lp)} (Blattzustand ${modus})`);
  });
  // Ein SVG ohne eigene Größe (nur viewBox, oder width und height in Prozent) war als Bild im inline-block mit max-width 100% 0 px breit und unsichtbar (Bild-Lauf 2026-11-05); die Fixture von oben trägt
  // width und height und sieht den Fall nicht. Jede Form schreiben Modelle, jede steht hier als Block derselben Notiz; die Einbettung `![[x.svg]]` zeichnet Obsidian selbst und kommt dazu.
  await lauf("block-nur-viewbox-sichtbar", async () => {
    await raeume();
    const rect = `<rect id="r" x="10" y="10" width="260" height="140" fill="#e8e0d0" stroke="#8b7355"/>`;
    const svg = (attrs: string, box = ` viewBox="0 0 280 160"`): string => `<svg xmlns="http://www.w3.org/2000/svg"${attrs}${box}>${rect}</svg>`;
    // erwartete Breite (px) je Form: viewBox allein 280 (die Breite der viewBox), width allein / height allein nach den Angaben, Prozent wie „keine Angabe“, em nach der Schrift (16 px), ohne alles Chromiums Vorgabe 300.
    const formen: { name: string; quelle: string; erwartet: number }[] = [
      { name: "nur viewBox", quelle: svg(""), erwartet: 280 },
      { name: "width allein", quelle: svg(` width="200"`), erwartet: 200 },
      { name: "height allein", quelle: svg(` height="80"`), erwartet: 140 },
      { name: "Prozent", quelle: svg(` width="100%" height="100%"`), erwartet: 280 },
      { name: "em", quelle: svg(` width="10em" height="5em"`), erwartet: 160 },
      { name: "ohne alles", quelle: svg("", ""), erwartet: 300 },
    ];
    const body = `# Größen\n\n${formen.map((f) => `\`\`\`svg-studio\n${f.quelle}\n\`\`\``).join("\n\n")}\n\nText danach.\n`;
    const messe = (scope: string): Promise<number[] | null> =>
      pollUntil(cdp, `
        ${SICHTBAR}
        const imgs = Array.from(document.querySelectorAll(${q(`${scope} img.svg-studio-img`)}));
        if (imgs.length < ${formen.length} || imgs.some((i) => !i.complete)) return null;
        return imgs.map((i) => Math.round(i.getBoundingClientRect().width));
      `, 8000, 250);
    await oeffneNotiz(`${SMOKE_PRAEFIX}groessen.md`, body, "preview");
    const lesen = await messe(".markdown-preview-view");
    await oeffneNotiz(`${SMOKE_PRAEFIX}groessen.md`, body, "source");
    const lp = await messe(".markdown-source-view");
    const ok = (m: number[] | null): boolean => m !== null && formen.every((f, k) => Math.abs(m[k]! - f.erwartet) <= 2);
    record("block-nur-viewbox-sichtbar", ok(lesen) && ok(lp), `Formen ${q(formen.map((f) => `${f.name} ${f.erwartet}`))} · Lesemodus ${q(lesen)} · Live Preview ${q(lp)}`);
  });
  // Die Einbettung zeichnet Obsidian selbst (ein Bild mit Obsidians CSS, nicht unseres): ein SVG nur mit viewBox muss auch dort Breite haben.
  await lauf("einbettung-nur-viewbox-sichtbar", async () => {
    await raeume();
    await schreibe(`${SMOKE_PRAEFIX}nurbox.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 160"><rect id="r" x="10" y="10" width="260" height="140" fill="#e8e0d0"/></svg>`);
    await oeffneNotiz(`${SMOKE_PRAEFIX}einbettung-nurbox.md`, `# Einbettung\n\n![[${SMOKE_PRAEFIX}nurbox.svg]]\n\nText danach.\n`, "preview");
    const m = await pollUntil<{ w: number; h: number }>(cdp, `
      ${SICHTBAR}
      const i = document.querySelector(".markdown-preview-view .internal-embed img");
      if (!i || !i.complete) return null;
      const r = i.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    `, 8000, 250);
    record("einbettung-nur-viewbox-sichtbar", m !== null && m.w >= 100 && m.h >= 50, `Einbettung ${q(m)} (viewBox 280 × 160, erwartet eine Breite über 0; Obsidian zeichnet sie selbst)`);
  });
}

/** Der Quelltext des ersten ```svg-studio-Blocks einer Notiz, wie ihn der Codeblock-Prozessor bekommt (Zeilen zwischen den Zäunen, ohne den letzten Umbruch). */
function blockQuelle(note: string): string {
  const m = /```svg-studio\n([\s\S]*?)\n```/.exec(note);
  if (m === null) throw new Vorbedingung("Block.md enthält keinen svg-studio-Block");
  return m[1];
}

/** Zustand des Blocks in der geöffneten Notiz: Bild(er), Platzhalter, Knopf, Marken im App-Speicher. */
const blockZustand = (): Promise<{ imgs: number; naturalWidth: number; held: string | null; knopf: string | null; marken: number } | null> =>
  pollUntil(cdp, `
    const block = document.querySelector(".markdown-preview-view .svg-studio-block");
    if (!block) return null;
    const img = block.querySelector("img.svg-studio-img");
    const held = block.querySelector(".svg-studio-held");
    const knopf = block.querySelector("button.svg-studio-show");
    const marken = app.plugins.plugins[${q(PLUGIN_ID)}].markStore.read();
    return { imgs: block.querySelectorAll("img.svg-studio-img").length, naturalWidth: img ? img.naturalWidth : 0, held: held ? held.innerText : null, knopf: knopf ? knopf.innerText : null, marken: Array.isArray(marken) ? marken.length : 0 };
  `, 8000, 250);

/** Wartet, bis die Zahl der Marken im App-Speicher `n` ist (der Wächter löscht sie nach rund 2 s Ruhe), und liefert dann den Zustand des Blocks; `null` bei Zeitüberschreitung. */
async function warteMarken(n: number, ms: number): Promise<Awaited<ReturnType<typeof blockZustand>>> {
  const bis = Date.now() + ms;
  let z = await blockZustand();
  while (z !== null && z.marken !== n && Date.now() < bis) { await sleep(300); z = await blockZustand(); }
  return z;
}

/** Eine andere Notiz und dann Block.md öffnen, damit der Block sicher neu gerendert wird (Zustand der Marke am Start). */
async function oeffneBlockNeu(): Promise<void> {
  if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert nicht");
  if (!(await openExisting(cdp, "Block.md", "preview"))) throw new Vorbedingung("Block.md (Lesemodus) rendert nicht");
}

async function punktLaufzeitSchutz(): Promise<void> {
  const setzeAutoShow = (v: boolean): Promise<void> => setPluginSetting(cdp, PLUGIN_ID, "autoShow", v);
  const loescheMarken = (): Promise<unknown> => cdp.evaluate(`app.plugins.plugins[${q(PLUGIN_ID)}].markStore.write([]); return true;`);
  await lauf("laufzeit-marke-verhindert-wiederholung", async () => {
    await raeume();
    await stelleFixturenHer();
    await setzeAutoShow(true);
    const quelle = blockQuelle(fixtur("Block.md"));
    await loescheMarken();
    // Gegenprobe ohne Marke: das Bild erscheint, und die Marke fällt nach dem Ruhefenster des Wächters (rund 2 s) wieder.
    await oeffneBlockNeu();
    const ohne = await blockZustand();
    const ohneNach = await warteMarken(0, 8000);
    // Der Absturz-Zustand: eine Marke einer früheren Sitzung für genau diesen Block steht (wie nach einem eingefrorenen und beendeten Obsidian).
    const fp = createHash("sha256").update(quelle, "utf8").digest("hex");
    await cdp.evaluate(`app.plugins.plugins[${q(PLUGIN_ID)}].markStore.write([{ fp: ${q(fp)}, at: Date.now(), session: "frueher" }]); return true;`);
    const gesetzt = await cdp.evaluate<boolean>(`return app.plugins.plugins[${q(PLUGIN_ID)}].markStore.read().length === 1;`);
    await oeffneBlockNeu();
    const mit = await blockZustand();
    const geklickt = await klick(`document.querySelector(".markdown-preview-view .svg-studio-block button.svg-studio-show")`);
    const danach = await warteMarken(0, 8000);
    const gut = ohne !== null && ohne.imgs === 1 && ohne.naturalWidth > 0 && ohne.held === null
      && ohneNach !== null && ohneNach.marken === 0 && ohneNach.imgs === 1
      && gesetzt
      && mit !== null && mit.imgs === 0 && mit.held !== null && mit.knopf !== null && mit.marken >= 1
      && geklickt
      && danach !== null && danach.imgs === 1 && danach.naturalWidth > 0 && danach.held === null && danach.marken === 0;
    record("laufzeit-marke-verhindert-wiederholung", gut, `ohne Marke ${q(ohne)} → nach dem Ruhefenster ${q(ohneNach)} · Marke gesetzt ${String(gesetzt)} · Neustart des Blocks ${q(mit)} · nach „Trotzdem anzeigen“ (Klick ${String(geklickt)}) ${q(danach)}`);
  });

  await lauf("laufzeit-notausschalter", async () => {
    await raeume();
    await stelleFixturenHer();
    try {
      await loescheMarken();
      await setzeAutoShow(false);
      await oeffneBlockNeu();
      const aus = await blockZustand();
      const geklickt = await klick(`document.querySelector(".markdown-preview-view .svg-studio-block button.svg-studio-show")`);
      const nach = await warteMarken(0, 8000);
      const gut = aus !== null && aus.imgs === 0 && aus.held !== null && aus.knopf !== null && aus.marken === 0 && geklickt && nach !== null && nach.imgs === 1 && nach.naturalWidth > 0 && nach.held === null;
      record("laufzeit-notausschalter", gut, `aus ${q(aus)} · nach „Anzeigen“ (Klick ${String(geklickt)}) ${q(nach)}`);
    } finally {
      await setzeAutoShow(true);
    }
  });
}

/** Eine Polylinie mit `marker-mid` und einem Marker aus Kreisen: der Kostenwert wächst mit Punkten × Kreisen (code-kit 0.58.0). 700 × 500 liegt etwa bei 35 % der Grenze (ab 25 % wartet der Block auf einen Klick), 2000 × 1000 weit darüber (`too-costly`). */
function kostenSvg(punkte: number, kreise: number): string {
  const pts = Array.from({ length: punkte }, (_, i) => `${String(i % 100)},${String((i * 7) % 100)}`).join(" ");
  const dots = Array.from({ length: kreise }, (_, i) => `<circle cx="${String(i % 10)}" cy="${String(Math.floor(i / 10) % 10)}" r="0.2"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><title>Kosten ${String(punkte)}x${String(kreise)}</title><defs><marker id="m" markerWidth="10" markerHeight="10">${dots}</marker></defs><polyline points="${pts}" fill="none" stroke="black" marker-mid="url(#m)"/></svg>`;
}

/**
 * Code-kit 0.58.0 im echten Obsidian: ein führendes BOM im Block kommt beim Plugin an und wird gezeichnet,
 * ein zu teures SVG zeigt den Meldetext `too-costly` statt „code: detail“, eines nahe der Kostengrenze wartet auf einen Klick und wird dann gezeichnet, ein kleines sofort.
 */
async function punktBomUndKosten(): Promise<void> {
  await lauf("block-bom-und-kosten-im-block", async () => {
    await raeume();
    await stelleFixturenHer();
    await setPluginSetting(cdp, PLUGIN_ID, "autoShow", true);
    await cdp.evaluate(`${PLUGIN_MARKEN}.write([]); return true;`);
    const klein = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>klein</title><circle id="c" cx="5" cy="5" r="4"/></svg>`;
    const bloecke = [`\uFEFF${klein}`, `\uFEFF\uFEFF${klein}`, kostenSvg(2000, 1000), kostenSvg(700, 500), klein];
    await schreibe("Guard.md", `# Guard\n\n${bloecke.map((b) => `\`\`\`svg-studio\n${b}\n\`\`\``).join("\n\n")}\n`);
    await requireVisible(cdp);
    // Was der Block-Prozessor wirklich bekommt: die ersten Zeichen jeder Quelle, die `begin` der Marke sieht (reicht Obsidian das BOM durch, und wie oft?).
    await cdp.evaluate(`const g = app.plugins.plugins[${q(PLUGIN_ID)}].renderGuard; if (!g.__orig) { g.__orig = g.begin; } window.__quellen = []; g.begin = (text, win) => { window.__quellen.push(Array.from(text.slice(0, 3)).map((c) => c.charCodeAt(0).toString(16)).join(",") + "|" + text.length); return g.__orig(text, win); }; return true;`);
    await cdp.evaluate(`const f = app.vault.getAbstractFileByPath("Guard.md"); setTimeout(() => { app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } }); }, 50); return true;`);
    const zustand = (n: number): Promise<Array<{ imgs: number; nw: number; held: string | null; knopf: string | null; fehler: string[] }> | null> => pollUntil(cdp, `
      const bs = Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block"));
      if (bs.length < ${String(n)}) return null;
      return bs.map((b) => { const i = b.querySelector("img.svg-studio-img"); const h = b.querySelector(".svg-studio-held p"); const k = b.querySelector("button.svg-studio-show");
        return { imgs: b.querySelectorAll("img.svg-studio-img").length, nw: i ? i.naturalWidth : 0, held: h ? h.innerText : null, knopf: k ? k.innerText : null, fehler: Array.from(b.querySelectorAll(".svg-studio-error li")).map((l) => l.innerText) }; });
    `, 10000, 250);
    const erst = await zustand(bloecke.length);
    if (erst === null) throw new Vorbedingung("Guard.md: nicht alle fünf Blöcke wurden gerendert");
    // Der Block nahe der Grenze wartet; sein Klick zeichnet ihn (gemessen: kein Hänger, das Bild hat eine Breite).
    const geklickt = await klick(`document.querySelectorAll(".markdown-preview-view .svg-studio-block")[3].querySelector("button.svg-studio-show")`);
    await sleep(1500);
    const nach = await zustand(bloecke.length);
    const quellen = await cdp.evaluate<string>(`return JSON.stringify(window.__quellen);`);
    const imVault = await liesDatei("Guard.md");
    const bomImVault = (imVault?.match(/\uFEFF/g) ?? []).length;
    const parser = await cdp.evaluate<string>(`
      const kl = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="a"/></svg>';
      const p = (t) => { const d = new DOMParser().parseFromString(t, "image/svg+xml"); return d.getElementsByTagName("parsererror").length ? "parse-error" : "ok"; };
      return JSON.stringify({ ua: navigator.userAgent.replace(/^.*(Obsidian\\/\\S+).*(Chrome\\/\\S+).*$/, "$1 $2"), keins: p(kl), eins: p("\\uFEFF" + kl), zwei: p("\\uFEFF\\uFEFF" + kl), leerraumDavor: p(" " + kl), leerraumNachBom: p("\\uFEFF " + kl) });`);
    console.log(`  DOMParser in Obsidian (Text mit führendem U+FEFF): ${parser}`);
    console.log(`  Quellen beim Prozessor (erste drei Zeichen | Länge): ${quellen} · BOM im Vault-Text: ${String(bomImVault)}`);
    const [bom, bom2, teuer, nah, kl] = erst;
    // Das BOM kommt wirklich beim Plugin an (die Quelle, die `begin` sieht, beginnt mit U+FEFF) und der Block wird gezeichnet. Das zweite BOM ist keine Gegenprobe mehr: Obsidians Electron
    // (Chrome 142) lässt `DOMParser` ein einzelnes führendes U+FEFF durch, Chrome 153 (Messung des Kits) nicht; der Bereiniger nimmt den Block mit zwei BOM dort an (gemessen, siehe Ausgabe oben).
    const quellenListe = JSON.parse(quellen) as string[];
    const bomAngekommen = quellenListe.some((x) => x.startsWith("feff,3c,"));
    const gutBom = bomAngekommen && bom.imgs === 1 && bom.nw > 0 && bom.held === null && bom.fehler.length === 0;
    record("block-bom-und-kosten-im-block", gutBom
      && teuer.imgs === 0 && teuer.fehler.length === 1 && /^too-costly: this SVG would take too long to draw \(about \d+(\.\d)? times the allowed cost\)\. /.test(teuer.fehler[0]) && teuer.fehler[0].includes("fewer nested masks")
      && nah.imgs === 0 && nah.held !== null && /expensive to draw \(about \d+ % of the allowed cost\)/.test(nah.held) && nah.knopf === "Show"
      && kl.imgs === 1 && kl.nw > 0 && kl.held === null
      && geklickt && nach !== null && nach[3].imgs === 1 && nach[3].nw > 0 && nach[3].held === null,
    `ein BOM (angekommen: ${String(bomAngekommen)}): ${q(bom)} · zwei BOM (Hinweis, Ergebnis hängt von der Chromium-Version ab): ${q(bom2)} · zu teuer: ${q(teuer)} · nahe der Grenze: ${q(nah)} → nach Klick (${String(geklickt)}) ${q(nach?.[3])} · klein: ${q(kl)}`);
  });
}

/**
 * (Anderer Text als im Punkt davor: die Freigabe gilt je Text und Sitzung.) Der Stift im Platzhalter eines teuren Blocks (Opus-Delta-Check 2026-11-05, Befund 1): das Panel zeichnet den Text nicht von selbst, sondern zeigt einen Platzhalter mit „Show“; der Klick zeichnet die Vorschau
 * und gibt den Text frei, danach zeichnet auch der Block ohne weiteren Klick (gemeinsamer Zustand im Wächter).
 */
async function punktPanelTeuerBraucht(): Promise<void> {
  await lauf("panel-teurer-text-braucht-klick", async () => {
    await raeume();
    await stelleFixturenHer();
    await setPluginSetting(cdp, PLUGIN_ID, "autoShow", true);
    await cdp.evaluate(`${PLUGIN_MARKEN}.write([]); return true;`);
    await schreibe("Teuer.md", `# Teuer\n\n\`\`\`svg-studio\n${kostenSvg(720, 500)}\n\`\`\`\n`);
    if (!(await openExisting(cdp, "Teuer.md", "preview"))) throw new Vorbedingung("Teuer.md rendert nicht");
    const block = (): Promise<{ imgs: number; held: string | null } | null> => pollUntil(cdp, `
      const b = document.querySelector(".markdown-preview-view .svg-studio-block"); if (!b) return null;
      const h = b.querySelector(".svg-studio-held p"); return { imgs: b.querySelectorAll("img.svg-studio-img").length, held: h ? h.innerText : null };`, 8000, 250);
    const erst = await block();
    const stift = `document.querySelector(".markdown-preview-view .svg-studio-block > .svg-studio-edit")`;
    const gestiftet = await klick(stift);
    const ziel = await warteSnap((x) => /Teuer\.md:\d+/.test(x.target ?? ""), 8000);
    const panel = (): Promise<{ held: string | null; knopf: string | null; stage: number } | null> => pollUntil(cdp, `
      const p = document.querySelector(".svg-studio-panel"); if (!p) return null;
      const h = p.querySelector(".svg-studio-held p"); const k = p.querySelector(".svg-studio-held button.svg-studio-show");
      return h ? { held: h.innerText, knopf: k ? k.innerText : null, stage: p.querySelectorAll(".svg-studio-stage").length } : null;`, 8000, 250);
    const imPanel = await panel();
    const geklickt = await klick(`document.querySelector(".svg-studio-panel .svg-studio-held button.svg-studio-show")`);
    const gezeichnet = await pollUntil<boolean>(cdp, `const st = document.querySelector(".svg-studio-panel .svg-studio-stage"); return st && st.shadowRoot && st.shadowRoot.querySelector("svg") ? true : null;`, 8000, 250);
    // Gemeinsamer Zustand: der Block derselben Notiz zeichnet nach dem Neuaufbau ohne Klick.
    await oeffneNotizNeu("Teuer.md");
    const danach = await block();
    record("panel-teurer-text-braucht-klick",
      erst !== null && erst.imgs === 0 && erst.held !== null && gestiftet && ziel !== null
      && imPanel !== null && imPanel.stage === 0 && imPanel.knopf === "Show" && /the preview is shown only after a click/.test(imPanel.held ?? "")
      && geklickt && gezeichnet === true
      && danach !== null && danach.imgs === 1 && danach.held === null,
    `Block ${q(erst)} · Stift (${String(gestiftet)}) → Ziel ${q(ziel?.target)} · Panel ${q(imPanel)} · nach „Show“ (Klick ${String(geklickt)}) gezeichnet: ${String(gezeichnet)} · Block danach ${q(danach)}`);
  });
}

/** Eine andere Notiz und dann die genannte öffnen, damit der Block sicher neu gerendert wird. */
async function oeffneNotizNeu(pfad: string): Promise<void> {
  if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert nicht");
  if (!(await openExisting(cdp, pfad, "preview"))) throw new Vorbedingung(`${pfad} rendert nicht`);
}

/**
 * Der Hänger des Ernstfalls. Echte Hänger kann der Bereiniger seit code-kit 0.58.0 kaum noch durchlassen: das alte Fixture (1000 `:has()`-Regeln über 4800 Elemente, 27 s) lehnt er mit `too-costly` ab,
 * und die Stil- und Layoutarbeit ist auf etwa eine Sekunde begrenzt. Was er annimmt und in Chromium 153 mit Software-Raster Sekunden braucht (`clip-path: polygon()` mit 6000 Punkten auf 2000 Rechtecken:
 * 12,3 s, Kostenwert 2083), friert Obsidian NICHT ein: im echten Obsidian gemessen 2026-11-05 (16 s Beobachtung) größte Timerlücke 298 ms, größte Framelücke 250 ms, das Raster läuft außerhalb des Hauptthreads.
 * Deshalb friert der Test selbst ein: `einfrierer()` blockiert den Hauptthread beim Setzen der `src` eines SVG-Bildes 12 s (die Stelle, an der ein echter Hänger zuschlägt, nach `begin`). Der Text des Blocks ist
 * ein kleines, gültiges SVG; das Urteil gilt der Kette Marke, Beenden, Neustart, Platzhalter, nicht dem Kostenmodell.
 */
function haengerSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Haenger-Probe</title><rect id="h" x="1" y="1" width="8" height="8" fill="#c33"/></svg>`;
}

/** Ausdruck für den Renderer: friert den Hauptthread für `ms` ein, sobald ein SVG-Bild seine `src` bekommt (einmal je Fenster). */
const einfrierer = (ms: number): string => `
  if (!window.__einfrierer) {
    window.__einfrierer = true;
    const orig = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (this instanceof HTMLImageElement && name === "src" && String(value).startsWith("data:image/svg+xml")) { const t = performance.now(); while (performance.now() - t < ${String(ms)}) { /* Hauptthread blockiert */ } }
      return orig.call(this, name, value);
    };
  }
  return true;`;

/** Zeigt der Block, was der Wächter schützen soll: Zustand des Blocks in der Notiz, die Marken im Speicher des Plugins. */
const PLUGIN_MARKEN = `app.plugins.plugins[${q(PLUGIN_ID)}].markStore`;

/** Die eigene Zweitinstanz hart beenden (`kill -9` über den vollen Profilpfad, nie die reguläre Instanz) und neu starten; liefert die neue Verbindung. */
async function hartNeustart(ud: string, signal: "-9" | "-TERM" | "browser-close" = "-9"): Promise<Cdp> {
  // Muster der Brücke (`profilMuster`): fängt Hauptprozess und Helfer, auch die Helfer mit `/private/tmp/…` (Welle 37, wz-cdp); ein eigenes `user-data-dir=<ud>` sah sie nicht.
  const beende = (sig: string): void => { try { execFileSync("pkill", [sig, "-f", profilMuster(ud)]); } catch { /* nichts mehr da */ } };
  if (signal === "browser-close") {
    // Geordnetes Beenden über das DevTools-Protokoll des Browser-Ziels (wie ein „Beenden“ aus dem Programm, nicht wie ein Signal).
    try {
      const v = (await (await fetch(`http://127.0.0.1:${String(port)}/json/version`)).json()) as { webSocketDebuggerUrl: string };
      const ws = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise<void>((res) => { ws.onopen = () => { res(); }; ws.onerror = () => { res(); }; });
      ws.send(JSON.stringify({ id: 1, method: "Browser.close" }));
    } catch { /* der Aufrufer sieht, ob der Prozess lebt */ }
  }
  const lebt = (): boolean => lebendeImProfil(ud) !== "";
  if (signal !== "browser-close") beende(signal);
  // Geordnetes Beenden (SIGTERM) darf dauern; ein Prozess, der nach 15 s noch lebt, wird dann doch hart beendet (der Aufrufer kennt das über `geordnet`).
  for (let i = 0; i < 30; i++) {
    if (!lebt()) break;
    await sleep(500);
  }
  if (lebt()) { beende("-9"); for (let i = 0; i < 30 && lebt(); i++) await sleep(500); }
  // Wie der erste Start (messlauf.sh baut `$UD.home`): fremdes HOME mit Link auf den Schlüsselbund, sonst ersetzt der Neustart den CLI-Socket der Haupt-App (Welle 35, TREIBER-HOME).
  // `baueZweitinstanzHome` ist wiederholbar und baut das HOME auch dann, wenn der Lauf mit `FREMDES_HOME=0` begann; ein echtes HOME gibt es hier nicht.
  const fremdesHome = baueZweitinstanzHome(`${ud}.home`);
  const app = spawn("/Applications/Obsidian.app/Contents/MacOS/Obsidian", [`--user-data-dir=${ud}`, `--remote-debugging-port=${String(port)}`, "--lang=en-US"], { detached: true, stdio: "ignore", env: zweitinstanzUmgebung(fremdesHome) });
  app.unref();
  let neu: Cdp | null = null;
  for (let i = 0; i < 40 && neu === null; i++) {
    await sleep(1000);
    neu = await attachTo("workspace", port, REPO_NAME).catch(() => null);
  }
  if (neu === null) throw new Vorbedingung("Die Zweitinstanz kam nach dem Beenden nicht wieder");
  // Verbunden heißt noch nicht geladen: Obsidian trägt das Plugin erst danach ein (2026-12-25: „reading 'markStore'“ an undefined). Antwortet der Renderer 3 s lang nicht, misst der Aufrufer den Hänger.
  const verbunden = neu;
  const frist = Date.now() + 20_000;
  while (Date.now() < frist) {
    const geladen = await Promise.race([
      verbunden.evaluate<boolean>(`return !!app.plugins?.plugins?.[${q(PLUGIN_ID)}]?.markStore;`).catch(() => false),
      sleep(3000).then(() => null),
    ]);
    if (geladen !== false) break;
    await sleep(100);
  }
  return neu;
}

/**
 * Beenden im Wachfenster (Opus-Review 2026-11-05, Befund 4): ein harmloses Bild wird gezeichnet, Obsidian wird geordnet beendet (SIGTERM und `Browser.close`), solange der Wächter
 * noch beobachtet (700 ms von rund 2 s). Das Review hatte in Headless-Chromium gemessen, dass das Löschen der Marke in IndexedDB beim Schließen des Fensters verloren geht
 * (`beforeunload` + `window.close()` 0 von 3) und einen Fehlalarm beim nächsten Start vermutet. In Obsidian ist es nicht so: die Fenster-Ereignisse laufen (beforeunload,
 * pagehide, visibilitychange, unload), und die Marke der alten Sitzung ist nach dem Neustart weg. Dieser Punkt hält das fest. Kontrollschlüssel: ein Schlüssel in localStorage
 * zeigt, dass das Beenden geordnet war (sonst „nichts gemessen“). Die Marke des NEUEN Prozesses zählt nicht (er stellt die Notiz wieder her und setzt eine eigene).
 */
async function punktBeendenImWachfenster(): Promise<boolean> {
  let neuGestartet = false;
  await lauf("laufzeit-beenden-im-wachfenster", async () => {
    const ud = process.env.UD ?? "";
    if (!ud.startsWith("/tmp/obs-test-")) throw new Vorbedingung("nur über messlauf.sh (UD fehlt oder ist kein Wegwerfprofil)");
    const quelle = blockQuelle(fixtur("Block.md"));
    const fp = createHash("sha256").update(quelle, "utf8").digest("hex");
    const ergebnisse: string[] = [];
    let alleGut = true;
    let geordnet = 0;
    for (const art of ["-TERM", "browser-close"] as const) {
      await raeume();
      await stelleFixturenHer();
      await setPluginSetting(cdp, PLUGIN_ID, "autoShow", true);
      await requireVisible(cdp);
      // Fühler: welche Fenster-Ereignisse laufen beim Beenden wirklich (roher localStorage, damit er nichts mit dem Plugin teilt), und ein Kontrollschlüssel für das geordnete Festschreiben.
      await cdp.evaluate(`
        ${PLUGIN_MARKEN}.write([]);
        localStorage.setItem("sstudio-quit-events", "[]");
        app.saveLocalStorage("svg-studio:quit-probe", ${q(String(Date.now()))});
        const log = (n) => { try { const a = JSON.parse(localStorage.getItem("sstudio-quit-events") || "[]"); a.push(n); localStorage.setItem("sstudio-quit-events", JSON.stringify(a)); } catch (e) { /* nichts */ } };
        for (const e of ["beforeunload", "pagehide", "unload", "visibilitychange"]) window.addEventListener(e, () => log(e));
        return true;`);
      await cdp.evaluate(`const f = app.vault.getAbstractFileByPath("Block.md"); setTimeout(() => { app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } }); }, 0); return true;`);
      await sleep(700);
      const alt = JSON.parse(await cdp.evaluate<string>(`return JSON.stringify(${PLUGIN_MARKEN}.read().map((m) => ({ fp: m.fp, session: m.session })));`)) as Array<{ fp: string; session: string }>;
      const sAlt = alt.find((m) => m.fp === fp)?.session ?? null;
      if (sAlt === null) throw new Vorbedingung(`Vor dem Beenden stand keine Marke für den Block: ${JSON.stringify(alt)}`);
      neuGestartet = true;
      cdp = await hartNeustart(ud, art);
      const z = await cdp.evaluate<string>(`return JSON.stringify({ kontrolle: app.loadLocalStorage("svg-studio:quit-probe"), ereignisse: localStorage.getItem("sstudio-quit-events"), marken: ${PLUGIN_MARKEN}.read().map((m) => ({ fp: m.fp, slow: m.slow === true, session: m.session })) });`);
      const o = JSON.parse(z) as { kontrolle: string | null; ereignisse: string | null; marken: Array<{ fp: string; session: string; slow: boolean }> };
      const marke = o.marken.some((x) => x.fp === fp && x.session === sAlt);
      ergebnisse.push(`${art}: Ereignisse ${o.ereignisse ?? "—"}, Kontrollschlüssel ${o.kontrolle === null ? "FEHLT" : "da"}, Marke der alten Sitzung ${sAlt} nach dem Neustart ${marke ? "DA (Fehlalarm)" : "weg"}`);
      await bereiteVor(cdp);
      // Zählt nur, wenn während des Beendens etwas festgeschrieben wurde: der Fühler schreibt jedes Fenster-Ereignis. Bleibt er leer (gemessen 2026-12-02 bei -TERM, Obsidian 1.15.1, 0.3.0 und 0.4.0 je 3 von 3), kann auch das Plugin die Marke nicht löschen: für diese Art nichts zu messen.
      const festgeschrieben = (JSON.parse(o.ereignisse ?? "[]") as string[]).length > 0;
      if (o.kontrolle === null || !festgeschrieben) continue;
      geordnet++;
      if (marke) alleGut = false;
    }
    if (geordnet === 0) throw new Vorbedingung(`Kein Beenden war geordnet (Kontrollschlüssel fehlt oder kein Fenster-Ereignis festgeschrieben): ${ergebnisse.join(" · ")}`);
    record("laufzeit-beenden-im-wachfenster", alleGut, ergebnisse.join(" · "));
  });
  return neuGestartet;
}

/**
 * Laufzeit-Schutz, der Ernstfall: ein angenommenes SVG friert Obsidian ein, die Instanz wird hart beendet, nach dem Neustart zeichnet der Block nicht mehr, sondern bietet
 * „Trotzdem anzeigen“. Zwei Kill-Zeitpunkte (0,3 s und 1,5 s nach dem Öffnen). Streng (Opus-Review 2026-11-05): die gefundene Marke muss VOR dem Kill geschrieben sein
 * (Zeit aus dem Test), der Neustart darf nicht hängen, und die Gegenprobe zeigt, dass ohne Marke der Hänger wirklich entsteht.
 */
async function punktAbsturzNeustart(): Promise<boolean> {
  let neuGestartet = false;
  await lauf("laufzeit-absturz-neustart", async () => {
    const ud = process.env.UD ?? "";
    if (!ud.startsWith("/tmp/obs-test-")) throw new Vorbedingung("nur über messlauf.sh (UD fehlt oder ist kein Wegwerfprofil)");
    const haenger = haengerSvg();
    const fp = createHash("sha256").update(haenger, "utf8").digest("hex");
    const notiz = `# Hänger-Probe\n\n\`\`\`svg-studio\n${haenger}\n\`\`\`\n\nText nach dem Block.\n`;
    const befunde: string[] = [];
    let alleGut = true;
    const marken = (): Promise<string> => cdp.evaluate<string>(`return JSON.stringify(${PLUGIN_MARKEN}.read().map((m) => ({ fp: m.fp, at: m.at, slow: m.slow === true, session: m.session })));`);

    await raeume();
    await stelleFixturenHer();
    await setPluginSetting(cdp, PLUGIN_ID, "autoShow", true);
    // Ein verdecktes Fenster zeichnet nicht, und dann hängt auch nichts: der Punkt braucht das Fenster vorn.
    await requireVisible(cdp);
    await schreibe("Haenger.md", notiz);

    // Vorprobe ohne Beenden: mit einer Marke einer früheren Sitzung darf der Hänger-Block den Renderer nicht einfrieren (nur der Platzhalter entsteht).
    await cdp.evaluate(einfrierer(12000));
    await cdp.evaluate(`${PLUGIN_MARKEN}.write([{ fp: ${q(fp)}, at: Date.now(), session: "frueher" }]); return true;`);
    await cdp.evaluate(`const f = app.vault.getAbstractFileByPath("Haenger.md"); setTimeout(() => { app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } }); }, 50); return true;`);
    await sleep(3000);
    const vorprobe = await Promise.race([cdp.evaluate<string>(`const b = document.querySelector(".markdown-preview-view .svg-studio-block"); return JSON.stringify({ imgs: b ? b.querySelectorAll("img").length : -1, held: b ? !!b.querySelector(".svg-studio-held") : null });`).catch((e) => `Fehler ${fehlerText(e)}`), sleep(8000).then(() => "keine Antwort in 8 s (Renderer hängt)")]);
    console.log(`  Vorprobe (Marke einer früheren Sitzung gesetzt, Block geöffnet): ${vorprobe}`);
    if (!vorprobe.includes('"held":true')) {
      record("laufzeit-absturz-neustart", false, `schon die Vorprobe scheitert: mit einer fremden Marke zeigt der Hänger-Block keinen Platzhalter: ${vorprobe}`);
      return;
    }

    for (const killNach of [300, 1500]) {
      await cdp.evaluate(`${PLUGIN_MARKEN}.write([]); return true;`);
      await raeume();
      await stelleFixturenHer();
      await schreibe("Haenger.md", notiz);
      await requireVisible(cdp);
      await cdp.evaluate(einfrierer(12000));
      const tOffen = Date.now();
      // Öffnen, ohne zu warten: der Einfrierer blockiert den Hauptthread, sobald das Bild seine src bekommt (12 s).
      await cdp.evaluate(`const f = app.vault.getAbstractFileByPath("Haenger.md"); setTimeout(() => { app.workspace.getLeaf("tab").openFile(f, { state: { mode: "preview" } }); }, 0); return true;`);
      await sleep(killNach);
      const tKill = Date.now();
      neuGestartet = true;
      cdp = await hartNeustart(ud);
      // Sofort nach dem Wiederverbinden: der Neustart darf nicht hängen (Zeitüberschreitung ist rot), und die Marke muss VOR dem Kill geschrieben sein.
      const start = await Promise.race([
        cdp.evaluate<string>(`return JSON.stringify({ marken: ${PLUGIN_MARKEN}.read().map((m) => ({ fp: m.fp, at: m.at, slow: m.slow === true, session: m.session })), offen: app.workspace.getLeavesOfType("markdown").map((l) => l.view.file && l.view.file.path) });`).catch((e) => `Fehler ${fehlerText(e)}`),
        sleep(25000).then(() => "KEINE ANTWORT in 25 s (der Neustart hängt: die Absturzschleife)"),
      ]);
      let gut = false;
      let grund = start;
      if (!start.startsWith("KEINE") && !start.startsWith("Fehler")) {
        const z = JSON.parse(start) as { marken: Array<{ fp: string; at: number; slow: boolean; session: string }>; offen: string[] };
        const m = z.marken.find((x) => x.fp === fp);
        gut = m !== undefined && m.session !== "" && m.at >= tOffen && m.at <= tKill;
        grund = m === undefined ? `keine Marke für den Hänger-Block (Marken ${q(z.marken.length)}, offen ${q(z.offen)})` : `(Notiz beim Start offen: ${q(z.offen)}) Marke geschrieben ${String(m.at - tOffen)} ms nach dem Öffnen, ${String(tKill - m.at)} ms vor dem Kill (${gut ? "vor dem Kill" : "NACH dem Kill, vom neuen Prozess"}), Sitzung ${m.session}, slow ${String(m.slow)}`;
      }
      befunde.push(`Kill ${String(killNach)} ms nach dem Öffnen: ${grund}`);
      if (!gut) { alleGut = false; continue; }
      await bereiteVor(cdp);
      if (!(await openExisting(cdp, "Haenger.md", "preview"))) { alleGut = false; befunde.push("Haenger.md rendert nach dem Neustart nicht"); continue; }
      const nach = await blockZustand();
      const platzhalter = nach !== null && nach.imgs === 0 && nach.held !== null && nach.knopf !== null;
      befunde.push(`Block nach dem Neustart ${q(nach)}`);
      if (!platzhalter) alleGut = false;
    }

    // Gegenprobe: dieselbe Notiz ohne Marke hängt (sonst hätte der Test den Hänger gar nicht erzeugt). „Trotzdem anzeigen“ löscht die Marke und zeichnet.
    let gegenprobe = "nicht gemessen";
    if (alleGut) {
      await cdp.evaluate(einfrierer(12000));
      // Lückenmesser im Fenster: größte Verspätung eines 20-ms-Timers und größter Abstand zweier Frames (rAF) ab dem Klick; er läuft 16 s und wird danach gelesen.
      await cdp.evaluate(`window.__luecken = { timer: 0, raf: 0 }; let lt = performance.now(), lr = performance.now(); const iv = setInterval(() => { const n = performance.now(); window.__luecken.timer = Math.max(window.__luecken.timer, n - lt); lt = n; }, 20); const f = () => { const n = performance.now(); window.__luecken.raf = Math.max(window.__luecken.raf, n - lr); lr = n; requestAnimationFrame(f); }; requestAnimationFrame(f); setTimeout(() => clearInterval(iv), 16000); return true;`);
      await cdp.evaluate(`const b = document.querySelector(".markdown-preview-view .svg-studio-block button.svg-studio-show"); setTimeout(() => { if (b) b.click(); }, 0); return !!b;`);
      const antwortet = await Promise.race([sleep(2000).then(() => cdp.evaluate<number>(`return 1;`)).then(() => true, () => false), sleep(6000).then(() => false)]);
      await sleep(14000);
      const luecken = await Promise.race([cdp.evaluate<string>(`return JSON.stringify(window.__luecken);`).catch(() => "Fehler"), sleep(30000).then(() => "keine Antwort")]);
      gegenprobe = `${antwortet ? "Renderer blieb ansprechbar (der Test erzeugt keinen Hänger)" : "Renderer hängt, wie erwartet"} · größte Lücke ${luecken}`;
      if (antwortet) alleGut = false;
    }
    record("laufzeit-absturz-neustart", alleGut, `${befunde.join(" · ")} · Gegenprobe (Marke gelöscht, Block gezeichnet): ${gegenprobe}`);
  });
  return neuGestartet;
}

async function punktEinbettung(): Promise<void> {
  await lauf("einbettung-hat-knopf", async () => {
    await raeume();
    await stelleFixturenHer();
    type Knopf = { n: number; knoepfe: number; w: number; h: number; label: string | null; treffer: boolean };
    const messe = async (scope: string): Promise<Knopf | null> => {
      const ende = Date.now() + 8000;
      let r: Knopf | null = null as Knopf | null;
      while (Date.now() < ende) {
        r = await cdp.evaluate<Knopf | null>(`
          ${SICHTBAR}
          const es = Array.from(document.querySelectorAll(${q(`${scope} .internal-embed.image-embed`)})).filter(vis);
          if (es.length === 0) return null;
          const bs = es[0].querySelectorAll(".svg-studio-embed-button");
          const b = bs[0];
          const rr = b ? b.getBoundingClientRect() : null;
          // Erreichbar: an der Mitte des Knopfs liegt (nach der Hover-Einblendung) der Knopf selbst und nicht Obsidians Bearbeiten-Knopf oder Größen-Griff.
          let treffer = false;
          if (b && rr) { es[0].dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); const top = b.ownerDocument.elementFromPoint(rr.x + rr.width / 2, rr.y + rr.height / 2); treffer = top === b || b.contains(top); }
          return { n: es.length, knoepfe: bs.length, w: rr ? Math.round(rr.width) : 0, h: rr ? Math.round(rr.height) : 0, label: b ? b.getAttribute("aria-label") : null, treffer };
        `);
        if (r !== null && r.knoepfe >= 1) break;
        await sleep(250);
      }
      return r;
    };
    if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md (Lesemodus) rendert nicht");
    const lesen = await messe(".markdown-preview-view");
    if (!(await openExisting(cdp, "Einbettung.md", "source"))) throw new Vorbedingung("Einbettung.md (Live Preview) rendert nicht");
    const lp = await messe(".markdown-source-view");
    const gut = (m: typeof lesen): boolean => m !== null && m.n === 1 && m.knoepfe === 1 && m.w > 0 && m.h > 0 && m.label !== null && m.treffer;
    record("einbettung-hat-knopf", gut(lesen) && gut(lp), `nur die sichtbare Fassung · Lesemodus ${q(lesen)} · Live Preview ${q(lp)}`);
  });
}

async function punktKnopfOeffnetPanel(): Promise<void> {
  await lauf("knopf-oeffnet-panel", async () => {
    await raeume();
    await stelleFixturenHer();
    if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert nicht");
    const knopfE = `Array.from(document.querySelectorAll(".markdown-preview-view .internal-embed.image-embed .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopfE}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopfE})`))) throw new Vorbedingung("Einbettungsknopf nicht klickbar");
    const e = await warteSnap((s) => (s.target ?? "").includes("probe.svg"), 8000);
    const blaetter = await cdp.evaluate<number>(`return app.workspace.getLeavesOfType(${q(VIEW_TYPE)}).length;`);
    if (!(await openExisting(cdp, "Block.md", "preview"))) throw new Vorbedingung("Block.md rendert nicht");
    const knopfB = `Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block > .svg-studio-edit")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopfB}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopfB})`))) throw new Vorbedingung("Blockknopf nicht klickbar");
    const b = await warteSnap((s) => /Block\.md:\d+/.test(s.target ?? ""), 8000);
    const blaetter2 = await cdp.evaluate<number>(`return app.workspace.getLeavesOfType(${q(VIEW_TYPE)}).length;`);
    record("knopf-oeffnet-panel", e !== null && b !== null && blaetter === 1 && blaetter2 === 1, `Einbettung: Ziel ${q(e?.target)} (${blaetter} Blatt) · Block: Ziel ${q(b?.target)} (${blaetter2} Blatt)`);
  });
}

/** Derselbe Knopf in der Live-Vorschau, mit echtem Klick: dort liegt Obsidians eigener Bearbeiten-Knopf über der Einbettung (Welle 49). */
async function punktKnopfLiveVorschau(): Promise<void> {
  await lauf("knopf-live-vorschau-oeffnet-panel", async () => {
    await raeume();
    await stelleFixturenHer();
    if (!(await openExisting(cdp, "Einbettung.md", "source"))) throw new Vorbedingung("Einbettung.md (Live Preview) rendert nicht");
    const lp = `.markdown-source-view.is-live-preview .internal-embed.image-embed`;
    const knopf = `Array.from(document.querySelectorAll("${lp} .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
    if ((await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250)) === null) throw new Vorbedingung("kein Knopf an der Einbettung in der Live-Vorschau");
    if (!(await klick(`(${knopf})`))) { record("knopf-live-vorschau-oeffnet-panel", false, "clickReal trifft den Knopf nicht"); return; }
    const e = await warteSnap((s) => (s.target ?? "").includes("probe.svg"), 8000);
    record("knopf-live-vorschau-oeffnet-panel", e !== null, `echter Klick in der Live-Vorschau → Ziel ${q(e?.target ?? (await snap())?.target)}`);
  });
}

/** Floor 1.15.1: die Einstellungsseite hat keine eigene `display()`-Methode mehr, der Host zeichnet sie aus den Definitionen; eine Änderung am Feld kommt in den Einstellungen an. */
async function punktEinstellungen(): Promise<void> {
  await lauf("einstellungen-ohne-display", async () => {
    await raeume();
    await cdp.evaluate(`app.setting.open(); app.setting.openTabById(${q(PLUGIN_ID)}); return true;`);
    await sleep(1500);
    const lesen = (): Promise<{ id: string; namen: string[]; eigenesDisplay: boolean; wert: string }> =>
      cdp.evaluate(`const t = app.setting.activeTab; const el = t.containerEl;
        return { id: t.id, namen: Array.from(el.querySelectorAll(".setting-item-name")).map((n) => (n.textContent || "").trim()).filter(Boolean), eigenesDisplay: Object.prototype.hasOwnProperty.call(Object.getPrototypeOf(t), "display"), wert: app.plugins.plugins[${q(PLUGIN_ID)}].settings.acceptAs };`);
    const vorher = await lesen();
    const gewaehltWert = await cdp.evaluate<boolean>(`const t = app.setting.activeTab;
      const s = Array.from(t.containerEl.querySelectorAll("select")).find((x) => Array.from(x.options).some((o) => o.value === "block"));
      if (!s) return false; s.value = "block"; s.dispatchEvent(new Event("change", { bubbles: true })); return true;`);
    await sleep(500);
    const nachher = await lesen();
    if (bilderDir !== null) {
      const fenster = await attachTo("settings", port);
      const ziel = fenster ?? cdp;
      for (const modus of ["hell", "dunkel"] as const) {
        await ziel.evaluate(`const d = typeof activeDocument === "undefined" ? document : activeDocument; for (const doc of [document, d]) { doc.body.classList.remove("theme-light", "theme-dark"); doc.body.classList.add(${q(modus === "dunkel" ? "theme-dark" : "theme-light")}); } return true;`);
        await sleep(500);
        await bildSchreiben(`einstellungen-${modus}.png`, await capture(ziel, undefined, 1, { sichtbarPruefen: false }));
      }
      await ziel.evaluate(`document.body.classList.remove("theme-dark"); document.body.classList.add("theme-light"); return true;`);
      if (fenster !== null) fenster.close();
    }
    await schliesseEinstellungen(cdp);
    await setzeAcceptAs("file");
    const namenOk = vorher.id === PLUGIN_ID && vorher.namen.some((n) => /Apply new SVG as/.test(n)) && vorher.namen.includes("Endpoint") && vorher.namen.includes("Model") && vorher.namen.length === new Set(vorher.namen).size;
    record("einstellungen-ohne-display", namenOk && !vorher.eigenesDisplay && gewaehltWert && nachher.wert === "block",
      `Tab ${vorher.id} · eigene display(): ${vorher.eigenesDisplay} · Zeilen ${q(vorher.namen)} · acceptAs ${vorher.wert} → ${nachher.wert}`);
  });
}

/** PNG und JPG im echten Chromium: Maße aus dem Kopf der Datei, Farbe aus dem dekodierten Bild, ein zweiter Lauf überschreibt nichts, der Block am Cursor geht auch. */
async function punktExport(): Promise<void> {
  await lauf("export-png-und-jpg", async () => {
    await raeume();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect id="kasten" width="100" height="50" fill="#ff0000"/></svg>`;
    const datei = `${SMOKE_PRAEFIX}export.svg`;
    await schreibe(datei, svg);
    await openExisting(cdp, datei, "source");
    await sleep(500);
    const bilder = (): Promise<string[]> => cdp.evaluate(`return app.vault.getFiles().filter((f) => f.name.startsWith(${q(SMOKE_PRAEFIX)}) && /\\.(png|jpg)$/.test(f.name)).map((f) => f.path).sort();`);
    const messe = (path: string): Promise<{ w: number; h: number; pixel: number[]; kopf: number[] }> =>
      cdp.evaluate(`const f = app.vault.getAbstractFileByPath(${q(path)}); const b = await app.vault.readBinary(f); const u = new Uint8Array(b);
        const img = await createImageBitmap(new Blob([b])); const c = new OffscreenCanvas(img.width, img.height); const x = c.getContext("2d"); x.drawImage(img, 0, 0);
        return { w: img.width, h: img.height, pixel: Array.from(x.getImageData(img.width >> 1, img.height >> 1, 1, 1).data), kopf: Array.from(u.slice(0, 4)) };`);
    const fuehre = async (id: string, anzahl: number): Promise<string[]> => {
      const ok = await cdp.evaluate<boolean>(`return app.commands.executeCommandById(${q(`${PLUGIN_ID}:${id}`)});`);
      if (!ok) throw new Vorbedingung(`Befehl ${id} nicht ausführbar (aktive Datei?)`);
      const bis = Date.now() + 15000;
      let liste = await bilder();
      while (liste.length < anzahl && Date.now() < bis) { await sleep(300); liste = await bilder(); }
      return liste;
    };
    await fuehre("export-png", 1);
    await fuehre("export-png", 2);
    const nachJpg = await fuehre("export-jpg", 3);
    const png = nachJpg.filter((p) => p.endsWith(".png"));
    const jpg = nachJpg.find((p) => p.endsWith(".jpg"));
    const mp = png[0] !== undefined ? await messe(png[0]) : null;
    const mj = jpg !== undefined ? await messe(jpg) : null;
    const notiz = `${SMOKE_PRAEFIX}blockexport.md`;
    await oeffneNotiz(notiz, ["# Block", "", "```svg-studio", svg, "```", ""].join("\n"), "source");
    await setzeCursor(notiz, 3);
    await sleep(300);
    const nachBlock = await fuehre("export-png", 4);
    const rot = (p: number[]): boolean => p[0]! > 240 && p[1]! < 15 && p[2]! < 15 && p[3] === 255;
    const ok = png.length === 2 && mp !== null && mp.w === 1024 && mp.h === 512 && rot(mp.pixel) && mp.kopf[1] === 80
      && mj !== null && mj.w === 1024 && mj.h === 512 && rot(mj.pixel) && mj.kopf[0] === 255 && mj.kopf[1] === 216
      && nachBlock.some((p) => p.includes("blockexport"));
    record("export-png-und-jpg", ok, `Dateien ${q(nachBlock)} · PNG ${q(mp)} · JPG ${q(mj)}`);
  });

  // PDF am Desktop (Chromiums Druck): eine Seite in den Maßen des SVG (200 × 100 px = 150 × 75 pt), als Vektor (kein eingebettetes JPEG).
  await lauf("export-pdf", async () => {
    await raeume();
    const datei = `${SMOKE_PRAEFIX}seite.svg`;
    const ziel = `${SMOKE_PRAEFIX}seite.pdf`;
    await schreibe(datei, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect id="kasten" width="200" height="100" fill="#ff0000"/></svg>`);
    await openExisting(cdp, datei, "source");
    await sleep(500);
    // Meldungen verschwinden nach wenigen Sekunden: mitschreiben, damit ein Fehlschlag seinen Grund nennt.
    await cdp.evaluate(`window.__meldungen = []; window.__meldungWaechter = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n instanceof HTMLElement && (n.matches(".notice, .notice-container") || n.querySelector(".notice"))) window.__meldungen.push((n.textContent || "").trim()); }); window.__meldungWaechter.observe(document.body, { childList: true, subtree: true }); return true;`);
    if (!(await cdp.evaluate<boolean>(`return app.commands.executeCommandById(${q(`${PLUGIN_ID}:export-pdf`)});`))) throw new Vorbedingung("Befehl export-pdf nicht ausführbar (aktive Datei?)");
    const da = await pollUntil(cdp, `return app.vault.getAbstractFileByPath(${q(ziel)}) ? true : null;`, 75000, 300);
    if (!da) {
      const lage = await cdp.evaluate<{ meldungen: string[]; webviews: number; dateien: string[] }>(`return { meldungen: window.__meldungen, webviews: document.querySelectorAll("webview").length, dateien: app.vault.getFiles().map((f) => f.path).filter((p) => p.startsWith(${q(SMOKE_PRAEFIX)})) };`);
      record("export-pdf", false, `keine Datei ${ziel} nach 75 s: ${q(lage)} · Konsole ${q(konsole.slice(-6))}`);
      return;
    }
    const pdf = await cdp.evaluate<{ kopf: string; bytes: number; seiten: number; box: number[]; jpeg: boolean }>(`
      const b = new Uint8Array(await app.vault.adapter.readBinary(${q(ziel)})); const t = new TextDecoder("latin1").decode(b);
      const box = /\\/MediaBox\\s*\\[([^\\]]+)\\]/.exec(t);
      return { kopf: t.slice(0, 5), bytes: b.length, seiten: (t.match(/\\/Type\\s*\\/Page(?![a-zA-Z])/g) || []).length, box: box ? box[1].trim().split(/\\s+/).map(Number) : [], jpeg: t.includes("DCTDecode") };`);
    const passt = (ist: number | undefined, soll: number): boolean => ist !== undefined && Math.abs(ist - soll) <= 1;
    await cdp.evaluate(`window.__meldungWaechter.disconnect(); return true;`);
    record("export-pdf", pdf.kopf === "%PDF-" && pdf.seiten === 1 && passt(pdf.box[2], 150) && passt(pdf.box[3], 75) && !pdf.jpeg, `${ziel}: ${q(pdf)} (erwartet eine Seite 150 × 75 pt ohne JPEG)`);
  });
}

async function punktSchnappschuss(): Promise<void> {
  await lauf("c4d-schnappschuss", async () => {
    await raeume();
    await stelleFixturenHer();
    await loescheSchnappschuesse();
    // 8 Schnappschüsse von früher am Tag: mit dem neuen sind es 9, die Staffelung (6 heute, dazu der älteste) behält 7.
    const wurzel = await schnappschussWurzel();
    const alt = fixtur("probe.svg");
    const jetzt = Date.now();
    const saat: string[] = [];
    for (let i = 8; i >= 1; i--) saat.push(stampedName(jetzt - (i + 2) * 60_000));
    for (const name of saat) {
      await cdp.evaluate(`
        const dir = ${q(`${wurzel}/${name}`)};
        await app.vault.adapter.mkdir(${q(wurzel)}).catch(() => undefined);
        await app.vault.adapter.mkdir(dir);
        await app.vault.adapter.write(dir + "/probe.svg", ${q(alt)});
        return true;
      `);
    }
    if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert nicht");
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .internal-embed.image-embed .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Einbettungsknopf nicht klickbar");
    if ((await warteSnap((s) => (s.target ?? "").includes("probe.svg"), 8000)) === null) throw new Vorbedingung("Panel nicht auf probe.svg");
    stub.antworten([ANTWORT_VERFEINERN]);
    const s = await frage(PROMPT_VERFEINERN);
    console.log(`    Runde: ${q(s.labels)} ${q(s.metas)} · Änderungen ${q(s.changes)} · ${s.measure ?? "(keine Maßzeile)"}`);
    await nimmBilder("desktop").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
    const r = await uebernimm();
    const neu = await liesDatei("probe.svg");
    // Neuer Bau (obsidian-kit 0.91.0): snapshots/by-file/<Vault-Pfad>/<Stempel><Endung>; der Altbestand (snapshots/<Stempel>/<Pfad>) wird beim ersten Aufruf übernommen.
    const liste = await cdp.evaluate<string[]>(`
      const d = ${q(`${wurzel}/by-file/probe.svg`)};
      if (!(await app.vault.adapter.exists(d))) return [];
      return (await app.vault.adapter.list(d)).files.map((f) => f.split("/").pop());
    `);
    const altOrdner = await cdp.evaluate<string[]>(`
      const w = ${q(wurzel)};
      return (await app.vault.adapter.list(w)).folders.map((f) => f.split("/").pop()).filter((n) => n !== "by-file");
    `);
    const neuester = [...liste].sort().at(-1) ?? "";
    const kopieDirekt = neuester === "" ? null : await cdp.evaluate<string | null>(`const p = ${q(`${wurzel}/by-file/probe.svg/`)} + ${q(neuester)}; return (await app.vault.adapter.exists(p)) ? await app.vault.adapter.read(p) : null;`);
    const geschrieben = neu !== null && neu.includes('x="145"') && !neu.includes('x="165"');
    const saatDateien = saat.map((n) => `${n}.svg`);
    const gesichert = kopieDirekt !== null && kopieDirekt === alt && !saatDateien.includes(neuester);
    const uebernommen = altOrdner.length === 0 && saatDateien.some((n) => liste.includes(n));
    const rotiert = liste.length < 9 && saatDateien.slice(0, 1).every((n) => liste.includes(n)) && liste.length >= 2;
    record("c4d-schnappschuss", r.ok && geschrieben && gesichert && uebernommen && rotiert,
      `Übernehmen ${r.ok ? "ok" : `Fehler: ${r.snap.status}`} · Datei geändert (Tür x=145): ${geschrieben} · Kopie des alten Standes im neuesten Stand ${q(neuester)}: ${gesichert} · Altbestand übernommen (keine alten Ordner mehr: ${altOrdner.length === 0}): ${uebernommen} · Rotation: ${liste.length} von 9 Ständen übrig, ältester da: ${saatDateien.slice(0, 1).every((n) => liste.includes(n))}`);
    await loescheSchnappschuesse();
    await schreibe("probe.svg", fixtur("probe.svg"));
  });
}

async function punktErzeugen(): Promise<void> {
  await lauf("erzeugen-ersatzendpunkt", async () => {
    await raeume();
    await oeffneNeuesPanel();
    // Das leere Fenster im Bild (ohne Messzeile bei ungemessenem Modell, ohne Beispiel-Kasten).
    await nimmBilder("neu").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
    stub.antworten([ANTWORT_ERZEUGEN]);
    const s = await frage(PROMPT_ERZEUGEN);
    const chats = chatAnfragen();
    const modell = (chats[0]?.json as { model?: string } | null)?.model;
    const ids = s.svgIds ?? [];
    record("erzeugen-ersatzendpunkt",
      s.rounds === 1 && !s.previewHidden && ids.includes("tuer") && ids.includes("raum") && chats.length === 1 && modell === "stub-modell" && !s.measureShown && (s.measure ?? "") === "",
      `Runde ${q(s.labels)} (${q(s.metas)}) · Vorschau zeigt ${ids.length} Elemente mit id (tuer: ${ids.includes("tuer")}) · Messzeile bei ungemessenem Modell eingeblendet: ${s.measureShown}, Text ${q(s.measure)} · Status ${q(s.status)} · Stub: ${chats.length} Chat-Anfrage, Modell ${q(modell)} (gegen den Stub, nicht gegen ein Modell)`);
  });
}

/** Nr. 5 des Plan-2-Gesamtreviews: das Panel mit offener Runde in ein Popout ziehen. Die Sitzung liegt beim Halter; die neu aufgebaute Ansicht muss die Runde und die Vorschau zeigen. */
async function punktPopout(): Promise<void> {
  await lauf("panel-popout-runde-bleibt", async () => {
    await raeume();
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const lies = `const l = app.workspace.getLeavesOfType(${q(VIEW_TYPE)})[0];
      if (!l) return null;
      const el = l.view.containerEl;
      const stage = el.querySelector(".svg-studio-stage");
      const svg = stage && stage.shadowRoot ? stage.shadowRoot.querySelector("svg") : null;
      const accept = el.querySelector(".okit-prompt-panel-accept");
      return { popout: el.ownerDocument !== document, runden: l.view.state ? l.view.state().rounds.rounds.length : -1, ids: svg ? svg.querySelectorAll("[id]").length : 0,
        hoehe: stage ? Math.round(stage.getBoundingClientRect().height) : 0, uebernehmenFrei: accept ? !accept.disabled : null,
        dialoge: document.querySelectorAll(".modal").length + (el.ownerDocument === document ? 0 : el.ownerDocument.querySelectorAll(".modal").length) };`;
    type Lage = { popout: boolean; runden: number; ids: number; hoehe: number; uebernehmenFrei: boolean | null; dialoge: number } | null;
    const vorher = await cdp.evaluate<Lage>(lies);
    await cdp.evaluate(`app.workspace.moveLeafToPopout(app.workspace.getLeavesOfType(${q(VIEW_TYPE)})[0]); return true;`);
    await sleep(3000);
    const nachher = await cdp.evaluate<Lage>(lies);
    record("panel-popout-runde-bleibt",
      nachher !== null && nachher.popout && nachher.runden === 1 && nachher.ids > 0 && nachher.hoehe > 0 && nachher.dialoge === 0,
      `vorher ${q(vorher)} · im Popout ${q(nachher)}`);
  });
}

async function punktRueckfrage(): Promise<void> {
  await lauf("rueckfrage-nach-ungueltiger-antwort", async () => {
    await raeume();
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_UNGUELTIG, ANTWORT_ERZEUGEN]);
    const s = await frage(PROMPT_ERZEUGEN);
    const chats = chatAnfragen();
    const zweite = chats[1] ? nachrichten(chats[1]) : [];
    const letzte = zweite.at(-1)?.content ?? "";
    const ok = chats.length === 2 && nachrichten(chats[0]!).length === 2 && zweite.length === 4 && letzte.startsWith("Your previous answer was not valid:") && letzte.includes("Kommentare in <style>");
    record("rueckfrage-nach-ungueltiger-antwort", ok && s.rounds === 1 && (s.svgIds ?? []).includes("tuer"),
      `${chats.length} Anfragen im Stub-Protokoll · Nachrichten je Anfrage ${q(chats.map((c) => nachrichten(c).length))} · Rückfrage beginnt ${q(letzte.slice(0, 120))} · am Ende ${s.rounds} Runde mit tuer: ${(s.svgIds ?? []).includes("tuer")}`);
  });
}

async function punktSchattenwurzel(): Promise<void> {
  await lauf("schattenwurzel-isoliert", async () => {
    await raeume();
    await oeffneNotiz("_smoke-schatten.md", "Eine Notiz neben dem Panel.\n", "preview");
    await oeffneNeuesPanel();
    const FARBEN = `
      const farbe = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).color : null; };
      return { knopf: farbe(".okit-prompt-panel-send"), ziel: farbe(".okit-prompt-panel-target"), flaeche: farbe(".workspace-split.mod-root"), notiz: farbe(".markdown-preview-view"), body: farbe("body") };
    `;
    type Farben = { knopf: string | null; ziel: string | null; flaeche: string | null; notiz: string | null; body: string | null };
    const vorher = await cdp.evaluate<Farben>(FARBEN);
    stub.antworten([ANTWORT_STIL]);
    const s = await frage("Ein Kasten mit rotem Stil");
    if (s.error !== null) throw new Vorbedingung(`Der Bereiniger lehnt das Stil-SVG ab: ${s.error}`);
    const nachher = await cdp.evaluate<Farben>(FARBEN);
    const innen = await cdp.evaluate<string | null>(`const st = document.querySelector(".svg-studio-stage"); const svg = st && st.shadowRoot ? st.shadowRoot.querySelector("svg") : null; return svg ? getComputedStyle(svg).color : null;`);
    const stilDa = await cdp.evaluate<boolean>(`const st = document.querySelector(".svg-studio-stage"); return !!(st && st.shadowRoot && st.shadowRoot.querySelector("style") && Array.from(st.shadowRoot.querySelectorAll("style")).some((x) => (x.textContent || "").includes("color: red")));`);
    // Gegenprobe: dieselbe Regel im Licht-DOM (mit !important, denn `*` hat keine Spezifität und verliert gegen die eigene Farbregel des Knopfs) färbt Knopf und Zieltext — die Messung kann also rot werden.
    await cdp.evaluate(`const st = document.createElement("style"); st.id = "smoke-leck"; st.textContent = "* { color: red !important }"; document.head.appendChild(st); return true;`);
    const leck = await cdp.evaluate<Farben>(FARBEN);
    await cdp.evaluate(`const st = document.getElementById("smoke-leck"); if (st) st.remove(); return true;`);
    const gleich = vorher.knopf === nachher.knopf && vorher.ziel === nachher.ziel && vorher.flaeche === nachher.flaeche && vorher.notiz === nachher.notiz && vorher.body === nachher.body;
    const beisst = leck.knopf === "rgb(255, 0, 0)" && leck.ziel === "rgb(255, 0, 0)" && vorher.knopf !== "rgb(255, 0, 0)" && vorher.ziel !== "rgb(255, 0, 0)";
    if (!stilDa || innen !== "rgb(255, 0, 0)") throw new Vorbedingung(`Das <style> wirkt nicht einmal im Shadow Root (innen ${innen}, Stil da: ${stilDa}): der Punkt hätte keinen Gegenstand`);
    if (!beisst) throw new Vorbedingung(`Gegenprobe ohne Biss: im Licht-DOM färbt dieselbe Regel Knopf und Zieltext nicht (${leck.knopf}, ${leck.ziel})`);
    record("schattenwurzel-isoliert", gleich, `Knopf ${vorher.knopf} → ${nachher.knopf} · Zieltext ${vorher.ziel} → ${nachher.ziel} · Arbeitsfläche ${vorher.flaeche} → ${nachher.flaeche} · Notiz ${vorher.notiz} → ${nachher.notiz} · im Shadow Root color ${innen} (die Regel wirkt dort) · Gegenprobe (Regel mit !important im Licht-DOM): Knopf ${leck.knopf}, Zieltext ${leck.ziel}`);
  });
}

const ERREICHBAR = {
  selektoren: [".okit-prompt-panel-input", ".okit-prompt-panel-send", ".okit-prompt-panel-accept", ".okit-prompt-panel-discard", ".okit-prompt-panel-new", ".svg-studio-bg-toggle", ".okit-model-bar-select"],
  erforderlich: [".okit-prompt-panel-send", ".okit-prompt-panel-accept", ".okit-prompt-panel-discard", ".okit-prompt-panel-input"],
  fuelle: { in: ".okit-prompt-panel-stream .okit-stream-body", zeilen: 150 },
  ueberlauf: ".svg-studio-panel",
};
const KURZ = { element: ".workspace-leaf", enthaelt: ".svg-studio-panel", hoehe: 420 };

async function punktFokusUndErreichbarkeit(): Promise<void> {
  if (!gewaehlt("fokus-erhalt", "fokus-erhalt-gegenprobe", "erreichbarkeit", "erreichbarkeit-gegenprobe")) return;
  await raeume();
  await oeffneNeuesPanel();
  stub.antworten([{ text: ANTWORT_ERZEUGEN, takt: 150, teile: 30 }]);
  let laeuft = false;
  try {
    await tippe(PROMPT_ERZEUGEN);
    await klickSenden();
    laeuft = (await warteSnap((s) => s.running, 5000)) !== null;
  } catch (e) {
    console.log(`    ! Lauf nicht gestartet: ${fehlerText(e)}`);
  }
  await lauf("fokus-erhalt", async () => {
    if (!laeuft) throw new Vorbedingung("Der Lauf startete nicht (Fokus WÄHREND des Stroms nicht messbar)");
    const u = await messeFokusErhalt(cdp, { selector: ".okit-prompt-panel-input" });
    urteil("fokus-erhalt", { ...u, detail: `${u.detail} (getippt während des Stroms)` });
  });
  await warteSnap((s) => s.rounds === 1 && !s.running, 30000);
  await lauf("fokus-erhalt-gegenprobe", async () => {
    urteil("fokus-erhalt-gegenprobe", await gegenprobeFokus(cdp, { selector: ".okit-prompt-panel-input" }));
  });
  await lauf("erreichbarkeit", async () => {
    const s = await snap();
    if (s === null || s.rounds !== 1) throw new Vorbedingung("Keine Runde im Panel: die Vorschau fehlt");
    const u1 = await messeErreichbarkeit(cdp, ERREICHBAR);
    const u2 = await mitHoehe(cdp, KURZ, () => messeErreichbarkeit(cdp, ERREICHBAR));
    const teile = [u1, u2 as PflichtTeilurteil];
    const rot = teile.find((t) => t.urteil === "rot");
    const gruen = teile.filter((t) => t.urteil === "gruen").length;
    const gesamt: PflichtTeilurteil = rot !== undefined ? rot : gruen > 0 ? { urteil: "gruen", detail: "" } : { urteil: "nichts-gemessen", detail: "" };
    urteil("erreichbarkeit", { ...gesamt, detail: `normal: ${u1.urteil} (${u1.detail}) · kurzes Panel 420 px: ${(u2 as PflichtTeilurteil).urteil} (${(u2 as PflichtTeilurteil).detail})` });
  });
  await lauf("erreichbarkeit-gegenprobe", async () => {
    const g = await mitHoehe(cdp, KURZ, () => gegenprobeErreichbarkeit(cdp, ERREICHBAR));
    urteil("erreichbarkeit-gegenprobe", g as PflichtTeilurteil);
  });
}

/** Die Modellzeile des Panels mit Gruppen je Endpunkt (Kit 0.88.0, `okit-model-bar`): zwei Endpunkte hinter dem Fake-Manager → zwei `optgroup`, jede mit den Modellen ihres Endpunkts; ein Modell der zweiten Gruppe zu wählen
 *  schreibt Endpunkt UND Modell in die Wahl. Das aufgeklappte Popup ist ein natives Fenster und steht nicht im DOM; gelesen wird die Liste, die es zeigt (`<select>` mit `<optgroup>`), wie im Pilot `model-bar-gruppen` des Kits.
 *  Gegenprobe: derselbe Aufbau ohne Manager, keine Gruppe (die Messung kann also rot werden); die Zeile gruppiert schon bei einem einzigen Manager-Endpunkt. */
async function punktModellzeileGruppen(): Promise<void> {
  if (!gewaehlt("modellzeile-gruppen-je-endpunkt", "modellzeile-gruppen-gegenprobe")) return;
  type Zeile = { gruppen: { label: string; optionen: string[] }[]; alle: string[]; wert: string; text: string; gesperrt: boolean };
  const ZEILE = `
    const s = document.querySelector(".svg-studio-panel .okit-model-bar-select");
    if (!s) return null;
    const z = { gruppen: [...s.querySelectorAll("optgroup")].map((g) => ({ label: g.label, optionen: [...g.querySelectorAll("option")].map((o) => o.textContent ?? "") })),
      alle: [...s.options].map((o) => o.textContent ?? ""), wert: s.value, text: s.selectedOptions[0]?.textContent ?? "", gesperrt: s.disabled };`;
  const baueUm = async (endpunkte: FakeEndpunkt[]): Promise<void> => {
    await raeume();
    const r = await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte });
    if (!r.installiert) throw new Vorbedingung(`Fake-Manager nicht eingebaut: ${r.grund ?? "?"}`);
    await oeffneNeuesPanel();
  };
  try {
    await lauf("modellzeile-gruppen-je-endpunkt", async () => {
      await baueUm([endpunktStub(), { id: "zwei", label: "Zwei", url: stub.url, models: ["zwei-a", "zwei-b"], defaultModel: "zwei-a", capabilities: ["chat"] }]);
      const z = await pollUntil<Zeile>(cdp, `${ZEILE} return z.gruppen.length >= 2 && !z.alle.some((t) => t.includes("loading")) ? z : null;`, 15000, 250);
      if (z === null) throw new Vorbedingung("Die Modellzeile zeigte nach 15 s keine zwei Gruppen (Manager-Weg nicht erreicht)");
      const stubG = z.gruppen.find((g) => g.label === "Stub"), zweiG = z.gruppen.find((g) => g.label === "Zwei");
      const gruppenOk = z.gruppen.length === 2 && stubG !== undefined && zweiG !== undefined && stubG.optionen.includes("stub-modell") && zweiG.optionen.includes("zwei-a") && zweiG.optionen.includes("zwei-b") && !stubG.optionen.includes("zwei-b");
      await cdp.evaluate(`
        const s = document.querySelector(".svg-studio-panel .okit-model-bar-select");
        const o = [...s.querySelectorAll("optgroup[label='Zwei'] option")].find((x) => x.textContent === "zwei-b");
        s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 1200)); return true;`);
      const nach = await cdp.evaluate<Zeile>(`${ZEILE} return z;`);
      record("modellzeile-gruppen-je-endpunkt", gruppenOk && nach.text === "zwei-b",
        `Gruppen ${z.gruppen.map((g) => `${g.label}[${g.optionen.join(", ")}]`).join(" · ")} · nach der Wahl unter „Zwei“ zeigt die Zeile „${nach.text}“ (Wert ${q(nach.wert)})`);
    });
    await lauf("modellzeile-gruppen-gegenprobe", async () => {
      // Die Zeile gruppiert, sobald der Manager Endpunkte meldet (auch bei einem einzigen, gemessen 2026-11-15); ohne Manager ist sie eine flache Liste. Die Gegenprobe nimmt deshalb den Manager weg.
      await raeume();
      await entferneFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID] });
      await oeffneNeuesPanel();
      const z = await pollUntil<Zeile>(cdp, `${ZEILE} return z.alle.length > 0 && !z.alle.some((t) => t.includes("loading")) ? z : null;`, 15000, 250);
      if (z === null) throw new Vorbedingung("Die Modellzeile ohne Manager zeigte nach 15 s keine fertige Liste");
      record("modellzeile-gruppen-gegenprobe", z.gruppen.length === 0, `ohne Manager: ${z.gruppen.length} Gruppen · Optionen ${q(z.alle)} (soll: keine Gruppe, eine flache Liste)`);
    });
  } finally {
    await raeume().catch(() => undefined);
    await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [endpunktStub()] }).catch(() => undefined);
  }
}

async function punktUebernehmenDatei(): Promise<void> {
  await lauf("uebernehmen-als-datei", async () => {
    // Das Panel mit der Runde aus dem vorigen Abschnitt weiterverwenden, aber die Notiz neu hinlegen.
    const s0 = await snap();
    if (s0 === null || s0.rounds !== 1) {
      await raeume();
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
    }
    await oeffneNotiz("_smoke-datei.md", "Vorher\n\nNachher\n", "source");
    await setzeCursor("_smoke-datei.md", 2);
    const vor = await anhaenge();
    const r = await uebernimm();
    const nach = await anhaenge();
    const neu = nach.filter((p) => !vor.includes(p));
    const inhalt = neu[0] === undefined ? null : await liesDatei(neu[0]);
    await sleep(300);
    const notiz = (await notizText("_smoke-datei.md")) ?? "";
    const name = neu[0]?.split("/").pop() ?? "";
    record("uebernehmen-als-datei",
      r.ok && neu.length === 1 && neu[0]!.startsWith(`${ANHANG}/`) && inhalt !== null && inhalt.includes('id="tuer"') && name !== "" && notiz.includes(`![[${name}]]`) && (r.snap.target ?? "").includes(name),
      `Übernehmen ${r.ok ? "ok" : "Fehler"}: ${q(r.snap.status)} · neue Dateien ${q(neu)} · enthält tuer: ${inhalt?.includes('id="tuer"')} · Einbettung in der Notiz: ${notiz.includes(`![[${name}]]`)} · Panel-Ziel danach ${q(r.snap.target)}`);
  });
}

async function punktUebernehmenBlock(): Promise<void> {
  if (!gewaehlt("uebernehmen-als-block", "c4a-bediente-notiz", "strg-z-nach-block-uebernehmen")) return;
  await raeume();
  await setzeAcceptAs("block");
  await oeffneNotiz("_smoke-andere.md", "Eine andere Notiz.\n", "source");
  await oeffneNotiz("_smoke-block.md", "Vorher\n\nNachher\n", "source", "tab");
  await setzeCursor("_smoke-block.md", 2);
  await oeffneNeuesPanel();
  stub.antworten([ANTWORT_ERZEUGEN]);
  let fehler: string | null = null;
  try {
    await frage(PROMPT_ERZEUGEN);
  } catch (e) {
    fehler = fehlerText(e);
  }
  const vorX = await notizText("_smoke-block.md");
  const vorY = await notizText("_smoke-andere.md");
  const aktiv = await cdp.evaluate<string | null>(`const l = app.workspace.activeLeaf; return l && l.view ? l.view.getViewType() : null;`);
  let r: { ok: boolean; snap: Snap } | null = null;
  try {
    if (fehler === null) r = await uebernimm();
  } catch (e) {
    fehler = fehlerText(e);
  }
  await sleep(400);
  const nachX = await notizText("_smoke-block.md");
  const nachY = await notizText("_smoke-andere.md");
  await lauf("uebernehmen-als-block", async () => {
    if (fehler !== null || r === null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    const ok = r.ok && nachX !== null && nachX.includes("```svg-studio") && nachX.includes('id="tuer"') && /Code block inserted/.test(r.snap.status ?? "") && /_smoke-block/.test(r.snap.target ?? "");
    record("uebernehmen-als-block", ok, `Übernehmen ${r.ok ? "ok" : "Fehler"}: ${q(r.snap.status)} · Block in der Notiz: ${nachX?.includes("```svg-studio")} · Panel-Ziel danach ${q(r.snap.target)}`);
  });
  await lauf("c4a-bediente-notiz", async () => {
    if (fehler !== null || r === null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    record("c4a-bediente-notiz", aktiv === VIEW_TYPE && nachY === vorY && nachX !== vorX, `beim Übernehmen hatte das Blatt „${aktiv}“ den Fokus · zuletzt bediente Notiz (_smoke-block) ${nachX !== vorX ? "bekam" : "bekam NICHT"} den Block · die andere Notiz blieb ${nachY === vorY ? "unverändert" : "VERÄNDERT"}`);
  });
  await lauf("strg-z-nach-block-uebernehmen", async () => {
    if (fehler !== null || r === null || vorX === null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    await cdp.evaluate(`const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === "_smoke-block.md"); l.view.editor.undo(); return true;`);
    await sleep(300);
    const nachUndo = await notizText("_smoke-block.md");
    record("strg-z-nach-block-uebernehmen", nachUndo === vorX, `ein Rückgängig-Schritt (editor.undo) ${nachUndo === vorX ? "stellt die Notiz wieder her" : `lässt die Notiz anders: ${q(nachUndo?.slice(0, 200))}`}`);
  });
}

/** Kit 0.80.1: eine Zeile über dem Block, während eine Runde offen ist, kostet die Runde nicht mehr; Übernehmen findet den Block wieder und schreibt dorthin. */
async function punktBlockVerschoben(): Promise<void> {
  await lauf("block-verschoben-uebernehmen-trifft-block", async () => {
    await raeume();
    await stelleFixturenHer();
    const pfad = "_smoke-wanderblock.md";
    const svg = fixtur("unbenannt.svg").trimEnd();
    await oeffneNotiz(pfad, `Kopf\n\n\`\`\`svg-studio\n${svg}\n\`\`\`\n\nEnde\n`, "preview", "tab");
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block > .svg-studio-edit")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Blockknopf nicht klickbar");
    if ((await warteSnap((x) => (x.target ?? "").includes("_smoke-wanderblock"), 8000)) === null) throw new Vorbedingung("Das Panel öffnete nicht auf dem Block");
    if ((await warteSnap((x) => x.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung("Keine Karte „ohne Namen“ am Block");
    if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
    const runde = await warteSnap((x) => x.rounds === 1, 8000);
    // Der Nutzer tippt über dem Block eine Zeile, die Runde steht noch offen.
    await cdp.evaluate(`const f = app.vault.getAbstractFileByPath(${q(pfad)}); await app.vault.modify(f, "Neue Zeile oben\\n\\n" + await app.vault.read(f)); return true;`);
    await sleep(600);
    const r = await uebernimm();
    const text = (await liesDatei(pfad)) ?? "";
    const ids = (text.match(/ id="[^"]*"/g) ?? []).length;
    const gut = runde !== null && r.ok && text.startsWith("Neue Zeile oben") && (text.match(/```svg-studio/g) ?? []).length === 1 && ids === 3 && text.includes("Ende");
    record("block-verschoben-uebernehmen-trifft-block", gut, `Runde ${q(runde?.labels)} · Zeile über dem Block eingefügt · Übernehmen ${r.ok ? "ok" : `Fehler ${q(r.snap.status)}`} · Notiz beginnt mit der neuen Zeile: ${text.startsWith("Neue Zeile oben")} · ein Block: ${(text.match(/```svg-studio/g) ?? []).length === 1} · ${ids} ids im Block`);
  });
}

/** Kit 0.93.0 (`panel-accept` über `note-edit`), am echten Obsidian: eine Notiz mit CRLF auf der Platte ist im Quellmodus offen. Übernehmen schreibt dann im Editor (Strg+Z wirkt, der Editor
 *  hält LF) und meldet die Notiz nicht fälschlich als geändert; hat der Nutzer nach dem Öffnen des Panels in den Block getippt (ungespeichert), verweigert es und lässt das Getippte stehen. */
async function punktQuellmodusCrlf(): Promise<void> {
  const NAMEN: Name[] = ["c4h-quellmodus-crlf-uebernehmen", "c4h-quellmodus-crlf-strg-z", "c4h-quellmodus-weitergetippt-verweigert"];
  if (!gewaehlt(...NAMEN)) return;
  const pfad = "_smoke-crlf.md";
  /** Notiz mit CRLF auf der Platte, Panel über den Blockknopf (Vorschau-Blatt), danach dieselbe Notiz im Quellmodus in einem zweiten Blatt; Runde „Namen vergeben“ liegt offen. */
  const vorbereiten = async (): Promise<{ vorEditor: string; vorPlatte: string }> => {
    await raeume();
    await stelleFixturenHer();
    const svg = fixtur("unbenannt.svg").trimEnd();
    const crlf = `Kopf\n\n\`\`\`svg-studio\n${svg}\n\`\`\`\n\nEnde\n`.replace(/\r?\n/g, "\r\n");
    await oeffneNotiz(pfad, crlf, "preview", "tab");
    const platte = (await liesDatei(pfad)) ?? "";
    if (!platte.includes("\r\n")) throw new Vorbedingung("Die Fixtur hat auf der Platte kein CRLF (Obsidian hat beim Anlegen normalisiert)");
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block > .svg-studio-edit")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Blockknopf nicht klickbar");
    if ((await warteSnap((x) => (x.target ?? "").includes("_smoke-crlf"), 8000)) === null) throw new Vorbedingung("Das Panel öffnete nicht auf dem Block");
    if ((await warteSnap((x) => x.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung("Keine Karte „ohne Namen“ am Block");
    if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
    if ((await warteSnap((x) => x.rounds === 1, 8000)) === null) throw new Vorbedingung("Keine Runde „Namen vergeben“");
    await cdp.evaluate(`
      const f = app.vault.getAbstractFileByPath(${q(pfad)});
      const leaf = app.workspace.getLeaf("split", "vertical");
      await leaf.openFile(f, { state: { mode: "source" } });
      return true;
    `);
    const offen = await pollUntil(cdp, `const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(pfad)} && x.view.getMode() === "source" && x.view.editor); return l ? true : null;`, 6000, 200);
    if (offen === null) throw new Vorbedingung("Die Notiz ist nicht im Quellmodus offen");
    await sleep(500);
    const vorEditor = (await notizText(pfad)) ?? "";
    if (vorEditor.includes("\r")) throw new Vorbedingung("Der Editor hält ein \\r (erwartet LF, Kit-Messung P5 gilt hier nicht)");
    return { vorEditor, vorPlatte: (await liesDatei(pfad)) ?? "" };
  };
  const ids = (t: string | null): number => ((t ?? "").match(/ id="[^"]*"/g) ?? []).length;
  const bloecke = (t: string | null): number => ((t ?? "").match(/```svg-studio/g) ?? []).length;

  // 1 und 2: Übernehmen im Editor, dann Strg+Z.
  let st: { vorEditor: string; vorPlatte: string } | null = null;
  let fehler: string | null = null;
  let r: { ok: boolean; snap: Snap } | null = null;
  try {
    st = await vorbereiten();
    r = await uebernimm();
  } catch (e) {
    fehler = fehlerText(e);
  }
  await sleep(400);
  const nachEditor = await notizText(pfad);
  // Obsidian speichert den Editor verzögert: bis zu 5 s auf die Platte warten, dann gilt der Stand (nur Auskunft, die Platte ist nicht der Gegenstand der Punkte).
  const platteGespeichert = await pollUntil(cdp, `const f = app.vault.getAbstractFileByPath(${q(pfad)}); const t = f ? await app.vault.read(f) : ""; return (t.match(/ id="[^"]*"/g) || []).length === 3 ? t : null;`, 5000, 250).catch(() => null);
  await lauf("c4h-quellmodus-crlf-uebernehmen", async () => {
    if (fehler !== null || r === null || st === null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    // Der Editorweg speichert LF (gemessen an Obsidian 1.15.1); der Vault-Weg (`vault.process`) ließ die CRLF der Platte stehen (Gegenprobe mit gesperrtem Editorweg, 2026-11-15).
    const platteLf = platteGespeichert !== null && !String(platteGespeichert).includes("\r");
    const gut = r.ok && ids(nachEditor) === 3 && bloecke(nachEditor) === 1 && (nachEditor ?? "").includes("Ende") && !(nachEditor ?? "").includes("\r") && !/changed/i.test(r.snap.status ?? "") && platteLf;
    record("c4h-quellmodus-crlf-uebernehmen", gut,
      `Übernehmen ${r.ok ? "ok" : `Fehler ${q(r.snap.status)}`} · Editor danach: ${ids(nachEditor)} ids, ${bloecke(nachEditor)} Block, ohne \\r: ${!(nachEditor ?? "").includes("\r")} · Platte vorher mit CRLF: ${st.vorPlatte.includes("\r\n")} · Platte nach dem Speichern ${platteGespeichert === null ? "bis 5 s nicht nachgezogen" : `trägt die ids, enthält \\r: ${String(platteGespeichert).includes("\r")}`}`);
  });
  await lauf("c4h-quellmodus-crlf-strg-z", async () => {
    if (fehler !== null || r === null || st === null || !r.ok) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler ?? q(r?.snap.status)}`);
    await cdp.evaluate(`const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(pfad)} && x.view.getMode() === "source"); app.workspace.setActiveLeaf(l, { focus: true }); l.view.editor.undo(); return true;`);
    await sleep(400);
    const nachUndo = await notizText(pfad);
    record("c4h-quellmodus-crlf-strg-z", nachUndo === st.vorEditor && ids(nachEditor) === 3,
      `Übernehmen schrieb im Editor (${ids(nachEditor)} ids vorher) · ein Rückgängig-Schritt (editor.undo) ${nachUndo === st.vorEditor ? "stellt den Stand vor dem Übernehmen wieder her" : `lässt die Notiz anders: ${q(nachUndo?.slice(0, 160))}`}`);
  });

  // 3: nach dem Öffnen des Panels in den Block getippt (ungespeichert), dann Übernehmen: verweigert, das Getippte bleibt.
  let fehler3: string | null = null;
  let r3: { ok: boolean; snap: Snap } | null = null;
  let getippt = "";
  try {
    await vorbereiten();
    // Tippen und Klick in EINEM Zug: Obsidian speichert den Editor verzögert, die Platte trägt das Getippte dann noch nicht (sonst läse auch der Vault-Weg die Änderung).
    getippt = (await cdp.evaluate<string>(`
      const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(pfad)} && x.view.getMode() === "source");
      const ed = l.view.editor; const v = ed.getValue(); const i = v.indexOf("</svg>");
      const knopf = document.querySelector(".okit-prompt-panel-accept");
      if (i < 0 || !knopf) return "";
      ed.replaceRange("<!-- getippt -->", ed.offsetToPos(i));
      const text = ed.getValue();
      knopf.click();
      return text;
    `)) ?? "";
    if (getippt === "") throw new Vorbedingung("Im Editor ließ sich nichts tippen (kein </svg> oder kein Übernehmen-Knopf)");
    const s3 = await warteSnap((x) => x.rounds === 0 || (x.statusClass.includes("is-error") && !x.running && x.acceptDisabled === false), 20000);
    if (s3 === null) throw new Vorbedingung(`Übernehmen endete nicht (Status: ${(await snap())?.status ?? "kein Panel"})`);
    r3 = { ok: s3.rounds === 0, snap: s3 };
  } catch (e) {
    fehler3 = fehlerText(e);
  }
  await sleep(400);
  const nach3 = await notizText(pfad);
  await lauf("c4h-quellmodus-weitergetippt-verweigert", async () => {
    if (fehler3 !== null || r3 === null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler3}`);
    const verweigert = !r3.ok && /Block changed|target changed/.test(r3.snap.status ?? "");
    record("c4h-quellmodus-weitergetippt-verweigert", verweigert && nach3 === getippt && ids(nach3) === 0,
      `Übernehmen ${r3.ok ? "ok (soll verweigert werden)" : `verweigert: ${q(r3.snap.status)}`} · das Getippte steht unverändert im Editor: ${nach3 === getippt} · keine ids geschrieben: ${ids(nach3) === 0} · Gegenprobe ohne Tippen: Punkt c4h-quellmodus-crlf-uebernehmen (schreibt im selben Aufbau)`);
  });
}

async function punktLesemodus(): Promise<void> {
  await lauf("uebernehmen-lesemodus", async () => {
    await raeume();
    await setzeAcceptAs("block");
    await oeffneNotiz("_smoke-lesen.md", "Vorher\n\nNachher\n", "preview");
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN, ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const b = await uebernimm();
    await sleep(300);
    const nachB = (await notizText("_smoke-lesen.md")) ?? "";
    const blockOk = b.ok && nachB.trimEnd().endsWith("```") && nachB.includes("```svg-studio") && /end of the note/.test(b.snap.status ?? "");
    await setzeAcceptAs("file");
    if (!(await klick(`document.querySelector(".okit-prompt-panel-new")`))) throw new Vorbedingung("„New“ nicht klickbar");
    await warteSnap((s) => s.rounds === 0);
    await frage("Grundriss zweiter Versuch");
    const vor = await anhaenge();
    const f = await uebernimm();
    await sleep(300);
    const neu = (await anhaenge()).filter((p) => !vor.includes(p));
    const name = neu[0]?.split("/").pop() ?? "";
    const nachF = (await notizText("_smoke-lesen.md")) ?? "";
    const dateiOk = f.ok && neu.length === 1 && nachF.trimEnd().endsWith(`![[${name}]]`) && /end of the note/.test(f.snap.status ?? "");
    record("uebernehmen-lesemodus", blockOk && dateiOk, `Block: ${q(b.snap.status)} (Notiz endet auf dem Zaun: ${nachB.trimEnd().endsWith("```")}) · Datei: ${q(f.snap.status)} (neue Datei ${q(neu)}, Verweis am Ende: ${nachF.trimEnd().endsWith(`![[${name}]]`)}) — Prüfpunkt C4 (b), beide Wege`);
  });
}

async function punktSperre(): Promise<void> {
  await lauf("c4c-sperre-ohne-notiz", async () => {
    await raeume();
    await setzeAcceptAs("block");
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const ohne = await warteSnap((s) => s.acceptDisabled === true && /needs an open note/.test(s.hint ?? ""), 3000);
    await oeffneNotiz("_smoke-sperre.md", "Eine Notiz.\n", "source");
    const mit = await warteSnap((s) => s.acceptDisabled === false && (s.hint ?? "") === "", 4000);
    await schliesseNotizen();
    const wieder = await warteSnap((s) => s.acceptDisabled === true && /needs an open note/.test(s.hint ?? ""), 4000);
    record("c4c-sperre-ohne-notiz", ohne !== null && mit !== null && wieder !== null,
      `ohne Notiz gesperrt mit Grund: ${ohne !== null} (${q(ohne?.hint)}) · mit Notiz frei: ${mit !== null} · Notiz zu, wieder gesperrt: ${wieder !== null}`);
  });
}

/** K9 (Auftrags-Fenster-Rahmen): ein neues SVG hat zwei Knöpfe statt des Dialogs; der gespeicherte Wert „ask“ gilt als „file“ und fragt nicht mehr. */
async function punktZweiKnoepfe(): Promise<void> {
  const knoepfe = (): Promise<{ text: string; disabled: boolean; cta: boolean; beschrieben: boolean }[]> =>
    cdp.evaluate(`return Array.from(document.querySelectorAll(".okit-prompt-panel-accept")).map((b) => ({ text: (b.textContent || "").trim(), disabled: b.disabled, cta: b.classList.contains("mod-cta"), beschrieben: b.hasAttribute("aria-describedby") }));`);
  await lauf("k9-zwei-knoepfe", async () => {
    await raeume();
    await setzeAcceptAs("ask"); // Altwert aus 0.1.5 und früher
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const ohne = await knoepfe();
    // Der Grund steht beim gesperrten zweiten Knopf: den ganzen Hinweisbereich lesen, nicht nur den ersten Hinweis.
    const hint = await cdp.evaluate<string>(`return (document.querySelector(".okit-prompt-panel-accept-hints") || {}).textContent || "";`);
    await oeffneNotiz("_smoke-knoepfe.md", "Eine Notiz.\n", "source");
    await setzeCursor("_smoke-knoepfe.md", 0);
    const mit = await warteSnap((s) => s.acceptDisabled === false && (s.hint ?? "") === "", 5000);
    const beide = await knoepfe();
    const zweiOhne = ohne.length === 2 && /file/i.test(ohne[0]!.text) && ohne[0]!.cta && !ohne[0]!.disabled && /block/i.test(ohne[1]!.text) && ohne[1]!.disabled && ohne[1]!.beschrieben && /needs an open note/.test(hint);
    const zweiMit = beide.length === 2 && beide.every((k) => !k.disabled);
    // „Als Block“ schreibt ohne jeden Dialog.
    const klickBlock = await klick(`Array.from(document.querySelectorAll(".okit-prompt-panel-accept")).find((b) => /block/i.test(b.textContent || ""))`);
    const nach = await warteSnap((x) => x.rounds === 0, 15000);
    const dialog = await warteDialog(400);
    const notiz = (await notizText("_smoke-knoepfe.md")) ?? "";
    const blockGeschrieben = klickBlock && nach !== null && notiz.includes("```svg-studio") && dialog === null;
    // Einstellung „block“: der Hauptknopf wechselt.
    await setzeAcceptAs("block");
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage("Grundriss für den Hauptknopf");
    const haupt = await knoepfe();
    const hauptBlock = haupt.length === 2 && /block/i.test(haupt[0]!.text) && haupt[0]!.cta && /file/i.test(haupt[1]!.text);
    await setzeAcceptAs("file");
    record("k9-zwei-knoepfe", zweiOhne && zweiMit && blockGeschrieben && hauptBlock && mit !== null,
      `ohne Notiz: ${q(ohne)} · Grund ${q(hint)} · mit Notiz: ${q(beide)} · „Als Block“ ohne Dialog geschrieben: ${blockGeschrieben} (Dialog ${q(dialog?.title)}) · Einstellung block, Hauptknopf: ${q(haupt.map((k) => k.text))}`);
  });
}

/** K9: Block in einer Notiz ersetzen legt VOR dem Schreiben einen Schnappschuss der ganzen Notiz an (früher nur beim Dateiweg). */
async function punktSchnappschussBlock(): Promise<void> {
  await lauf("k9-schnappschuss-block", async () => {
    await raeume();
    await stelleFixturenHer();
    await loescheSchnappschuesse();
    const pfad = "_smoke-blocksnap.md";
    const svg = fixtur("unbenannt.svg").trimEnd();
    const alt = `Kopf\n\n\`\`\`svg-studio\n${svg}\n\`\`\`\n\nEnde\n`;
    await oeffneNotiz(pfad, alt, "preview", "tab");
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block > .svg-studio-edit")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Blockknopf nicht klickbar");
    if ((await warteSnap((x) => (x.target ?? "").includes("_smoke-blocksnap"), 8000)) === null) throw new Vorbedingung("Das Panel öffnete nicht auf dem Block");
    if ((await warteSnap((x) => x.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung("Keine Karte „ohne Namen“ am Block");
    if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
    if ((await warteSnap((x) => x.rounds === 1, 8000)) === null) throw new Vorbedingung("Keine Runde");
    const r = await uebernimm();
    const neu = (await liesDatei(pfad)) ?? "";
    const wurzel = await schnappschussWurzel();
    const liste = await cdp.evaluate<string[]>(`
      const d = ${q(`${wurzel}/by-file/${pfad}`)};
      if (!(await app.vault.adapter.exists(d))) return [];
      return (await app.vault.adapter.list(d)).files.map((f) => f.split("/").pop());
    `);
    const kopie = liste.length === 0 ? null : await cdp.evaluate<string | null>(`const p = ${q(`${wurzel}/by-file/${pfad}/`)} + ${q([...liste].sort().at(-1) ?? "")}; return (await app.vault.adapter.exists(p)) ? await app.vault.adapter.read(p) : null;`);
    const geschrieben = r.ok && (neu.match(/ id="[^"]*"/g) ?? []).length === 3;
    record("k9-schnappschuss-block", geschrieben && liste.length === 1 && kopie === alt,
      `Übernehmen ${r.ok ? "ok" : `Fehler ${q(r.snap.status)}`} · Block geschrieben (3 ids): ${geschrieben} · Schnappschüsse ${q(liste)} · trägt die ganze alte Notiz: ${kopie === alt}`);
    await loescheSchnappschuesse();
  });
}

/** K9, Gegenprobe zu Befund 3 für `slots.notices`: der Editor ist das aktive Blatt, der Klick auf den Hinweis-Knopf („Namen vergeben“) im Panel aktiviert das Panel-Blatt. Zeichnet der Rahmen die Hinweise dabei neu, geht der Klick verloren. */
async function punktHinweisKnopfAusDemEditor(): Promise<void> {
  await lauf("k9-hinweis-knopf-aus-dem-editor", async () => {
    await raeume();
    await stelleFixturenHer();
    const pfad = "_smoke-hinweis.md";
    const svg = fixtur("unbenannt.svg").trimEnd();
    await oeffneNotiz(pfad, `Kopf\n\n\`\`\`svg-studio\n${svg}\n\`\`\`\n\nEnde\n`, "preview", "tab");
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-block > .svg-studio-edit")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Blockknopf nicht klickbar");
    if ((await warteSnap((x) => x.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung("Keine Karte „ohne Namen“ am Block");
    // Den Editor (die Notiz) zum aktiven Blatt machen, dann erst auf den Hinweis-Knopf im Panel klicken.
    await cdp.evaluate(`const l = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(pfad)}); app.workspace.setActiveLeaf(l, { focus: true }); return true;`);
    await sleep(400);
    const aktivVorher = await cdp.evaluate<string>(`return app.workspace.activeLeaf ? app.workspace.activeLeaf.view.getViewType() : "";`);
    await cdp.evaluate(`window.__acc = []; if (!window.__accL) { window.__accL = true; document.addEventListener("click", (e) => { window.__acc.push((e.target && e.target.className ? String(e.target.className) : String(e.target && e.target.tagName)).slice(0, 80)); }, true); } return true;`);
    // Die Falle: Obsidian aktiviert das Blatt beim `mousedown`, das Plugin (active-leaf-change) und der Halter bieten dasselbe Ziel erneut an. Bei einem Rahmen, der die Hinweise dabei
    // neu zeichnet, ersetzt das den Knopf zwischen `mousedown` und `mouseup`, und der Klick geht verloren. Der Hörer stellt genau diese Lage her (einmalig, im Fang, vor dem Knopf).
    const vorOffer = await cdp.evaluate<number>(`
      const pl = app.plugins.plugins[${q(PLUGIN_ID)}];
      window.__offers = 0;
      const ziel = pl.host.session().target;
      pl.host.offer(ziel); window.__offers++;   // zwischen Aktivierung und Klick: dasselbe Ziel noch einmal
      const h = (e) => {
        if (!e.target || !e.target.closest || !e.target.closest(".svg-studio-notice")) return;
        document.removeEventListener("mousedown", h, true);
        const leaf = app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(pfad)});
        pl.host.offer(pl.host.session().target); window.__offers++;
        app.workspace.trigger("active-leaf-change", leaf);
        window.__offers++;
      };
      document.addEventListener("mousedown", h, true);
      return window.__offers;`);
    // Erst den (neu gezeichneten) Knopf abwarten, dann merken: nach dem Klick zeigt `isConnected`, ob der Rahmen ihn zwischen mousedown und mouseup ersetzt hat.
    const vorKnopf = (await pollUntil(cdp, `const b = document.querySelector(".svg-studio-notice button"); if (!b) return null; window.__knopf = b; return "da";`, 5000, 100)) ?? "fehlt";
    const geklickt = await klickText(".svg-studio-notice", /Assign names/);
    const runde = await warteSnap((x) => x.rounds === 1, 8000);
    const klicks = await cdp.evaluate<string>(`return JSON.stringify(window.__acc || []);`);
    const offers = await cdp.evaluate<number>(`return window.__offers || 0;`);
    const knopfBlieb = await cdp.evaluate<boolean>(`return window.__knopf ? window.__knopf.isConnected : false;`);
    record("k9-hinweis-knopf-aus-dem-editor", geklickt && runde !== null && aktivVorher === "markdown" && vorOffer === 1 && offers === 3,
      `aktives Blatt vor dem Klick: ${q(aktivVorher)} · Angebote ausgelöst (vor ${vorOffer}, gesamt ${offers}, Soll 3) · Knopf vor dem Klick ${vorKnopf}, nach dem Klick noch im Dokument: ${knopfBlieb} · Klick abgesetzt: ${geklickt} · Runde entstand: ${runde !== null} (${q(runde?.labels)}) · Klick-Ereignisse im Dokument: ${klicks}`);
  });
}

/** K9: der Lauf gehört dem Halter. Ansicht schließen im Lauf bricht nichts ab; der Eintrag der Statusleiste steht; das Wiederöffnen zeigt das Ergebnis. */
async function punktLaufUeberlebtSchliessen(): Promise<void> {
  await lauf("k9-lauf-ueberlebt-schliessen", async () => {
    await raeume();
    await setzeAcceptAs("file");
    await oeffneNeuesPanel();
    stub.antworten([{ text: ANTWORT_ERZEUGEN, takt: 150, teile: 30 }]);
    const geschlossen0 = stub.zaehler().clientGeschlossen;
    await tippe(PROMPT_ERZEUGEN);
    await klickSenden();
    if ((await warteSnap((s) => s.running, 5000)) === null) throw new Vorbedingung("Der Lauf startete nicht");
    const leisten = (): Promise<string[]> => cdp.evaluate(`return Array.from(document.querySelectorAll(".status-bar .status-bar-item")).map((e) => (e.textContent || "").trim()).filter((t) => /SVG Studio/.test(t));`);
    await cdp.evaluate(`app.workspace.detachLeavesOfType("svg-studio-panel"); return true;`);
    await sleep(500);
    const imLauf = await cdp.evaluate<boolean>(`return app.plugins.plugins[${q(PLUGIN_ID)}].host.running();`);
    const leisteLauf = await leisten();
    const fertig = await pollUntil(cdp, `return app.plugins.plugins[${q(PLUGIN_ID)}].host.running() ? null : true;`, 25000, 250);
    const leisteFertig = await leisten();
    const abgebrochen = stub.zaehler().clientGeschlossen - geschlossen0;
    await cdp.evaluate(`await app.plugins.plugins[${q(PLUGIN_ID)}].openPanel(); return true;`);
    const da = await warteSnap((s) => s.rounds === 1, 8000);
    const leisteWeg = await leisten();
    record("k9-lauf-ueberlebt-schliessen", imLauf && /running/i.test(leisteLauf.join("|")) && fertig !== null && abgebrochen === 0 && da !== null && /result waiting/i.test(leisteFertig.join("|")) && leisteWeg.length === 0,
      `nach dem Schließen läuft der Lauf: ${imLauf} · Statusleiste im Lauf ${q(leisteLauf)} · Lauf endete ohne Ansicht: ${fertig !== null} · vom Client abgebrochen: ${abgebrochen} · Statusleiste danach ${q(leisteFertig)} · Wiederöffnen zeigt die Runde: ${da !== null} · Eintrag danach weg: ${leisteWeg.length === 0}`);
  });
}

/** Eine .svg-Datei im Panel öffnen, über den Befehl „Edit SVG“ (aktive Datei). */
async function oeffneDateiImPanel(path: string): Promise<Snap> {
  await cdp.evaluate(`
    const f = app.vault.getAbstractFileByPath(${q(path)});
    const leaf = app.workspace.getMostRecentLeaf(app.workspace.rootSplit) || app.workspace.getLeaf(true);
    await leaf.openFile(f);
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;
  `);
  await sleep(500);
  await cdp.evaluate(`app.commands.executeCommandById("${PLUGIN_ID}:edit-svg"); return true;`);
  const name = path.split("/").pop() ?? path;
  const s = await warteSnap((x) => (x.target ?? "").includes(name), 8000);
  if (s === null) throw new Vorbedingung(`„Edit SVG“ öffnete das Panel nicht auf ${path}`);
  return s;
}

async function punktBestand(): Promise<void> {
  // Zugleich der Plan-Punkt „editor-angaben-entfernen“ (E4, D3 Schritt 1): derselbe Weg, deshalb nicht umbenannt und nicht doppelt gezählt.
  await lauf("c4f-editor-angaben-entfernen", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("inkscape.svg");
    const mitKarte = await warteSnap((s) => s.notices.some((n) => /editor data/i.test(n.text)), 8000);
    if (mitKarte === null) throw new Vorbedingung(`Keine Karte „Editor-Angaben“ (Karten: ${q((await snap())?.notices)})`);
    await nimmBilder("bestand").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
    if (!(await klickText(".svg-studio-notice", /Remove editor data/))) throw new Vorbedingung("Knopf „Remove editor data“ nicht klickbar");
    const runde = await warteSnap((s) => s.rounds === 1, 8000);
    const r = await uebernimm();
    const text = (await liesDatei("inkscape.svg")) ?? "";
    const danach = await warteSnap((s) => s.notices.length === 0, 6000);
    record("c4f-editor-angaben-entfernen",
      runde !== null && r.ok && !/inkscape:|sodipodi:/.test(text) && text.includes('id="mond"') && danach !== null,
      `Karten vorher ${q(mitKarte.notices.map((n) => n.button))} · Runde ${q(runde?.labels)} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · Datei ohne inkscape:/sodipodi: ${!/inkscape:|sodipodi:/.test(text)} · danach keine Karte mehr: ${danach !== null}`);
  });
  await lauf("c4f-namen-vergeben", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("unbenannt.svg");
    const karte = await warteSnap((s) => s.notices.some((n) => /no name/i.test(n.text)), 8000);
    if (karte === null) throw new Vorbedingung(`Keine Karte „ohne Namen“ (Karten: ${q((await snap())?.notices)})`);
    if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
    const runde = await warteSnap((s) => s.rounds === 1, 8000);
    const r = await uebernimm();
    const text = (await liesDatei("unbenannt.svg")) ?? "";
    const ids = (text.match(/ id="[^"]*"/g) ?? []).length;
    const byteTreu = text.replace(/ id="[^"]*"/g, "") === fixtur("unbenannt.svg");
    record("c4f-namen-vergeben", runde !== null && r.ok && ids === 3 && byteTreu, `Karte ${q(karte.notices.map((n) => n.text))} · Runde ${q(runde?.labels)} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · ${ids} ids in der Datei · ohne die neuen ids Byte für Byte der Ausgang: ${byteTreu}`);
  });
  // C4 Punkt 7: die Datei ändert sich zwischen Hinweis und Klick; Übernehmen rechnet gegen den Text von jetzt, die Handänderung bleibt.
  await lauf("c4f-namen-vergeben-datei-geaendert", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("unbenannt.svg");
    if ((await warteSnap((s) => s.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung("Keine Karte „ohne Namen“");
    const geaendert = fixtur("unbenannt.svg").replace("</svg>", '<rect x="1" y="1" width="3" height="3"/>\n</svg>');
    await schreibe("unbenannt.svg", geaendert);
    await sleep(800);
    if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
    const runde = await warteSnap((s) => s.rounds === 1, 8000);
    const r = await uebernimm();
    const text = (await liesDatei("unbenannt.svg")) ?? "";
    const ids = (text.match(/ id="[^"]*"/g) ?? []).length;
    const byteTreu = text.replace(/ id="[^"]*"/g, "") === geaendert;
    record("c4f-namen-vergeben-datei-geaendert", runde !== null && r.ok && ids === 4 && byteTreu, `Runde ${q(runde?.labels)} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · ${ids} ids · ohne die neuen ids Byte für Byte der geänderte Stand: ${byteTreu}`);
  });
  // Ändern an einem Stand ohne Namen: erst eine Regel-Runde „Namen vergeben“, dann die Änderungsrunde. Fehlt die Runde, ist der Punkt rot (deshalb nicht `frage`, das bräche mit „nichts gemessen“ ab).
  await lauf("w50-aendern-vergibt-namen-selbst", async () => {
    await raeume();
    await stelleFixturenHer();
    try {
      const ausgang = fixtur("unbenannt.svg");
      const antwort = mit(ausgang, ["<rect ", `<rect id="rect-1" `], ["<circle ", `<circle id="circle-1" `], [`r="8" fill="#8b7355"`, `r="8" fill="#8b0000"`], ["<line ", `<line id="line-1" `]);
      await oeffneDateiImPanel("unbenannt.svg");
      stub.antworten([antwort]);
      await tippe("Färbe den Kreis dunkelrot.");
      await klickSenden();
      const ende = await warteSnap((s) => s.rounds >= 2 || (s.statusClass.includes("is-error") && !s.running), 20000);
      const s = ende ?? (await snap());
      const chats = chatAnfragen();
      const anfrage = chats[0] ? nachrichten(chats[0]).at(-1)?.content ?? "" : "";
      // Nur das SVG der Anfrage zählt; Wurzel, style, title und desc brauchen keinen Namen.
      const bild = /<svg[\s\S]*<\/svg>/.exec(anfrage)?.[0] ?? "";
      const elemente = bild.match(/<(?!svg\b|style\b|title\b|desc\b)[a-zA-Z][^<>]*>/g) ?? [];
      const ohneName = elemente.filter((e) => !/\sid="[^"]+"/.test(e));
      const metas = s?.metas ?? [];
      const unveraendert = (await liesDatei("unbenannt.svg")) === ausgang;
      record("w50-aendern-vergibt-namen-selbst",
        chats.length === 1 && elemente.length === 3 && ohneName.length === 0 && s?.rounds === 2 && metas[0] === "names:rule" && s.labels[0] === "Assign names" && (metas[1] ?? "").startsWith("prompt:") && unveraendert,
        `Chat-Anfragen ${chats.length} · Bild in der Anfrage: ${elemente.length} Elemente, ohne id ${ohneName.length} · Runden ${q(s?.labels)} (${q(metas)}) · Status ${q(s?.status)} · Datei vor dem Übernehmen unverändert: ${unveraendert}`);
    } finally {
      await raeume();
    }
  });
  // Obsidian stellt in Seitenleisten das Markieren ab. Gemessen wird mitten im Lauf: der Stub schweigt nach dem ersten Stück, die Antwort bleibt stehen.
  await lauf("w50-laufende-antwort-markierbar", async () => {
    await raeume();
    await stelleFixturenHer();
    try {
      await oeffneDateiImPanel("probe.svg");
      const anfang = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60">`;
      stub.antworten([{ stuecke: [anfang, "</svg>"], haengtNach: 1 }]);
      await tippe(PROMPT_VERFEINERN);
      await klickSenden();
      const gelesen = await pollUntil<{ wahl: string; seitenleiste: boolean; text: string }>(cdp, `
        const b = document.querySelector(".svg-studio-panel .okit-prompt-panel-stream .okit-stream-body");
        if (!b || !(b.textContent || "").includes("<svg") || b.getBoundingClientRect().height === 0) return null;
        return { wahl: getComputedStyle(b).userSelect, seitenleiste: Boolean(b.closest(".mod-right-split, .mod-left-split")), text: (b.textContent || "").slice(0, 60) };`, 15000, 200);
      if (gelesen === null) throw new Vorbedingung(`Keine laufende Antwort im Auftrags-Fenster (Status ${q((await snap())?.status)})`);
      if (!gelesen.seitenleiste) throw new Vorbedingung("Das Auftrags-Fenster liegt nicht in einer Seitenleiste");
      record("w50-laufende-antwort-markierbar", gelesen.wahl === "text", `userSelect des Antwortbereichs: ${q(gelesen.wahl)} (soll "text") · in der Seitenleiste · Antwort ${q(gelesen.text)}`);
    } finally {
      stub.trenneAlle();
      await raeume();
    }
  });
  await lauf("c4f-reparieren", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("kaputt.svg");
    const karte = await warteSnap((s) => s.notices.some((n) => /can't be used/i.test(n.text)), 8000);
    if (karte === null) throw new Vorbedingung(`Keine Karte „unbrauchbar“ (Karten: ${q((await snap())?.notices)})`);
    stub.antworten([ANTWORT_REPARATUR]);
    if (!(await klickText(".svg-studio-notice", /^Repair$/))) throw new Vorbedingung("Knopf „Repair“ nicht klickbar");
    const runde = await warteSnap((s) => s.rounds === 1, 20000);
    const chats = chatAnfragen();
    const frageText = chats[0] ? nachrichten(chats[0]).at(-1)?.content ?? "" : "";
    const vergleich = await cdp.evaluate<{ zellen: string[]; bilder: number }>(`const z = Array.from(document.querySelectorAll(".okit-prompt-panel-changes .svg-studio-compare-cell")); return { zellen: z.map((c) => (c.querySelector(".svg-studio-compare-label") || {}).textContent || ""), bilder: z.filter((c) => { const s = c.querySelector(".svg-studio-stage"); return s && s.shadowRoot && s.shadowRoot.querySelector("svg"); }).length };`);
    const r = await uebernimm();
    const text = (await liesDatei("kaputt.svg")) ?? "";
    const wohlgeformt = await cdp.evaluate<boolean>(`return !new DOMParser().parseFromString(${q(text)}, "image/svg+xml").querySelector("parsererror");`);
    record("c4f-reparieren",
      runde !== null && vergleich.zellen.length === 2 && vergleich.bilder >= 1 && r.ok && wohlgeformt && text.includes('id="punkt"') && frageText.includes("nicht wohlgeformt") && frageText.includes('id="kasten"'),
      `Karte ${q(karte.notices.map((n) => n.text))} · Runde ${q(runde?.labels)} · Vorher/Nachher ${q(vergleich)} · Anfrage an den Stub nennt das Parserproblem: ${frageText.includes("nicht wohlgeformt")} und enthält den kaputten Text: ${frageText.includes('id="kasten"')} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · Datei danach wohlgeformt: ${wohlgeformt}`);
  });
}

async function punktNichtzeichen(): Promise<void> {
  await lauf("c4g-nichtzeichen-im-attribut", async () => {
    await raeume();
    const svg = (z: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect id="a" data-x="a${z}b" x="1" y="1" width="8" height="8"/></svg>`;
    const FFFE = String.fromCharCode(0xfffe);
    const FFFF = String.fromCharCode(0xffff);
    const body = `Zwei Blöcke mit Nichtzeichen im Attribut.\n\n\`\`\`svg-studio\n${svg(FFFE)}\n\`\`\`\n\n\`\`\`svg-studio\n${svg(FFFF)}\n\`\`\`\n`;
    await oeffneNotiz("_smoke-nichtzeichen.md", body, "preview");
    const r = await pollUntil<{ fehler: number; bilder: number }>(cdp, `
      ${SICHTBAR}
      const fehler = Array.from(document.querySelectorAll(".markdown-preview-view .svg-studio-error")).filter(vis).length;
      const bilder = Array.from(document.querySelectorAll(".markdown-preview-view img.svg-studio-img")).filter(vis).length;
      return fehler + bilder >= 2 ? { fehler, bilder } : null;
    `, 8000, 250);
    const parser = await cdp.evaluate<boolean[]>(`return [${q(svg(FFFE))}, ${q(svg(FFFF))}].map((t) => !!new DOMParser().parseFromString(t, "image/svg+xml").querySelector("parsererror"));`);
    record("c4g-nichtzeichen-im-attribut", r !== null && r.fehler === 2 && r.bilder === 0 && parser.every(Boolean),
      `Blöcke mit U+FFFE und U+FFFF: ${r?.fehler ?? "?"} Fehlerkästen, ${r?.bilder ?? "?"} Bilder · der Parser des Fensters lehnt beide ab: ${q(parser)}`);
  });
}

async function punktSchliessen(): Promise<void> {
  await lauf("schliessen-mit-offener-runde", async () => {
    await raeume();
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    await cdp.evaluate(`for (const l of app.workspace.getLeavesOfType(${q(VIEW_TYPE)})) l.detach(); return true;`);
    const d1 = await warteDialog(5000);
    const gesehen = d1 !== null && d1.paras.some((p) => /unapplied round/.test(p)) && d1.buttons.some((b) => /keep/i.test(b)) && d1.buttons.some((b) => /discard/i.test(b));
    if (d1 !== null) await dialogKlick(/keep/i);
    await sleep(500);
    const offen = await cdp.evaluate<number>(`return app.workspace.getLeavesOfType(${q(VIEW_TYPE)}).length;`);
    await oeffneNeuesPanel();
    const behalten = await warteSnap((s) => s.rounds === 1, 5000);
    await cdp.evaluate(`for (const l of app.workspace.getLeavesOfType(${q(VIEW_TYPE)})) l.detach(); return true;`);
    const d2 = await warteDialog(5000);
    if (d2 !== null) await dialogKlick(/discard/i);
    await sleep(500);
    await oeffneNeuesPanel();
    const verworfen = await warteSnap((s) => s.rounds === 0, 3000);
    record("schliessen-mit-offener-runde", gesehen && offen === 0 && behalten !== null && d2 !== null && verworfen !== null,
      `Blatt zu mit Runde: Dialog ${q(d1?.paras)} Knöpfe ${q(d1?.buttons)} · Behalten: Blatt weg (${offen} offen), neues Panel hat ${behalten?.rounds ?? "keine"} Runde wieder · erneut zu, Verwerfen: Dialog ${d2 !== null}, neues Panel mit ${verworfen?.rounds ?? "?"} Runden`);
  });
}

const VERZOEGERE = (ms: number): string => `const orig = app.vault.create.bind(app.vault); app.vault.create = async (...a) => { await new Promise((r) => setTimeout(r, ${ms})); return orig(...a); }; return true;`;

async function punktRandfaelle(): Promise<void> {
  await lauf("rest10a-behalten-waehrend-uebernehmen", async () => {
    await raeume();
    await oeffneNotiz("_smoke-rand.md", "Vorher\n\nNachher\n", "source");
    await setzeCursor("_smoke-rand.md", 2);
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    await cdp.evaluate(VERZOEGERE(2500));
    let dialogGekommen = false;
    try {
      await klick(`document.querySelector(".okit-prompt-panel-accept")`);
      await sleep(500);
      await cdp.evaluate(`for (const l of app.workspace.getLeavesOfType(${q(VIEW_TYPE)})) l.detach(); return true;`);
      // Zulässig sind zwei Ausgänge: der Dialog kommt (alte Runden noch da) und „Behalten“ wird gewählt, oder Schließen wartet das Schreiben ab und fragt nicht mehr
      // (Runden dann leer). Falsch ist nur die zweite Datei danach.
      const d = await warteDialog(4000);
      dialogGekommen = d !== null;
      if (d !== null) await dialogKlick(/keep/i);
      await sleep(3500);
    } finally {
      await cdp.evaluate(`delete app.vault.create; return true;`);
    }
    const erste = await anhaenge();
    await oeffneNeuesPanel();
    const s = await warteSnap((x) => x.target !== null, 4000);
    const rundenDa = (s?.rounds ?? 0) > 0;
    if (rundenDa) {
      await uebernimm().catch(() => undefined);
      await sleep(1000);
    }
    const zweite = await anhaenge();
    record("rest10a-behalten-waehrend-uebernehmen", erste.length === 1 && zweite.length === 1,
      `nach dem ersten Übernehmen (während des Schreibens „Behalten“): ${erste.length} Datei ${q(erste)} · Schließen-Dialog ${dialogGekommen ? "kam (Keep gewählt)" : "kam nicht (Schließen wartete das Schreiben ab)"} · neues Panel zeigt ${s?.rounds ?? "?"} Runde(n) · nach erneutem Übernehmen ${zweite.length} Dateien ${q(zweite)} (erwartet: genau eine)`);
  });
  await lauf("rest10b-angebotenes-ziel-waehrend-uebernehmen", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneNotiz("_smoke-rand2.md", "Vorher\n\nNachher\n", "source");
    await oeffneNotiz("Einbettung.md", fixtur("Einbettung.md"), "preview", "split").catch(() => undefined);
    await sleep(500);
    await cdp.evaluate(`
      const alle = []; app.workspace.iterateRootLeaves((l) => alle.push(l));
      const l = alle.find((x) => x.view.file && x.view.file.path === "_smoke-rand2.md");
      if (l) { app.workspace.setActiveLeaf(l, { focus: true }); l.view.editor.setCursor({ line: 2, ch: 0 }); }
      return true;
    `);
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .internal-embed.image-embed .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
    await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
    await cdp.evaluate(VERZOEGERE(3000));
    let nach: Snap | null = null;
    try {
      await klick(`document.querySelector(".okit-prompt-panel-accept")`);
      await sleep(500);
      if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Einbettungsknopf nicht klickbar");
      await sleep(500);
      nach = await warteSnap((x) => x.rounds === 0, 12000);
    } finally {
      await cdp.evaluate(`delete app.vault.create; return true;`);
    }
    const s = await snap();
    record("rest10b-angebotenes-ziel-waehrend-uebernehmen", nach !== null && (s?.target ?? "").includes("probe.svg"),
      `während des Schreibens auf „In SVG Studio bearbeiten“ an probe.svg geklickt; nach dem Übernehmen steht im Panel: ${q(s?.target)} (erwartet: probe.svg, nicht die eben angelegte Datei)`);
  });
}

/** Ein Lauf mit drei Änderungen auf `probe.svg` über den Stub; liefert den Zustand mit den drei Karten. */
async function dreiKarten(): Promise<Snap> {
  await raeume();
  await stelleFixturenHer();
  await oeffneProbeImPanel();
  stub.antworten([ANTWORT_MEHRERE]);
  const s = await frage(PROMPT_MEHRERE);
  if (s.cards.length !== 3) throw new Vorbedingung(`Erwartet drei Karten, das Panel zeigt ${s.cards.length}: ${q(s.cards.map((c) => c.text))}`);
  return s;
}

async function punktPruefliste(): Promise<void> {
  const ORIG = fixtur("probe.svg");
  // Ablehnen (und die Beschriftung der Karten, aus demselben Lauf).
  let fehler: string | null = null;
  let karten: Snap["cards"] = [];
  let nachAblehnen: Snap | null = null;
  let tuerVorschau: string | null = null;
  let uebernommen: { ok: boolean; snap: Snap } | null = null;
  let datei: string | null = null;
  if (gewaehlt("pruefliste-kartenbeschriftung", "pruefliste-ablehnen")) {
    try {
      const s = await dreiKarten();
      karten = s.cards;
      if (!(await klick(kartenKnopf(/tuer/, ".okit-review-reject")))) throw new Vorbedingung("Ablehnen-Knopf der Tür-Karte nicht klickbar");
      nachAblehnen = await warteSnap((x) => x.cards.some((c) => /tuer/.test(c.text) && c.cls.includes("is-rejected")), 5000);
      tuerVorschau = await vorschauAttr("tuer", "x");
      uebernommen = await uebernimm();
      datei = await liesDatei("probe.svg");
    } catch (e) {
      fehler = fehlerText(e);
    }
  }
  await lauf("pruefliste-kartenbeschriftung", async () => {
    if (fehler !== null && karten.length === 0) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    const texte = karten.map((c) => `${c.text} [alt ${c.del} → neu ${c.ins}]`);
    const karte = (re: RegExp): Snap["cards"][number] | undefined => karten.find((c) => re.test(c.text));
    const tuerK = karte(/tuer/);
    const nordK = karte(/wand-nord/);
    const suedK = karte(/wand-sued/);
    // Jede Karte nennt Element und Eigenschaft und zeigt den Wert alt → neu als gestrichenen und eingefügten Teil (Redline); Autor, Runde und Art stehen in der Kopfzeile.
    record("pruefliste-kartenbeschriftung",
      karten.length === 3 && /x/.test(tuerK?.text ?? "") && tuerK?.del === "165" && tuerK?.ins === "145" && /stroke-width/.test(nordK?.text ?? "") && nordK?.del === "2" && nordK?.ins === "6" && /stroke/.test(suedK?.text ?? "") && /8b0000/.test(suedK?.ins ?? "") && karten.every((c) => /^Model · Round 1/.test(c.text)),
      `im sichtbaren Panel: ${q(texte)}`);
  });
  await lauf("pruefliste-ablehnen", async () => {
    if (fehler !== null) throw new Vorbedingung(`Vorbereitung fehlgeschlagen: ${fehler}`);
    if (uebernommen === null || datei === null) throw new Vorbedingung("Kein Ergebnis des Übernehmens");
    // Erwartet: Nord- und Südwand geändert, die abgelehnte Tür bleibt wie im Ausgang. Bytes: der Ausgang mit genau diesen zwei Ersetzungen.
    const erwartet = mit(ORIG, NORD, SUED);
    record("pruefliste-ablehnen", uebernommen.ok && nachAblehnen !== null && tuerVorschau === "165" && datei === erwartet && datei.includes(`x="165"`) && !datei.includes(`x="145"`),
      `Karte der Tür abgelehnt: ${nachAblehnen !== null} · Vorschau danach Tür x=${q(tuerVorschau)} · Übernehmen ${uebernommen.ok ? "ok" : q(uebernommen.snap.status)} · Datei = Ausgang mit nur Nord- und Südwand geändert, byte-gleich: ${datei === erwartet} (Tür x=165 steht noch: ${datei.includes(`x="165"`)})`);
  });

  // Annehmen (die Gegenprobe zu Ablehnen: ohne Ablehnen steht die Änderung drin) und die Bilder der Prüfliste.
  await lauf("pruefliste-annehmen", async () => {
    const s = await dreiKarten();
    await nimmBilder("pruefliste").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
    if (!(await klick(`document.querySelector(".okit-prompt-panel-changes .okit-review-accept-all")`))) throw new Vorbedingung("„Accept all“ nicht klickbar");
    const alle = await warteSnap((x) => x.cards.length === 3 && x.cards.every((c) => c.cls.includes("is-accepted")), 5000);
    const tuer = await vorschauAttr("tuer", "x");
    const r = await uebernimm();
    const datei2 = await liesDatei("probe.svg");
    const erwartet = mit(ORIG, TUER, NORD, SUED);
    record("pruefliste-annehmen", alle !== null && tuer === "145" && r.ok && datei2 === erwartet,
      `drei Karten (${s.cards.length}) alle angenommen: ${alle !== null} · Vorschau Tür x=${q(tuer)} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · Datei = Ausgang mit allen drei Änderungen, byte-gleich: ${datei2 === erwartet}`);
  });

  // Kommentar.
  await lauf("pruefliste-kommentar", async () => {
    await dreiKarten();
    stub.antworten([ANTWORT_MEHRERE, ANTWORT_OSTWAND]);
    if (!(await klick(kartenKnopf(/tuer/, ".okit-review-comment")))) throw new Vorbedingung("Kommentar-Taste der Tür-Karte nicht klickbar");
    const feld = await pollUntil<{ tag: string; titel: string }>(cdp, `const f = document.querySelector(".modal-container .okit-prompt-field"); if (!f) return null; const m = f.closest(".modal"); return { tag: f.tagName, titel: ((m.querySelector(".modal-title") || {}).textContent || "").trim() };`, 5000, 150);
    if (feld === null) throw new Vorbedingung("Der Kommentar-Dialog (promptText) kam nicht");
    await cdp.evaluate(`const f = document.querySelector(".modal-container .okit-prompt-field"); f.focus(); return true;`);
    await cdp.send("Input.insertText", { text: KOMMENTAR });
    if (!(await dialogKlick(/^OK$/))) throw new Vorbedingung("OK im Kommentar-Dialog nicht klickbar");
    const karte = await warteSnap((x) => x.cards.some((c) => /tuer/.test(c.text) && c.comment.includes(KOMMENTAR)), 5000);
    // Die nächste Verfeinern-Anfrage trägt die Rückmeldung. Stub-Antworten: die Antwort der ersten Runde ist verbraucht, es folgt die zweite.
    stub.loescheMitschnitt();
    stub.antworten([ANTWORT_OSTWAND]);
    await frage("Mach die Ostwand dicker.");
    const anfrage = chatAnfragen().at(-1);
    const letzte = anfrage ? nachrichten(anfrage).at(-1)?.content ?? "" : "";
    const tuerCard = karte?.cards.find((c) => /tuer/.test(c.text));
    record("pruefliste-kommentar",
      feld.tag === "TEXTAREA" && karte !== null && (tuerCard?.cls ?? "").includes("is-accepted") && letzte.includes("Rückmeldung zur letzten Runde") && letzte.includes(KOMMENTAR),
      `Dialog ${q(feld.titel)} als ${feld.tag} (mehrzeilig) · Karte zeigt den Kommentar: ${karte !== null} (Zustand bleibt ${q(tuerCard?.cls)}) · Anfrage ${chatAnfragen().length} an den Stub endet auf ${q(letzte.slice(-260))}`);
  });

  // Ablehnung samt Kommentar in der Folgeanfrage.
  await lauf("pruefliste-ablehnung-in-folgeanfrage", async () => {
    await dreiKarten();
    if (!(await klick(kartenKnopf(/tuer/, ".okit-review-reject")))) throw new Vorbedingung("Ablehnen-Knopf nicht klickbar");
    if ((await warteSnap((x) => x.cards.some((c) => /tuer/.test(c.text) && c.cls.includes("is-rejected")), 5000)) === null) throw new Vorbedingung("Karte nicht abgelehnt");
    if (!(await klick(kartenKnopf(/tuer/, ".okit-review-comment")))) throw new Vorbedingung("Kommentar-Taste nicht klickbar");
    if ((await pollUntil(cdp, `return document.querySelector(".modal-container .okit-prompt-field") ? true : null;`, 5000, 150)) === null) throw new Vorbedingung("Kommentar-Dialog kam nicht");
    await cdp.evaluate(`document.querySelector(".modal-container .okit-prompt-field").focus(); return true;`);
    await cdp.send("Input.insertText", { text: KOMMENTAR });
    if (!(await dialogKlick(/^OK$/))) throw new Vorbedingung("OK nicht klickbar");
    if ((await warteSnap((x) => x.cards.some((c) => c.comment.includes(KOMMENTAR)), 5000)) === null) throw new Vorbedingung("Kommentar nicht an der Karte");
    stub.loescheMitschnitt();
    stub.antworten([ANTWORT_OSTWAND]);
    await frage("Mach die Ostwand dicker.");
    const letzte = nachrichten(chatAnfragen().at(-1)!).at(-1)?.content ?? "";
    const zeile = letzte.split("\n").find((z) => z.includes("abgelehnt")) ?? "";
    record("pruefliste-ablehnung-in-folgeanfrage",
      letzte.includes("Rückmeldung zur letzten Runde") && zeile.includes("tuer") && zeile.includes(KOMMENTAR) && !letzte.includes('x="145"'),
      `Zeile der Rückmeldung ${q(zeile)} · Ausgangstext der Anfrage ohne die abgelehnte Tür (x=145): ${!letzte.includes('x="145"')}`);
  });

  // Sprung: Klick auf den Kartenrumpf wählt das Element in der Vorschau (Felder erscheinen).
  await lauf("pruefliste-sprung", async () => {
    await dreiKarten();
    const vorher = (await snap())?.fieldsHead ?? null;
    if (!(await klick(kartenKnopf(/wand-sued/, ".okit-review-main")))) throw new Vorbedingung("Kartenrumpf nicht klickbar");
    const s = await warteSnap((x) => (x.fieldsHead ?? "").includes("wand-sued"), 5000);
    record("pruefliste-sprung", !(vorher ?? "").includes("wand-sued") && s !== null, `Feldkopf vorher ${q(vorher)} → nach dem Klick ${q((await snap())?.fieldsHead)}`);
  });

  // Gesperrt: eine Runde, auf der eine spätere aufbaut, lässt sich nicht mehr entscheiden.
  await lauf("pruefliste-gesperrte-karten", async () => {
    await dreiKarten();
    stub.antworten([ANTWORT_OSTWAND]);
    await frage("Mach die Ostwand dicker.");
    type Sperre = { karten: number; hinweise: number; entscheidbar: number; alle: number; alleFrei: number };
    const lies = `const c = document.querySelector(".okit-prompt-panel-changes"); const b = (s) => Array.from(c.querySelectorAll(s));
      return { karten: b(".okit-review-card").length, hinweise: b(".okit-review-stale").length, entscheidbar: b(".okit-review-card .okit-review-accept, .okit-review-card .okit-review-reject").filter((x) => !x.disabled).length, alle: b(".okit-review-bulk button").length, alleFrei: b(".okit-review-bulk button").filter((x) => !x.disabled).length };`;
    const frei = await cdp.evaluate<Sperre>(lies);
    if (!(await klick(`document.querySelectorAll(".svg-studio-panel .okit-vlist-row")[0]`))) throw new Vorbedingung("Zeile der ersten Runde nicht klickbar");
    await sleep(800);
    const zu = await cdp.evaluate<Sperre>(lies);
    record("pruefliste-gesperrte-karten",
      zu.karten === 3 && zu.hinweise === 3 && zu.entscheidbar === 0 && zu.alleFrei === 0 && frei.entscheidbar > 0,
      `letzte Runde ${q(frei)} → erste Runde ${q(zu)}`);
  });
}

/**
 * Ein SVG von rund 200 KB (Task „Plan-2-Reste …“ Punkt 3): öffnen im Panel, ein Element anklicken. Gemessen werden die Zeit bis zur Vorschau, die Zeit bis zu den
 * Feldern und die größte Timer-Lücke des Hauptthreads (20-ms-Intervall) über beides. Die Grenzen (4 s, 2 s, 1 s) sind eine Annahme für „flüssig“, keine Messung;
 * die Zahlen stehen in der Ausgabe, damit eine Grenzverschiebung sichtbar bleibt.
 */
async function punktGrosseDatei(): Promise<void> {
  await lauf("grosse-datei-oeffnet", async () => {
    await raeume();
    await stelleFixturenHer();
    const teile: string[] = [];
    for (let i = 0; teile.join("\n").length < 200_000; i++) teile.push(`  <circle id="c${String(i)}" cx="${String((i * 7) % 900)}" cy="${String((i * 13) % 600)}" r="${String(2 + (i % 5))}" fill="#${(0x336699 + i * 37).toString(16).slice(-6).padStart(6, "0")}" stroke="#112233" stroke-width="0.5"/>`);
    const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 600" width="900" height="600">\n${teile.join("\n")}\n</svg>\n`;
    if (teile.length > 4900) throw new Vorbedingung(`Fixture hat ${String(teile.length)} Elemente, der Bereiniger lehnt über 5000 ab`);
    await schreibe("gross.svg", text);
    await cdp.evaluate(`window.__luecke = { max: 0, letzte: performance.now() }; window.__lueckeIv = setInterval(() => { const t = performance.now(); window.__luecke.max = Math.max(window.__luecke.max, t - window.__luecke.letzte - 20); window.__luecke.letzte = t; }, 20); return true;`);
    try {
      const t0 = Date.now();
      await oeffneDateiImPanel("gross.svg");
      const s = await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 20000);
      const tVorschau = Date.now() - t0;
      if (s === null) throw new Vorbedingung(`Keine Vorschau für die große Datei (Zustand ${q(await snap())})`);
      const t1 = Date.now();
      const f = await klickImBild("c1500");
      const tFelder = Date.now() - t1;
      const luecke = await cdp.evaluate<number>(`return Math.round(window.__luecke.max);`);
      record("grosse-datei-oeffnet", tVorschau <= 4000 && tFelder <= 2000 && luecke <= 1000,
        `${String(Math.round(text.length / 1000))} KB, ${String(teile.length)} Elemente: Vorschau nach ${String(tVorschau)} ms (Grenze 4000) · Felder nach Klick ${String(tFelder)} ms (Grenze 2000) · größte Timer-Lücke ${String(luecke)} ms (Grenze 1000) · ${String(s.svgIds?.length)} ids, Felder ${q(f.fields.length)}`);
    } finally {
      await cdp.evaluate(`clearInterval(window.__lueckeIv); const g = app.vault.getAbstractFileByPath("gross.svg"); if (g) await app.fileManager.trashFile(g); return true;`).catch(() => undefined);
    }
  });
}

async function punktFelder(): Promise<void> {
  await lauf("bestand-ohne-runde-vorschau", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneProbeImPanel();
    const s = await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000);
    if (s === null) throw new Vorbedingung(`Keine Vorschau am Bestand (Zustand ${q(await snap())})`);
    record("bestand-ohne-runde-vorschau",
      s.rounds === 0 && (s.caption ?? "") === "Current state" && (s.svgIds ?? []).includes("tuer") && (s.fieldsHint ?? "") !== "" && s.acceptDisabled === true,
      `ohne Lauf: Beschriftung ${q(s.caption)} · ${s.svgIds?.length} Elemente mit id · Messzeile eingeblendet: ${s.measureShown} · Felder-Hinweis ${q(s.fieldsHint)} · Übernehmen gesperrt: ${s.acceptDisabled}`);
    // Und die Felder kommen nach einem Klick (Element mit Feldern: die Tür).
    const f = await klickImBild("tuer");
    console.log(`    Felder der Tür: ${q(f.fields.map((x) => `${x.name}=${x.value}`))}`);
  });

  await lauf("zahlenfeld-genau-ein-attribut", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("felder.svg");
    if ((await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000)) === null) throw new Vorbedingung("Keine Vorschau am Bestand felder.svg");
    const f = await klickImBild("mond");
    await nimmBilder("felder").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
    const r0 = f.fields.find((x) => x.name === "r");
    await setzeFeld("r", "60");
    const runde = await warteSnap((x) => x.rounds === 1, 5000);
    const r = await uebernimm();
    const nach = await liesDatei("felder.svg");
    const erwartet = ersetze(fixtur("felder.svg"), `r="40"`, `r="60"`);
    record("zahlenfeld-genau-ein-attribut", runde !== null && r.ok && nach === erwartet && r0?.value === "40",
      `Feld r stand auf ${q(r0?.value)} · Runde ${q(runde?.labels)} · Übernehmen ${r.ok ? "ok" : q(r.snap.status)} · Quelltext nachher = Quelltext vorher mit genau r="40" → r="60", sonst byte-gleich: ${nach === erwartet}`);
  });

  await lauf("farbfeld-lehnt-unbekanntes-wort-ab", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("felder.svg");
    if ((await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000)) === null) throw new Vorbedingung("Keine Vorschau am Bestand felder.svg");
    await klickImBild("mond");
    const meldung = (): Promise<string> => cdp.evaluate<string>(`const n = document.querySelector('.svg-studio-field-input[data-field="fill"]'); const row = n ? n.closest(".svg-studio-field") : null; const note = row ? row.querySelector(".svg-studio-field-note") : null; return note ? note.textContent || "" : "<kein Feld>";`);
    await setzeFeld("fill", "rot");
    await sleep(400);
    const nachRot = await meldung();
    const s1 = await snap();
    const rotUnveraendert = (await liesDatei("felder.svg")) === fixtur("felder.svg");
    // Gegenprobe: ein gültiger Name geht durch und macht eine Runde (sonst prüfte der Punkt nur, dass das Feld nichts annimmt).
    await setzeFeld("fill", "red");
    const runde = await warteSnap((x) => x.rounds === 1, 5000);
    record("farbfeld-lehnt-unbekanntes-wort-ab", nachRot !== "" && nachRot !== "<kein Feld>" && s1?.rounds === 0 && rotUnveraendert && runde !== null,
      `„rot“: Meldung ${q(nachRot)}, Runden ${q(s1?.rounds)}, Datei unverändert ${String(rotUnveraendert)} · Gegenprobe „red“: Runde ${q(runde?.labels)}`);
  });

  await lauf("handrunde-in-versionsliste", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("felder.svg");
    // Ein Lauf vorweg: die Kit-Versionsliste zeigt erst ab zwei Runden Zeilen.
    stub.antworten([mit(fixtur("felder.svg"), FELDER_FILL)]);
    await frage("Färbe den Mond wärmer.");
    await klickImBild("mond");
    await setzeFeld("r", "60");
    await warteSnap((x) => x.rounds === 2, 5000);
    await klickImBild("mond");
    await setzeFeld("cx", "110");
    const s = await warteSnap((x) => x.rounds === 2 && /cx/.test(x.labels[1] ?? "") && x.listRows === 2, 5000);
    const z = await snap();
    const hand = (z?.metas ?? []).filter((m) => m.startsWith("hand"));
    record("handrunde-in-versionsliste", s !== null && hand.length === 1 && (z?.labels[1] ?? "").startsWith("By hand:") && (z?.labels[1] ?? "").includes("r") && z?.rounds === 2,
      `nach einem Lauf und zwei Feldänderungen: ${z?.rounds} Runden, davon ${hand.length} von Hand · Zeilen der Versionsliste: ${z?.listRows} · Beschriftung der Handrunde ${q(z?.labels[1])} · Runden ${q(z?.metas)}`);
  });

  await lauf("drehmitte-in-gruppe", async () => {
    await raeume();
    await stelleFixturenHer();
    await oeffneDateiImPanel("drehung.svg");
    if ((await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000)) === null) throw new Vorbedingung("Keine Vorschau am Bestand drehung.svg");
    await klickImBild("kasten");
    // Die Lage im Panel kann sich nach der ersten Runde verschieben (Karten, Beschriftung): gemessen wird relativ zur Wurzel des Bildes, als Bruchteil ihrer Breite.
    const mitte = (): Promise<{ fx: number; fy: number; breite: number; cx: number; cy: number; transform: string | null }> => cdp.evaluate(`
      const e = ${IM_BILD("kasten")};
      const svg = e.ownerSVGElement;
      const w = svg.getBoundingClientRect();
      const r = e.getBoundingClientRect();
      const b = e.getBBox();
      return { fx: (r.left + r.width / 2 - w.left) / w.width, fy: (r.top + r.height / 2 - w.top) / w.width, breite: w.width, cx: b.x + b.width / 2, cy: b.y + b.height / 2, transform: e.getAttribute("transform") };
    `);
    const vorher = await mitte();
    await setzeFeld("rotate", "30");
    const runde = await warteSnap((x) => x.rounds === 1, 5000);
    const nachher = await mitte();
    const m = /rotate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\)/.exec(nachher.transform ?? "");
    const a = m ? Number(m[1]) : NaN;
    const cx = m ? Number(m[2]) : NaN;
    const cy = m ? Number(m[3]) : NaN;
    const lokal = Math.abs(cx - vorher.cx) < 0.01 && Math.abs(cy - vorher.cy) < 0.01;
    // Wirkung am Bild: eine Drehung um die eigene Mitte lässt die Mitte des Elements auf dem Bildschirm, wo sie war.
    const bildschirm = Math.hypot(nachher.fx - vorher.fx, nachher.fy - vorher.fy) * nachher.breite;
    // Gegenprobe: dieselbe Drehung um eine falsche Mitte (den Ursprung) verschiebt das Element deutlich, die Messung kann also anschlagen.
    const falsch = await cdp.evaluate<number>(`
      const e = ${IM_BILD("kasten")};
      const svg = e.ownerSVGElement;
      const alt = e.getAttribute("transform");
      const mitteVon = () => { const w = svg.getBoundingClientRect(); const r = e.getBoundingClientRect(); return [(r.left + r.width / 2 - w.left), (r.top + r.height / 2 - w.top)]; };
      const a = mitteVon();
      e.setAttribute("transform", "translate(15 5) rotate(30 0 0)");
      const b = mitteVon();
      e.setAttribute("transform", alt);
      return Math.hypot(b[0] - a[0], b[1] - a[1]);
    `);
    if (falsch < 5) throw new Vorbedingung(`Gegenprobe ohne Biss: eine Drehung um die falsche Mitte verschob das Element nur um ${falsch.toFixed(2)} px`);
    record("drehmitte-in-gruppe", runde !== null && a === 30 && lokal && bildschirm < 1,
      `Element mit eigenem translate in einer Gruppe mit translate und scale(2): transform vorher ${q(vorher.transform)}, nachher ${q(nachher.transform)} · Drehmitte (${cx}, ${cy}) gegen die Mitte der lokalen getBBox() (${vorher.cx}, ${vorher.cy}): ${lokal} · Mitte auf dem Bildschirm verschoben um ${bildschirm.toFixed(2)} px (erwartet unter 1; Gegenprobe: Drehung um den Ursprung verschiebt um ${falsch.toFixed(1)} px)`);
  });
}

async function punktMobil(): Promise<void> {
  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (c === null) throw new Error("Kein Hauptfenster nach dem Neuladen in der Mobil-Emulation");
    cdp = c;
    const v = await bereiteVor(c);
    console.log(`  (Mobil: ${v.hinweis}; ${v.neu})`);
    return c;
  };
  let mobil = false;
  const einschalten = async (): Promise<void> => {
    if (mobil) return;
    cdp = await mobilEin(cdp, haenge);
    mobil = true;
    await sleep(800);
  };
  try {
    // Die Felder am Bestand zuerst (ein Element in der Vorschau antippen), dann der Lauf mit Prüfliste.
    await lauf("mobil-felder", async () => {
      await einschalten();
      await raeume();
      await stelleFixturenHer();
      await oeffneDateiImPanel("felder.svg");
      if ((await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000)) === null) throw new Vorbedingung("Keine Vorschau am Bestand felder.svg in der Mobil-Emulation");
      const f = await klickImBild("mond");
      await sleep(400);
      await nimmBilder("mobil-felder").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
      const m = await cdp.evaluate<{ docUeber: boolean; panelUeber: boolean; ausserhalb: string[]; hoehen: number[]; breiten: number[] }>(`
        const p = document.querySelector(".svg-studio-panel");
        const eingaben = Array.from(document.querySelectorAll(".svg-studio-fields .svg-studio-field-input"));
        const aus = [];
        for (const i of eingaben) { const r = i.getBoundingClientRect(); if (r.left < -0.5 || r.right > window.innerWidth + 0.5) aus.push(i.getAttribute("data-field") + " " + Math.round(r.left) + ".." + Math.round(r.right)); }
        return { docUeber: document.documentElement.scrollWidth > window.innerWidth + 1, panelUeber: p ? p.scrollWidth > p.clientWidth + 1 : true, ausserhalb: aus,
          hoehen: eingaben.map((i) => Math.round(i.getBoundingClientRect().height)), breiten: eingaben.map((i) => Math.round(i.getBoundingClientRect().width)) };
      `);
      const zahlen = f.fields.filter((x) => !x.readOnly && ["cx", "cy", "r", "stroke-width"].includes(x.name));
      record("mobil-felder", f.fields.length >= 4 && zahlen.length >= 3 && zahlen.every((x) => x.inputmode === "decimal") && !m.docUeber && !m.panelUeber && m.ausserhalb.length === 0,
        `${f.fields.length} Felder (${q(f.fields.map((x) => x.name))}), Zahlenfelder mit inputmode decimal: ${zahlen.every((x) => x.inputmode === "decimal")} · Seitenüberlauf Dokument ${m.docUeber}, Panel ${m.panelUeber} · außerhalb: ${q(m.ausserhalb)} · Höhen ${q(m.hoehen)} px, Breiten ${q(m.breiten)} px (Emulation, ohne Bildschirmtastatur)`);
    });
    // Geometrie, nicht Gerät: Obsidian setzt --keyboard-height bei offener Tastatur; die Emulation hat keine Bildschirmtastatur, der Punkt setzt die Variable von Hand
    // (iPhone-Messung 2026-11-05: Tastatur 272 px hoch, „Übernehmen“ lag darunter). Gegenprobe: ohne Variable bleibt der Abstand klein.
    await lauf("mobil-tastaturabstand", async () => {
      await einschalten();
      await raeume();
      await stelleFixturenHer();
      await oeffneDateiImPanel("felder.svg");
      if ((await warteSnap((x) => !x.previewHidden && x.svgIds !== null, 8000)) === null) throw new Vorbedingung("Keine Vorschau am Bestand felder.svg in der Mobil-Emulation");
      const m = await cdp.evaluate<{ ohne: number; mit: number; tastatur: number; knopf: boolean; unterKante: number | null; kante: number }>(`
        const p = document.querySelector(".svg-studio-panel");
        const pad = () => parseFloat(getComputedStyle(p).paddingBottom);
        document.body.style.removeProperty("--keyboard-height");
        const ohne = pad();
        const tastatur = 272;
        document.body.style.setProperty("--keyboard-height", tastatur + "px");
        const mit = pad();
        // Wie weit lässt sich das Panel scrollen, und wo endet „Übernehmen“ dann? Der scrollende Vorfahr ist je nach Obsidian-Version das Panel oder sein Blatt.
        let s = p; while (s && s.scrollHeight <= s.clientHeight + 1 && s.parentElement) s = s.parentElement;
        if (s) s.scrollTop = s.scrollHeight;
        const k = document.querySelector(".okit-prompt-panel-accept");
        const r = k ? k.getBoundingClientRect() : null;
        const out = { ohne, mit, tastatur, knopf: k !== null, unterKante: r ? Math.round(r.bottom) : null, kante: window.innerHeight - tastatur };
        document.body.style.removeProperty("--keyboard-height");
        return out;
      `);
      record("mobil-tastaturabstand", m.ohne < 100 && m.mit >= m.tastatur && m.knopf && m.unterKante !== null && m.unterKante <= m.kante,
        `Abstand unten im Panel ohne Tastatur ${m.ohne} px, mit --keyboard-height ${m.tastatur} px: ${m.mit} px · „Übernehmen“ endet bei y ${m.unterKante} nach dem Scrollen, Tastaturoberkante ${m.kante} (Geometrie-Simulation, am Gerät zu messen)`);
    });
    await lauf("mobil-emulation", async () => {
      await einschalten();
      await raeume();
      await stelleFixturenHer();
      if (!(await openExisting(cdp, "Einbettung.md", "preview"))) throw new Vorbedingung("Einbettung.md rendert in der Mobil-Emulation nicht");
      const knopf = `Array.from(document.querySelectorAll(".markdown-preview-view .internal-embed.image-embed .svg-studio-embed-button")).find((b) => b.getBoundingClientRect().width > 0)`;
      await pollUntil(cdp, `return (${knopf}) ? true : null;`, 8000, 250);
      const groesse = await cdp.evaluate<{ w: number; h: number }>(`const r = (${knopf}).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) };`);
      (globalThis as { __knopf?: { w: number; h: number } }).__knopf = groesse;
      if (!(await klick(`(${knopf})`))) throw new Vorbedingung("Einbettungsknopf in der Mobil-Emulation nicht klickbar");
      if ((await warteSnap((s) => (s.target ?? "").includes("probe.svg"), 8000)) === null) throw new Vorbedingung("Panel öffnete in der Mobil-Emulation nicht");
      stub.antworten([ANTWORT_VERFEINERN]);
      const s = await frage(PROMPT_VERFEINERN);
      await sleep(500);
      await nimmBilder("mobil").catch((e) => console.log(`    ! Bilder: ${fehlerText(e)}`));
      (globalThis as { __review?: unknown }).__review = await cdp.evaluate(`
        const sel = { annehmen: ".okit-review-accept", ablehnen: ".okit-review-reject", kommentar: ".okit-review-comment", alleAnnehmen: ".okit-review-accept-all", alleAblehnen: ".okit-review-reject-all" };
        const out = {};
        for (const [k, v] of Object.entries(sel)) { const e = document.querySelector(".okit-prompt-panel-changes " + v); const r = e ? e.getBoundingClientRect() : null; out[k] = r ? { w: Math.round(r.width), h: Math.round(r.height) } : null; }
        return out;
      `);
      const m = await cdp.evaluate<{ mobil: boolean; breite: number; hoehe: number; docUeber: boolean; panelUeber: boolean; ausserhalb: string[]; stage: { w: number; h: number } | null; messzeile: string }>(`
        const p = document.querySelector(".svg-studio-panel");
        const aus = [];
        for (const sel of [".okit-prompt-panel-send", ".okit-prompt-panel-accept", ".okit-prompt-panel-discard", ".okit-prompt-panel-new", ".okit-prompt-panel-input"]) {
          const e = document.querySelector(sel);
          if (!e) { aus.push(sel + " fehlt"); continue; }
          const r = e.getBoundingClientRect();
          if (r.left < -0.5 || r.right > window.innerWidth + 0.5) aus.push(sel + " " + Math.round(r.left) + ".." + Math.round(r.right));
        }
        const st = document.querySelector(".svg-studio-stage");
        const sr = st ? st.getBoundingClientRect() : null;
        return { mobil: document.body.classList.contains("is-mobile"), breite: window.innerWidth, hoehe: window.innerHeight,
          docUeber: document.documentElement.scrollWidth > window.innerWidth + 1, panelUeber: p ? p.scrollWidth > p.clientWidth + 1 : true,
          ausserhalb: aus, stage: sr ? { w: Math.round(sr.width), h: Math.round(sr.height) } : null, messzeile: (document.querySelector(".okit-prompt-panel-quality") || {}).textContent || "" };
      `);
      record("mobil-emulation", m.mobil && m.breite === BREITE && !m.docUeber && !m.panelUeber && m.ausserhalb.length === 0 && m.stage !== null && m.stage.w > 0 && m.stage.h > 0 && m.messzeile === "" && s.rounds === 1,
        `Emulation ${m.breite} × ${m.hoehe} (is-mobile ${m.mobil}) · Seitenüberlauf Dokument ${m.docUeber}, Panel ${m.panelUeber} · Knöpfe außerhalb: ${q(m.ausserhalb)} · Vorschau ${q(m.stage)} · Messzeile (ungemessenes Modell, leer erwartet) ${q(m.messzeile)}`);
    });
    await lauf("mobil-pruefliste-trefflaeche-44px", async () => {
      const g = (globalThis as { __review?: Record<string, { w: number; h: number } | null> }).__review;
      if (g === undefined) throw new Vorbedingung("Die Knöpfe der Prüfliste wurden in der Mobil-Emulation nicht vermessen");
      const eintraege = Object.entries(g);
      const fehlt = eintraege.filter(([, v]) => v === null).map(([k]) => k);
      const zuKlein = eintraege.filter(([, v]) => v !== null && (v.w < 44 || v.h < 44)).map(([k, v]) => `${k} ${v!.w} × ${v!.h}`);
      if (fehlt.length > 0) throw new Vorbedingung(`Knöpfe nicht im DOM: ${fehlt.join(", ")}`);
      record("mobil-pruefliste-trefflaeche-44px", zuKlein.length === 0, `Knöpfe der Prüfliste in der Emulation: ${eintraege.map(([k, v]) => `${k} ${v!.w} × ${v!.h}`).join(" · ")} (verlangt mindestens 44 × 44; zu klein: ${q(zuKlein)})`);
    });
    await lauf("mobil-trefflaeche-44px", async () => {
      const g = (globalThis as { __knopf?: { w: number; h: number } }).__knopf;
      if (g === undefined) throw new Vorbedingung("Der Einbettungsknopf wurde in der Mobil-Emulation nicht vermessen");
      record("mobil-trefflaeche-44px", g.w >= 44 && g.h >= 44, `Einbettungsknopf ${g.w} × ${g.h} px (Emulation, Plan-Messpunkt M2: mindestens 44 × 44)`);
    });
  } finally {
    await entferneFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID] }).catch(() => undefined);
    await mobilAus(cdp).catch(() => undefined);
  }
  void HOEHE;
}

// ── Hauptlauf ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

// ── Welle 50: Blockgröße, Hintergrund, Umwandeln, Mermaid, Verlauf, Skizzenfenster ─────────────────────────────────────────────────────

const befehl = (id: string): Promise<boolean> => cdp.evaluate<boolean>(`return app.commands.executeCommandById(${q(`${PLUGIN_ID}:${id}`)}) === true;`);
const meldungen = (): Promise<string[]> => cdp.evaluate<string[]>(`return Array.from(document.querySelectorAll(".notice")).map((n) => (n.textContent || "").trim());`);
const gibtDatei = (path: string): Promise<boolean> => cdp.evaluate<boolean>(`return app.vault.getAbstractFileByPath(${q(path)}) !== null;`);
const KLEIN = (w: number, h: number): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect x="1" y="1" width="${w - 2}" height="${h - 2}" fill="tomato"/></svg>`;

/** Fenstermaße und Stil eines Skizzenfensters; `null`, wenn keines offen ist. */
const SKIZZE_JS = `
  const m = document.querySelector(".modal.okit-sketch-modal");
  if (!m) return null;
  const r = m.getBoundingClientRect();
  const bar = m.querySelector(".okit-sketch-toolbar");
  const st = m.querySelector(".okit-sketch-stage");
  const b = st ? st.getBoundingClientRect() : null;
  return { breite: Math.round(r.width), hoehe: Math.round(r.height), fenster: [innerWidth, innerHeight], leiste: bar ? getComputedStyle(bar).display : null,
    buehne: b ? [Math.round(b.width), Math.round(b.height)] : null, knoepfe: m.querySelectorAll(".okit-sketch-btn").length };
`;
interface Skizze { breite: number; hoehe: number; fenster: number[]; leiste: string | null; buehne: number[] | null; knoepfe: number }
const skizzeGestylt = (z: Skizze | null): boolean => z !== null && z.leiste === "flex" && z.breite >= (z.fenster[0] ?? 0) * 0.9 && (z.buehne?.[0] ?? 0) > 300 && (z.buehne?.[1] ?? 0) > 200;
async function bildW50(name: string): Promise<void> {
  if (bilderDir !== null) await bildSchreiben(name, await capture(cdp));
}
const VERLAUF = "SVG Studio/History";
const verlaufDateien = (): Promise<string[]> => cdp.evaluate<string[]>(`const a = app.vault.adapter; if (!(await a.exists(${q(VERLAUF)}))) return []; return (await a.list(${q(VERLAUF)})).files;`);
/** Der Verlauf ist ab Werk an: jeder Lauf früherer Punkte liegt im Ordner. Wer Einträge zählt, leert ihn vorher. */
const leereVerlauf = async (): Promise<void> => {
  await cdp.evaluate(`const a = app.vault.adapter; if (await a.exists(${q(VERLAUF)})) await a.rmdir(${q(VERLAUF)}, true); return true;`);
};
const knopfSichtbar = (): Promise<boolean> => cdp.evaluate<boolean>(`const b = document.querySelector(".okit-prompt-history"); return !!b && b.getBoundingClientRect().width > 0;`);
/** Plugin neu laden (frische Verbindungen, Einstellungen von der Platte). */
async function ladeNeu(): Promise<void> {
  const neu = await ladePluginNeu(cdp, PLUGIN_ID, { repoMainJs: join(REPO_ROOT, "main.js"), sprache: "en", melde: (m) => console.log(`  ! ${m}`) });
  if (!neu.geladen) throw new Vorbedingung(`Plugin nach dem Neuladen nicht aktiv — ${neu.hinweis}`);
}
async function schliesseSkizze(): Promise<void> {
  await klick(`document.querySelector(".okit-sketch-modal button.mod-warning")`);
  await sleep(400);
  if (await cdp.evaluate<boolean>(`return document.querySelectorAll(".modal-container .modal").length > 1;`)) {
    await cdp.evaluate(`const m = Array.from(document.querySelectorAll(".modal-container .modal")).at(-1); const b = Array.from(m.querySelectorAll("button")).find((x) => /discard/i.test(x.textContent || "")); if (b) b.click(); return true;`);
    await sleep(400);
  }
}

async function punktWelle50(): Promise<void> {
  await lauf("block-mindestgroesse-240", async () => {
    await raeume();
    const befunde: string[] = [];
    let gut = true;
    for (const [w, h] of [[22, 12], [12, 22]] as const) {
      for (const mode of ["preview", "source"] as const) {
        await oeffneNotiz(`${SMOKE_PRAEFIX}klein-${w}-${mode}.md`, `Text\n\n\`\`\`svg-studio\n${KLEIN(w, h)}\n\`\`\`\n\nEnde\n`, mode);
        await setzeCursor(`${SMOKE_PRAEFIX}klein-${w}-${mode}.md`, 0);
        const m = await pollUntil<{ w: number; h: number }>(cdp, `const i = Array.from(document.querySelectorAll(".workspace-leaf.mod-active .svg-studio-img")).find((e) => e.getBoundingClientRect().width > 0); if (!i || !i.complete) return null; const r = i.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) };`, 6000, 150);
        befunde.push(`${w}×${h} ${mode}: ${m === null ? "kein Bild" : `${m.w}×${m.h} px`}`);
        if (m === null || Math.max(m.w, m.h) < 240) gut = false;
      }
      await bildW50(`w50-klein-${w}x${h}`);
    }
    record("block-mindestgroesse-240", gut, befunde.join(" · "));
  });

  await lauf("weisser-hintergrund-einstellung", async () => {
    const einmal = async (v: "white" | "none"): Promise<string[]> => {
      await raeume();
      await setPluginSetting(cdp, PLUGIN_ID, "svgBackground", v);
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      const z = await frage(PROMPT_ERZEUGEN);
      await sleep(400);
      return (await snap())?.svgIds ?? z.svgIds ?? [];
    };
    try {
      const weiss = await einmal("white");
      await bildW50("w50-hintergrund-weiss");
      const ohne = await einmal("none");
      record("weisser-hintergrund-einstellung", weiss.includes("background") && ohne.length > 0 && !ohne.includes("background"), `ids mit „Weiß“ ${q(weiss)} · mit „Ohne“ ${q(ohne)}`);
    } finally { await setPluginSetting(cdp, PLUGIN_ID, "svgBackground", "none"); }
  });

  const svgDatei = `${SMOKE_PRAEFIX}wandel.svg`;
  const wandel = async (notiz: string, zweit: boolean, vorBefehl?: string): Promise<void> => {
    await raeume();
    await schreibe(svgDatei, KLEIN(40, 20));
    if (zweit) await schreibe(`${SMOKE_PRAEFIX}zweitverweis.md`, `![[${svgDatei}]]\n`);
    await oeffneNotiz(notiz, `Vorher\n\n![[${svgDatei}]]\n\nNachher\n`, "source");
    await pollUntil(cdp, `const t = app.metadataCache.resolvedLinks[${q(zweit ? `${SMOKE_PRAEFIX}zweitverweis.md` : notiz)}]; return t && t[${q(svgDatei)}] ? true : null;`, 8000, 200);
    await setzeCursor(notiz, 2);
    if (vorBefehl !== undefined) await cdp.evaluate(vorBefehl);
    if (!(await befehl("embed-to-block"))) throw new Vorbedingung("Befehl embed-to-block ist nicht verfügbar");
  };

  await lauf("einbettung-zu-block-loeschen-nach-rueckfrage", async () => {
    const notiz = `${SMOKE_PRAEFIX}zublock.md`;
    await wandel(notiz, false);
    const d1 = await warteDialog(6000);
    const da1 = await gibtDatei(svgDatei);
    await bildW50("w50-loeschen-rueckfrage");
    await dialogKlick(/keep file/i);
    await sleep(500);
    const behalten = await gibtDatei(svgDatei);
    const text1 = (await notizText(notiz)) ?? "";
    await wandel(notiz, false);
    await warteDialog(6000);
    await dialogKlick(/delete file/i);
    await sleep(800);
    const weg = !(await gibtDatei(svgDatei));
    record("einbettung-zu-block-loeschen-nach-rueckfrage",
      d1 !== null && da1 && behalten && weg && text1.includes("```svg-studio") && !text1.includes(`![[${svgDatei}]]`),
      `Dialog ${q(d1?.title)} Knöpfe ${q(d1?.buttons)} · Datei vor der Antwort da ${da1} · nach „Keep file“ da ${behalten} · nach „Delete file“ weg ${weg} · Block in der Notiz ${text1.includes("```svg-studio")}`);
  });

  await lauf("einbettung-zu-block-bleibt-bei-zweitverweis", async () => {
    const notiz = `${SMOKE_PRAEFIX}zublock2.md`;
    await wandel(notiz, true);
    const d = await warteDialog(2500);
    const m = await meldungen();
    const da = await gibtDatei(svgDatei);
    const text = (await notizText(notiz)) ?? "";
    record("einbettung-zu-block-bleibt-bei-zweitverweis", d === null && da && text.includes("```svg-studio") && m.some((x) => x.includes("stays")),
      `Dialog ${q(d?.title ?? null)} · Datei da ${da} · Meldungen ${q(m)}`);
  });

  // Kern des Fixes aus Kit 0.169.0 (ea26a2d31): Gelöscht wird nie, solange der Block nicht in der Notiz auf der Platte steht. Hier sichert die Ansicht nicht, der Block steht also nur im Editor.
  // Seit Kit 0.172.0 meldet schon das Schreiben „nicht gesichert“: dann gibt es keine Rückfrage zum Löschen mehr.
  await lauf("einbettung-zu-block-bleibt-ohne-block-auf-platte", async () => {
    const notiz = `${SMOKE_PRAEFIX}zublock3.md`;
    const aufPlatte = (): Promise<string> => cdp.evaluate<string>(`return await app.vault.adapter.read(${q(notiz)});`);
    const ansicht = `app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(notiz)})`;
    await wandel(notiz, false, `const v = ${ansicht}.view; window.__svgSmokeSichern = v.requestSave; v.save = async () => undefined; v.requestSave = () => undefined; return true;`);
    try {
      // Zuerst die Meldung abholen: eine Notice verschwindet nach wenigen Sekunden.
      const gemeldet = await pollUntil<string[]>(cdp, `const m = Array.from(document.querySelectorAll(".notice")).map((n) => (n.textContent || "").trim()); return m.some((x) => x.includes("was not saved")) ? m : null;`, 8000, 200);
      const d = await warteDialog(2500);
      const imEditor = ((await notizText(notiz)) ?? "").includes("```svg-studio");
      const platte = await aufPlatte();
      if (!imEditor || platte.includes("```svg-studio")) throw new Vorbedingung(`Aufbau trägt nicht: Block im Editor ${imEditor}, Block auf der Platte ${platte.includes("```svg-studio")}`);
      const da = await gibtDatei(svgDatei);
      const m = gemeldet ?? (await meldungen());
      record("einbettung-zu-block-bleibt-ohne-block-auf-platte", d === null && da && platte.includes(`![[${svgDatei}]]`) && gemeldet !== null,
        `Block nur im Editor ${imEditor}, nicht auf der Platte · Rückfrage zum Löschen ${q(d?.title ?? null)} · Datei da ${da} · Meldungen ${q(m)}`);
    } finally {
      await cdp.evaluate(`const l = ${ansicht}; if (l) { delete l.view.save; if (window.__svgSmokeSichern) l.view.requestSave = window.__svgSmokeSichern; } delete window.__svgSmokeSichern; return true;`);
    }
  });

  // In der Leseansicht bietet das Plugin den Befehl nicht an. Gemessen wird der Wechsel dorthin, während die SVG-Datei noch gelesen wird (künstlich 800 ms).
  await lauf("einbettung-zu-block-wechsel-zur-leseansicht-haelt-an", async () => {
    const notiz = `${SMOKE_PRAEFIX}zublock4.md`;
    const ansicht = `app.workspace.getLeavesOfType("markdown").find((x) => x.view.file && x.view.file.path === ${q(notiz)})`;
    await wandel(notiz, false, `const lies = app.vault.read; window.__svgSmokeLesen = lies; app.vault.read = async function (f) { if (f.path === ${q(svgDatei)}) await new Promise((r) => setTimeout(r, 800)); return await lies.call(this, f); }; return true;`);
    try {
      const modus = await cdp.evaluate<string>(`const l = ${ansicht}; const s = l.getViewState(); await l.setViewState({ ...s, state: { ...s.state, mode: "preview" } }); return l.view.getMode();`);
      if (modus !== "preview") throw new Vorbedingung(`Wechsel in die Leseansicht misslang: ${modus}`);
      const d = await warteDialog(3000);
      const m = await meldungen();
      const platte = await cdp.evaluate<string>(`return await app.vault.adapter.read(${q(notiz)});`);
      const da = await gibtDatei(svgDatei);
      const gleich = platte === `Vorher\n\n![[${svgDatei}]]\n\nNachher\n`;
      record("einbettung-zu-block-wechsel-zur-leseansicht-haelt-an", d === null && da && gleich && m.some((x) => x.startsWith("Nothing was replaced:")), `Dialog ${q(d?.title ?? null)} · Datei da ${da} · Notiz auf der Platte unverändert ${gleich} · Meldungen ${q(m)}`);
    } finally {
      await cdp.evaluate(`if (window.__svgSmokeLesen) app.vault.read = window.__svgSmokeLesen; delete window.__svgSmokeLesen; return true;`);
    }
  });

  await lauf("block-zu-datei", async () => {
    await raeume();
    const notiz = `${SMOKE_PRAEFIX}zudatei.md`;
    await oeffneNotiz(notiz, `Vorher\n\n\`\`\`svg-studio\n${KLEIN(40, 20)}\n\`\`\`\n\nNachher\n`, "source");
    await setzeCursor(notiz, 3);
    const vor = await anhaenge();
    if (!(await befehl("block-to-file"))) throw new Vorbedingung("Befehl block-to-file ist nicht verfügbar");
    await sleep(1200);
    const neu = (await anhaenge()).filter((p) => !vor.includes(p));
    const text = (await notizText(notiz)) ?? "";
    const name = neu[0]?.split("/").pop() ?? "";
    record("block-zu-datei", neu.length === 1 && name.endsWith(".svg") && text.includes(`![[${name}]]`) && !text.includes("```svg-studio"), `neu ${q(neu)} · Einbettung ${text.includes(`![[${name}]]`)} · Block noch da ${text.includes("```svg-studio")}`);
  });

  await lauf("mermaid-entwurf-ohne-modell", async () => {
    await raeume();
    const notiz = `${SMOKE_PRAEFIX}mermaid.md`;
    await oeffneNotiz(notiz, "Plan\n\n```mermaid\nflowchart LR\n  A[Teig] --> B[Ofen]\n```\n", "source");
    await setzeCursor(notiz, 3);
    stub.loescheMitschnitt();
    if (!(await befehl("mermaid-to-svg"))) throw new Vorbedingung("Befehl mermaid-to-svg ist nicht verfügbar");
    const s = await warteSnap((x) => x.rounds === 1 && !x.previewHidden && x.svgIds !== null, 15000);
    await sleep(600);
    const text = (await notizText(notiz)) ?? "";
    await bildW50("w50-mermaid-entwurf");
    record("mermaid-entwurf-ohne-modell", s !== null && chatAnfragen().length === 0 && text.includes("```mermaid") && s.acceptDisabled === false,
      `Runden ${s?.rounds} · Vorschau-ids ${s?.svgIds?.length} · Chat-Anfragen ${chatAnfragen().length} · Mermaid-Block bleibt ${text.includes("```mermaid")} · Status ${q(s?.status)}`);
  });

  await lauf("verlauf-ab-werk-an", async () => {
    await raeume();
    await leereVerlauf();
    // „Ab Werk“ heißt: data.json ohne historyKeep. Ein früherer Punkt oder Lauf hat einen Wert gespeichert, deshalb geht er raus und das Plugin lädt neu.
    await cdp.evaluate(`const p = app.plugins.plugins[${q(PLUGIN_ID)}]; const d = (await p.loadData()) ?? {}; delete d.historyKeep; await p.saveData(d); return true;`);
    await ladeNeu();
    try {
      const ab = await cdp.evaluate<number>(`return app.plugins.plugins[${q(PLUGIN_ID)}].settings.historyKeep;`);
      await oeffneNeuesPanel();
      const sichtbar = await knopfSichtbar();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
      await sleep(1000);
      const dateien = await verlaufDateien();
      record("verlauf-ab-werk-an", ab === 50 && sichtbar && dateien.length === 1, `historyKeep ${ab} (soll 50) · Knopf sichtbar ${sichtbar} · Dateien ${q(dateien)}`);
    } finally { await leereVerlauf(); }
  });

  await lauf("verlauf-eintrag-und-dialog", async () => {
    await raeume();
    await leereVerlauf();
    try {
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 10);
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
      await sleep(1000);
      const dateien = await verlaufDateien();
      const sichtbar = await knopfSichtbar();
      await befehl("open-history");
      const z = await pollUntil<{ zeilen: number; titel: string; display: string; knoepfe: number }>(cdp, `const r = document.querySelector(".prompt .okit-chat-archive-row"); if (!r) return null; return { zeilen: document.querySelectorAll(".prompt .okit-chat-archive-row").length, titel: (r.querySelector(".okit-chat-archive-title").textContent || "").trim(), display: getComputedStyle(r).display, knoepfe: r.querySelectorAll("button").length };`, 6000, 150);
      await bildW50("w50-verlauf-dialog");
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      record("verlauf-eintrag-und-dialog", dateien.length === 1 && sichtbar && z !== null && z.zeilen === 1 && z.display === "flex" && z.titel !== "", `Dateien ${q(dateien)} · Knopf sichtbar ${sichtbar} · Dialog ${q(z)}`);
    } finally {
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 50);
      await leereVerlauf();
    }
  });

  await lauf("skizzenfenster-draw-sketch", async () => {
    await raeume();
    await oeffneNeuesPanel();
    if (!(await klick(`document.querySelector(".okit-prompt-images-sketch")`))) throw new Vorbedingung("„Draw sketch“ nicht klickbar");
    const z = await pollUntil<Skizze>(cdp, SKIZZE_JS, 6000, 150);
    await sleep(400);
    await bildW50("w50-skizze-draw-sketch");
    if (z !== null) await schliesseSkizze();
    record("skizzenfenster-draw-sketch", skizzeGestylt(z), q(z));
  });

  await lauf("skizzenfenster-ueber-bild", async () => {
    await raeume();
    await oeffneNeuesPanel();
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    await bildW50("w50-panel-mit-bildknoepfen");
    if (!(await klick(`Array.from(document.querySelectorAll(".svg-studio-picture-actions button")).find((b) => /draw over/i.test(b.textContent || ""))`))) throw new Vorbedingung("„Draw over this picture“ nicht klickbar");
    const z = await pollUntil<Skizze>(cdp, SKIZZE_JS, 8000, 150);
    await sleep(500);
    await bildW50("w50-skizze-ueber-bild");
    if (z !== null) await schliesseSkizze();
    record("skizzenfenster-ueber-bild", skizzeGestylt(z), q(z));
  });
}

/** Eigenes Modell für Läufe mit Bild (Einstellung „Model for runs with an image“, Kit ab 0.170.0). Gemessen wird das Modell, das in der ankommenden Anfrage steht, nicht die Anzeige: der Stub liest das `model`
 *  der Anfrage, die ein Bild trägt. Bildweg ist „Check picture and improve“ (kein Dateidialog); die Gegenprobe je Punkt ist die Anfrage ohne Bild davor, die beim Modell des Endpunkts bleiben muss. */
async function punktBildModell(): Promise<void> {
  if (!gewaehlt("bild-modell-ohne-wahl", "bild-modell-eigene-wahl", "bild-modell-anderer-endpunkt")) return;
  const EIGEN = "bild-modell";
  const FELD = `document.querySelector("select[aria-label='Model for runs with an image']")`;
  const P = `app.plugins.plugins[${q(PLUGIN_ID)}]`;
  const endpunkte = (): FakeEndpunkt[] => [
    { ...endpunktStub(), models: ["stub-modell", EIGEN], capabilities: ["chat", "vision"] },
    { id: "zwei", label: "Zwei", url: stub.url, models: ["zwei-a", EIGEN], defaultModel: "zwei-a", capabilities: ["chat", "vision"] },
  ];
  const traegtBild = (a: StubAnfrage): boolean =>
    ((a.json as { messages?: { content?: unknown }[] } | null)?.messages ?? []).some((m) => Array.isArray(m.content) && m.content.some((c) => (c as { type?: string }).type === "image_url"));
  const modell = (a: StubAnfrage | undefined): string => String((a?.json as { model?: unknown } | null)?.model ?? "keine Anfrage");
  /** Die Wahl in den Einstellungen lesen, auf Wunsch vorher treffen; `null`, wenn das Feld nicht erscheint. */
  const feld = async (waehle?: string): Promise<{ text: string; wert: string; optionen: string[] } | null> => {
    const e = await oeffnePluginEinstellungen(cdp, PLUGIN_ID);
    const sicht = e.sicht as Cdp;
    try {
      if (e.lage.art !== "abschnitte") await oeffneBereich(sicht, ["Connection", "Verbindung"]);
      const da = await pollUntil<boolean>(sicht, `const f = ${FELD}; return f && !f.disabled && [...f.options].some((o) => o.value === ${q(EIGEN)}) ? true : null;`, 10000, 200);
      if (da !== true) return null;
      if (waehle !== undefined) {
        await sicht.evaluate(`const f = ${FELD}; f.value = ${q(waehle)}; f.dispatchEvent(new Event("change", { bubbles: true })); return true;`);
        await sleep(600);
      }
      // Ohne Rollen zeigt das Bild den Anfang des Tabs statt der Zeile.
      await sicht.evaluate(`${FELD}?.scrollIntoView({ block: "center", behavior: "instant" }); return true;`);
      if (bilderDir !== null) await bildSchreiben(`w50-bild-modell-${waehle ?? "vorher"}.png`, await capture(sicht, undefined, 1, { sichtbarPruefen: false }));
      return await sicht.evaluate(`const f = ${FELD}; return { text: f.selectedOptions[0]?.textContent ?? "", wert: f.value, optionen: [...f.options].map((o) => o.textContent ?? "") };`);
    } finally {
      await e.schliessen();
    }
  };
  /** Erzeugen (ohne Bild), dann „Check picture and improve“ (mit Bild); liefert die Modelle beider Anfragen und die Angaben je Zeile der Versionsliste. `endpunkt`: vorher in der Modellzeile des Fensters wählen. */
  const beideLaeufe = async (endpunkt?: { gruppe: string; modell: string }): Promise<{ text: string; bild: string; zeilen: string[] }> => {
    await raeume();
    await oeffneNeuesPanel();
    if (endpunkt !== undefined) {
      const gewechselt = await pollUntil<boolean>(cdp, `
        const s = document.querySelector(".svg-studio-panel .okit-model-bar-select");
        const o = s && [...s.querySelectorAll("optgroup")].filter((g) => g.label === ${q(endpunkt.gruppe)}).flatMap((g) => [...g.querySelectorAll("option")]).find((x) => x.textContent === ${q(endpunkt.modell)});
        if (!o) return null;
        s.value = o.value; s.dispatchEvent(new Event("change", { bubbles: true })); return true;`, 15000, 250);
      if (gewechselt !== true) throw new Vorbedingung(`Modellzeile bietet „${endpunkt.modell}“ unter „${endpunkt.gruppe}“ nicht an`);
      await sleep(1200);
    }
    const start = chatAnfragen().length;
    stub.antworten([ANTWORT_ERZEUGEN]);
    await frage(PROMPT_ERZEUGEN);
    const text = chatAnfragen().slice(start).find((a) => !traegtBild(a));
    const vorBild = chatAnfragen().length;
    stub.antworten([ANTWORT_VERFEINERN]);
    if (!(await klick(`Array.from(document.querySelectorAll(".svg-studio-picture-actions button")).find((b) => /check picture/i.test(b.textContent || ""))`))) throw new Vorbedingung("„Check picture and improve“ nicht klickbar");
    const ende = Date.now() + 20000;
    let mitBild: StubAnfrage | undefined;
    while (Date.now() < ende && mitBild === undefined) {
      await sleep(200);
      mitBild = chatAnfragen().slice(vorBild).find(traegtBild);
    }
    if (mitBild === undefined) throw new Vorbedingung(`Nach „Check picture and improve“ kam keine Anfrage mit Bild an (Status ${q((await snap())?.status)})`);
    await warteSnap((x) => !x.running && x.rounds === 2, 20000);
    const zeilen = await cdp.evaluate<string[]>(`return Array.from(document.querySelectorAll(".svg-studio-panel .okit-vlist-row")).map((r) => ((r.querySelector(".okit-vlist-meta") || {}).textContent || "").trim());`);
    return { text: modell(text), bild: modell(mitBild), zeilen };
  };
  const gespeichert = (): Promise<string> => cdp.evaluate<string>(`return JSON.stringify(${P}.settings.llm.functions ?? null);`);
  try {
    await raeume();
    // Die Wahl der Verbindung stammt sonst von einem früheren Prüfpunkt (im vollen Lauf stand „zwei-b“ aus modellzeile-gruppen-je-endpunkt).
    await cdp.evaluate(`delete ${P}.settings.llm.functions; ${P}.settings.llm.choice = {}; await ${P}.saveSettings(); return true;`);
    const r = await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: endpunkte() });
    if (!r.installiert) throw new Error(`Fake-Manager nicht eingebaut: ${r.grund ?? "?"}`);
    await lauf("bild-modell-ohne-wahl", async () => {
      const f = await feld();
      const m = await beideLaeufe();
      const genannt = m.zeilen.length === 2 && m.zeilen.every((z) => z.includes("stub-modell"));
      record("bild-modell-ohne-wahl", f !== null && f.wert === "" && f.text === "Same as above" && m.text === "stub-modell" && m.bild === "stub-modell" && genannt,
        `Feld ${q(f)} · ohne Bild „${m.text}“ · mit Bild „${m.bild}“ (soll beide stub-modell) · Versionsliste ${q(m.zeilen)} · gespeichert ${await gespeichert()}`);
    });
    await lauf("bild-modell-eigene-wahl", async () => {
      const f = await feld(EIGEN);
      if (f === null) throw new Vorbedingung("Das Feld „Model for runs with an image“ erschien nicht mit der Modell-Liste");
      const m = await beideLaeufe();
      const genannt = m.zeilen.length === 2 && m.zeilen.filter((z) => z.includes("stub-modell")).length === 1 && m.zeilen.filter((z) => z.includes(EIGEN)).length === 1;
      record("bild-modell-eigene-wahl", f.wert === EIGEN && m.text === "stub-modell" && m.bild === EIGEN && genannt,
        `Feld „${f.text}“ · ohne Bild „${m.text}“ (soll stub-modell) · mit Bild „${m.bild}“ (soll ${EIGEN}) · Versionsliste ${q(m.zeilen)} nennt beide: ${genannt} · gespeichert ${await gespeichert()}`);
    });
    await lauf("bild-modell-anderer-endpunkt", async () => {
      // Die Wahl gilt nur an dem Endpunkt, an dem sie getroffen wurde: „Zwei“ bietet denselben Modellnamen an, das Bild geht dort trotzdem an dessen Standardmodell. Zurück am ersten gilt sie wieder.
      if (!(await gespeichert()).includes(EIGEN)) throw new Vorbedingung("Keine eigene Wahl gespeichert (Punkt davor)");
      const zwei = await beideLaeufe({ gruppe: "Zwei", modell: "zwei-a" });
      const zurueck = await beideLaeufe({ gruppe: "Stub", modell: "stub-modell" });
      record("bild-modell-anderer-endpunkt", zwei.text === "zwei-a" && zwei.bild === "zwei-a" && zurueck.text === "stub-modell" && zurueck.bild === EIGEN,
        `an „Zwei“: ohne Bild „${zwei.text}“, mit Bild „${zwei.bild}“ (soll beide zwei-a) · zurück an „Stub“: ohne Bild „${zurueck.text}“, mit Bild „${zurueck.bild}“ (soll ${EIGEN})`);
    });
  } finally {
    await raeume().catch(() => undefined);
    await cdp.evaluate(`delete ${P}.settings.llm.functions; ${P}.settings.llm.choice = {}; await ${P}.saveSettings(); return true;`).catch(() => undefined);
    await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [endpunktStub()] }).catch(() => undefined);
  }
}

/** Stand obsidian-kit 0.173.0: früheres Ergebnis auf ein bestehendes SVG, „New“ mit Verlauf, Darstellung in Notizen, Anfrage-Abschnitt und die Zeile für das Bild-Modell. Alles am Stub. */
async function punktKit173(): Promise<void> {
  const NEU = `document.querySelector(".okit-prompt-panel-new")`;
  const UEBERNEHMEN = `document.querySelector(".okit-prompt-panel-accept")`;

  await lauf("w50-verlauf-ergebnis-auf-bestehendes-svg", async () => {
    const name = "w50-verlauf-ergebnis-auf-bestehendes-svg";
    await raeume();
    await leereVerlauf();
    const datei = `${SMOKE_PRAEFIX}verlauf.svg`;
    const stand = KLEIN(40, 20);
    const fremd = KLEIN(44, 22);
    try {
      // Der Eintrag im Verlauf; die Zahl ist gesetzt, damit der Punkt nicht an der Vorgabe hängt.
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 10);
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
      await sleep(1000);
      const dateien = await verlaufDateien();
      if (dateien.length !== 1) throw new Vorbedingung(`Der Verlauf hat nicht genau einen Eintrag: ${q(dateien)}`);
      // Bestehendes SVG, ohne eigenen Auftrag in diesem Fenster.
      await raeume();
      await schreibe(datei, stand);
      await oeffneDateiImPanel(datei);
      if (!(await klick(`document.querySelector(".svg-studio-panel .okit-prompt-history")`))) throw new Vorbedingung("Verlauf-Knopf nicht klickbar");
      const verwenden = `document.querySelector(".prompt .okit-chat-archive-use-result")`;
      if ((await pollUntil<boolean>(cdp, `return ${verwenden} ? true : null;`, 6000, 150)) !== true) throw new Vorbedingung("Der Verlauf-Dialog bietet das Verwenden des Ergebnisses nicht an");
      if (!(await klick(verwenden))) throw new Vorbedingung("„Use result as starting point“ nicht klickbar");
      const runde = await warteSnap((s) => s.rounds === 1, 8000);
      if (runde === null) {
        record(name, false, `keine Runde auf ${datei} · Meldungen ${q(await meldungen())}`);
        return;
      }
      // Die Datei ändert sich, bevor übernommen wird: nichts darf geschrieben werden.
      await schreibe(datei, fremd);
      await sleep(500);
      if (!(await klick(UEBERNEHMEN))) throw new Vorbedingung("Übernehmen-Knopf nicht klickbar");
      const halt = await warteSnap((s) => !s.running && (s.statusClass.includes("is-error") || s.rounds === 0), 15000);
      const meldung = `${halt?.status ?? ""} ${halt?.hint ?? ""} ${(await meldungen()).join(" ")}`;
      const angehalten = halt !== null && halt.rounds === 1 && meldung.includes("The target has changed since the round");
      const unberuehrt = (await liesDatei(datei)) === fremd;
      if (!angehalten) {
        record(name, false, `nach der Änderung: Übernehmen nicht angehalten (Runden ${halt?.rounds}, Meldung ${q(meldung)}) · Datei unberührt ${unberuehrt}`);
        return;
      }
      // Wieder im gelesenen Stand: jetzt greift das Übernehmen.
      await schreibe(datei, stand);
      await sleep(500);
      if (!(await klick(UEBERNEHMEN))) throw new Vorbedingung("Zweites Übernehmen: Knopf nicht klickbar");
      const fertig = await warteSnap((s) => s.rounds === 0, 20000);
      const nachher = (await liesDatei(datei)) ?? "";
      const uebernommen = fertig !== null && nachher !== stand && nachher.includes(`id="wand-nord"`);
      record(name, unberuehrt && uebernommen, `Runde ohne eigenen Auftrag: ja · nach fremder Änderung angehalten, Datei unberührt ${unberuehrt} · im gelesenen Stand übernommen ${uebernommen}`);
    } finally {
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 50);
      await leereVerlauf();
    }
  });

  await lauf("w50-neu-ohne-rueckfrage", async () => {
    await raeume();
    await leereVerlauf();
    try {
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 10);
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
      if (!(await klick(NEU))) throw new Vorbedingung("„New“ nicht klickbar");
      const dialog = await warteDialog(2500);
      if (dialog !== null) await dialogKlick(/discard/i);
      const leer = await warteSnap((s) => s.rounds === 0, 5000);
      const dateien = await verlaufDateien();
      // Gegenprobe: ohne Verlauf fragt „New“ weiter.
      await raeume();
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 0);
      await oeffneNeuesPanel();
      stub.antworten([ANTWORT_ERZEUGEN]);
      await frage(PROMPT_ERZEUGEN);
      if (!(await klick(NEU))) throw new Vorbedingung("Gegenprobe: „New“ nicht klickbar");
      const ohneVerlauf = await warteDialog(4000);
      if (ohneVerlauf !== null) await dialogKlick(/keep/i);
      record("w50-neu-ohne-rueckfrage", dialog === null && leer !== null && dateien.length === 1 && ohneVerlauf !== null,
        `mit Verlauf: Rückfrage ${q(dialog?.paras ?? null)}, Fenster leer ${leer !== null}, Einträge ${dateien.length} · Verlauf aus: Rückfrage ${q(ohneVerlauf?.paras ?? null)}`);
    } finally {
      await setPluginSetting(cdp, PLUGIN_ID, "historyKeep", 50);
      await leereVerlauf();
    }
  });

  await lauf("w50-darstellung-in-notizen", async () => {
    await raeume();
    const svg = (inhalt: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 120">${inhalt}</svg>`;
    const durchsichtig = svg(`<circle id="punkt" cx="100" cy="60" r="40" fill="none" stroke="black" stroke-width="4"/>`);
    const flaechig = svg(`<rect id="flaeche" x="0" y="0" width="200" height="120" fill="tomato"/>`);
    const datei = `${SMOKE_PRAEFIX}durchsichtig.svg`;
    const notiz = `${SMOKE_PRAEFIX}darstellung.md`;
    const text = `\`\`\`svg-studio\n${durchsichtig}\n\`\`\`\n\n\`\`\`svg-studio\n${flaechig}\n\`\`\`\n\n![[${datei}]]\n`;
    interface Stil { kontur: string; grund: string }
    interface Lage { durch: Stil; flaeche: Stil; einbettung: Stil }
    const LESE = `
      const v = document.querySelector(".workspace-leaf.mod-active .markdown-preview-view");
      if (!v) return null;
      const bloecke = v.querySelectorAll(".svg-studio-block > img.svg-studio-img");
      const ein = v.querySelector(".internal-embed.image-embed > img");
      if (bloecke.length < 2 || !ein) return null;
      const stil = (e) => { const c = getComputedStyle(e); return { kontur: c.filter, grund: c.backgroundColor }; };
      return { durch: stil(bloecke[0]), flaeche: stil(bloecke[1]), einbettung: stil(ein) };`;
    /** Wartet auf die erwartete Darstellung und liefert sonst den letzten Stand (für die Meldung). */
    const messe = async (passt: (l: Lage) => boolean): Promise<{ ok: boolean; lage: Lage | null }> => {
      const ende = Date.now() + 8000;
      let lage: Lage | null = null;
      while (Date.now() < ende) {
        lage = await cdp.evaluate<Lage | null>(LESE);
        if (lage !== null && passt(lage)) return { ok: true, lage };
        await sleep(250);
      }
      return { ok: false, lage };
    };
    const kontur = (s: Stil): boolean => s.kontur.includes("drop-shadow");
    const MARKE = "rgb(255, 0, 255)";
    const alt = await cdp.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${q(PLUGIN_ID)}].settings.background));`);
    try {
      await setPluginSetting(cdp, PLUGIN_ID, "noteBackground", false);
      await setPluginSetting(cdp, PLUGIN_ID, "noteOutline", false);
      await setPluginSetting(cdp, PLUGIN_ID, "background", { on: true, tone: "custom", hex: "#ff00ff" });
      await schreibe(datei, durchsichtig);
      await oeffneNotiz(notiz, text, "preview");
      const aus = await messe((l) => !kontur(l.durch) && !kontur(l.einbettung) && l.durch.grund !== MARKE && l.einbettung.grund !== MARKE);
      await setPluginSetting(cdp, PLUGIN_ID, "noteOutline", true);
      const mitKontur = await messe((l) => kontur(l.durch) && kontur(l.einbettung) && !kontur(l.flaeche));
      await bildW50("w50-notiz-kontur");
      await setPluginSetting(cdp, PLUGIN_ID, "noteBackground", true);
      const mitGrund = await messe((l) => l.durch.grund === MARKE && l.flaeche.grund === MARKE && l.einbettung.grund === MARKE && !kontur(l.durch) && !kontur(l.einbettung));
      await bildW50("w50-notiz-hintergrund");
      await setPluginSetting(cdp, PLUGIN_ID, "noteOutline", false);
      await setPluginSetting(cdp, PLUGIN_ID, "noteBackground", false);
      const wieder = await messe((l) => !kontur(l.durch) && !kontur(l.einbettung) && l.durch.grund !== MARKE && l.einbettung.grund !== MARKE);
      const unveraendert = (await liesDatei(datei)) === durchsichtig && (await notizText(notiz)) === text;
      record("w50-darstellung-in-notizen", aus.ok && mitKontur.ok && mitGrund.ok && wieder.ok && unveraendert,
        `beide aus ${aus.ok} · Kontur nur um durchsichtige ${mitKontur.ok} ${q(mitKontur.lage)} · Hintergrund statt Kontur ${mitGrund.ok} ${q(mitGrund.lage)} · wieder aus ${wieder.ok} · Datei und Notiz unverändert ${unveraendert}`);
    } finally {
      await setPluginSetting(cdp, PLUGIN_ID, "noteOutline", false);
      await setPluginSetting(cdp, PLUGIN_ID, "noteBackground", false);
      await setPluginSetting(cdp, PLUGIN_ID, "background", alt);
    }
  });

  /** Frisches Plugin an genau diesem Endpunkt: die Verbindungen (Text und Bild) merken sich sonst den vorigen. */
  const mitEndpunkt = async (endpunkt: FakeEndpunkt): Promise<void> => {
    await raeume();
    const r = await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [endpunkt] });
    if (!r.installiert) throw new Vorbedingung(`Fake-Manager nicht eingebaut: ${r.grund ?? "?"}`);
    // Eine gespeicherte Wahl aus einem früheren Punkt oder Lauf bände sonst auch die Bild-Verbindung an ihren Endpunkt.
    await cdp.evaluate(`const p = app.plugins.plugins[${q(PLUGIN_ID)}]; delete p.settings.llm.functions; p.settings.llm.choice = {}; await p.saveSettings(); return true;`);
    await ladeNeu();
  };
  const inVerbindung = async <T>(fn: (sicht: Cdp) => Promise<T>): Promise<T> => {
    const e = await oeffnePluginEinstellungen(cdp, PLUGIN_ID);
    const sicht = e.sicht as Cdp;
    try {
      if (e.lage.art !== "abschnitte") await oeffneBereich(sicht, ["Connection", "Verbindung"]);
      return await fn(sicht);
    } finally {
      await e.schliessen();
    }
  };

  try {
    await lauf("w50-anfrage-abschnitt", async () => {
      // Familie und Backend nennt der Manager: nur dann gibt es die Zeile „Thinking level“.
      await mitEndpunkt({ ...endpunktStub(), family: "qwen3.8", backend: "lmstudio" });
      const r = await inVerbindung(async (sicht) => {
        const z = await pollUntil<{ temperatur: string; denkaufwand: number }>(sicht, `
          const t = document.querySelector('input[data-field="temperature"]');
          const stufe = Array.from(document.querySelectorAll(".setting-item-name")).some((n) => (n.textContent || "").trim() === "Thinking level");
          if (!t || !stufe) return null;
          const d = t.closest(".setting-item").querySelector(".setting-item-description");
          return { temperatur: ((d && d.textContent) || "").trim(), denkaufwand: document.querySelectorAll('input[data-field="reasoning_effort"]').length };`, 15000, 250);
        await sicht.evaluate(`document.querySelector('input[data-field="temperature"]')?.scrollIntoView({ block: "center", behavior: "instant" }); return true;`);
        if (bilderDir !== null) await bildSchreiben("w50-anfrage-abschnitt.png", await capture(sicht, undefined, 1, { sichtbarPruefen: false }));
        return z;
      });
      if (r === null) throw new Vorbedingung("Der Anfrage-Abschnitt zeigte nach 15 s weder das Temperatur-Feld noch die Denkstufe");
      record("w50-anfrage-abschnitt", r.temperatur.startsWith("How much the answers vary") && r.denkaufwand === 0,
        `Beschreibung „Temperature“ ${q(r.temperatur)} · eigene reasoning_effort-Felder neben der Denkstufe: ${r.denkaufwand}`);
    });

    await lauf("w50-bildmodell-zeile-ohne-endpunkt", async () => {
      // Der Stub-Endpunkt kann nur „chat“: für Läufe mit Bild antwortet keiner.
      await mitEndpunkt(endpunktStub());
      const GRUND = "No endpoint answers for this function";
      const ZEILE = `Array.from(document.querySelectorAll(".setting-item")).find((x) => ((x.querySelector(".setting-item-name") || {}).textContent || "").trim() === "Model for runs with an image")`;
      const desc = await inVerbindung(async (sicht) => {
        const lies = `const i = ${ZEILE}; const d = i && i.querySelector(".setting-item-description"); return d ? (d.textContent || "").trim() : null;`;
        await pollUntil<boolean>(sicht, `const i = ${ZEILE}; const d = i && i.querySelector(".setting-item-description"); return d && (d.textContent || "").includes(${q(GRUND)}) ? true : null;`, 12000, 250);
        await sicht.evaluate(`(${ZEILE})?.scrollIntoView({ block: "center", behavior: "instant" }); return true;`);
        if (bilderDir !== null) await bildSchreiben("w50-bild-modell-ohne-endpunkt.png", await capture(sicht, undefined, 1, { sichtbarPruefen: false }));
        return await sicht.evaluate<string | null>(lies);
      });
      record("w50-bildmodell-zeile-ohne-endpunkt", desc !== null && desc.includes("Used when an image or a sketch goes to the model") && desc.includes(GRUND), `Beschreibung der Zeile: ${q(desc)}`);
    });
  } finally {
    if (gewaehlt("w50-anfrage-abschnitt", "w50-bildmodell-zeile-ohne-endpunkt")) {
      await raeume().catch(() => undefined);
      await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [endpunktStub()] }).catch(() => undefined);
      await ladeNeu().catch(() => undefined);
    }
  }
}

/** Rest 11: „Namen vergeben“, Folgerunde eines ECHTEN Modells, Handänderung dazwischen. Nur mit `SMOKE_LLM_URL` und `SMOKE_LLM_MODEL` (der Stub belegt nicht, dass ein Modell
 *  auf den vergebenen ids aufbaut); der Treiber lädt kein Modell. Zwei Handänderungen auf denselben Runden: ein `rect` VOR dem benannten verschiebt `rect-1` (Abbruch mit Meldung,
 *  nichts geschrieben); die Ellipse der Task verschiebt keinen Namen (die Zähler laufen je Tag) und wird deshalb samt Folgerunde übernommen. */
async function punktFolgerundeNachNamen(): Promise<void> {
  const name = "rest11-folgerunde-nach-namen-vergeben";
  if (!gewaehlt(name)) return;
  const url = (process.env.SMOKE_LLM_URL ?? "").trim().replace(/\/(v1\/?)?$/, "");
  const modell = (process.env.SMOKE_LLM_MODEL ?? "").trim();
  if (url === "" || modell === "") {
    skipped(name, "braucht ein echtes Modell: SMOKE_LLM_URL und SMOKE_LLM_MODEL setzen (Endpunkt läuft, Modell geladen; der Treiber lädt keines)");
    return;
  }
  await lauf(name, async () => {
    const llmVorher = await cdp.evaluate<unknown>(`return JSON.parse(JSON.stringify(app.plugins.plugins[${q(PLUGIN_ID)}].settings.llm));`);
    try {
      await raeume();
      await stelleFixturenHer();
      const fm = await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [{ id: "smoke-echt", label: "Echt", url, models: [modell], defaultModel: modell, capabilities: ["chat"] }] });
      if (!fm.installiert) throw new Vorbedingung(`Fake-Manager nicht eingebaut: ${fm.grund ?? "?"}`);
      await oeffneDateiImPanel("unbenannt.svg");
      if ((await warteSnap((s) => s.notices.some((n) => /no name/i.test(n.text)), 8000)) === null) throw new Vorbedingung(`Keine Karte „ohne Namen“ (Karten: ${q((await snap())?.notices)})`);
      if (!(await klickText(".svg-studio-notice", /Assign names/))) throw new Vorbedingung("Knopf „Assign names“ nicht klickbar");
      if ((await warteSnap((s) => s.rounds === 1, 8000)) === null) throw new Vorbedingung("Die Runde „Namen vergeben“ kam nicht");
      const zeile = await pollUntil<string>(cdp, `const s = document.querySelector(".svg-studio-panel .okit-model-bar-select"); const t = s && s.selectedOptions[0] ? s.selectedOptions[0].textContent || "" : ""; return t.includes(${q(modell)}) ? t : null;`, 15000, 250);
      if (zeile === null) throw new Vorbedingung(`Die Modellzeile zeigt nicht ${modell}; es wird nichts gesendet`);
      const folge = await frage("Färbe den Kreis mit der id circle-1 dunkelrot (#8b0000). Ändere sonst nichts.", 600000);
      // Eine Antwort als ganzes Bild bräche mit „Ziel geändert“ ab: dann ist der Gegenstand (Namen) nicht erreicht.
      if (folge.rounds !== 2 || !(folge.metas[1] ?? "").endsWith(":list")) throw new Vorbedingung(`Die Folgerunde ist keine Änderungsliste (Runden ${folge.rounds}, ${q(folge.metas)})`);

      const ausgang = fixtur("unbenannt.svg");
      const verschoben = ersetze(ausgang, "  <rect ", `  <rect x="1" y="1" width="4" height="4" fill="#554433"/>\n  <rect `);
      await schreibe("unbenannt.svg", verschoben);
      await sleep(500);
      const abbruch = await uebernimm();
      const meldung = `${abbruch.snap.status ?? ""} ${abbruch.snap.hint ?? ""}`;
      const gemeldet = !abbruch.ok && meldung.includes("The elements without names have changed since the round; assign names again");
      const unberuehrt = (await liesDatei("unbenannt.svg")) === verschoben;

      await schreibe("unbenannt.svg", ersetze(ausgang, "</svg>", `  <ellipse cx="50" cy="45" rx="6" ry="3" fill="#554433"/>\n</svg>`));
      await sleep(500);
      // Nicht `uebernimm`: die Fehlermeldung von eben steht noch und gälte dort sofort als Ergebnis.
      if (!(await klick(`document.querySelector(".okit-prompt-panel-accept")`))) throw new Vorbedingung(`Zweites Übernehmen: Knopf nicht klickbar (nach dem Abbruch: ${q(meldung)})`);
      const zweites = await warteSnap((s) => s.rounds === 0, 20000);
      const text = (await liesDatei("unbenannt.svg")) ?? "";
      const benannt = ["rect-1", "circle-1", "line-1", "ellipse-1"].filter((id) => text.includes(`id="${id}"`));
      record(name, gemeldet && unberuehrt && zweites !== null && benannt.length === 4,
        `Modell ${modell}, Folgerunde ${q(folge.metas[1])} · rect davor eingefügt: Meldung ${gemeldet ? "kam" : `fehlt (${q(meldung)})`}, Datei unberührt: ${unberuehrt} · Ellipse am Ende: Übernehmen ${zweites !== null ? "ok" : q((await snap())?.status)}, ids ${q(benannt)}`);
    } finally {
      await raeume().catch(() => undefined);
      await setPluginSetting(cdp, PLUGIN_ID, "llm", llmVorher).catch(() => undefined);
      await installFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID], endpunkte: [endpunktStub()] }).catch(() => undefined);
    }
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("setup")) {
    setup();
    return;
  }
  const portArg = args.value("port");
  if (!portArg || !Number.isInteger(Number(portArg))) throw new Error("--port <Port> ist Pflicht (Zweitinstanz, z. B. --port 9660) — kein Standardport.");
  port = Number(portArg);
  bilderDir = args.value("bilder") ?? null;
  const nurArg = args.value("nur");
  if (nurArg !== undefined) {
    nur = new Set(nurArg.split(",").map((x) => x.trim()));
    for (const n of nur) if (!(PUNKTE as readonly string[]).includes(n)) throw new Error(`--nur: unbekannter Prüfpunkt ${n}`);
  }

  console.log(`GUI-Smoke svg-studio — Obsidian auf Port ${port}`);
  const verbunden = await attachTo("workspace", port, REPO_NAME);
  if (verbunden === null) throw new Error(`Kein Obsidian-Hauptfenster auf Port ${port} für Vault „${REPO_NAME}“. Läuft die Zweitinstanz (Rezept im Dateikopf)?`);
  cdp = verbunden;
  await cdp.mitschnitt((z) => { konsole.push(z.slice(0, 400)); });
  stub = await startLlmStub({ models: ["stub-modell"] });
  console.log(`LLM-Stub: ${stub.url}`);

  let neuGestartet = false;
  let farbklasse = "";
  let themaWar: string | null = null;
  const zustandZurueck = async (): Promise<void> => {
    try {
      await cdp.evaluate(`delete app.vault.create; return true;`);
      if (farbklasse !== "") await cdp.evaluate(`document.body.className = ${q(farbklasse)}; return true;`);
      void themaWar;
      await setzeAcceptAs("file");
      await entferneFakeManager(cdp, { pluginId: MANAGER_ID, invalidiere: [PLUGIN_ID] });
    } catch { console.log("  ! Aufräumen im Renderer fehlgeschlagen — Staging-Vault von Hand prüfen"); }
    await stub.stop().catch(() => undefined);
  };
  const zustand = beimAbbruch(zustandZurueck, "Panel, Einstellung, Fake-Manager und Stub zurücksetzen");
  try {
    const v = await bereiteVor(cdp);
    farbklasse = await cdp.evaluate<string>(`return document.body.className;`);
    await setWindowSize(cdp, 1400, 1000);
    await raeume();
    await stelleFixturenHer();
    await lauf("plugin-geladen", async () => {
      record("plugin-geladen", true, `${v.hinweis} · ${v.neu} · Obsidian ${v.version ?? "?"}${v.versionPasst === false ? " (NICHT 1.16)" : ""}`);
    });

    await punktBlock();
    await punktLaufzeitSchutz();
    await punktBomUndKosten();
    await punktPanelTeuerBraucht();
    await punktEinbettung();
    await punktKnopfOeffnetPanel();
    await punktKnopfLiveVorschau();
    await punktEinstellungen();
    await punktExport();
    await punktSchnappschuss();
    await punktErzeugen();
    await punktRueckfrage();
    await punktSchattenwurzel();
    await punktFokusUndErreichbarkeit();
    await punktModellzeileGruppen();
    await punktUebernehmenDatei();
    await punktUebernehmenBlock();
    await punktBlockVerschoben();
    await punktQuellmodusCrlf();
    await punktLesemodus();
    await punktSperre();
    await punktZweiKnoepfe();
    await punktSchnappschussBlock();
    await punktLaufUeberlebtSchliessen();
    await punktHinweisKnopfAusDemEditor();
    await punktBestand();
    await punktNichtzeichen();
    await punktSchliessen();
    await punktPopout();
    await punktRandfaelle();
    await punktPruefliste();
    await punktFelder();
    await punktGrosseDatei();
    await punktWelle50();
    await punktBildModell();
    await punktKit173();

    await punktFolgerundeNachNamen();
    if (gewaehlt("mobil-geraet-tastatur")) skipped("mobil-geraet-tastatur", "am Gerät zu messen (iPhone, Web-Inspektor, Tastatur offen): Auftrag des Masters, Plan „Mobil am Gerät“ M4 bis M6; die Emulation hat keine Bildschirmtastatur");

    await raeume();
    if (gewaehlt("mobil-emulation", "mobil-trefflaeche-44px", "mobil-pruefliste-trefflaeche-44px", "mobil-felder", "mobil-tastaturabstand")) await punktMobil();
    // Zuletzt: der Punkt beendet die Instanz hart und startet sie neu; alles danach liefe gegen eine andere Instanz.
    neuGestartet = await punktBeendenImWachfenster();
    neuGestartet = (await punktAbsturzNeustart()) || neuGestartet;
    if (nur !== null) for (const n of PUNKTE) if (!bilanz.eintraege().some((p) => p.name === n)) skipped(n, "nicht gewählt (--nur, Entwicklungslauf)");
  } finally {
    await zustand.schliesse();
    if (!istAbgebrochen()) {
      try { await raeume(); } catch { /* die Instanz wird beendet, der Staging-Vault wird beim nächsten Lauf neu gebaut */ }
    }
  }
  if (istAbgebrochen()) return;
  cdp.close();
  // Die neu gestartete Instanz gehört nicht mehr dem Aufrufer (messlauf.sh kennt nur die erste PID): hier beenden, nur über den vollen Profilpfad.
  if (neuGestartet) {
    if (process.env.UD !== undefined && process.env.UD !== "") { try { execFileSync("pkill", ["-f", profilMuster(process.env.UD)]); } catch { /* schon weg */ } }
  }
  bilanz.abschluss();
}

runDriver(main);
