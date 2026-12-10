// vendored from obsidian-kit@0.146.0, src/apps/svg-studio/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Der Ablauf von SVG Studio: Einstellungen, Verbindung, Panel, Befehle, Codeblock, Einbettungsknopf und CLI (früher die Plugin-Klasse in `main.ts`). */
import { MarkdownRenderChild, MarkdownView, Notice, type App, type Plugin, type TFile } from "obsidian";
import { DEFAULT_SETTINGS, loadSettings, type SvgStudioSettings } from "../core/settings";
import { getLang, t } from "../strings";
import type { SvgSession } from "../core/session";
import { buildAcceptEnv, svgAcceptWays } from "./accept";
import { cliState, svgCliActions, type SvgCliDeps } from "./cli";
import { installEmbedButtons } from "./embed-button";
import { exportSvgImage, type ImageFormat } from "./export-image";
import { exportSvgPdf } from "./export-pdf";
import { BLOCK_LANG, fileTarget, registerFileMenu, targetFromContext } from "./entry";
import { runSvgPrompt } from "./panel/run";
import { freshSession } from "./panel/slots";
import { SvgStudioView } from "./panel/view";
import { readTargetText } from "./read-target";
import { renderSvgBlock, VIEW_TYPE_SVG_STUDIO } from "./render-block";
import { openMarkStore, type MarkStore } from "./mark-store";
import { createRenderGuard, type RenderGuard } from "./render-guard";
import { SvgStudioSettingTab } from "./settings-tab";
import type { Target } from "../../../kit/panel-session";
import { checkSvg } from "../../../kit/svg-guard";
import { onLevelFor, thinkingFor, withThinkingLevel, type ThinkingLevel } from "../../../kit/sampling-profiles";
import { onEndpointManagerChanged } from "../../../kit-obsidian/endpoint-source";
import { fetchEndpointContext } from "../../../kit-obsidian/backend-probe";
import { effectiveContext } from "../../../kit/model-context";
import { createLlmConnection, type LlmConnection } from "../../../kit-obsidian/llm-connection";
import { createPromptPanelHost, type PromptPanelHost } from "../../../kit-obsidian/prompt-panel-host";
import { obsidianWritePorts } from "../../../kit-obsidian/write-ports";
import { openPluginSettings } from "../../../kit-obsidian/plugin-settings";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { mainMarkdownView } from "../../../kit-obsidian/main-markdown-view";
import { openSidebarView } from "../../../kit-obsidian/sidebar-view";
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
  async modelContextLimit(): Promise<number | null> {
    try {
      const r = await this.llm.resolve();
      const url = r.config?.url;
      const model = this.llm.modelInUse() || r.model;
      if (url === undefined || model === "") return null;
      const key = `${url}\n${model}`;
      const hit = this.contextMemo.get(key);
      if (hit !== undefined && Date.now() - hit.at < 60_000) return hit.limit;
      const limit = effectiveContext(await fetchEndpointContext(url, model, r.config?.apiKey));
      this.contextMemo.set(key, { at: Date.now(), limit });
      return limit;
    } catch {
      return null;
    }
  }

  constructor(private readonly plugin: Plugin) {
    this.app = plugin.app;
  }

  /** Aufrufort: `mountSvgStudio` aus `onload`; die Sprache ist dann gesetzt. */
  async load(): Promise<void> {
    const { settings } = loadSettings(await this.plugin.loadData());
    this.settings = settings;
    // Die Absturzmarken vor dem ersten Block lesen (IndexedDB): ein Block, der beim Start wiederhergestellt wird, muss die Marke eines getöteten Prozesses schon sehen.
    this.markStore = await openMarkStore(this.app);
    this.renderGuard = createRenderGuard(this.markStore);

    // Sampling wie in der Messung (Plan 2, Entscheidung 2): Modus `transform` (Temperatur 0,2, Denken aus als Vorgabe), `max_tokens` 16384.
    this.llm = createLlmConnection({
      app: this.app,
      pluginId: this.plugin.manifest.id,
      caller: "svg-studio",
      capability: "chat",
      mode: "transform",
      maxTokens: 16384,
      lang: () => getLang(),
      getSettings: () => ({ endpoints: this.settings.llm.endpoints, choice: this.settings.llm.choice, request: this.settings.llm.request }),
      // Patch ZUERST übernehmen, dann speichern: die Verbindung prüft das (Kit MIGRATION 0.49.0).
      persist: (patch) => {
        if (patch.endpoints !== undefined) this.settings.llm.endpoints = patch.endpoints;
        if (patch.choice !== undefined) this.settings.llm.choice = patch.choice;
        if (patch.request !== undefined) this.settings.llm.request = patch.request;
        // Modell, Endpunkt oder Denkstufe haben sich geändert (auch im Einstellungen-Tab): die Modellzeile des Panels zieht nach.
        this.refreshPanels();
        return this.saveSettings();
      },
    });
    // Der Halter lebt, solange das Plugin lebt: ein Lauf geht weiter, auch wenn die Ansicht zu ist (Statusleiste und Meldung zeigen ihn dann an).
    this.host = createPromptPanelHost<SvgSession>({
      plugin: this.plugin,
      name: t("panel.title"),
      open: () => { void this.openPanel(); },
      statusBar: () => this.settings.showStatusBar,
      lang: getLang(),
      fresh: freshSession,
      run: (call) => runSvgPrompt(call, { llm: this.llm, readTargetText: (target) => readTargetText(this.app, target), contextLimit: () => this.modelContextLimit() }),
      model: () => this.modelName(),
    });
    // Der Manager kommt, geht oder wechselt den Endpunkt: frisch auflösen, die Modellzeile eines offenen Panels lädt ihre Liste neu.
    this.plugin.register(onEndpointManagerChanged(this.app, () => {
      this.llm.invalidate();
      void this.llm.resolve().catch(() => undefined).then(() => { for (const v of this.panels()) v.reloadModels(); });
    }));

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
        current: () => thinkingFor(this.settings.llm.request, "transform"),
        onLevel: () => onLevelFor(this.settings.llm.request, "transform"),
        levelPicker: () => this.settings.llm.request.levelPickerInChat,
        // Dieselbe Schreibregel wie die Einstellungen (Kit `withThinkingLevel`).
        setLevel: async (level: ThinkingLevel) => {
          this.settings.llm.request = withThinkingLevel(this.settings.llm.request, "transform", level);
          await this.saveSettings();
          this.refreshPanels();
        },
      },
      thinkingOn: () => thinkingFor(this.settings.llm.request, "transform") !== "off",
      // Die letzte Stellung bleibt gespeichert (Spec § 7.3); sie betrifft nur die Vorschau.
      background: { get: () => this.settings.background, set: (s) => { this.settings.background = s; void this.saveSettings(); } },
      renderGuard: this.renderGuard,
      contextLimit: () => this.modelContextLimit(),
      readTargetText: (target) => readTargetText(this.app, target),
      // Übernehmen: Kit `panel-accept` und `block-writer` über den Rahmen, davor ein Schnappschuss (den setzt der Rahmen) und `checkSvg` auf dem fertigen Text (Spec § 3 Punkt 4, § 7.6).
      acceptWays: (session) => svgAcceptWays(session, { guard: checkSvg, acceptAs: this.settings.acceptAs, hasNote: () => this.lastEditor() !== null }),
      // Kit `openPluginSettings` (interne API, Formprüfung, wirft nie); klappt es nicht, sagt eine Notice, wo die Einstellungen stehen.
      openSettings: () => {
        if (!openPluginSettings(this.app, this.plugin.manifest.id)) new Notice(t("panel.settingsFallback"));
      },
    }));
    this.plugin.addSettingTab(new SvgStudioSettingTab(this.app, this.plugin, this));
    // Die zuletzt aktive Notiz bestimmt, ob ein Codeblock möglich ist: das Panel wertet die Sperre von Übernehmen neu aus, wenn das Blatt wechselt.
    this.plugin.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      for (const v of this.panels()) v.refreshAccept();
    }));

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
        return { kind: "block", path: ctx.sourcePath, lineStart: info.lineStart, lineEnd: info.lineEnd, label: `${ctx.sourcePath}:${String(info.lineStart + 1)}`, body: source };
      };
      const open = (): void => {
        const tg = target();
        if (tg === null) new Notice(t("notice.noTarget"));
        else void this.openPanel(tg);
      };
      renderSvgBlock(source, el, { guard: checkSvg, onEdit: open, onRepair: open, t, marks: this.renderGuard, autoShow: () => this.settings.autoShow, onDispose: (cleanup) => { const child = new MarkdownRenderChild(el); child.onunload = cleanup; ctx.addChild(child); } });
    });

    installEmbedButtons(this.plugin, {
      resolve: (el) => {
        const src = el.getAttribute("src");
        if (src === null || !/\.svg(?:[#|?].*)?$/i.test(src)) return null;
        // Kit `resolveLinkTarget`: Alias, Anker, Prozent-Kodierung und `./` wie überall; ein `?` im Dateinamen ist gültig, die Form ohne `?…` ist nur Rückfall.
        const r = resolveLinkTarget(this.app, src, this.sourcePathOf(el), { extensions: ["svg"] });
        return r.ok ? r.file : null;
      },
      onEdit: (file: TFile) => { void this.openPanel(fileTarget(file)); },
      label: t("embed.edit"),
    });
    registerFileMenu(this.plugin, (file) => { void this.openPanel(fileTarget(file)); }, (file, format) => { void this.exportImage(fileTarget(file), format); });

    // Die Befehle am Obsidian-CLI (`svg-studio:status` und die Aktionen aus `obsidian/cli.ts`); ohne die API wird nichts angemeldet.
    const cli: SvgCliDeps = {
      settings: () => this.settings,
      host: () => this.host,
      model: () => this.modelName(),
      panelOpen: () => this.panels().length > 0,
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

  async saveSettings(): Promise<void> {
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
  }

  /** Die Notiz, in der die Einbettung steht (für relative Links): das Blatt, dessen Ansicht sie enthält; sonst die aktive Datei. Nicht die aktive Datei allein: eine Einbettung im zweiten Bereich, in einer Hover-Vorschau oder in einem Popout gehört einer anderen Notiz. */
  private sourcePathOf(el: HTMLElement): string {
    let found = "";
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (found === "" && view instanceof MarkdownView && view.file !== null && view.containerEl.contains(el)) found = view.file.path;
    });
    return found !== "" ? found : (this.app.workspace.getActiveFile()?.path ?? "");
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
    if (target !== undefined) this.host.offer(target);
    await openSidebarView(this.app.workspace, VIEW_TYPE_SVG_STUDIO);
  }
}
