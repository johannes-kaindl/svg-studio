// vendored from obsidian-kit@0.173.1, src/obsidian/sketch-modal.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** sketch-modal — der Wirt der Zeichenfläche: `openSketch(app, opts)` öffnet ein bildschirmfüllendes `Modal` mit der Leiste OBEN (Spec § 4.4; der Wirt ist nach der iPad-Messung vom 2026-12-10 das Modal, nicht der
 *  Tab: „gleich gut“) und der Fläche aus `sketch-surface`. Es erfüllt den Typ `OpenSketch` aus `sketch-types`; `requestSketch` ruft es als Rückfall (`host.openSketch`).
 *
 *  **Leiste** (`role="toolbar"`, Pfeiltasten wandern, ein Tabstopp): Stift, Radierer, drei Farben, drei Strichbreiten, Rückgängig, Wiederholen, Statuszeile, „Fertig“, „Verwerfen“; Knöpfe mindestens 44 px,
 *  `aria-label`, Umschalter mit `aria-pressed`. Farben tragen den Namen als Text. **Kompakte Form** (Fensterbreite unter `SKETCH_COMPACT_MAX_WIDTH`, ein `ResizeObserver` setzt die Klasse `is-compact`, keine gesetzten
 *  Stile): Stift, Radierer, Rückgängig und Wiederholen als Symbolknöpfe (Tooltip und `aria-label` tragen den Namen), Farbe und Strichbreite als je EIN Knopf mit dem Namen der jetzigen Wahl als Text, der ein
 *  `Menu` mit den drei Möglichkeiten öffnet; so belegt die Leiste am Telefon zwei Zeilen statt fünf. Am iPad und Desktop bleibt sie wie sie ist; die Pfeiltasten überspringen, was die jetzige Form ausblendet.
 *
 *  **Sicherheitsrand.** Am Telefon füllt das Fenster den ganzen Bildschirm. Leiste und Kreuz beginnen deshalb unter `--safe-area-inset-top`, die Fläche endet über dem Balken zum Wischen, im Querformat hält beides
 *  links und rechts Abstand zur Insel. Gemessen am iPhone 2026-12-25 (Obsidian 1.16.2, Rand oben 62 px): ohne Abstand lagen die Knöpfe bei 4 bis 48 px unter Uhr und Dynamic Island und waren mit dem Finger nicht
 *  zu treffen. Am Tablet gilt die Regel nicht, dort ist die Lage ungemessen.
 *
 *  **Speichern** (bei `save` ungleich `false`). Eine neue Skizze bekommt ihre Datei erst beim ersten Zwischenspeichern oder bei „Fertig“ (ohne Striche entsteht nichts): `Skizze JJJJ-MM-TT HHmm.svg`, englisch
 *  `Sketch …` (Sprache von Obsidian), über `safeFileName` und `createAttachmentFile` (Anhangordner der Notiz). Zwischenspeichern 10 s nach der letzten Änderung (entprellt), nie je Strich, weil jeder Schreibvorgang
 *  über Sync geht. „Fertig“ speichert und schließt; Escape, das Kreuz und jeder andere Schließweg verhalten sich wie „Fertig“ (es geht nie ein Strich verloren). Schlägt das Schreiben fehl, meldet eine Notice es
 *  und der Aufrufer bekommt das Ergebnis trotzdem (`svg`, ohne `file`).
 *
 *  **Verwerfen** fragt über das Confirm-Modal des Kits. Dann: eine vorhandene Datei bekommt ihren Ausgangsstand zurück (nur wenn zwischengespeichert wurde); eine neue Datei geht in den Papierkorb
 *  (`app.fileManager.trashFile`), vorher entfernt der Wirt in `beforeDiscard(file)` den Link; liefert er `false`, bleibt die Datei, damit kein Link ins Leere zeigt. Rückgabe `null`; blieb die Datei trotz Zustimmung
 *  liegen, nennt `openSketchOutcome` sie als `untrashed`. **Weiterzeichnen:** die vorhandene Datei (`save.file`) wird mit `readSketchSvg` gelesen;
 *  ist sie keine Skizze von DrawPad oder seither verändert (`foreign`, `checksum-mismatch`, …), wird NICHT darauf weitergezeichnet: `openSketchOutcome` meldet `{ kind: "foreign", … }` als Wert (der Wirt bietet
 *  „Als Vorlage“ an), `openSketch` ruft `onForeignFile` und gibt `null` zurück; die Datei bleibt unberührt. **`signal`:** Abbruch schließt ohne weitere Änderungen zu speichern, Ergebnis `null`; was bis dahin
 *  zwischengespeichert wurde, bleibt.
 *
 *  **Geräteeinstellungen.** Finger-Einstellung, „Stift gesehen“ und Druckobergrenze liest und schreibt `sketch-device` (gerätelokal). **CSS:** `SKETCH_SURFACE_CSS` (Fläche) und `SKETCH_MODAL_CSS` (Fenster) gehören in die `styles.css` des
 *  Verbrauchers. Texte: `sketch-strings` (EN/DE nach Obsidians Sprache, überschreibbar mit `strings`). Ports (`ports`) machen Uhr, Zeit, Bestätigung und Fläche im Test austauschbar. */
import { Menu, Modal, Notice, TFile, setIcon, setTooltip, type App } from "obsidian";
import { pickLang } from "../kit/i18n";
import { readSketchSvg, type SketchDocument, type SketchError as SketchFormatError, type SketchFrame, type SketchLimits } from "../kit/sketch-svg";
import type { SketchStroke, StrokeKind } from "../kit/stroke";
import type { SketchResult } from "../kit/drawpad-provider";
import { confirmAction } from "./confirm";
import { realClock, type ClockPort } from "./clock";
import { createAttachmentFile } from "./panel-accept";
import { readObsidianLanguage } from "./plugin-language";
import { safeFileName } from "./safe-file-name";
import { makeSketchResult } from "./sketch-request";
import { loadSketchDevice, saveSketchDevice } from "./sketch-device";
import { resolveSketchStrings, type SketchStrings, type SketchStringsOverride } from "./sketch-strings";
import {
  SKETCH_COLORS,
  SKETCH_SURFACE_CSS,
  SKETCH_WIDTHS,
  buildSketchSurface,
  type SketchInputSettings,
  type SketchRawSample,
  type SketchSurfaceHandle,
  type SketchSurfaceOptions,
  type SketchSurfaceState,
} from "./sketch-surface";
import type { OpenSketchOptions } from "./sketch-types";

/** Zwischenspeichern: so lange nach der letzten Änderung (ms). */
export const SKETCH_AUTOSAVE_MS = 10_000;

/** Unter dieser Breite (Pixel des Fensters) zeigt die Leiste die kompakte Form: Werkzeuge als Symbole, Farbe und Breite als je ein Knopf mit Menü (Telefon). Darüber, iPad und Desktop, bleibt die Leiste wie sie ist. */
export const SKETCH_COMPACT_MAX_WIDTH = 600;

/** Ist ein Fenster dieser Breite schmal genug für die kompakte Leiste? Rein, damit Test und Wirt dieselbe Schwelle teilen. */
export function sketchToolbarCompact(width: number): boolean {
  return Number.isFinite(width) && width > 0 && width < SKETCH_COMPACT_MAX_WIDTH;
}

/** Austauschbare Teile (Test): Fläche, Uhr, Zeit, Bestätigung. */
export interface SketchModalPorts {
  buildSurface?: (parent: HTMLElement, opts: SketchSurfaceOptions) => SketchSurfaceHandle;
  clock?: Pick<ClockPort, "setTimeout" | "clearTimeout">;
  now?: () => Date;
  confirm?: typeof confirmAction;
}

/** Was der Wirt über den Vertrag `SketchRequest` hinaus kennt; alles optional. */
export interface OpenSketchModalOptions extends OpenSketchOptions {
  strings?: SketchStringsOverride;
  /** Ordner für neu angelegte Skizzen-Dateien; leer oder fehlend = Anhangordner der Notiz. Ein Ordner, der sich nicht benutzen lässt, kostet keine Striche: Anhangordner plus Meldung. */
  folder?: string;
  input?: Partial<SketchInputSettings>;
  style?: { width?: number; smoothing?: number; pressureInfluence?: number; kind?: StrokeKind };
  /** Papier einer NEUEN Skizze: `#rgb`/`#rrggbb` in Kleinschreibung oder `null` für durchsichtig (Standard: helles Papier). Eine vorhandene Skizze behält ihr Papier. */
  paper?: string | null;
  /** Grenzen des Schreibers; eine kleine Grenze ist eine Test-Option (Meldung „Skizze voll“). */
  limits?: SketchLimits;
  /** Abstand des Zwischenspeicherns in ms (Standard `SKETCH_AUTOSAVE_MS`). */
  autosaveMs?: number;
  /** Eine neue Skizzendatei wurde angelegt: der Wirt setzt den Link ein. */
  onCreated?: (file: TFile) => void;
  /** Die neue Datei soll in den Papierkorb: der Wirt entfernt vorher den Link. `false` (oder ein Wurf): Die Datei bleibt, und der Wirt sagt es. */
  beforeDiscard?: (file: TFile) => boolean | Promise<boolean>;
  /** Die Datei `save.file` ist keine unveränderte Skizze von DrawPad; es wird nicht darauf gezeichnet. */
  onForeignFile?: (info: SketchForeignFile) => void;
  /** Rohdaten je fertigem Strich (nur Druck und Zählwerte, keine Koordinaten). */
  onRawStroke?: (sample: SketchRawSample) => void;
  cls?: string;
  ports?: SketchModalPorts;
}

export interface SketchForeignFile {
  file: TFile;
  error: SketchFormatError;
  /** Der Text der Datei, etwa als Vorlage für eine neue Skizze (`background.svg`). */
  text: string;
}

export type SketchOutcome =
  | { kind: "done"; result: SketchResult }
  /** `untrashed`: die verworfene Skizze, wenn sie sich nicht in den Papierkorb legen ließ. */
  | { kind: "cancelled"; untrashed?: TFile }
  | { kind: "foreign"; foreign: SketchForeignFile };

const pad = (n: number): string => String(n).padStart(2, "0");

/** `Skizze 2026-12-10 2340.svg`, englisch `Sketch …`. */
export function sketchFileName(now: Date, lang: "en" | "de"): string {
  return `${lang === "de" ? "Skizze" : "Sketch"} ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}${pad(now.getMinutes())}.svg`;
}

/** Öffnet das Skizzen-Fenster; siehe den Kopf. Der Typ ist `OpenSketch` (Rückfall von `requestSketch`). Wirft nie. */
export async function openSketch(app: App, opts: OpenSketchModalOptions): Promise<SketchResult | null> {
  const out = await openSketchOutcome(app, opts);
  if (out.kind === "done") return out.result;
  if (out.kind === "foreign") { try { opts.onForeignFile?.(out.foreign); } catch { /* der Wirt darf den Aufruf nicht sprengen */ } }
  return null;
}

/** Wie `openSketch`, aber der Ausgang ist ein Wert: fertig, abgebrochen oder „fremde Datei“. */
export async function openSketchOutcome(app: App, opts: OpenSketchModalOptions): Promise<SketchOutcome> {
  const aborted = (): boolean => opts.signal?.aborted === true;
  if (aborted()) return { kind: "cancelled" };
  const strings = resolveSketchStrings(opts.strings);
  const save = opts.save === false ? null : (opts.save ?? { notePath: null });
  let existing: { file: TFile; text: string; doc: SketchDocument } | null = null;
  if (save !== null && save.file !== undefined) {
    const f = app.vault.getAbstractFileByPath(save.file);
    if (f instanceof TFile) {
      let text = "";
      try { text = await app.vault.read(f); } catch { text = ""; }
      const read = readSketchSvg(text);
      if (!read.ok) return { kind: "foreign", foreign: { file: f, error: read.error, text } };
      existing = { file: f, text, doc: read.document };
    }
  }
  if (aborted()) return { kind: "cancelled" };
  return new Promise<SketchOutcome>((resolve) => {
    new SketchModal(app, opts, strings, save, existing, resolve).open();
  });
}

class SketchModal extends Modal {
  private surface: SketchSurfaceHandle | null = null;
  private mode: "done" | "discard" | "abort" = "done";
  private finishing = false;
  private file: TFile | null;
  private created: TFile | null = null;
  private readonly original: string | null;
  /** Der Text, den wir zuletzt selbst in die Datei geschrieben haben (anfangs der Ausgangsstand); steht etwas anderes in der Datei, hat jemand sie verändert und wir schreiben nicht. */
  private lastWritten: string | null;
  private touched = false;
  private timer: number | null = null;
  private saveChain: Promise<boolean> = Promise.resolve(true);
  private failed = false;
  private saving = false;
  private saveEverywhere = true;
  private readonly frame: SketchFrame | null;
  private readonly paper: string | null | undefined;
  private readonly initial: SketchStroke[];
  private buttons = new Map<string, HTMLButtonElement>();
  private order: HTMLButtonElement[] = [];
  private stateEl: HTMLElement | null = null;
  private lastState: SketchSurfaceState | null = null;
  private readonly clock: Pick<ClockPort, "setTimeout" | "clearTimeout">;
  private abortListener: (() => void) | null = null;
  private bar: HTMLElement | null = null;
  private compact = false;
  private resizeWatch: ResizeObserver | null = null;

  constructor(
    app: App,
    private readonly opts: OpenSketchModalOptions,
    private readonly strings: SketchStrings,
    private readonly save: { notePath: string | null; file?: string } | null,
    existing: { file: TFile; text: string; doc: SketchDocument } | null,
    private readonly resolve: (o: SketchOutcome) => void,
  ) {
    super(app);
    this.clock = opts.ports?.clock ?? realClock;
    this.file = existing?.file ?? null;
    this.original = existing?.text ?? null;
    this.lastWritten = existing?.text ?? null;
    this.saveEverywhere = save !== null;
    this.frame = existing?.doc.frame ?? (opts.frame ? { x: 0, y: 0, width: opts.frame.width, height: opts.frame.height } : null);
    this.paper = existing !== null ? existing.doc.paper : opts.paper;
    this.initial = existing?.doc.strokes ?? [];
  }

  onOpen(): void {
    const { contentEl, modalEl } = this;
    const s = this.strings;
    modalEl.addClass("okit-sketch-modal");
    for (const c of (this.opts.cls ?? "").split(/\s+/)) if (c !== "") modalEl.addClass(c);
    modalEl.setAttribute("aria-label", s.title);
    this.titleEl.setText(s.title);
    contentEl.addClass("okit-sketch-content");
    const bar = contentEl.createDiv({ cls: "okit-sketch-toolbar", attr: { role: "toolbar", "aria-label": s.toolbarLabel, "aria-orientation": "horizontal" } });
    this.bar = bar;
    /** `mode`: nur in der breiten Leiste (`wide`) oder nur in der kompakten (`compact`); ohne Angabe in beiden. `icon`: Symbol, das nur die kompakte Leiste zeigt (breit steht der Text). */
    const add = (id: string, label: string, onClick: () => void, o: { cls?: string; toggle?: boolean; swatch?: string; line?: number; icon?: string; mode?: "wide" | "compact"; text?: string; menu?: boolean } = {}): HTMLButtonElement => {
      const modeCls = o.mode === "wide" ? " okit-sketch-wide-only" : o.mode === "compact" ? " okit-sketch-compact-only" : "";
      const attr: Record<string, string> = { type: "button", "aria-label": label, tabindex: "-1" };
      if (o.toggle === true) attr["aria-pressed"] = "false";
      if (o.menu === true) attr["aria-haspopup"] = "menu";
      if (o.mode !== undefined) attr["data-okit-mode"] = o.mode;
      const b = bar.createEl("button", { cls: `okit-sketch-btn ${o.cls ?? ""}${o.icon !== undefined ? " is-icon" : ""}${modeCls}`.trim(), ...(o.icon === undefined ? { text: o.text ?? label } : {}), attr });
      if (o.icon !== undefined) {
        const ic = b.createSpan({ cls: "okit-sketch-btn-icon" });
        setIcon(ic, o.icon);
        b.createSpan({ cls: "okit-sketch-btn-label", text: o.text ?? label });
        setTooltip(b, label);
      }
      if (o.swatch !== undefined) b.setCssProps({ "--okit-sketch-swatch": o.swatch });
      if (o.line !== undefined) b.setCssProps({ "--okit-sketch-line": `${o.line}px` });
      b.addEventListener("click", onClick);
      this.buttons.set(id, b);
      this.order.push(b);
      return b;
    };
    const surfaceOf = (): SketchSurfaceHandle | null => this.surface;
    add("pen", s.pen, () => surfaceOf()?.setTool("pen"), { toggle: true, cls: "is-tool", icon: "pencil" });
    add("eraser", s.eraser, () => surfaceOf()?.setTool("eraser"), { toggle: true, cls: "is-tool", icon: "eraser" });
    const names: Record<string, string> = { black: s.colorBlack, blue: s.colorBlue, red: s.colorRed };
    for (const c of SKETCH_COLORS) add(`color-${c.id}`, names[c.id] ?? c.id, () => surfaceOf()?.setColor(c.id), { toggle: true, swatch: c.hex, cls: "is-color", mode: "wide" });
    const widthNames = [s.widthThin, s.widthMedium, s.widthThick];
    SKETCH_WIDTHS.forEach((w, i) => { add(`width-${w}`, widthNames[i] ?? String(w), () => surfaceOf()?.setWidth(w), { toggle: true, line: w, cls: "is-width", mode: "wide" }); });
    // Kompakt: Farbe und Breite je ein Knopf mit dem Namen der jetzigen Wahl als Text; er öffnet ein Menü mit den drei Möglichkeiten (Farbnamen bleiben Text, nie nur Farbe).
    const colorBtn = add("color-menu", s.colorGroup, () => { this.openMenu("color", colorBtn); }, { cls: "is-color is-menu", mode: "compact", menu: true, text: names.black ?? "" });
    const widthBtn = add("width-menu", s.widthGroup, () => { this.openMenu("width", widthBtn); }, { cls: "is-width is-menu", mode: "compact", menu: true, text: widthNames[1] ?? "" });
    add("undo", s.undo, () => { surfaceOf()?.undo(); }, { icon: "undo-2" });
    add("redo", s.redo, () => { surfaceOf()?.redo(); }, { icon: "redo-2" });
    this.stateEl = bar.createDiv({ cls: "okit-sketch-state" });
    add("done", s.done, () => { this.close(); }, { cls: "mod-cta" });
    add("discard", s.discard, () => { void this.askDiscard(); }, { cls: "mod-warning" });
    this.order[0]?.setAttribute("tabindex", "0");
    bar.addEventListener("keydown", (e: KeyboardEvent) => { this.toolbarKey(e); });
    this.watchWidth();

    const build = this.opts.ports?.buildSurface ?? buildSketchSurface;
    const device = loadSketchDevice(this.app);
    this.surface = build(contentEl, {
      frame: this.frame,
      ...(this.paper !== undefined ? { paper: this.paper } : {}),
      strokes: this.initial,
      ...(this.opts.background !== undefined ? { background: this.opts.background } : {}),
      device,
      ...(this.opts.input !== undefined ? { input: this.opts.input } : {}),
      ...(this.opts.style !== undefined ? { style: this.opts.style } : {}),
      ...(this.opts.limits !== undefined ? { limits: this.opts.limits } : {}),
      strings: this.opts.strings ?? {},
      onChange: (st) => { this.onState(st); },
      onPenSeen: () => { saveSketchDevice(this.app, { penSeen: true }); },
      onCeiling: (c) => { saveSketchDevice(this.app, { pressureCeiling: c }); },
      ...(this.opts.onRawStroke !== undefined ? { onRawStroke: this.opts.onRawStroke } : {}),
    });
    this.onState(this.surface.getState());
    const sig = this.opts.signal;
    if (sig !== undefined) {
      this.abortListener = () => { this.mode = "abort"; this.close(); };
      sig.addEventListener("abort", this.abortListener, { once: true });
    }
  }

  onClose(): void {
    if (this.finishing) return;
    this.finishing = true;
    void this.finish();
  }

  // ── Leiste ──────────────────────────────────────────────────────────────────────────────────────
  private toolbarKey(e: KeyboardEvent): void {
    const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];
    if (!keys.includes(e.key)) return;
    const live = this.order.filter((b) => this.isLive(b));
    if (live.length === 0) return;
    const active = this.order.find((b) => b.getAttribute("tabindex") === "0") ?? live[0];
    let i = active !== undefined ? live.indexOf(active) : 0;
    if (i < 0) i = 0;
    if (e.key === "Home") i = 0;
    else if (e.key === "End") i = live.length - 1;
    else i = (i + (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1) + live.length) % live.length;
    const target = live[i];
    if (target === undefined) return;
    e.preventDefault();
    for (const b of this.order) b.setAttribute("tabindex", b === target ? "0" : "-1");
    target.focus();
  }

  /** Sichtbar in der jetzigen Form (breit oder kompakt) und nicht gesperrt. */
  private isLive(b: HTMLButtonElement): boolean {
    const mode = b.getAttribute("data-okit-mode");
    if (mode === "wide" && this.compact) return false;
    if (mode === "compact" && !this.compact) return false;
    return b.getAttribute("disabled") === null;
  }

  /** Schaltet die Leiste zwischen breit und kompakt; der Tabstopp wandert auf einen sichtbaren Knopf, wenn sein Knopf verschwindet. */
  private setCompact(on: boolean): void {
    if (on === this.compact && this.bar?.hasClass("is-compact") === on) return;
    this.compact = on;
    this.bar?.toggleClass("is-compact", on);
    const stop = this.order.find((b) => b.getAttribute("tabindex") === "0");
    if (stop === undefined || !this.isLive(stop)) {
      const first = this.order.find((b) => this.isLive(b));
      for (const b of this.order) b.setAttribute("tabindex", b === first ? "0" : "-1");
    }
  }

  private watchWidth(): void {
    const el = this.contentEl;
    const measure = (): void => { this.setCompact(sketchToolbarCompact(el.clientWidth)); };
    if (typeof ResizeObserver === "function") {
      this.resizeWatch = new ResizeObserver(measure);
      this.resizeWatch.observe(el);
    }
    measure();
  }

  /** Das Menü der kompakten Leiste für Farbe oder Strichbreite, unter dem Knopf. */
  private openMenu(kind: "color" | "width", anchor: HTMLElement): void {
    const surface = this.surface;
    if (surface === null) return;
    const s = this.strings;
    const st = surface.getState();
    const menu = new Menu();
    if (kind === "color") {
      const names: Record<string, string> = { black: s.colorBlack, blue: s.colorBlue, red: s.colorRed };
      for (const c of SKETCH_COLORS) menu.addItem((i) => { i.setTitle(names[c.id] ?? c.id).setChecked(st.color === c.id).onClick(() => { surface.setColor(c.id); }); });
    } else {
      const names = [s.widthThin, s.widthMedium, s.widthThick];
      SKETCH_WIDTHS.forEach((w, n) => { menu.addItem((i) => { i.setTitle(names[n] ?? String(w)).setChecked(st.width === w).onClick(() => { surface.setWidth(w); }); }); });
    }
    const r = anchor.getBoundingClientRect();
    menu.showAtPosition({ x: r.left, y: r.bottom });
  }

  private onState(st: SketchSurfaceState): void {
    this.lastState = st;
    const press = (id: string, on: boolean): void => { this.buttons.get(id)?.setAttribute("aria-pressed", on ? "true" : "false"); this.buttons.get(id)?.toggleClass("is-active", on); };
    press("pen", st.tool === "pen");
    press("eraser", st.tool === "eraser");
    for (const c of SKETCH_COLORS) press(`color-${c.id}`, st.color === c.id);
    for (const w of SKETCH_WIDTHS) press(`width-${w}`, st.width === w);
    this.paintMenus(st);
    const gate = (id: string, enabled: boolean): void => {
      const b = this.buttons.get(id);
      if (b === undefined) return;
      if (enabled) b.removeAttribute("disabled"); else b.setAttribute("disabled", "true");
    };
    gate("undo", st.canUndo);
    gate("redo", st.canRedo);
    this.paintState();
    if (st.dirty && this.saveEverywhere) this.armTimer();
  }

  /** Die Menü-Knöpfe der kompakten Leiste zeigen die jetzige Wahl als Text (Farbname, Breitenname; eine Breite außerhalb der drei Stufen als Zahl). */
  private paintMenus(st: SketchSurfaceState): void {
    const s = this.strings;
    const names: Record<string, string> = { black: s.colorBlack, blue: s.colorBlue, red: s.colorRed };
    const color = this.buttons.get("color-menu");
    if (color !== undefined) {
      const hex = SKETCH_COLORS.find((c) => c.id === st.color)?.hex;
      color.setText(names[st.color] ?? st.color);
      color.setAttribute("aria-label", `${s.colorGroup}: ${names[st.color] ?? st.color}`);
      if (hex !== undefined) color.setCssProps({ "--okit-sketch-swatch": hex });
    }
    const width = this.buttons.get("width-menu");
    if (width !== undefined) {
      const i = SKETCH_WIDTHS.findIndex((w) => w === st.width);
      const label = [s.widthThin, s.widthMedium, s.widthThick][i] ?? String(st.width);
      width.setText(label);
      width.setAttribute("aria-label", `${s.widthGroup}: ${label}`);
      width.setCssProps({ "--okit-sketch-line": `${st.width}px` });
    }
  }

  private paintState(): void {
    const st = this.lastState;
    const s = this.strings;
    let text: string;
    if (this.failed) text = s.statusNotSaved;
    else if (this.saving) text = s.statusSaving;
    else if (st === null || (st.strokes === 0 && this.file === null)) text = s.statusEmpty;
    else if (st.dirty) text = this.saveEverywhere ? s.statusUnsaved : s.statusNotSaved;
    else text = this.saveEverywhere ? s.statusSaved : "";
    this.stateEl?.setText(text);
  }

  private armTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      void this.persist();
    }, this.opts.autosaveMs ?? SKETCH_AUTOSAVE_MS);
  }

  // ── Speichern ───────────────────────────────────────────────────────────────────────────────────
  /** Schreibt den jetzigen Stand; Aufrufe laufen nacheinander. `true`: geschrieben oder nichts zu schreiben, `false`: Fehler. */
  private persist(): Promise<boolean> {
    this.saveChain = this.saveChain.then(() => this.writeNow()).catch(() => false);
    return this.saveChain;
  }

  private async writeNow(): Promise<boolean> {
    const surface = this.surface;
    if (surface === null || !this.saveEverywhere || this.mode === "abort" && this.finishing) return true;
    if (!surface.isDirty()) return true;
    const written = surface.toSvg();
    if (!written.ok) { this.failed = true; this.paintState(); return false; }
    const strokes = surface.getStrokes();
    if (this.file === null && strokes.length === 0) return true;
    this.saving = true;
    this.paintState();
    try {
      if (this.file !== null) {
        const mine = this.file;
        // Nur schreiben, wenn die Datei noch die ist, die wir geöffnet haben, und ihr Inhalt der ist, den wir zuletzt selbst geschrieben haben (D1 bis D3: nie eine fremde Fassung überschreiben).
        let intact = this.app.vault.getAbstractFileByPath(mine.path) === mine;
        if (intact) {
          await this.app.vault.process(mine, (cur) => {
            if (cur !== this.lastWritten) { intact = false; return cur; }
            return written.svg;
          });
        }
        if (intact) {
          this.lastWritten = written.svg;
          this.touched = true;
        } else {
          await this.forkToNewFile(written.svg);
        }
      } else {
        await this.forkToNewFile(written.svg, true);
      }
      surface.markSaved();
      this.failed = false;
      return true;
    } catch {
      this.failed = true;
      return false;
    } finally {
      this.saving = false;
      this.paintState();
    }
  }

  /** Legt den Stand als NEUE Datei an (erste Datei einer neuen Skizze, oder Sicherung, weil die geöffnete Datei inzwischen anderswo geändert oder ersetzt wurde) und führt ab dann diese weiter. */
  private async forkToNewFile(svg: string, first = false): Promise<void> {
    const lang = this.opts.strings?.lang ?? pickLang(readObsidianLanguage());
    const name = safeFileName(this.app, sketchFileName((this.opts.ports?.now ?? ((): Date => new Date()))(), lang), { caller: this.opts.caller }).name;
    const target = { name, notePath: this.save?.notePath ?? null, content: svg };
    const folder = this.opts.folder ?? "";
    let made = await createAttachmentFile(this.app, { ...target, folder });
    const fallback = !made.ok && folder !== "" && made.code !== "exists";
    if (fallback) made = await createAttachmentFile(this.app, target);
    if (!made.ok) throw new Error(made.message);
    if (fallback) new Notice(this.strings.folderUnusable(folder, made.file.path));
    this.file = made.file;
    this.created = made.file;
    this.lastWritten = svg;
    this.touched = true;
    if (!first) new Notice(this.strings.changedElsewhere(made.file.path));
    try { this.opts.onCreated?.(made.file); } catch { /* der Wirt darf das Speichern nicht sprengen */ }
  }

  // ── Schließen ───────────────────────────────────────────────────────────────────────────────────
  private async askDiscard(): Promise<void> {
    const s = this.strings;
    const ask = this.opts.ports?.confirm ?? confirmAction;
    const yes = await ask(this.app, { title: s.discardTitle, message: s.discardMessage, confirmLabel: s.discardConfirm, cancelLabel: s.discardCancel, warning: true });
    if (!yes || this.finishing) return;
    this.mode = "discard";
    this.close();
  }

  /** Legt die neue Datei in den Papierkorb, wenn der Wirt es nach dem Entfernen des Links erlaubt; `true`: Sie sollte hinein und liegt noch da. */
  private async discardNew(file: TFile): Promise<boolean> {
    // Nur unsere eigene, unveränderte Datei kommt in den Papierkorb (S8, Review R3): wurde sie seit dem letzten Zwischenspeichern anderswo geändert oder
    // liegt unter dem Pfad inzwischen eine andere Datei, bleibt sie samt Link stehen, und ein Hinweis sagt es. `beforeDiscard` kann Sekunden dauern, deshalb danach noch einmal.
    const ours = async (): Promise<boolean> => {
      if (this.app.vault.getAbstractFileByPath(file.path) !== file) return false;
      try { return (await this.app.vault.read(file)) === this.lastWritten; } catch { return false; }
    };
    const kept = (): false => { new Notice(this.strings.keptChangedElsewhere(file.path)); return false; };
    if (!(await ours())) return kept();
    if (this.opts.beforeDiscard !== undefined) {
      let free = false;
      try { free = await this.opts.beforeDiscard(file); } catch { /* der Wirt konnte den Link nicht entfernen: die Datei bleibt */ }
      if (!free) return false;
      if (!(await ours())) return kept();
    }
    // Lehnt der Papierkorb des Systems ab, liefert Obsidian `false` statt zu werfen (gelesen an 1.16.2; die Typen kennen es nicht).
    try { return ((await this.app.fileManager.trashFile(file)) as unknown) === false; } catch { return this.app.vault.getAbstractFileByPath(file.path) === file; }
  }

  private async finish(): Promise<void> {
    if (this.timer !== null) { this.clock.clearTimeout(this.timer); this.timer = null; }
    if (this.abortListener !== null) { this.opts.signal?.removeEventListener("abort", this.abortListener); this.abortListener = null; }
    const surface = this.surface;
    try {
      if (surface === null) { this.resolve({ kind: "cancelled" }); return; }
      if (this.mode === "done") {
        const ok = await this.persist();
        if (!ok) new Notice(this.strings.saveFailed);
        const written = surface.toSvg();
        const svg = written.ok ? written.svg : "";
        const file = ok && this.file !== null ? { path: this.file.path } : undefined;
        const frame = this.frame === null ? undefined : { width: this.frame.width, height: this.frame.height };
        const extras = this.opts.background !== undefined ? { background: this.opts.background } : {};
        this.resolve({ kind: "done", result: makeSketchResult(svg, file, frame, extras) });
        return;
      }
      if (this.mode === "discard") {
        await this.saveChain.catch(() => false);
        if (this.created !== null) {
          const untrashed = await this.discardNew(this.created);
          if (untrashed) { this.resolve({ kind: "cancelled", untrashed: this.created }); return; }
        } else if (this.file !== null && this.original !== null && this.touched) {
          // Den Ausgangsstand nur zurückschreiben, wenn die Datei noch unsere ist und unseren letzten Stand trägt; eine inzwischen fremde Fassung bleibt, wie sie ist (D2).
          const mine = this.file;
          if (this.app.vault.getAbstractFileByPath(mine.path) === mine) {
            try { await this.app.vault.process(mine, (cur) => (cur === this.lastWritten ? (this.original ?? cur) : cur)); } catch { /* der Ausgangsstand ließ sich nicht zurückschreiben */ }
          }
        }
      }
      this.resolve({ kind: "cancelled" });
    } finally {
      this.resizeWatch?.disconnect();
      this.resizeWatch = null;
      surface?.destroy();
      this.surface = null;
      this.contentEl.empty();
    }
  }
}

/** Gehört in die `styles.css` des Verbrauchers (das Kit injiziert kein CSS): das Fenster (die Fläche trägt `SKETCH_SURFACE_CSS`, beide in die `styles.css`). Nur Theme-Variablen; die Farbe der Farbknöpfe (die Tinte) kommt als Variable aus dem Code. */
export const SKETCH_MODAL_CSS = `
.modal.okit-sketch-modal { width: 96vw; max-width: 96vw; height: 92vh; max-height: 92vh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.is-mobile .modal.okit-sketch-modal { width: 100%; max-width: 100%; height: 100%; max-height: 100%; border-radius: 0; }
.is-phone .modal.okit-sketch-modal { padding: 0 var(--safe-area-inset-right, 0px) var(--safe-area-inset-bottom, 0px) var(--safe-area-inset-left, 0px); }
.is-phone .modal.okit-sketch-modal .okit-sketch-toolbar { padding-top: calc(var(--safe-area-inset-top, 0px) + var(--size-4-1)); }
.is-phone .modal.okit-sketch-modal .modal-header-button, .is-phone .modal.okit-sketch-modal .modal-close-button { top: calc(var(--safe-area-inset-top, 0px) + var(--size-4-1)); inset-inline-end: max(var(--page-side-padding, var(--size-4-4)), var(--safe-area-inset-right, 0px), var(--safe-area-inset-left, 0px)); }
.okit-sketch-modal .modal-header, .okit-sketch-modal .modal-title { display: none; }
.okit-sketch-modal .modal-content.okit-sketch-content { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; padding: 0; margin: 0; overflow: hidden; }
.okit-sketch-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--size-4-1); padding: var(--size-4-1) calc(var(--size-4-12) + var(--size-4-3)) var(--size-4-1) var(--size-4-2); background: var(--background-primary); border-bottom: 1px solid var(--background-modifier-border); }
.okit-sketch-toolbar button.okit-sketch-btn { display: inline-flex; align-items: center; justify-content: center; gap: var(--size-4-1); min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); padding: 0 var(--size-4-3); }
.is-mobile .okit-sketch-toolbar button.okit-sketch-btn { min-width: calc(var(--size-4-10) + var(--size-4-1)); min-height: calc(var(--size-4-10) + var(--size-4-1)); }
.okit-sketch-toolbar button.okit-sketch-btn.is-active { background: var(--interactive-accent); color: var(--text-on-accent); }
.okit-sketch-toolbar button.okit-sketch-btn:focus-visible { outline: 2px solid var(--text-normal); outline-offset: 2px; }
.okit-sketch-toolbar button.okit-sketch-btn.is-color::before { content: ""; width: var(--size-4-4); height: var(--size-4-4); border-radius: 50%; background: var(--okit-sketch-swatch, currentcolor); border: 2px solid var(--background-primary); box-shadow: 0 0 0 1px var(--text-muted); }
.okit-sketch-toolbar button.okit-sketch-btn.is-width::before { content: ""; width: var(--size-4-4); height: var(--okit-sketch-line, 4px); border-radius: var(--radius-s); background: currentcolor; }
.okit-sketch-toolbar button.okit-sketch-btn[disabled] { opacity: 0.4; }
.okit-sketch-toolbar button.okit-sketch-btn .okit-sketch-btn-icon { display: none; align-items: center; justify-content: center; }
.okit-sketch-toolbar:not(.is-compact) button.okit-sketch-btn.okit-sketch-compact-only { display: none; }
.okit-sketch-toolbar.is-compact button.okit-sketch-btn.okit-sketch-wide-only { display: none; }
.okit-sketch-toolbar.is-compact { gap: var(--size-4-1); padding-inline-start: var(--size-4-1); }
.okit-sketch-toolbar.is-compact button.okit-sketch-btn { padding: 0 var(--size-4-2); }
.okit-sketch-toolbar.is-compact button.okit-sketch-btn.is-icon { padding: 0; }
.okit-sketch-toolbar.is-compact button.okit-sketch-btn.is-icon .okit-sketch-btn-icon { display: inline-flex; }
.okit-sketch-toolbar.is-compact button.okit-sketch-btn.is-icon .okit-sketch-btn-label { display: none; }
.okit-sketch-state { flex: 1 1 0; min-width: var(--size-4-12); color: var(--text-muted); font-size: var(--font-ui-smaller); line-height: var(--line-height-tight); text-align: end; }
`;

/** Fläche und Fenster in einem Text, für Pilot und Tests; der Verbraucher kopiert die beiden Konstanten einzeln (reine Literale, `tests/kit-css-literal.test.ts`). Kein `*_CSS`-Name, weil es keine Konstante zum Kopieren ist. */
export const SKETCH_STYLES: string = SKETCH_SURFACE_CSS + "\n" + SKETCH_MODAL_CSS;
