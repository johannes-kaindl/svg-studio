// vendored from obsidian-kit@0.173.0, src/obsidian/embed-buttons.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Ein Knopf an passenden Einbettungen (`.internal-embed[src]`), in Lese- und Live-Vorschau, auch in Popouts. Obsidian zeigt die Einbettung selbst.
 *
 *  Ein Post-Processor sieht die Live-Vorschau nicht (dort sind Einbettungen Widgets des Editors), deshalb beobachtet je Dokument ein
 *  `MutationObserver` den Inhalt, auch das Attribut `src` (Obsidian setzt es erst nach dem Einfügen und kann es an einem schon dekorierten
 *  Element umsetzen). Mutationen werden entprellt. Passt die Einbettung nicht mehr, gehen Knopf und `hostClass` wieder weg; beim Entladen gehen
 *  alle weg. In der Live-Vorschau legt Obsidian eigene Griffe über eine Bild-Einbettung, oben rechts `.edit-block-button`, unten rechts
 *  `.image-resize-corner`: ein Plugin-Knopf an diesen Stellen ist nicht klickbar, `z-index: 1` half oben rechts nicht; unten links ist frei (gemessen in 1.15.1,
 *  Treiber `pilot/w47-bausteine.ts`).
 *
 *  Träger: svg-studio `obsidian/embed-button.ts` (Vorlage für die Beobachtung: je Dokument, `window-open`, `src`) und drawpad
 *  `obsidian/embed-buttons.ts` (Entprellung, Inhaltsprüfung je `mtime` gecacht). Angeglichen ohne Grund zur Abweichung: drawpad beobachtete `src`
 *  nicht und je Blatt statt je Dokument. Prädikat und Knopf sind Parameter; Aussehen (CSS zu `className`) bleibt beim Plugin. */
import { setIcon, setTooltip, type Plugin, type TFile } from "obsidian";
import { openDocuments } from "./open-documents";
import { resolveLinkTarget } from "./resolve-link";

const EMBED_SELECTOR = ".internal-embed[src]";
const DEFAULT_DELAY_MS = 120;

export interface EmbedButtonsOptions {
  /** EINE Klasse des Knopfs, mit Plugin-Präfix: an ihr erkennt der Baustein seinen Knopf wieder. */
  className: string;
  /** Klasse, die die Einbettung mit Knopf zusätzlich bekommt. */
  hostClass?: string;
  icon: string;
  /** Zugänglicher Name und Tooltip, bei jedem neuen Knopf frisch gelesen (Sprache). */
  label: () => string;
  /** Endungen ohne Punkt, auf die die Einbettung zeigen muss. */
  extensions: string[];
  /** Zusätzliche Prüfung am Inhalt; gelesen wird je Pfad und `mtime` einmal. */
  contentMatches?: (content: string) => boolean;
  /** Der Knopf wurde betätigt; die Datei ist beim Klick neu aufgelöst. */
  onClick: (file: TFile) => void;
  /** Die schon offenen Dokumente (Vorgabe `openDocuments`); neue Fenster meldet `window-open`. */
  documents?: () => Document[];
  delayMs?: number;
}

export type EmbedMarkOptions = Pick<EmbedButtonsOptions, "className" | "extensions" | "contentMatches" | "documents" | "delayMs">;

/** Nur die Klasse `className` an passende Einbettungen, ohne Knopf (für eigenes CSS an der Einbettung). Beobachtung, Prüfung und Aufräumen wie bei den Knöpfen. */
export function installEmbedMarks(plugin: Plugin, options: EmbedMarkOptions): void {
  install(plugin, { ...options, hostClass: options.className }, null);
}

/** Meldet Beobachter und Aufräumen am Plugin an. */
export function installEmbedButtons(plugin: Plugin, options: EmbedButtonsOptions): void {
  install(plugin, options, options);
}

function install(plugin: Plugin, options: EmbedMarkOptions & { hostClass?: string }, knob: Pick<EmbedButtonsOptions, "icon" | "label" | "onClick"> | null): void {
  const app = plugin.app;
  const cache = new Map<string, { mtime: number; matches: boolean }>();
  const stops = new Map<Document, () => void>();
  let stopped = false;

  const sourcePath = (embed: HTMLElement): string => {
    for (const leaf of app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view as { containerEl?: HTMLElement; file?: TFile | null };
      if (view.file && view.containerEl?.contains(embed)) return view.file.path;
    }
    return app.workspace.getActiveFile()?.path ?? "";
  };

  const contentFits = async (file: TFile): Promise<boolean> => {
    const check = options.contentMatches;
    if (!check) return true;
    const mtime = file.stat?.mtime ?? 0;
    const hit = cache.get(file.path);
    if (hit && hit.mtime === mtime) return hit.matches;
    let matches = false;
    try { matches = check(await app.vault.cachedRead(file)); } catch { matches = false; }
    cache.set(file.path, { mtime, matches });
    return matches;
  };

  const target = async (embed: HTMLElement): Promise<TFile | null> => {
    const link = resolveLinkTarget(app, embed.getAttribute("src") ?? "", sourcePath(embed), { extensions: options.extensions });
    return link.ok && (await contentFits(link.file)) ? link.file : null;
  };

  // Nur direkte Kinder: eine eingebettete Notiz enthält weitere Einbettungen mit eigenem Knopf.
  const buttonOf = (embed: HTMLElement): Element | null => knob === null ? null : Array.from(embed.children).find((c) => c.classList.contains(options.className)) ?? null;

  // Nur zurücknehmen, was diese Instanz selbst gesetzt hat: zwei Aufrufe dürfen sich eine `hostClass` teilen.
  const dressed = new WeakSet<Element>();
  const undress = (embed: HTMLElement): void => {
    if (options.hostClass && dressed.delete(embed)) embed.removeClass(options.hostClass);
  };

  // Die Lesesicht nimmt lange Notizen abschnittsweise aus dem DOM und hängt sie später unverändert wieder ein; eine Abfrage am Dokument fände diese Einbettungen beim Entladen nicht.
  const touched = new Set<WeakRef<HTMLElement>>();

  const dress = (embed: HTMLElement): void => {
    touched.add(new WeakRef(embed));
    if (options.hostClass) { embed.addClass(options.hostClass); dressed.add(embed); }
  };

  const addButton = (embed: HTMLElement, knob: Pick<EmbedButtonsOptions, "icon" | "label" | "onClick">): void => {
    dress(embed);
    const label = knob.label();
    const button = embed.createEl("button", { cls: `${options.className} clickable-icon`, attr: { type: "button", "aria-label": label } });
    setIcon(button, knob.icon);
    setTooltip(button, label);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void target(embed).then((file) => { if (file) knob.onClick(file); });
    });
  };

  const scan = async (doc: Document): Promise<void> => {
    for (const embed of Array.from(doc.body.querySelectorAll<HTMLElement>(EMBED_SELECTOR))) {
      const file = await target(embed);
      if (stopped) return;
      const existing = buttonOf(embed);
      if (file === null) { existing?.remove(); undress(embed); }
      else if (knob === null) { if (!dressed.has(embed)) dress(embed); }
      else if (existing === null) addButton(embed, knob);
    }
  };

  const watch = (doc: Document): void => {
    if (stops.has(doc)) return;
    const view = doc.defaultView ?? window;
    const Observer = view.MutationObserver;
    let timer: number | null = null;
    const schedule = (): void => {
      if (timer !== null) view.clearTimeout(timer);
      timer = view.setTimeout(() => { timer = null; void scan(doc); }, options.delayMs ?? DEFAULT_DELAY_MS);
    };
    const observer = new Observer(schedule);
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
    schedule();
    stops.set(doc, () => {
      observer.disconnect();
      if (timer !== null) view.clearTimeout(timer);
    });
  };

  for (const doc of (options.documents ?? (() => openDocuments(app)))()) watch(doc);
  // Der Beobachter des Hauptfensters sieht die Einbettungen eines Popouts nicht.
  plugin.registerEvent(app.workspace.on("window-open", (_win, win) => { watch(win.document); }));
  plugin.registerEvent(app.workspace.on("window-close", (_win, win) => {
    stops.get(win.document)?.();
    stops.delete(win.document);
  }));
  plugin.register(() => {
    stopped = true;
    for (const [doc, stop] of stops) {
      stop();
      // Ohne Knopf trägt die Einbettung selbst die Klasse: nur die Klasse geht (unten), nie das Element.
      if (knob !== null) for (const button of Array.from(doc.body.querySelectorAll(`.${options.className}`))) button.remove();
      for (const embed of Array.from(doc.body.querySelectorAll<HTMLElement>(EMBED_SELECTOR))) undress(embed);
    }
    stops.clear();
    for (const ref of touched) {
      const embed = ref.deref();
      if (embed === undefined) continue;
      buttonOf(embed)?.remove();
      undress(embed);
    }
    touched.clear();
  });
}
