/**
 * Aufnahmen für die Store-Bilder und den README-Clip: dunkles Standard-Theme, nur das Panel, am Desktop und in der Mobil-Emulation. Die README-Bilder
 * bleiben bei `shots.ts`. Vertrag: `docs/images/README.md` § Store listing. Gemeinsame Schritte (dunkel, Herkunft, Bild samt JSON, Sequenz):
 * `tools/obsidian-cdp/` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port, Lock holen, Arbeitsbaum committet (Dach: tools/obsidian-cdp/messlauf.sh mit RUNNER=listing, VAULT=svg-studio)
 * npm run listing -- --port <port> --only proben[,karten,…] --proben 3 [--art paar|karten|icon|bild|grundriss, mehrere mit Komma]
 * npm run listing -- --port <port> --only roboter [--paar <nr>] [--breite 400]
 * npm run listing -- --port <port> --only ergebnis,vorher,nachher [--paar <nr>]
 * ```
 *
 * Zeichnungen sind echte Antworten des Modells in LM Studio (`fixture/listing/motive.json`). `proben` legt sie unter `out/listing/` ab und prüft sie.
 * Standbilder spielen eine abgelegte Antwort über einen lokalen Wiedergabe-Server ab (Vorgabe: die erste, die alle Prüfungen besteht).
 * Die Sequenz läuft ohne `--paar` live gegen LM Studio, mit `--paar <nr>` als Wiedergabe dieses Paars samt seiner gemessenen Antwortzeiten.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, env, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, clearNotices, closeExtraLeaves, installiereAbbruch, mitAufraeumen, pollUntil, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { corsDurchreicher } from "../../../tools/obsidian-cdp/cors-durchreicher.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import { startLlmStub, type LlmStub } from "../../../tools/obsidian-cdp/llm-stub.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import { capture, setWindowSize, type Rect } from "../../../tools/obsidian-cdp/shot.js";
import { requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { scanElements, type SvgElement } from "../src/vendor/kit-app/svg-studio/core/elements";

const REPO_NAME = "svg-studio";
const PLUGIN_ID = "svg-studio";
const VIEW_TYPE = "svg-studio-panel";
const OUT_DIR = "out/listing";
const FIXTURE = "docs/images/fixture/listing";
const NOTIZ = "Saturday.md";
const LM = "http://localhost:1234";
/** iPhone Pro Max, wie bei den Schwester-Plugins. */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
/** Clip: schmal, höchstens 438 × 408, sonst fällt 12-px-Schrift im Clip unter 26 px. `--breite` macht es schmaler, wenn eine Zeichnung zu hoch ist. */
const SEQUENZ = { name: "roboter", breite: 420, hoehe: 408, dichte: 3 };
/** Die erste Antwort lädt das Modell in LM Studio. */
const MODELL_FRIST = 300_000;

interface Motive {
  modell: string;
  idHinweis: string;
  /** `ziel`: Wortteil der ids, die die Änderung treffen darf. `antippen`: id des Elements, das am Telefon angetippt wird. */
  paar: { auftrag: string; aenderung: string; ziel: string; antippen: string };
  karten: { aenderung: string };
  icon: { auftrag: string };
  bild: { auftrag: string };
  grundriss: { auftrag: string };
}
type Art = "paar" | "karten" | "icon" | "bild" | "grundriss";
const ARTEN: Art[] = ["paar", "karten", "icon", "bild", "grundriss"];

/** Was eine Probe ablegt. Antworten eines Modells, das nicht in LM Studio läuft, legt man von Hand in derselben Form ab (gleiche Prompts, siehe `core/protocol.ts`). `svg` sind die Stände der Runden, wie das Panel sie zeigt. */
interface Probe {
  art: Art;
  ok: boolean;
  befunde: string[];
  auftraege: string[];
  ms: number[];
  stilvorgaben: string;
  svg: string[];
  /** Höhe durch Breite der Zeichnung in der Vorschau; über etwa 0,8 passt sie nicht ins Clip-Fenster. */
  format?: number;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const q = (wert: unknown): string => JSON.stringify(wert);
const PLUGIN = `app.plugins.plugins[${q(PLUGIN_ID)}]`;
const PANEL = `[...document.querySelectorAll(".svg-studio-panel")].find((e) => e.getBoundingClientRect().height > 1)`;
const IM_PANEL = (selektor: string): string => `(${PANEL})?.querySelector(${q(selektor)})`;
const FELD = IM_PANEL(".okit-prompt-panel-input");
const SENDEN = IM_PANEL(".okit-prompt-panel-send");
const BUEHNE = IM_PANEL(".okit-prompt-panel-preview .svg-studio-stage");
const BILD = `(${BUEHNE})?.shadowRoot?.querySelector("svg")`;
const KARTEN = `[...((${PANEL})?.querySelectorAll(".okit-prompt-panel-changes .okit-review-card") ?? [])]`;

const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const motive = (): Motive => JSON.parse(readFileSync(join(cwd(), FIXTURE, "motive.json"), "utf-8")) as Motive;

/** Der Treiber erkennt den Zustand nicht (anderes DOM, andere Version): der Lauf bricht ab. */
class ZustandUnbekannt extends Error {}

/** Eine Logzeile je Schritt, mit Uhrzeit; der letzte steht in der Fehlermeldung des Motivs. */
let letzterSchritt = "";
function spur(text: string): void {
  letzterSchritt = text;
  console.log(`    · ${new Date().toISOString().slice(11, 23)} ${text}`);
}

async function diagnose(cdp: Cdp): Promise<string> {
  const ordner = env["LISTING_DIAGNOSE"] ?? join(cwd(), OUT_DIR);
  mkdirSync(ordner, { recursive: true });
  const pfad = join(ordner, "zustand-unbekannt.html");
  writeFileSync(pfad, await cdp.evaluate<string>(`return document.body.outerHTML;`).catch((e: unknown) => String(e)));
  return pfad;
}

async function warte<T>(cdp: Cdp, ausdruck: string, was: string, ms = 15_000): Promise<T> {
  // Elemente und Obsidian-Objekte lassen sich nicht über CDP zurückgeben, sie zählen nur als erfüllt.
  const wert = await pollUntil<T>(cdp, `const w = await (async () => (${ausdruck}))(); if (!w) return null; return typeof w !== "object" || Object.getPrototypeOf(w) === Object.prototype ? w : true;`, ms, 150);
  if (wert === null) throw new ZustandUnbekannt(`${was} (HTML: ${await diagnose(cdp)})`);
  return wert;
}

async function rechteck(cdp: Cdp, ausdruck: string, was: string): Promise<Rect> {
  const r = await cdp.evaluate<Rect | null>(`const e = ${ausdruck}; if (!e) return null; const r = e.getBoundingClientRect(); return r.height > 1 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;`);
  if (!r) throw new ZustandUnbekannt(`${was} hat keine Fläche (HTML: ${await diagnose(cdp)})`);
  return r;
}

// ---------------------------------------------------------------------------
// Eingaben
// ---------------------------------------------------------------------------

const zeigerWeg = (cdp: Cdp): Promise<unknown> => cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, buttons: 0 });

async function klickBei(cdp: Cdp, x: number, y: number): Promise<void> {
  const m = { x, y, button: "left", clickCount: 1 };
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseMoved", button: "none" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mousePressed" });
  await cdp.send("Input.dispatchMouseEvent", { ...m, type: "mouseReleased" });
}

/** Echter Klick auf die Mitte des Elements, das `finde` liefert; erst wenn es still steht und nichts darüber liegt. */
async function klickAuf(cdp: Cdp, finde: string, was: string): Promise<{ x: number; y: number }> {
  const p = await warte<{ x: number; y: number }>(cdp, `(async () => {
    const e = ${finde}; if (!e || e.disabled) return null;
    const a = e.getBoundingClientRect();
    await new Promise((r) => setTimeout(r, 80));
    const b = e.getBoundingClientRect();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    const oben = document.elementFromPoint(x, y);
    return b.height > 1 && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && oben && (oben === e || e.contains(oben)) ? { x, y } : null;
  })()`, `${was} fehlt, ist verdeckt oder steht nicht still`);
  spur(`Klick: ${was} bei ${Math.round(p.x)},${Math.round(p.y)}`);
  await klickBei(cdp, p.x, p.y);
  return p;
}

/** Jedes Element zu `ausdruck` liegt ganz im Ausschnitt und ist in der Mitte und nahe am unteren Rand nicht verdeckt (die Fußzeile klebt). */
async function ganzImBild(cdp: Cdp, box: Rect, ausdruck: string, was: string): Promise<void> {
  const befund = await cdp.evaluate<string>(`
    const e = ${ausdruck}; if (!e) return "fehlt";
    const r = e.getBoundingClientRect();
    if (!(r.height > 1 && r.left >= ${box.x - 1} && r.right <= ${box.x + box.width + 1} && r.top >= ${box.y - 1} && r.bottom <= ${box.y + box.height + 1})) return "ragt heraus: " + [r.x, r.y, r.width, r.height].map(Math.round).join(", ");
    for (const y of [r.y + r.height / 2, r.bottom - 3]) {
      const o = document.elementFromPoint(r.x + r.width / 2, y);
      if (!o || !(o === e || e.contains(o))) return "verdeckt bei y=" + Math.round(y);
    }
    return "";`);
  if (befund !== "") throw new Error(`${was} ${befund}`);
}

/** Lage und Schriftgröße der Stellen im Log: daraus kommen die Ausschnitte in `stueck.json`. */
async function massLog(cdp: Cdp, stellen: Record<string, string>): Promise<void> {
  const m = await cdp.evaluate<string[]>(`
    const aus = [];
    for (const [name, liste] of Object.entries({ ${Object.entries(stellen).map(([n, a]) => `${q(n)}: [${a}].flat()`).join(", ")} }))
      for (const e of liste) if (e) { const r = e.getBoundingClientRect(); aus.push(name + " [" + [r.x, r.y, r.width, r.height].map(Math.round).join(", ") + "] " + getComputedStyle(e).fontSize); }
    return aus;`);
  spur(`Maße in CSS-Pixeln: ${m.join(" · ")}`);
}

/** Rollt das Panel wie mit dem Rad, bis `ausdruck` oben steht. */
async function rolleZu(cdp: Cdp, ausdruck: string): Promise<void> {
  await cdp.evaluate(`
    const e = ${ausdruck}; if (!e) return false;
    let s = e.parentElement;
    while (s && !(s.scrollHeight > s.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
    if (s) s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top - 4;
    await new Promise((r) => setTimeout(r, 300));
    return true;`);
}

const rolleNachOben = (cdp: Cdp): Promise<unknown> => cdp.evaluate(`
  for (let s = ${FELD}?.parentElement; s; s = s.parentElement) s.scrollTop = 0;
  await new Promise((r) => setTimeout(r, 300));
  return true;`);

/** Die Vorschau samt Kopfzeile oben; passt die Zeichnung so nicht über die Fußzeile, rückt nur die Zeichnung nach oben. */
async function zeigeVorschau(cdp: Cdp, box: Rect): Promise<void> {
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-preview"));
  try {
    await ganzImBild(cdp, box, BUEHNE, "die Zeichnung");
  } catch {
    await rolleZu(cdp, BUEHNE);
    await ganzImBild(cdp, box, BUEHNE, "die Zeichnung (Ausweg: --breite kleiner oder ein Paar mit breiterer viewBox)");
  }
}

// ---------------------------------------------------------------------------
// Prüfungen an den SVG-Ständen
// ---------------------------------------------------------------------------

const DEUTSCH = new Set(["ballon", "heissluftballon", "himmel", "huegel", "hugel", "berg", "korb", "seil", "seile", "wolke", "wolken", "sonne", "mond", "wand", "baum", "haus", "dach", "fenster", "tuer", "boden", "wiese", "gras", "streifen", "rechts", "links", "mitte", "hintergrund", "vordergrund"]);

function deutscheIds(svg: string): string[] {
  return scanElements(svg).elements.flatMap((e) => (e.id !== null && (/[^\x20-\x7e]/.test(e.id) || e.id.toLowerCase().split(/[-_\d\s]+/).some((w) => DEUTSCH.has(w))) ? [e.id] : []));
}

/** Schlüssel der Elemente, die zum Ziel der Änderung gehören: `paar.ziel` in der eigenen id oder in einer darüber, dazu die Verläufe, auf die sie zeigen. */
function zumZiel(svg: string): { elemente: SvgElement[]; schluessel: Set<string> } {
  const elemente = scanElements(svg).elements;
  const nach = new Map(elemente.map((e) => [e.key, e]));
  const amZiel = (e: SvgElement | undefined, probe: (id: string) => boolean): boolean => {
    for (; e; e = e.parentKey === null ? undefined : nach.get(e.parentKey)) if (e.id !== null && probe(e.id)) return true;
    return false;
  };
  const schluessel = new Set(elemente.filter((e) => amZiel(e, (id) => id.toLowerCase().includes(motive().paar.ziel))).map((e) => e.key));
  const verweise = new Set(elemente.filter((e) => schluessel.has(e.key)).flatMap((e) => [...svg.slice(e.start, e.openEnd).matchAll(/url\(#([^)]+)\)/g)].map((m) => m[1]!)));
  for (const e of elemente) if (amZiel(e, (id) => verweise.has(id))) schluessel.add(e.key);
  return { elemente, schluessel };
}

/** Nach der Änderung hat das Ziel eine neue Farbe, jedes andere Element ohne Kinder byte-gleich. */
function pruefeAenderung(vorher: string, nachher: string): string[] {
  const a = zumZiel(vorher);
  const b = zumZiel(nachher);
  const befunde: string[] = [];
  if (a.schluessel.size === 0) return [`keine id mit „${motive().paar.ziel}“`];
  const farben = (svg: string, x: ReturnType<typeof zumZiel>): string[] =>
    x.elemente.filter((e) => x.schluessel.has(e.key)).flatMap((e) => [...svg.slice(e.start, e.openEnd).matchAll(/(?:fill|stroke|stop-color)\s*[=:]\s*["']?\s*([#a-zA-Z0-9]+)/g)].map((m) => m[1]!));
  const alt = farben(vorher, a);
  if (!farben(nachher, b).some((f) => !alt.includes(f))) befunde.push("das Ziel hat keine neue Farbe");
  const eltern = new Set(a.elemente.map((e) => e.parentKey));
  const danach = new Map(b.elemente.map((e) => [e.key, nachher.slice(e.start, e.end)]));
  const anders = a.elemente.filter((e) => !eltern.has(e.key) && !a.schluessel.has(e.key) && danach.get(e.key) !== vorher.slice(e.start, e.end)).map((e) => e.key);
  if (anders.length > 0) befunde.push(`außerhalb des Ziels geändert: ${anders.join(", ")}`);
  return befunde;
}

// ---------------------------------------------------------------------------
// Ablage der Proben
// ---------------------------------------------------------------------------

const probenOrdner = (art: Art): string => join(cwd(), OUT_DIR, art === "paar" ? "proben" : `proben-${art}`);

function liesProbe(art: Art, nr?: string): Probe & { nr: string } {
  const ordner = probenOrdner(art);
  const nummern = existsSync(ordner) ? readdirSync(ordner).filter((n) => existsSync(join(ordner, n, "ergebnis.json"))).sort((a, b) => Number(a) - Number(b)) : [];
  const lies = (n: string): Probe & { nr: string } => ({ ...(JSON.parse(readFileSync(join(ordner, n, "ergebnis.json"), "utf-8")) as Probe), nr: n });
  if (nr !== undefined) {
    if (!nummern.includes(nr)) throw new Error(`Probe ${art} ${nr} fehlt in ${ordner}`);
    return lies(nr);
  }
  const gut = nummern.map(lies).find((p) => p.ok);
  if (!gut) throw new Error(`Keine bestandene Probe ${art} in ${ordner}: erst --only proben --proben 3 --art ${art} (oder eine Nummer mit --${art} <nr> wählen)`);
  return gut;
}

/** Hat eine frühere Paar-Probe deutsche ids gebracht, gelten die Stilvorgaben auch für weitere Läufe am Modell. */
function stilAusProben(): string {
  const ordner = probenOrdner("paar");
  if (!existsSync(ordner)) return "";
  const m = motive();
  const deutsch = readdirSync(ordner).some((n) => {
    const datei = join(ordner, n, "ergebnis.json");
    if (!existsSync(datei)) return false;
    const p = JSON.parse(readFileSync(datei, "utf-8")) as Probe;
    return p.stilvorgaben === m.idHinweis || p.befunde.some((b) => b.startsWith("deutsche"));
  });
  if (deutsch) spur(`Frühere Proben brachten deutsche ids: „${m.idHinweis}“ steht in den Stilvorgaben (Style requirements)`);
  return deutsch ? m.idHinweis : "";
}

// ---------------------------------------------------------------------------
// Modell: LM Studio (über den CORS-Durchreicher) oder Wiedergabe
// ---------------------------------------------------------------------------

async function pruefeModell(modell: string): Promise<void> {
  const antwort = await fetch(`${LM}/v1/models`, { signal: AbortSignal.timeout(10_000) });
  const ids = ((await antwort.json()) as { data: { id: string }[] }).data.map((m) => m.id);
  if (!ids.includes(modell)) throw new Error(`LM Studio auf ${LM} führt ${modell} nicht (Liste: ${ids.join(", ")})`);
}

/** Lädt das Modell, ohne aufzuzeichnen: die gemessene Wartezeit enthält die Ladezeit nicht. */
async function waermeAn(modell: string): Promise<void> {
  spur("Probeanfrage an LM Studio (lädt das Modell)");
  const antwort = await fetch(`${LM}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: modell, messages: [{ role: "user", content: "Reply with OK." }], max_tokens: 4, temperature: 0, reasoning_effort: "none" }),
    signal: AbortSignal.timeout(MODELL_FRIST),
  });
  if (!antwort.ok) throw new Error(`Probeanfrage: HTTP ${antwort.status} ${await antwort.text()}`);
  await antwort.text();
}

// ---------------------------------------------------------------------------
// Plugin und Fenster
// ---------------------------------------------------------------------------

async function dialogeZu(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    for (let i = 0; i < 4; i++) {
      const zu = [...document.querySelectorAll(".modal-container")].at(-1);
      if (!zu) break;
      (zu.querySelector(".modal-close-button, .modal-header-button") ?? zu.querySelector(".modal-bg"))?.click();
      await new Promise((r) => setTimeout(r, 400));
    }
    return true;
  `);
}

/** Panel zu, Sitzung weg, Plugin neu geladen (Auftragsfeld und Verlauf leer), Verbindung auf `endpunkt`. */
async function frisch(cdp: Cdp, endpunkt: string, stil = ""): Promise<void> {
  spur("Plugin auf Anfang");
  await zeigerWeg(cdp);
  await dialogeZu(cdp);
  await cdp.evaluate(`
    ${PLUGIN}?.host?.discard();
    app.workspace.detachLeavesOfType(${q(VIEW_TYPE)});
    for (const l of app.workspace.getLeavesOfType("markdown")) await l.setViewState({ type: "empty" });
    await app.plugins.disablePlugin(${q(PLUGIN_ID)});
    await app.plugins.enablePlugin(${q(PLUGIN_ID)});
    const p = ${PLUGIN};
    p.settings.llm.endpoints = [{ id: "listing", url: ${q(endpunkt)}, model: ${q(motive().modell)} }];
    p.settings.llm.choice = {};
    Object.assign(p.settings, { historyKeep: 0, styleHints: ${q(stil)}, autoShow: true });
    await p.saveSettings();
    p.llm.invalidate();
    await p.llm.resolve();
    const f = app.vault.getAbstractFileByPath(${q(NOTIZ)});
    if (f) await app.vault.delete(f);
    return true;
  `);
  await closeExtraLeaves(cdp);
  await clearNotices(cdp);
}

/** Am Desktop liegt das Panel im Hauptbereich (dorthin lässt es sich ziehen), am Telefon in der rechten Schublade. */
async function oeffnePanel(cdp: Cdp, mobil: boolean): Promise<void> {
  await cdp.evaluate(mobil
    ? `app.commands.executeCommandById(${q(`${PLUGIN_ID}:new-svg`)}); return true;`
    : `const l = app.workspace.getLeaf(false); await l.setViewState({ type: ${q(VIEW_TYPE)}, active: true }); app.workspace.setActiveLeaf(l, { focus: true }); return true;`);
  await warte(cdp, `${FELD} && ${SENDEN}`, "das Panel öffnet nicht");
  await warte(cdp, `[...((${PANEL}).querySelectorAll("select option") ?? [])].some((o) => o.textContent.includes(${q(motive().modell)}))`, "die Modellzeile nennt das Modell nicht");
  await sleep(500);
}

async function fenster(cdp: Cdp, breite: number, hoehe: number): Promise<void> {
  await cdp.evaluate(`window.require("electron").remote.getCurrentWindow().setMinimumSize(200, 200); return true;`);
  await cdp.send("Emulation.clearDeviceMetricsOverride");
  await setWindowSize(cdp, breite, hoehe);
  await sleep(500);
  const messen = (): Promise<{ w: number; h: number }> => cdp.evaluate("return { w: window.innerWidth, h: window.innerHeight };");
  let ist = await messen();
  if (ist.h < hoehe - 2) {
    // macOS macht kein Fenster höher als der freie Bildschirm; die Fläche gibt dann die Emulation vor, ohne Mobil-Modus und mit der Dichte des Bildschirms.
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: breite, height: hoehe, deviceScaleFactor: 0, mobile: false });
    await sleep(500);
    ist = await messen();
    spur(`Fenster ${breite} × ${hoehe} emuliert, der Bildschirm ist niedriger`);
  }
  if (Math.abs(ist.w - breite) > 2 || Math.abs(ist.h - hoehe) > 2) throw new Error(`Fenster ${ist.w} × ${ist.h} statt ${breite} × ${hoehe}`);
}

/** Auftrag ins Feld, ohne Tippbilder (für Standbilder und Proben). */
async function schreibe(cdp: Cdp, text: string): Promise<void> {
  await rolleNachOben(cdp);
  await cdp.evaluate(`const f = ${FELD}; f.focus(); f.select(); return true;`);
  await cdp.send("Input.insertText", { text });
  await warte(cdp, `${FELD}.value === ${q(text)}`, "der Auftrag steht nicht im Feld");
}

const rundenZahl = `(${PLUGIN}.host.session().rounds.rounds.length)`;

/** Wartet auf das Ende des Laufs und prüft, dass eine neue Runde mit Bild dasteht; liefert die Millisekunden ab `ab`. */
async function fertig(cdp: Cdp, runde: number, ab: number): Promise<number> {
  await warte(cdp, `!${PLUGIN}.host.busy() && (${rundenZahl} === ${runde} || (${PANEL}).querySelector(".okit-prompt-panel-status.is-error"))`, `Runde ${runde} wird nicht fertig`, MODELL_FRIST);
  const ms = Date.now() - ab;
  const fehler = await cdp.evaluate<string>(`return ${rundenZahl} === ${runde} ? "" : (${PANEL}).querySelector(".okit-prompt-panel-status")?.textContent ?? "";`);
  if (fehler !== "") throw new Error(`das Panel meldet statt Runde ${runde}: ${fehler}`);
  await warte(cdp, BILD, "die Vorschau zeigt kein Bild");
  return ms;
}

const staende = (cdp: Cdp): Promise<string[]> => cdp.evaluate<string[]>(`return ${PLUGIN}.host.session().rounds.rounds.map((r) => r.result);`);

async function sende(cdp: Cdp, auftrag: string, runde: number, knopf: "Create" | "Change"): Promise<number> {
  await schreibe(cdp, auftrag);
  await warte(cdp, `${SENDEN}.textContent.trim() === ${q(knopf)} && !${SENDEN}.disabled`, `der Knopf heißt nicht „${knopf}“`);
  const ab = Date.now();
  await klickAuf(cdp, SENDEN, knopf);
  await zeigerWeg(cdp);
  return fertig(cdp, runde, ab);
}

/** Spielt die Antworten einer Probe über den Wiedergabe-Server in ein frisches Panel. */
async function spiele(cdp: Cdp, stub: LlmStub, probe: Probe, mobil: boolean): Promise<void> {
  stub.antworten(probe.svg.map((text) => ({ text, laenge: text.length })));
  await oeffnePanel(cdp, mobil);
  for (const [i, auftrag] of probe.auftraege.entries()) await sende(cdp, auftrag, i + 1, i === 0 ? "Create" : "Change");
  await cdp.evaluate(`document.activeElement?.blur?.(); return true;`);
}

// ---------------------------------------------------------------------------
// Proben
// ---------------------------------------------------------------------------

async function proben(cdp: Cdp, anzahl: number, art: Art): Promise<void> {
  const m = motive();
  await pruefeModell(m.modell);
  await waermeAn(m.modell);
  const durch = await corsDurchreicher({ ziel: LM });
  const ordner = probenOrdner(art);
  mkdirSync(ordner, { recursive: true });
  let stil = stilAusProben();
  let bestanden = 0;
  try {
    await fenster(cdp, 420, 900);
    for (let i = 0; i < anzahl; i++) {
      let nr = 1;
      while (existsSync(join(ordner, String(nr)))) nr++;
      const ziel = join(ordner, String(nr));
      mkdirSync(ziel);
      const probe: Probe = { art, ok: false, befunde: [], auftraege: [], ms: [], stilvorgaben: stil, svg: [] };
      spur(`Probe ${art} ${nr}`);
      try {
        const basis = art === "karten" ? liesProbe("paar", flag("--paar")) : null;
        const schritte: string[] = art === "paar" ? [m.paar.auftrag, m.paar.aenderung] : art === "karten" ? [basis!.auftraege[0]!, m.karten.aenderung] : [m[art].auftrag];
        if (!basis) {
          await frisch(cdp, durch.url, stil);
          await oeffnePanel(cdp, false);
        }
        for (const [j, auftrag] of schritte.entries()) {
          probe.auftraege.push(auftrag);
          // Bei den Karten ist das Ausgangsbild das abgelegte, nur die Änderung geht an das Modell.
          if (basis && j === 0) {
            const stub = await startLlmStub({ models: [m.modell] });
            try {
              stub.antworten([{ text: basis.svg[0]!, laenge: basis.svg[0]!.length }]);
              await frisch(cdp, stub.url, stil);
              await oeffnePanel(cdp, false);
              probe.ms.push(await sende(cdp, auftrag, 1, "Create"));
              await cdp.evaluate(`const p = ${PLUGIN}; p.settings.llm.endpoints = [{ id: "listing", url: ${q(durch.url)}, model: ${q(m.modell)} }]; await p.saveSettings(); p.llm.invalidate(); await p.llm.resolve(); return true;`);
            } finally {
              await stub.stop();
            }
          } else probe.ms.push(await sende(cdp, auftrag, j + 1, j === 0 ? "Create" : "Change"));
          probe.svg = await staende(cdp);
          await cdp.evaluate(`document.activeElement?.blur?.(); return true;`);
          writeFileSync(join(ziel, `${j + 1}.svg`), `${probe.svg[j]}\n`);
          await rolleZu(cdp, BUEHNE);
          const r = await rechteck(cdp, BILD, "die Zeichnung");
          probe.format = Number((r.height / r.width).toFixed(2));
          writeFileSync(join(ziel, `${j + 1}.png`), await capture(cdp, await rechteck(cdp, BUEHNE, "die Vorschau"), 1));
        }
        const deutsch = deutscheIds(probe.svg.at(-1)!);
        if (deutsch.length > 0) {
          probe.befunde.push(`deutsche oder nicht-ASCII ids: ${deutsch.join(", ")}`);
          if (stil === "") {
            stil = m.idHinweis;
            spur(`Deutsche ids: ab der nächsten Probe steht „${stil}“ in den Stilvorgaben (Style requirements)`);
          }
        }
        if (art === "paar") probe.befunde.push(...pruefeAenderung(probe.svg[0]!, probe.svg[1]!));
        if (art === "karten") {
          const n = await cdp.evaluate<number>(`return ${KARTEN}.length;`);
          if (n < 2) probe.befunde.push(`nur ${n} Karte(n)`);
        }
        probe.ok = probe.befunde.length === 0;
      } catch (e) {
        probe.befunde.push((e as Error).message);
        if (e instanceof ZustandUnbekannt) throw e;
      } finally {
        writeFileSync(join(ziel, "ergebnis.json"), `${JSON.stringify(probe, null, 2)}\n`);
      }
      if (probe.ok) bestanden++;
      console.log(`  ${probe.ok ? "✓" : "✗"} Probe ${art} ${nr}: ${probe.ms.join(" + ")} ms, Format ${probe.format ?? "?"}${probe.ok ? "" : ` — ${probe.befunde.join("; ")}`}`);
    }
  } finally {
    await durch.close();
  }
  if (bestanden === 0) throw new Error(`keine Probe ${art} bestanden`);
}

// ---------------------------------------------------------------------------
// Standbilder
// ---------------------------------------------------------------------------

interface Standmotiv { name: string; art: Art; mobil: boolean; hauptstelle: string; run: (cdp: Cdp, probe: Probe) => Promise<Rect> }

const panelRechteck = (cdp: Cdp): Promise<Rect> => rechteck(cdp, PANEL, "das Panel");

/** Panel mit Auftrag und Vorschau. */
async function ergebnis(cdp: Cdp, stub: LlmStub, probe: Probe): Promise<Rect> {
  await fenster(cdp, 360, 980);
  await frisch(cdp, stub.url);
  await spiele(cdp, stub, { ...probe, auftraege: probe.auftraege.slice(0, 1), svg: probe.svg.slice(0, 1) }, false);
  // Die Anzeige des Erfolgs bleibt, das Feld zeigt den Auftrag ohne Markierung.
  await cdp.evaluate(`const f = ${FELD}; f.setSelectionRange(f.value.length, f.value.length); return true;`);
  await rolleNachOben(cdp);
  const box = await panelRechteck(cdp);
  await ganzImBild(cdp, box, FELD, "das Auftragsfeld");
  await ganzImBild(cdp, box, BUEHNE, "die Zeichnung");
  await massLog(cdp, { auftrag: FELD, senden: SENDEN, zeichnung: BUEHNE });
  return box;
}

/** Nur die Zeichnung, nach `runden` Antworten. Vorher und Nachher brauchen dieselbe Breite, damit sie deckungsgleich sind; schmaler nur, wenn ein Bild höher als breit ist und sonst nicht in den Rahmen der Vorschau passt. */
async function zeichnung(cdp: Cdp, stub: LlmStub, probe: Probe, runden: number, breite = 400): Promise<Rect> {
  await fenster(cdp, breite, 900);
  await frisch(cdp, stub.url);
  await spiele(cdp, stub, { ...probe, auftraege: probe.auftraege.slice(0, runden), svg: probe.svg.slice(0, runden) }, false);
  // Der Rahmen rollt selbst, sobald die Zeichnung höher ist als er: gerollt werden muss das Panel darum.
  await rolleZu(cdp, `(${BUEHNE}).parentElement`);
  await ganzImBild(cdp, await panelRechteck(cdp), BUEHNE, "die Zeichnung");
  // Höher als der Rahmen der Vorschau (24em) rollt die Zeichnung darin: dann wäre der Ausschnitt angeschnitten.
  const rahmen = await rechteck(cdp, `(${BUEHNE}).parentElement`, "der Rahmen der Vorschau");
  const bild = await rechteck(cdp, BILD, "die Zeichnung");
  if (bild.y + bild.height > rahmen.y + rahmen.height + 1) throw new Error(`die Zeichnung (${Math.round(bild.height)} px) ist höher als der Rahmen der Vorschau (${Math.round(rahmen.height)} px): ein anderes Paar wählen`);
  await massLog(cdp, { zeichnung: BUEHNE, bild: BILD });
  return rechteck(cdp, BILD, "die Zeichnung");
}

/** Die Karten der Änderung, die zweite abgelehnt. Schmales Fenster: eine ganze Karte muss in die Vergrößerung passen (höchstens 343 CSS-Pixel). */
async function karten(cdp: Cdp, stub: LlmStub, probe: Probe): Promise<Rect> {
  await fenster(cdp, 345, 1200);
  await frisch(cdp, stub.url);
  await spiele(cdp, stub, probe, false);
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-changes"));
  await klickAuf(cdp, `${KARTEN}[1].querySelector(".okit-review-reject")`, "Reject an der zweiten Karte");
  await warte(cdp, `${KARTEN}[1].classList.contains("is-rejected")`, "die zweite Karte ist nicht abgelehnt");
  await zeigerWeg(cdp);
  await sleep(500);
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-changes"));
  const panel = await panelRechteck(cdp);
  await ganzImBild(cdp, panel, `${KARTEN}[0]`, "die erste Karte");
  await ganzImBild(cdp, panel, `${KARTEN}[1]`, "die zweite Karte");
  await massLog(cdp, { karte: KARTEN, knopf: `${KARTEN}.flatMap((k) => [...k.querySelectorAll("button")])` });
  // Das ganze Panel: Umgebung und Vergrößerung werden in clipwerk daraus geschnitten.
  return panel;
}

async function notizMobil(cdp: Cdp, stub: LlmStub, probe: Probe): Promise<Rect> {
  await frisch(cdp, stub.url);
  const text = readFileSync(join(cwd(), FIXTURE, "note.md"), "utf-8").replace("{{svg}}", () => probe.svg.at(-1)!);
  await cdp.evaluate(`
    const f = await app.vault.create(${q(NOTIZ)}, ${q(text)});
    const l = app.workspace.getLeaf(false);
    await l.openFile(f, { state: { mode: "preview" } });
    app.workspace.setActiveLeaf(l, { focus: true });
    app.workspace.rightSplit.collapse();
    return true;`);
  const bild = `document.querySelector(".workspace-leaf.mod-active .markdown-preview-view .block-language-svg-studio")`;
  await warte(cdp, `(${bild})?.getBoundingClientRect().height > 100`, "die Notiz zeigt die Zeichnung nicht");
  await sleep(800);
  await massLog(cdp, { block: bild, absatz: `document.querySelector(".workspace-leaf.mod-active .markdown-preview-view p")` });
  return TELEFON;
}

/** Das Panel am Telefon nach `runden` Antworten, die Zeichnung im Blick. */
async function panelMobil(cdp: Cdp, stub: LlmStub, probe: Probe, runden: number): Promise<Rect> {
  await frisch(cdp, stub.url);
  await spiele(cdp, stub, { ...probe, auftraege: probe.auftraege.slice(0, runden), svg: probe.svg.slice(0, runden) }, true);
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-preview"));
  await ganzImBild(cdp, TELEFON, BUEHNE, "die Zeichnung");
  await massLog(cdp, { zeichnung: BUEHNE, karte: KARTEN });
  return TELEFON;
}

async function felderMobil(cdp: Cdp, stub: LlmStub, probe: Probe): Promise<Rect> {
  await frisch(cdp, stub.url);
  await spiele(cdp, stub, { ...probe, auftraege: probe.auftraege.slice(0, 1), svg: probe.svg.slice(0, 1) }, true);
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-preview"));
  // Tippen auf das Element aus motive.json, dort, wo es oben liegt.
  const punkt = await warte<{ x: number; y: number }>(cdp, `(() => {
    const wurzel = (${BUEHNE}).shadowRoot;
    for (const e of wurzel.querySelectorAll(${q(`svg [id="${motive().paar.antippen}"]`)})) {
      if (e.querySelector("*")) continue;
      const r = e.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      if (r.width > 8 && wurzel.elementFromPoint(x, y) === e) return { x, y };
    }
    return null;
  })()`, "das Element zum Antippen liegt nicht oben");
  await klickBei(cdp, punkt.x, punkt.y);
  await zeigerWeg(cdp);
  const feld = IM_PANEL(".svg-studio-field-input");
  await warte(cdp, feld, "die Zahlenfelder erscheinen nicht");
  await sleep(400);
  // Erst mit den Feldern ist das Panel lang genug, um die Zeichnung ganz nach oben zu rollen; sonst liegen sie unter der klebenden Fußzeile.
  await rolleZu(cdp, IM_PANEL(".okit-prompt-panel-preview"));
  await ganzImBild(cdp, TELEFON, feld, "das erste Zahlenfeld");
  await massLog(cdp, { zeichnung: BUEHNE, felder: `[...(${PANEL}).querySelectorAll(".svg-studio-field-input")]`, gruppe: IM_PANEL(".svg-studio-fields") });
  return TELEFON;
}

/** Riskantestes zuerst: Karten (zwei Änderungen nötig), Antippen am Telefon, dann die Zeichnungen. */
const STAND = (stub: LlmStub): Standmotiv[] => [
  { name: "karten", art: "karten", mobil: false, hauptstelle: ".okit-prompt-panel-changes .okit-review-card", run: (c, p) => karten(c, stub, p) },
  { name: "felder-mobil", art: "paar", mobil: true, hauptstelle: ".svg-studio-field-input", run: (c, p) => felderMobil(c, stub, p) },
  { name: "ergebnis", art: "paar", mobil: false, hauptstelle: ".okit-prompt-panel-input", run: (c, p) => ergebnis(c, stub, p) },
  { name: "vorher", art: "paar", mobil: false, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => zeichnung(c, stub, p, 1) },
  { name: "nachher", art: "paar", mobil: false, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => zeichnung(c, stub, p, 2) },
  { name: "kachel-grundriss", art: "grundriss", mobil: false, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => zeichnung(c, stub, p, 1) },
  { name: "kachel-icon", art: "icon", mobil: false, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => zeichnung(c, stub, p, 1, 345) },
  { name: "kachel-bild", art: "bild", mobil: false, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => zeichnung(c, stub, p, 1, 345) },
  { name: "vorher-mobil", art: "paar", mobil: true, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => panelMobil(c, stub, p, 1) },
  { name: "nachher-mobil", art: "paar", mobil: true, hauptstelle: ".okit-prompt-panel-preview-caption", run: (c, p) => panelMobil(c, stub, p, 2) },
  { name: "notiz-mobil", art: "paar", mobil: true, hauptstelle: ".markdown-preview-view p", run: (c, p) => notizMobil(c, stub, p) },
];
const STAND_NAMEN = ["karten", "felder-mobil", "ergebnis", "vorher", "nachher", "kachel-grundriss", "kachel-icon", "kachel-bild", "vorher-mobil", "nachher-mobil", "notiz-mobil"];

// ---------------------------------------------------------------------------
// Sequenz: beschreiben, „Create“, Zeichnung, in einem Satz ändern, „Change“, die Schürze ist blau
// ---------------------------------------------------------------------------

async function sequenz(cdp: Cdp, herkunft: Herkunft): Promise<string> {
  const m = motive();
  const nr = flag("--paar");
  const probe = nr === undefined ? null : liesProbe("paar", nr);
  const breite = Number(flag("--breite") ?? SEQUENZ.breite);
  if (!(breite >= 320 && breite <= 438)) throw new Error("--breite 320 bis 438");
  const [auftrag, aenderung] = probe ? [probe.auftraege[0]!, probe.auftraege[1]!] : [m.paar.auftrag, m.paar.aenderung];

  if (!probe) {
    await pruefeModell(m.modell);
    await waermeAn(m.modell);
  }
  const stub = probe ? await startLlmStub({ models: [m.modell] }) : null;
  const durch = probe ? null : await corsDurchreicher({ ziel: LM });
  try {
    // Wiedergabe mit den gemessenen Antwortzeiten, damit der Lauf im Bild so lange steht wie beim Modell.
    stub?.antworten(probe!.svg.map((text, i) => ({ text, laenge: text.length, verzoegerungMs: probe!.ms[i] })));
    await fenster(cdp, 900, 700);
    await frisch(cdp, stub?.url ?? durch!.url, probe?.stilvorgaben ?? stilAusProben());
    await oeffnePanel(cdp, false);
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    const box = await bereichSetzen(cdp, breite, SEQUENZ.hoehe);
    await rolleNachOben(cdp);
    await cdp.evaluate(`(${FELD}).focus(); return true;`);
    await zeigerWeg(cdp);
    await sleep(600);
    await ganzImBild(cdp, box, FELD, "das Auftragsfeld");
    await ganzImBild(cdp, box, SENDEN, "der Knopf „Create“");

    const klicks: { key: string; x: number; y: number; schritt: string }[] = [];
    const stellen: Record<string, Rect> = { auftrag: await rechteck(cdp, FELD, "das Auftragsfeld"), create: await rechteck(cdp, SENDEN, "der Knopf") };
    const wartezeiten: Record<string, number> = {};
    let geklickt = 0;
    const klick = async (knopf: "Create" | "Change", schritt: string): Promise<void> => {
      await warte(cdp, `${SENDEN}.textContent.trim() === ${q(knopf)} && !${SENDEN}.disabled`, `der Knopf heißt nicht „${knopf}“`);
      geklickt = Date.now();
      const p = await klickAuf(cdp, SENDEN, knopf);
      klicks.push({ key: knopf, schritt, x: Number(((p.x - box.x) / box.width).toFixed(4)), y: Number(((p.y - box.y) / box.height).toFixed(4)) });
      await zeigerWeg(cdp);
      await warte(cdp, `${PLUGIN}.host.busy() || ${rundenZahl} >= ${knopf === "Create" ? 1 : 2}`, "der Lauf startet nicht");
    };
    const zeige = async (runde: number, name: string): Promise<void> => {
      wartezeiten[name] = await fertig(cdp, runde, geklickt);
      await cdp.evaluate(`document.activeElement?.blur?.(); return true;`);
      await zeigeVorschau(cdp, box);
      await sleep(700);
      stellen[name] = await rechteck(cdp, BUEHNE, "die Zeichnung");
      await ganzImBild(cdp, box, BUEHNE, "die Zeichnung");
    };

    const schritte: Schritt[] = [
      { key: auftrag, kind: "text", target: "auftrag", halt: 0.5 },
      { key: "Create", kind: "key", target: "create", halt: 0.2, aktion: () => klick("Create", "create") },
      { key: "Zeichnung", kind: "key", target: "zeichnung", halt: 0.8, aktion: () => zeige(1, "zeichnung") },
      {
        key: "zum Auftrag", kind: "key", target: "auftrag", halt: 0.5, aktion: async () => {
          await rolleNachOben(cdp);
          // Nach dem Lauf steht der alte Auftrag markiert im Feld; das erste Zeichen ersetzt ihn.
          await cdp.evaluate(`const f = ${FELD}; f.focus(); f.select(); return true;`);
          await ganzImBild(cdp, box, FELD, "das Auftragsfeld");
          await ganzImBild(cdp, box, SENDEN, "der Knopf „Change“");
          stellen["aendern"] = await rechteck(cdp, FELD, "das Auftragsfeld");
          stellen["change"] = await rechteck(cdp, SENDEN, "der Knopf");
        },
      },
      { key: aenderung, kind: "text", target: "auftrag", halt: 0.5 },
      { key: "Change", kind: "key", target: "change", halt: 0.2, aktion: () => klick("Change", "change") },
      { key: "geändert", kind: "key", target: "geaendert", halt: 1, aktion: () => zeige(2, "geaendert") },
    ];
    const dpr = await cdp.evaluate<number>("return window.devicePixelRatio;");
    const ziel = join(cwd(), OUT_DIR, SEQUENZ.name);
    const betriebsart = probe ? `Wiedergabe der aufgezeichneten Antworten (Paar ${probe.nr})` : "live";
    const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", modell: m.modell, betriebsart, klicks, wartezeit_ms: wartezeiten };
    const aufnahme = await aufnehmen(cdp, SEQUENZ.name, schritte, { outDir: ziel, modus: "schritt", clip: box, scale: SEQUENZ.dichte / dpr, anschlag: 0.05, vorhalt: 0.3, herkunft: herk });
    const [vorher, nachher] = await staende(cdp);
    const befunde = [...pruefeAenderung(vorher!, nachher!), ...deutscheIds(nachher!).map((id) => `deutsche id ${id}`)];
    const schrift = await sequenzSchrift(cdp, ".okit-prompt-panel-input", aufnahme.pixel_je_css);
    const meldung = ergebnisSchreiben(ziel, { ...aufnahme, ...schrift });
    writeFileSync(join(ziel, "1.svg"), `${vorher}\n`);
    writeFileSync(join(ziel, "2.svg"), `${nachher}\n`);
    const px = aufnahme.pixel_je_css as number;
    const bildpunkte = Object.fromEntries(Object.entries(stellen).map(([n, r]) => [n, [r.x - box.x, r.y - box.y, r.width, r.height].map((v) => Math.round(v * px))]));
    // Je Schritt das erste und letzte Bild: daraus werden `marken` in `stueck.json`.
    const bilder: Record<string, [number, number]> = {};
    aufnahme.bilder.forEach((b, i) => {
      const name = b.schritt < 0 ? "leer" : ["tippen", "create", "zeichnung", "zumAuftrag", "aendern", "change", "geaendert"][b.schritt]!;
      bilder[name] = [bilder[name]?.[0] ?? i, i];
    });
    writeFileSync(join(ziel, "clip.json"), `${JSON.stringify({ betriebsart, klicks, stellen: bildpunkte, bilder, wartezeit_ms: wartezeiten, befunde }, null, 2)}\n`);
    spur(`Bilder je Schritt: ${q(bilder)}`);
    if (befunde.length > 0) throw new Error(`Aufnahme liegt, aber die Änderung besteht die Prüfung nicht: ${befunde.join("; ")}`);
    return meldung;
  } finally {
    await stub?.stop();
    await durch?.close();
  }
}

// ---------------------------------------------------------------------------
// Lauf
// ---------------------------------------------------------------------------

const ALLE = [SEQUENZ.name, ...STAND_NAMEN];
const VORHER_KEYS = ["theme", "cssTheme", "showRibbon", "showInlineTitle", "readableLineLength", "showViewHeader", "spellcheck"];

async function main(): Promise<void> {
  if (argv.includes("--list")) {
    console.log([...ALLE, "proben"].join("\n"));
    return;
  }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => n !== "proben" && !ALLE.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${ALLE.join(", ")}, proben`);
  const anzahl = Number(flag("--proben") ?? 0);
  const arten = (flag("--art") ?? "paar").split(",") as Art[];
  if (arten.some((a) => !ARTEN.includes(a))) throw new Error(`--art ${ARTEN.join("|")}, mehrere mit Komma`);
  if (nur?.includes("proben") && !(anzahl >= 1)) throw new Error("--only proben braucht --proben <n>");
  const dran = [...(anzahl > 0 ? ["proben"] : []), ...(nur ? ALLE.filter((n) => nur.includes(n)) : anzahl > 0 ? [] : ALLE)];
  const vault = stagingVaultDir(REPO_NAME);
  if (!existsSync(join(vault, ".obsidian"))) throw new Error(`${vault} fehlt: erst npm run shots -- --setup`);
  requireEigenerBuild(join(vault, ".obsidian", "plugins", PLUGIN_ID, "main.js"), join(cwd(), "main.js"));

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };

  installiereAbbruch();
  let cdp = await haenge();
  let mobil = false;
  let fehler = 0;
  const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
  const vorher = await cdp.evaluate<Record<string, unknown>>(`return Object.fromEntries(${q(VORHER_KEYS)}.map((k) => [k, app.vault.getConfig(k) ?? null]));`);
  const einstellungen = await cdp.evaluate<unknown>(`return JSON.parse(JSON.stringify(${PLUGIN}.settings));`);
  const stub = await startLlmStub({ models: [motive().modell] });
  /** Zustand der Instanz für alle Motive; nach jedem Neuladen erneut. */
  const bereit = async (): Promise<void> => {
    await cdp.evaluate(`
      app.vault.setConfig("showRibbon", false);
      app.vault.setConfig("showInlineTitle", false);
      app.vault.setConfig("readableLineLength", true);
      app.vault.setConfig("spellcheck", false);
      return true;
    `);
    await warte(cdp, `!!${PLUGIN}?.llm`, "das Plugin ist nicht geladen");
    await dunkelBereit(cdp, { zoom: 1 });
  };

  await mitAufraeumen(async () => {
    await bereit();
    for (const name of dran) {
      try {
        console.log(`  … ${name}`);
        if (name === "proben") {
          for (const art of arten) {
            try {
              await proben(cdp, anzahl, art);
            } catch (e) {
              fehler++;
              console.log(`  ✗ proben ${art}: ${(e as Error).message}`);
              if (e instanceof ZustandUnbekannt) throw e;
            }
          }
          await cdp.send("Emulation.clearDeviceMetricsOverride");
          continue;
        }
        if (name === SEQUENZ.name) {
          console.log(`  ✓ ${await sequenz(cdp, herkunft)}`);
          continue;
        }
        const v = STAND(stub).find((x) => x.name === name)!;
        // Die Probe zuerst: fehlt sie, bleibt die Instanz, wie sie ist.
        const probe = liesProbe(v.art, flag(`--${v.art}`));
        if (v.mobil !== mobil) {
          mobil = v.mobil;
          if (v.mobil) {
            await cdp.send("Emulation.clearDeviceMetricsOverride");
            cdp = await mobilEin(cdp, haenge, { dichte: 4, breite: TELEFON.width, hoehe: TELEFON.height });
          } else {
            await mobilAus(cdp);
            cdp = await haenge();
          }
          await bereit();
        }
        const motiv: Motiv<Cdp> = {
          name, mobil: v.mobil, hauptstelle: v.hauptstelle,
          async run(c) {
            const box = await v.run(c, probe);
            spur(`Bild aufnehmen (Probe ${v.art} ${probe.nr})`);
            return box;
          },
        };
        const herk = { ...herkunft, modell: motive().modell, betriebsart: `Wiedergabe der aufgezeichneten Antwort (${v.art} ${probe.nr})` };
        console.log(`  ✓ ${await nimmMotiv(cdp, motiv, { outDir: OUT_DIR, dichte: v.mobil ? 4 : 3, herkunft: herk })}`);
      } catch (e) {
        fehler++;
        console.log(`  ✗ ${name}: ${(e as Error).message}\n    letzter Schritt: ${letzterSchritt}`);
        if (e instanceof ZustandUnbekannt) throw e;
      }
    }
  }, async () => {
    try {
      spur("Aufräumen");
      await stub.stop();
      if (mobil) { await mobilAus(cdp); cdp = await haenge(); }
      await dialogeZu(cdp);
      await cdp.send("Emulation.clearDeviceMetricsOverride");
      await cdp.evaluate(`
        const p = ${PLUGIN};
        p?.host?.discard();
        app.workspace.detachLeavesOfType(${q(VIEW_TYPE)});
        for (const l of app.workspace.getLeavesOfType("markdown")) await l.setViewState({ type: "empty" });
        const f = app.vault.getAbstractFileByPath(${q(NOTIZ)});
        if (f) await app.vault.delete(f);
        if (p) { Object.assign(p.settings, ${q(einstellungen)}); await p.saveSettings(); }
        for (const [k, w] of Object.entries(${q(vorher)})) app.vault.setConfig(k, w === null ? undefined : w);
        app.updateTheme();
        document.getElementById("listing-ohne-rand")?.remove();
        return true;
      `);
    } catch (e) {
      fehler++;
      console.log(`  ✗ Vault steht nicht wieder wie vorher: ${(e as Error).message}`);
    }
    cdp.close();
  }, "Vault zurückstellen");
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
