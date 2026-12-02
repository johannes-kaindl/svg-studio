// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { TFile } from "../__mocks__/obsidian";
import { initStrings } from "../../src/i18n/strings";
import { exportSvgImage, type ExportImageDeps } from "../../src/obsidian/export-image";
import type { Target } from "../../src/vendor/kit/panel-session";

initStrings("de");

const svg = (attrs: string): string => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect id="a" width="4" height="4"/></svg>`;

function setup(text: string | null, o: { raster?: unknown; written?: unknown } = {}) {
  const file = new TFile("Bilder/logo.svg");
  const app = { vault: { getAbstractFileByPath: (p: string) => (text !== null && p === file.path ? file : null), read: async () => text ?? "" } };
  const messages: string[] = [];
  const rasterize = vi.fn(async (..._a: unknown[]) => o.raster ?? { ok: true, bytes: new Uint8Array([1]), mime: "image/png", width: 1024, height: 1024 });
  const write = vi.fn(async (..._a: unknown[]) => o.written ?? { ok: true, destination: "besideNote", path: "Bilder/logo.png", replaced: false, baseName: "logo" });
  const deps = { app, notify: (m: string) => { messages.push(m); }, rasterize, write } as unknown as ExportImageDeps;
  const target: Target = { kind: "file", path: file.path, label: "logo.svg" };
  return { deps, target, messages, rasterize, write };
}

describe("exportSvgImage", () => {
  it("ein kleines Symbol wird auf 1024 px Breite gehoben und neben die Datei gelegt, ohne zu überschreiben", async () => {
    const s = setup(svg('viewBox="0 0 24 24"'));
    await exportSvgImage(s.deps, s.target, "png");
    expect(s.rasterize.mock.calls[0]).toEqual([expect.any(String), { format: "png", width: 1024 }]);
    expect(s.write.mock.calls[0]).toEqual([expect.anything(), expect.any(Uint8Array), expect.objectContaining({ destination: "besideNote", baseName: "logo", extension: ".png", noteDir: "Bilder", ifExists: "number", mime: "image/png" })]);
    expect(s.messages).toEqual(["Gespeichert: Bilder/logo.png (1024 × 1024 px)"]);
  });

  it("ein hohes Bild bekommt die 1024 px an der Höhe", async () => {
    const s = setup(svg('viewBox="0 0 10 40"'));
    await exportSvgImage(s.deps, s.target, "jpeg");
    expect(s.rasterize.mock.calls[0]).toEqual([expect.any(String), { format: "jpeg", height: 1024 }]);
    expect(s.write.mock.calls[0]?.[2]).toMatchObject({ extension: ".jpg", mime: "image/jpeg" });
  });

  it("ein großes Bild behält seine Maße", async () => {
    const s = setup(svg('width="3000" height="1000" viewBox="0 0 3000 1000"'));
    await exportSvgImage(s.deps, s.target, "png");
    expect(s.rasterize.mock.calls[0]?.[1]).toEqual({ format: "png", width: 3000 });
  });

  it("ein abgelehntes SVG wird nie gerastert; die Meldung nennt den Befund", async () => {
    const s = setup('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    await exportSvgImage(s.deps, s.target, "png");
    expect(s.rasterize).not.toHaveBeenCalled();
    expect(s.write).not.toHaveBeenCalled();
    expect(s.messages[0]).toMatch(/^Kein Bild gespeichert, das SVG wurde abgelehnt: .*script/);
  });

  it("ist das SVG weg, sagt es das", async () => {
    const s = setup(null);
    await exportSvgImage(s.deps, s.target, "png");
    expect(s.messages).toEqual(["Das SVG ist nicht mehr da oder wurde seit der Wahl geändert."]);
    expect(s.rasterize).not.toHaveBeenCalled();
  });

  it("zu aufwendig und sonstiger Fehler des Rasterns haben eigene Sätze, geschrieben wird nichts", async () => {
    const a = setup(svg('viewBox="0 0 24 24"'), { raster: { ok: false, kind: "too-costly", detail: "Kosten" } });
    await exportSvgImage(a.deps, a.target, "png");
    expect(a.messages).toEqual(["Das Bild ist zu groß oder zu aufwendig, um es als Bild zu speichern: Kosten"]);
    const b = setup(svg('viewBox="0 0 24 24"'), { raster: { ok: false, kind: "decode-failed", detail: "kaputt" } });
    await exportSvgImage(b.deps, b.target, "png");
    expect(b.messages).toEqual(["Speichern als Bild fehlgeschlagen: kaputt"]);
    expect(b.write).not.toHaveBeenCalled();
  });

  it("scheitert das Schreiben, steht der Grund in der Meldung", async () => {
    const s = setup(svg('viewBox="0 0 24 24"'), { written: { ok: false, message: "voll" } });
    await exportSvgImage(s.deps, s.target, "png");
    expect(s.messages).toEqual(["Speichern als Bild fehlgeschlagen: voll"]);
  });
});
