// vendored from obsidian-kit@0.173.1, src/obsidian/function-model-connection.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Verbindung, deren Anfragen das eigene Modell einer Funktion nutzen („Modell je Funktion“, Wahl in `functions` der Einstellungen).
 *
 *  Der Endpunkt bleibt der der Verbindung. Das Modell wird je Anfrage bestimmt und gilt nur an dem Endpunkt, an dem es gewählt wurde
 *  (`functionModelAt`); ohne Wahl antwortet das Modell der Verbindung. Die Zeile dazu zeichnet `renderFunctionModelPicker`.
 *
 *  @example const images = withFunctionModel(visionConnection, "image", () => settings.functions); */
import { endpointKeyOf } from "../kit/endpoint-source";
import { functionModelAt, type FunctionChoices } from "../kit/llm-settings";
import type { LlmConnection, LlmResult } from "./llm-connection";

export interface FunctionModelConnection extends Pick<LlmConnection, "complete" | "source"> {
  /** Name des Modells, das die nächste Anfrage nutzt; `""`, wenn kein Endpunkt aufgelöst ist. Für Verlauf und Fehlerhinweise. */
  modelName(): Promise<string>;
}

export function withFunctionModel(
  llm: Pick<LlmConnection, "complete" | "source" | "resolve">, id: string, choices: () => FunctionChoices | undefined,
): FunctionModelConnection {
  /** Das eigene Modell und das der Verbindung. Ein Fehler beim Auflösen bricht hier nichts ab: `complete` meldet ihn selbst als Ergebnis. */
  const models = async (): Promise<{ own: string; plugin: string }> => {
    const source = await llm.resolve().catch(() => null);
    if (source === null) return { own: "", plugin: "" };
    return { own: functionModelAt(choices(), id, endpointKeyOf(source)), plugin: source.sentModel || source.model };
  };
  let answered: LlmResult["source"] | null = null;
  return {
    // Nach einer Antwort deren Quelle: Familie und Name gehören zum Modell der Funktion, nicht zu dem der Verbindung.
    source: () => answered ?? llm.source(),
    async modelName() {
      const m = await models();
      return m.own || m.plugin;
    },
    async complete(request, handlers) {
      const model = handlers?.model ?? (await models()).own;
      const result = await llm.complete(request, model === "" ? handlers : { ...handlers, model });
      answered = result.source;
      return result;
    },
  };
}
