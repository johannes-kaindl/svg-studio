// vendored from obsidian-kit@0.173.1, src/apps/svg-studio/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** SVG Studio als App im Kit (Welle 42): ein Bild in Worten beschreiben und ein exaktes, bearbeitbares SVG in die Notiz bekommen, in Runden verfeinern, jede Änderung einzeln annehmen oder ablehnen.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountSvgStudio`), `styles.css` (`SVG_STUDIO_CSS` aus `./styles` und die Kit-Bausteine) und Doku.
 *  Kein Export über das Haupt-Barrel; vendort wird `src/apps/svg-studio/` nach `src/vendor/kit-app/svg-studio/`. `SVG_STUDIO_CSS` wird hier nicht re-exportiert (es stünde sonst doppelt in `main.js` und `styles.css`). */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import type { Target } from "../../kit/panel-session";
import { SvgStudioApp } from "./obsidian/app";
import { SVG_STUDIO_STRINGS } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { SVG_STUDIO_STRINGS, SVG_STUDIO_STRINGS_EN, SVG_STUDIO_STRINGS_DE } from "./strings";
export { SvgStudioApp } from "./obsidian/app";
export { VIEW_TYPE_SVG_STUDIO } from "./obsidian/render-block";
export type { SvgStudioSettings } from "./core/settings";

/** Was `mountSvgStudio` am Plugin-Objekt bereitstellt (die Naht für GUI-Smoke, Aufnahme-Treiber und das Dach-Werkzeug `setPluginSetting`). */
export interface SvgStudioSeam {
  settings: SvgStudioApp["settings"];
  readonly llm: SvgStudioApp["llm"];
  readonly host: SvgStudioApp["host"];
  readonly markStore: SvgStudioApp["markStore"];
  readonly renderGuard: SvgStudioApp["renderGuard"];
  saveSettings(): Promise<void>;
  openPanel(target?: Target): Promise<void>;
  modelContextLimit(): Promise<number | null>;
}

/** Registriert Texte, Einstellungen, Panel, Befehle, Codeblock, Einbettungsknopf, Dateimenü und die Befehle am Obsidian-CLI. Aufrufort: `onload`; die Abmeldung hängt an `plugin.register`. */
export async function mountSvgStudio(plugin: Plugin): Promise<SvgStudioApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: SVG_STUDIO_STRINGS });
  const app = new SvgStudioApp(plugin);
  Object.defineProperties(plugin, {
    settings: { get: () => app.settings, set: (v: SvgStudioApp["settings"]) => { app.settings = v; }, configurable: true },
    llm: { get: () => app.llm, set: (v: SvgStudioApp["llm"]) => { app.llm = v; }, configurable: true },
    host: { get: () => app.host, configurable: true },
    markStore: { get: () => app.markStore, configurable: true },
    renderGuard: { get: () => app.renderGuard, configurable: true },
    saveSettings: { value: () => app.saveSettings(), configurable: true },
    openPanel: { value: (target?: Target) => app.openPanel(target), configurable: true },
    modelContextLimit: { value: () => app.modelContextLimit(), configurable: true },
  });
  // Als erste Abmeldung angemeldet, läuft sie als letzte: Ansicht und Ereignisse sind dann schon abgebaut (früher `onunload`).
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.settings, (data) => app.reloadSettings(data));
  external.onUnload(() => { app.unload(); });
  await external.start(() => app.load());
  return app;
}
