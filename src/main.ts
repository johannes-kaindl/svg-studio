// Plugin-Hülle: der ganze Code liegt in der App `svg-studio` von obsidian-kit (vendort nach `src/vendor/kit-app/svg-studio/`, `tools/kit-sync`).
import { Plugin } from "obsidian";
import { mountSvgStudio } from "./vendor/kit-app/svg-studio";

export default class SvgStudioPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountSvgStudio(this);
  }
}
