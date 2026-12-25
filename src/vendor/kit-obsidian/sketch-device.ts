// vendored from obsidian-kit@0.169.0, src/obsidian/sketch-device.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Gerätelokaler Zustand der Zeichenfläche: die Finger-Einstellung, ob auf diesem Gerät schon ein Stift gesehen wurde, und die gleitende Druckobergrenze (Spec DrawPad § 4.2 und § 4.3). Gelesen und
 *  geschrieben über `createDeviceStore` (`device-store`: `app.loadLocalStorage`/`saveLocalStorage`, Würfe gefangen, Zurücklesen), nie in `data.json`: über Sync geteilte Werte machten das iPhone zum iPad.
 *
 *  **Kit und DrawPad teilen dieselben Schlüssel** (`drawpad-finger`, `drawpad-pen-seen`, `drawpad-pressure-ceiling`; Plugin-ID `drawpad`, Trenner `-`): die Einstellung gilt auch im Rückfall, den das Kit öffnet,
 *  und ein Stift, den DrawPad gesehen hat, kennt auch die Kit-Fläche. Der Schlüssel ändert sich nie (er verwaiste den Wert auf jedem Gerät). Ein ungültiger gespeicherter Wert gilt als fehlend (Standard),
 *  er bleibt liegen, bis er überschrieben wird. Der Wahrheitswert steht als Text (`on`/`off`), weil Obsidian `false` beim Speichern verwirft (`deviceFlag`).
 *
 *  **Die Druckobergrenze wächst nur** (code-kit `pure/stroke`: gleitende Obergrenze, Start `PRESSURE_CEILING_START`): `saveSketchDevice` schreibt `max(gespeichert, neu)`, endlich und auf 0,05 bis 1 begrenzt;
 *  ein kleinerer Wert ist kein Fehler, es wird nur nichts geschrieben. */
import { createDeviceStore, deviceFlag, type DeviceFinding, type DeviceStorageApp, type DeviceWriteResult } from "./device-store";
import { PRESSURE_CEILING_START } from "../kit/stroke";
import type { FingerSetting } from "../kit/sketch-view";

/** Plugin-ID, unter der DrawPad und das Kit den Zustand teilen. */
export const SKETCH_DEVICE_PLUGIN_ID = "drawpad";
export const PRESSURE_CEILING_MIN = 0.05;
export const PRESSURE_CEILING_MAX = 1;

export interface SketchDevice {
  finger: FingerSetting;
  penSeen: boolean;
  pressureCeiling: number;
}

export const DEFAULT_SKETCH_DEVICE: Readonly<SketchDevice> = Object.freeze({ finger: "auto", penSeen: false, pressureCeiling: PRESSURE_CEILING_START });

const FINGER: readonly FingerSetting[] = ["auto", "always", "never"];
const clampCeiling = (n: number): number => Math.min(PRESSURE_CEILING_MAX, Math.max(PRESSURE_CEILING_MIN, n));

function store(app: DeviceStorageApp, onFinding?: (f: DeviceFinding) => void) {
  const s = createDeviceStore(app, SKETCH_DEVICE_PLUGIN_ID, onFinding ? { onFinding } : {});
  return {
    finger: s.value<FingerSetting>("finger", { fallback: "auto", parse: (raw) => (FINGER.find((f) => f === raw)) }),
    penSeen: s.value<boolean>("pen-seen", deviceFlag(false)),
    ceiling: s.value<number>("pressure-ceiling", {
      fallback: PRESSURE_CEILING_START,
      parse: (raw) => (typeof raw === "number" && Number.isFinite(raw) && raw >= PRESSURE_CEILING_MIN && raw <= PRESSURE_CEILING_MAX ? raw : undefined),
    }),
  };
}

/** Der Zustand dieses Geräts; jeder fehlende oder ungültige Wert ist sein Standard. Wirft nie. */
export function loadSketchDevice(app: DeviceStorageApp, onFinding?: (f: DeviceFinding) => void): SketchDevice {
  const v = store(app, onFinding);
  return { finger: v.finger.get(), penSeen: v.penSeen.get(), pressureCeiling: v.ceiling.get() };
}

/** Schreibt die genannten Felder; das erste Fehlergebnis, sonst `{ ok: true }`. Eine Obergrenze unter der gespeicherten (oder keine Zahl) wird nicht geschrieben. Wirft nie. */
export function saveSketchDevice(app: DeviceStorageApp, patch: Partial<SketchDevice>, onFinding?: (f: DeviceFinding) => void): DeviceWriteResult {
  const v = store(app, onFinding);
  let first: DeviceWriteResult = { ok: true };
  const keep = (r: DeviceWriteResult): void => { if (first.ok && !r.ok) first = r; };
  if (patch.finger !== undefined && FINGER.includes(patch.finger)) keep(v.finger.set(patch.finger));
  if (patch.penSeen !== undefined) keep(v.penSeen.set(patch.penSeen === true));
  if (patch.pressureCeiling !== undefined && Number.isFinite(patch.pressureCeiling)) {
    const next = clampCeiling(patch.pressureCeiling);
    if (next > v.ceiling.get()) keep(v.ceiling.set(next));
  }
  return first;
}
