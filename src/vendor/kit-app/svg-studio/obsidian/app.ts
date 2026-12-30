// vendored from obsidian-kit@0.173.0, src/apps/svg-studio/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der Ablauf von SVG Studio: Einstellungen, Verbindung, Panel, Befehle, Codeblock, Einbettungsknopf und CLI (früher die Plugin-Klasse in `main.ts`). */
import { MarkdownRenderChild, MarkdownView, Notice, TFile, type App, type Plugin } from "obsidian";
import { DEFAULT_SETTINGS, FUNCTION_IMAGE, loadSettings, type SvgStudioSettings } from "../core/settings";
import { getLang, t } from "../strings";
import type { SvgSession } from "../core/session";
import { createPromptImages, type PromptImages } from "../../../kit-obsidian/prompt-images";
import { kitSketchHost } from "../../../kit-obsidian/sketch-host";
import { createSvgHistory } from "./history";
import { buildAcceptEnv, svgAcceptWays } from "./accept";
import { cliState, svgCliActions, type SvgCliDeps } from "./cli";
import { installEmbedButtons, installEmbedMarks } from "../../../kit-obsidian/embed-buttons";
import { openDocuments } from "../../../kit-obsidian/open-documents";
import { backgroundColor } from "../core/background";
import { blockToFile, canBlockToFile, canEmbedToBlock, embedToBlock } from "./convert";
import { exportSvgImage, type ImageFormat } from "./export-image";
import { exportSvgPdf } from "./export-pdf";
import { BLOCK_LANG, fileTarget, registerFileMenu, targetFromContext } from "./entry";
import { mermaidAt, mermaidToDraft } from "./mermaid";
import { runSvgPrompt, type SvgRunDeps } from "./panel/run";
import { freshSession } from "./panel/slots";
import { SvgStudioView } from "./panel/view";
import { readTargetText, type BlockTarget, anchorTarget } from "../../../kit-obsidian/panel-accept";
import { isTransparent, renderSvgBlock, VIEW_TYPE_SVG_STUDIO } from "./render-block";
import { createRenderGuard, type RenderGuard } from "../../../kit/render-guard";
import { createMarkStore, openMarkStore, type MarkStore } from "../../../kit/render-mark-store";
import { SvgStudioSettingTab } from "./settings-tab";
import type { Target } from "../../../kit/panel-session";
import { checkSvg } from "../../../kit/svg-guard";
import { onLevelFor, thinkingFor, withThinkingLevel, type ThinkingLevel } from "../../../kit/sampling-profiles";
import { onEndpointManagerChanged } from "../../../kit-obsidian/endpoint-source";
import { fetchEndpointContext } from "../../../kit-obsidian/backend-probe";
import { effectiveContext } from "../../../kit/model-context";
import { withFunctionModel, type FunctionModelConnection } from "../../../kit-obsidian/function-model-connection";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { createPromptPanelHost, type PromptPanelHost } from "../../../kit-obsidian/prompt-panel-host";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { followSnapshotRenames } from "../../../kit-obsidian/file-snapshot";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { addOpenSidebarCommand, openSidebarView } from "../../../kit-obsidian/sidebar-view";
import { registerCliActions } from "../../../kit-obsidian/cli-actions";

export class SvgStudioApp {
  private readonly app: App;
  settings: SvgStudioSettings = DEFAULT_SETTINGS;
  /** Die LLM-Anbindung (Endpunkt-Quelle, Modelle, Anfragen, Einstellungs-Abschnitt). */
  llm!: LlmConnection;
  /** Der Halter des Fensters (Kit `prompt-panel-host`): Lauf, Sitzung und Auftragstext überstehen das Schließen der Ansicht. */
  host!: PromptPanelHost<SvgSession>;

  /** Kontext je Endpunkt und Modell, nur kurz gemerkt: der Nutzer kann das Modell im Server jederzeit mit anderer Länge neu laden. */
  private contextMemo = new Map<string, { at: number; limit: number | null }>();

  /** Der Kontext des Modells, das die nächste Anfrage nutzt (Token), `null` wenn der Endpunkt ihn nicht nennt oder nichts aufgelöst ist. Wirft nicht (Gesamtreview Befund 9). */
  async modelContextLimit(image = false): Promise<number | null> {
    try {
      const llm = image ? this.imageLlm() : this.llm;
      const r = await llm.resolve();
      const url = r.config?.url;
      const model = image ? await this.vision().modelName() : llm.modelInUse() || r.model;
      if (url === undefined || model === "") return null;
      const key = `${url}\n${model}`;
      const hit = this.contextMemo.get(key);
      if (hit !== undefined && Date.now() - hit.at < 60_000) return hit.limit;
      const limit = effectiveContext(await fetchEndpointContext(url, model, r.config?.apiKey, { allowInsecureHttp: r.config?.allowInsecureHttp }));
      this.contextMemo.set(key, { at: Date.now(), limit });
      return limit;
    } catch {
      return null;
    }
  }

  private settingTab: SvgStudioSettingTab | null = null;
  private history!: ReturnType<typeof createSvgHistory>;
  private images!: PromptImages;
  /** Zweite Verbindung mit der Fähigkeit „vision“, erst beim ersten Bild gebaut. */
  private visionLlm: LlmConnection | null = null;
  /** Dieselbe Verbindung mit dem eigenen Modell für Läufe mit Bild. */
  private visionRun: FunctionModelConnection | null = null;

  constructor(private readonly plugin: Plugin) {
    this.app = plugin.app;
  }

  /** Die gemerkte Auflösung verwerfen und neu auflösen: erst danach nennt die Modellzeile eines offenen Panels das richtige Modell. */
  private reconnectModel(): void {
    this.llm.invalidate();
    this.reconnectImages();
    void this.llm.resolve().catch(() => undefined).then(() => { for (const v of this.panels()) v.reloadModels(); });
  }

  private reconnectImages(): void {
    this.visionLlm?.invalidate();
    // Neu auflösen meldet der Zeile „Modell für Läufe mit Bild“ in einer offenen Einstellungsseite den Wechsel.
    void this.visionLlm?.resolve().catch(() => undefined);
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start; abhängige Zustände und der Einstellungs-Tab ziehen nach. */
  reloadSettings(data: Record<string, unknown>): void {
    Object.assign(this.settings, loadSettings(data).settings);
    this.reconnectModel();
    this.host.setStatusBarVisible(this.settings.showStatusBar);
    this.applyNoteLook();
    this.refreshPanels();
    this.settingTab?.update();
  }

  /** Eine Verbindung mit den Einstellungen des Plugins; `vision` für Anfragen mit Bild. */
  private connect(capability: "chat" | "vision"): LlmConnection {
    return createLlmConnection({
      app: this.app,
      pluginId: this.plugin.manifest.id,
      caller: "svg-studio",
      capability,
      mode: "transform",
      maxTokens: 16384,
      lang: () => getLang(),
      getSettings: () => ({ endpoints: this.settings.llm.endpoints, choice: this.settings.llm.choice, request: this.settings.llm.request }),
      // Patch ZUERST übernehmen, dann speichern: die Verbindung prüft das (Kit MIGRATION 0.49.0).
      persist: (patch) => {
        if (patch.endpoints !== undefined) this.settings.llm.endpoints = patch.endpoints;
        if (patch.choice !== undefined) this.settings.llm.choice = patch.choice;
        if (patch.request !== undefined) this.settings.llm.request = patch.request;
        // Die Verbindung für Bilder merkt sich ihren Endpunkt selbst: ohne das ginge ein Bild nach dem Wechsel noch an den alten.
        if (capability === "chat" && (patch.endpoints !== undefined || patch.choice !== undefined)) this.reconnectImages();
        // Modell, Endpunkt oder Denkstufe haben sich geändert (auch im Einstellungen-Tab): die Modellzeile des Panels zieht nach.
        this.refreshPanels();
        return this.saveSettings();
      },
    });
  }

  imageLlm(): LlmConnection {
    this.visionLlm ??= this.connect("vision");
    return this.visionLlm;
  }

  private vision(): FunctionModelConnection {
    this.visionRun ??= withFunctionModel(this.imageLlm(), FUNCTION_IMAGE, () => this.settings.llm.functions);
    return this.visionRun;
  }

  /** Was ein Lauf braucht, ohne die Bilder: das Fenster und die Knöpfe unter dem Bild nutzen dasselbe. */
  private runDeps(): SvgRunDeps {
    return {
      llm: this.llm, vision: () => this.vision(), readTargetText: (target) => readTargetText(this.app, target, BLOCK_LANG),
      contextLimit: () => this.modelContextLimit(), imageContextLimit: () => this.modelContextLimit(true),
      background: () => this.settings.svgBackground, styleHints: () => this.settings.styleHints,
    };
  }

  /** Aufrufort: `mountSvgStudio` aus `onload`; die Sprache ist dann gesetzt. */
  async load(): Promise<void> {
    const { settings } = loadSettings(await this.plugin.loadData());
    this.settings = settings;
    // Die Absturzmarken vor dem ersten Block lesen (IndexedDB): ein Block, der beim Start wiederhergestellt wird, muss die Marke eines getöteten Prozesses schon sehen.
    // Datenbank je Vault: IndexedDB teilen sich alle Vaults, ohne `appId` bleiben die Marken im Hauptspeicher. Der Name hält gespeicherte Marken gültig.
    const appId = (this.app as unknown as { appId?: string }).appId;
    this.markStore = await (appId ? openMarkStore(`svg-studio-render-marks-${appId}`) : createMarkStore(null));
    this.renderGuard = createRenderGuard(this.markStore);

    // Sampling wie in der Messung (Plan 2, Entscheidung 2): Modus `transform` (Temperatur 0,2, Denken aus als Vorgabe), `max_tokens` 16384.
    this.llm = this.connect("chat");
    this.images = createPromptImages({ caller: "svg-studio", sketchHost: kitSketchHost() });
    this.history = createSvgHistory({ app: this.app, pluginId: this.plugin.manifest.id, folder: () => this.settings.historyFolder, keep: () => this.settings.historyKeep, readTarget: (target) => readTargetText(this.app, target, BLOCK_LANG) });
    // Der Halter lebt, solange das Plugin lebt: ein Lauf geht weiter, auch wenn die Ansicht zu ist (Statusleiste und Meldung zeigen ihn dann an).
    this.host = createPromptPanelHost<SvgSession>({
      plugin: this.plugin,
      name: "SVG Studio",
      open: () => { void this.openPanel(); },
      statusBar: () => this.settings.showStatusBar,
      lang: getLang(),
      fresh: freshSession,
      run: this.history.wrapRun<SvgSession>((call) => runSvgPrompt(call, { ...this.runDeps(), images: () => this.images.dataUrls() })),
      model: () => this.modelName(),
    });
    // Der Manager kommt, geht oder wechselt den Endpunkt: frisch auflösen, die Modellzeile eines offenen Panels lädt ihre Liste neu.
    this.plugin.register(onEndpointManagerChanged(this.app, () => { this.reconnectModel(); }));

    const accept = buildAcceptEnv({ app: this.app, ports: obsidianWritePorts(this.app), lastEditor: () => this.lastEditor() });
    this.plugin.registerView(VIEW_TYPE_SVG_STUDIO, (leaf) => new SvgStudioView(leaf, {
      app: this.app,
      host: this.host,
      llm: this.llm,
      pluginId: this.plugin.manifest.id,
      accept,
      thinking: {
        family: () => this.llm.source().family,
        backend: () => this.llm.source().backend,
        current: () => thinkingFor(this.settings.llm.request, "transform", this.llm.thinkingContext()),
        onLevel: () => onLevelFor(this.settings.llm.request, "transform"),
        levelPicker: () => this.settings.llm.request.levelPickerInChat,
        // Dieselbe Schreibregel wie die Einstellungen (Kit `withThinkingLevel`).
        setLevel: async (level: ThinkingLevel) => {
          this.settings.llm.request = withThinkingLevel(this.settings.llm.request, "transform", level, this.llm.thinkingContext());
          await this.saveSettings();
          this.refreshPanels();
        },
      },
      thinkingOn: () => thinkingFor(this.settings.llm.request, "transform", this.llm.thinkingContext()) !== "off",
      // Die letzte Stellung bleibt gespeichert (Spec § 7.3); sie betrifft nur die Vorschau.
      background: { get: () => this.settings.background, set: (s) => { this.settings.background = s; void this.saveSettings(); } },
      svgBackground: { get: () => this.settings.svgBackground, set: (v) => { this.settings.svgBackground = v; void this.saveSettings(); } },
      history: this.history.step,
      images: this.images.step,
      picture: {
        app: this.app,
        draft: () => this.host.live().draft,
        run: this.runDeps(),
      },
      renderGuard: this.renderGuard,
      contextLimit: () => this.modelContextLimit(),
      readTargetText: (target) => readTargetText(this.app, target, BLOCK_LANG),
      // Übernehmen: Kit `panel-accept` und `block-writer` über den Rahmen, davor ein Schnappschuss (den setzt der Rahmen) und `checkSvg` auf dem fertigen Text (Spec § 3 Punkt 4, § 7.6).
      acceptWays: (session) => svgAcceptWays(session, { guard: checkSvg, acceptAs: this.settings.acceptAs, hasNote: () => this.lastEditor() !== null }),
      // Kit `openPluginSettings` (interne API, Formprüfung, wirft nie); klappt es nicht, sagt eine Notice, wo die Einstellungen stehen.
      openSettings: () => {
        if (!openPluginSettings(this.app, this.plugin.manifest.id)) new Notice(t("panel.settingsFallback"));
      },
    }));
    this.settingTab = new SvgStudioSettingTab(this.app, this.plugin, this);
    this.plugin.addSettingTab(this.settingTab);
    // Die zuletzt aktive Notiz bestimmt, ob ein Codeblock möglich ist: das Panel wertet die Sperre von Übernehmen neu aus, wenn das Blatt wechselt.
    this.plugin.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      for (const v of this.panels()) v.refreshAccept();
    }));
    // Die Stände vor dem Übernehmen hängen am Pfad: beim Umbenennen ziehen sie mit (auch die der Notiz mit einem Block).
    followSnapshotRenames(this.plugin);

    addOpenSidebarCommand(this.plugin, { id: "open", lang: getLang(), open: () => { void this.openPanel(); } });
    this.plugin.addCommand({ id: "new-svg", name: t("cmd.new"), callback: () => { void this.openPanel({ kind: "new" }); } });
    this.plugin.addCommand({
      id: "edit-svg",
      name: t("cmd.edit"),
      checkCallback: (checking) => {
        const target = targetFromContext(this.app);
        if (target === null) return false;
        if (!checking) void this.openPanel(target);
        return true;
      },
    });

    const convert = { app: this.app, guard: checkSvg, notify: (message: string) => { new Notice(message); } };
    for (const [id, name, can, run] of [["embed-to-block", "cmd.embedToBlock", canEmbedToBlock, embedToBlock], ["block-to-file", "cmd.blockToFile", canBlockToFile, blockToFile]] as const) {
      this.plugin.addCommand({
        id,
        name: t(name),
        checkCallback: (checking) => {
          if (!can(this.app)) return false;
          if (!checking) void run(convert);
          return true;
        },
      });
    }

    this.plugin.addCommand({
      id: "mermaid-to-svg",
      name: t("cmd.mermaid"),
      checkCallback: (checking) => {
        if (mermaidAt(this.app) === null) return false;
        if (!checking) void mermaidToDraft({ app: this.app, host: this.host, openPanel: () => this.openPanel(), notify: convert.notify, background: () => this.settings.svgBackground });
        return true;
      },
    });

    this.plugin.addCommand({
      id: "open-history",
      name: t("cmd.history"),
      callback: () => {
        void this.openPanel().then(() => {
          if (!this.panels().some((v) => v.openHistory())) new Notice(t("history.off"));
        });
      },
    });

    for (const [id, name, format] of [["export-png", "cmd.exportPng", "png"], ["export-jpg", "cmd.exportJpg", "jpeg"], ["export-pdf", "cmd.exportPdf", "pdf"]] as const) {
      this.plugin.addCommand({
        id,
        name: t(name),
        checkCallback: (checking) => {
          const target = targetFromContext(this.app);
          if (target === null) return false;
          if (!checking) void this.exportImage(target, format);
          return true;
        },
      });
    }

    // ```svg-studio-Block als Bild; Knopf und Reparatur öffnen das Panel auf dem Block.
    this.plugin.registerMarkdownCodeBlockProcessor(BLOCK_LANG, (source, el, ctx) => {
      const target = (): Target | null => {
        const info = ctx.getSectionInfo(el);
        if (info === null) return null;
        // Die Abschnitt-Zeilen sind die des Zauns (open bis close).
        const block: BlockTarget = { kind: "block", path: ctx.sourcePath, lineStart: info.lineStart, lineEnd: info.lineEnd, label: `${ctx.sourcePath}:${String(info.lineStart + 1)}`, body: source, seen: info.text };
        return block;
      };
      const open = (): void => {
        const tg = target();
        if (tg === null) new Notice(t("notice.noTarget"));
        else void this.openPanel(tg);
      };
      renderSvgBlock(source, el, { guard: checkSvg, onEdit: open, onRepair: open, t, marks: this.renderGuard, autoShow: () => this.settings.autoShow, onDispose: (cleanup) => { const child = new MarkdownRenderChild(el); child.onunload = cleanup; ctx.addChild(child); } });
    });

    installEmbedButtons(this.plugin, {
      className: "svg-studio-embed-button",
      hostClass: "svg-studio-svg-embed",
      icon: "pencil",
      label: () => t("embed.edit"),
      extensions: ["svg"],
      onClick: (file: TFile) => { void this.openPanel(fileTarget(file)); },
    });
    // Darstellung in Notizen (nur CSS an Block und Einbettung, die Datei bleibt): Marke für Dateien ohne eigene Fläche, Klassen und Farbe je Fenster.
    installEmbedMarks(this.plugin, { className: "svg-studio-transparent", extensions: ["svg"], contentMatches: isTransparent });
    this.applyNoteLook();
    this.plugin.registerEvent(this.app.workspace.on("window-open", (_win, win) => { this.applyNoteLook([win.document]); }));
    registerFileMenu(this.plugin, (file) => { void this.openPanel(fileTarget(file)); }, (file, format) => { void this.exportImage(fileTarget(file), format); });

    // Die Befehle am Obsidian-CLI (`svg-studio:status` und die Aktionen aus `obsidian/cli.ts`); ohne die API wird nichts angemeldet.
    const cli: SvgCliDeps = {
      settings: () => this.settings,
      host: () => this.host,
      model: () => this.modelName(),
      panelOpen: () => this.panels().length > 0,
      control: {
        host: this.host,
        run: {
          llm: this.llm, readTargetText: (target) => readTargetText(this.app, target, BLOCK_LANG), contextLimit: () => this.modelContextLimit(),
          background: () => this.settings.svgBackground, styleHints: () => this.settings.styleHints,
        },
        prompt: this.history.wrapRun<SvgSession>((call) => runSvgPrompt(call, { llm: this.llm, readTargetText: (target) => readTargetText(this.app, target, BLOCK_LANG), contextLimit: () => this.modelContextLimit(), background: () => this.settings.svgBackground, styleHints: () => this.settings.styleHints })),
      },
    };
    registerCliActions(this.plugin, svgCliActions(cli), { state: () => cliState(cli) });
  }

  /** Der Modellname, den die nächste Anfrage mitschickt (Lauf-Anzeige und `svg-studio:status`); vor der ersten Auflösung leer. */
  private modelName(): string {
    const source = this.llm.source();
    return source.sentModel || source.model;
  }

  /** Das SVG des Ziels als PNG, JPG oder PDF neben die Notiz legen (Kit `rasterize-svg`, `print-to-pdf` und `export-output`). */
  private async exportImage(target: Target, format: ImageFormat | "pdf"): Promise<void> {
    const d = { app: this.app, notify: (message: string) => { new Notice(message); } };
    if (format !== "pdf") await exportSvgImage(d, target, format);
    else if (target.kind === "file" || target.kind === "block") await exportSvgPdf(d, target);
  }

  /** Die Klassen am `body` jedes Fensters, an denen die Regeln für Bilder in Notizen hängen (`styles.ts`). */
  private applyNoteLook(docs: Document[] = openDocuments(this.app)): void {
    const color = this.settings.noteBackground ? backgroundColor(this.settings.background) : null;
    for (const doc of docs) {
      doc.body.classList.toggle("svg-studio-notes-bg", color !== null);
      doc.body.classList.toggle("svg-studio-notes-outline", this.settings.noteOutline);
      if (color === null) doc.body.style.removeProperty("--svg-studio-note-bg");
      else doc.body.style.setProperty("--svg-studio-note-bg", color);
    }
  }

  async saveSettings(): Promise<void> {
    this.applyNoteLook();
    await this.plugin.saveData(this.settings);
  }

  /** Die zuletzt bediente Notiz, nicht das aktive Blatt (beim Übernehmen hat das Panel in der Seitenleiste den Fokus): Kit `mainMarkdownView`, das über
   *  `getMostRecentLeaf()` ohne Argument auch Popout-Fenster sieht; der früher gemerkte Rückfall entfällt (obsidian-kit MIGRATION § 0.112.0 Punkt 6). Quell- und Lesemodus zählen beide. */
  private lastEditor(): MarkdownView | null {
    return mainMarkdownView(this.app)?.view ?? null;
  }

  /** Absturzmarken für Block und Panel-Vorschau (App-lokaler Speicher, für alle Fenster gemeinsam). */
  renderGuard!: RenderGuard;
  /** Der Speicher der Marken (IndexedDB, sonst Hauptspeicher); öffentlich für den GUI-Smoke, der Marken eines getöteten Prozesses prüft. */
  markStore!: MarkStore;

  /** Aufrufort: `plugin.register` (läuft beim Entladen). */
  unload(): void {
    // Der Halter zuerst: ein Lauf wird abgebrochen, ein spätes Ergebnis erzeugt weder Sitzung noch Statusleiste noch Meldung.
    this.host.destroy();
    // Laufende Tickets enden mit Lückenprüfung (ein Neuladen des Plugins lässt keine Marke und keinen Zähler zurück), dann die Verbindung schließen.
    this.renderGuard.dispose();
    this.markStore.close();
    for (const doc of openDocuments(this.app)) {
      doc.body.classList.remove("svg-studio-notes-bg", "svg-studio-notes-outline");
      doc.body.style.removeProperty("--svg-studio-note-bg");
    }
  }

  private panels(): SvgStudioView[] {
    return this.app.workspace.getLeavesOfType(VIEW_TYPE_SVG_STUDIO).flatMap((leaf) => (leaf.view instanceof SvgStudioView ? [leaf.view] : []));
  }

  private refreshPanels(): void {
    for (const v of this.panels()) v.refreshModelBar();
  }

  /** Das Panel öffnen (Kit `openSidebarView`: vorhandenes Blatt oder neues in der rechten Seitenleiste, ohne Seitenleisten-Blatt ein Tab); mit `target` zuerst das Ziel anbieten. Das Angebot geht direkt an den Halter, auch wenn die Ansicht zu ist:
   *  ohne offene Runden gilt es sofort, sonst bleibt das alte Ziel festgehalten und das neue wartet auf „Verwerfen“. */
  async openPanel(target?: Target): Promise<void> {
    if (target?.kind === "block") {
      const placed = await anchorTarget(obsidianWritePorts(this.app), target);
      if (placed === null) {
        new Notice(t("notice.noTarget"));
        return;
      }
      target = placed;
    }
    if (target !== undefined) this.host.offer(target);
    await openSidebarView(this.app.workspace, VIEW_TYPE_SVG_STUDIO);
  }
}
