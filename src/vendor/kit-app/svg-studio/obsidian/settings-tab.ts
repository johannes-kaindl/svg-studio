// vendored from obsidian-kit@0.173.1, src/apps/svg-studio/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Einstellungen, deklarativ: `getSettingDefinitions()` ist die einzige Definition, der Host zeichnet daraus (Floor 1.15.1, kein `display()`). Die Seite kommt aus der Kit-Übersicht (`settings-overview`): Hilfe-Zeile zuerst
// (UI-STANDARD § 8), dann die festen Bereiche Ablage (Übernehmen als), Darstellung (Statusleiste, automatisch anzeigen) und Verbindung (Sprachmodell der Kit-Verbindung: Endpunkte, Modell, Anfrage-Einstellungen; ein
// `render`-Notausgang der deklarativen Liste). Drei Zeilen und ein Hatch liegen unter der Schwelle: eine Seite mit Abschnitten, keine Unterseiten.
import { PluginSettingTab, type App, type Plugin, type Setting, type SettingDefinitionItem } from "obsidian";
import { functionChoiceStore, functionModelSettingDefinition } from "../../../kit-obsidian/function-models-setting";
import { DEFAULT_SETTINGS, FUNCTION_IMAGE, loadSettings, type SvgStudioSettings } from "../core/settings";
import { getLang, t } from "../strings";
import { promptHistorySettingDefinitions } from "../../../kit-obsidian/prompt-history";
import { DEFAULT_HISTORY_FOLDER } from "./history";
import type { LlmConnection } from "../../../kit-obsidian/llm-connection";
import { statusBarSettingDefinition } from "../../../kit-obsidian/status-bar-item";
import { settingBodyHost } from "../../../kit-obsidian/settings_walker";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";

export interface SettingsHost {
  settings: SvgStudioSettings;
  llm: LlmConnection;
  /** Die Verbindung für Läufe mit Bild; ihre Modelle zeigt die Zeile „Modell für Läufe mit Bild“. */
  imageLlm(): LlmConnection;
  /** Der Halter des Fensters: der Schalter „Statusleiste“ legt seinen Eintrag an oder hängt ihn ab. */
  host: { setStatusBarVisible(on: boolean): void };
  saveSettings(): Promise<void>;
}

export class SvgStudioSettingTab extends PluginSettingTab {
  constructor(app: App, plugin: Plugin, private readonly host: SettingsHost) {
    super(app, plugin);
    this.containerEl?.addClass("svg-studio-settings");
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  /** Die Zeilen nach Bereichen: Ablage · Darstellung · Verbindung (feste Namen und Texte aus dem Kit). */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "storage",
        items: [{
          name: t("settings.acceptAs"),
          desc: t("settings.acceptAs.desc"),
          control: {
            type: "dropdown",
            key: "acceptAs",
            options: { file: t("settings.acceptAs.file"), block: t("settings.acceptAs.block") },
          },
        },
        ...promptHistorySettingDefinitions({
          app: this.app,
          lang: getLang(),
          folder: () => this.host.settings.historyFolder,
          keep: () => this.host.settings.historyKeep,
          defaultFolder: DEFAULT_HISTORY_FOLDER,
          configDir: this.app.vault.configDir,
          onChange: async (key, value) => {
            if (key === "folder") this.host.settings.historyFolder = String(value);
            else this.host.settings.historyKeep = Number(value);
            await this.host.saveSettings();
          },
        }),
        ] satisfies SettingDefinitionItem<keyof SvgStudioSettings>[],
      },
      {
        kind: "appearance",
        items: [
          // Der Eintrag erscheint nur, solange ein Lauf ohne Fenster läuft oder sein Ergebnis wartet (Kit `prompt-panel-host`); Standard an.
          statusBarSettingDefinition({
            value: this.host.settings.showStatusBar,
            strings: { lang: getLang() },
            onChange: async (on) => {
              this.host.settings.showStatusBar = on;
              this.host.host.setStatusBarVisible(on);
              await this.host.saveSettings();
            },
          }),
          { name: t("settings.autoShow"), desc: t("settings.autoShow.desc"), control: { type: "toggle", key: "autoShow" } },
          { name: t("settings.noteBackground"), desc: t("settings.noteBackground.desc"), control: { type: "toggle", key: "noteBackground" } },
          { name: t("settings.noteOutline"), desc: t("settings.noteOutline.desc"), control: { type: "toggle", key: "noteOutline" } },
          { name: t("settings.styleHints"), desc: t("settings.styleHints.desc"), control: { type: "textarea", key: "styleHints", rows: 4 } },
          { name: t("settings.svgBackground"), desc: t("settings.svgBackground.desc"), control: { type: "dropdown", key: "svgBackground", options: { none: t("bg.image.none"), white: t("bg.image.white") } } },
        ] satisfies SettingDefinitionItem<keyof SvgStudioSettings>[],
      },
      {
        kind: "connection",
        // Die Texte des Abschnitts kommen aus dem Kit (EN/DE nach `lang`), kein eigenes Bündel.
        items: [
          { name: t("settings.model"), desc: "", render: (setting: Setting) => { this.host.llm.renderSettings(settingBodyHost(setting), { lang: getLang() }); } },
          functionModelSettingDefinition({
            llm: () => this.host.imageLlm(),
            id: FUNCTION_IMAGE,
            choices: functionChoiceStore(() => this.host.settings.llm, () => this.host.saveSettings()),
            name: t("settings.imageModel"),
            desc: t("settings.imageModel.desc"),
            emptyLabel: t("settings.imageModel.empty"),
            lang: getLang(),
          }),
        ] satisfies SettingDefinitionItem<keyof SvgStudioSettings>[],
      },
    ];
  }

  getSettingDefinitions(): SettingDefinitionItem<keyof SvgStudioSettings>[] {
    return settingsOverviewDefinitions({ help: { repo: "svg-studio" }, areas: this.areas(), lang: getLang() }) as SettingDefinitionItem<keyof SvgStudioSettings>[];
  }

  getControlValue(key: string): unknown {
    return (this.host.settings as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    // Durch `loadSettings`: die einzige Stelle, die ungültige Werte abfängt (der Host prüft nur den Typ).
    this.host.settings = loadSettings({ ...DEFAULT_SETTINGS, ...this.host.settings, [key]: value }).settings;
    await this.host.saveSettings();
  }

  override hide(): void {
    super.hide?.();
    this.host.llm.hideSettings();
  }
}
