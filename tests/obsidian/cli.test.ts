// @vitest-environment happy-dom
// Die Befehle des Plugins am Obsidian-CLI, über das echte `onload` gegen den Kit-Mock verdrahtet (`runCli` steht für das CLI).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeApp, runCli, TFile, TFolder } from "../vendor/kit/obsidian-mock";
import SvgStudioPlugin from "../../src/main";
import { addRound, type SvgSession } from "../../src/core/session";
import { cliState, svgCliActions, type SvgCliDeps } from "../../src/obsidian/cli";
import { freshSession } from "../../src/obsidian/panel/slots";
import { initStrings } from "../../src/i18n/strings";
import { validateCliEnvelope, validateCliStatus } from "../../src/vendor/kit/cli-contract";
import { registerCliActions } from "../../src/vendor/kit-obsidian/cli-actions";
import { installObsidianDom } from "../helpers/obsidian-dom";
import { Plugin } from "../__mocks__/obsidian";

installObsidianDom();
(globalThis as { activeDocument?: Document }).activeDocument = document;

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const CLEAN = `<svg ${NS} viewBox="0 0 24 24"><circle id="moon" r="4"/></svg>`;
const UNNAMED = `<svg ${NS} viewBox="0 0 24 24"><circle r="4"/><rect width="2" height="2"/></svg>`;
const SCRIPT = `<svg ${NS} viewBox="0 0 24 24"><script id="s">alert(1)</script></svg>`;
const BROKEN = `<svg ${NS}><circle id="a" r="4"></svg`;
const INKSCAPE = `<svg ${NS} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 24 24"><circle id="moon" r="4" inkscape:label="Moon"/></svg>`;
const INKSCAPE_UNNAMED = `<svg ${NS} xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" viewBox="0 0 24 24"><circle r="4" inkscape:label="Moon"/></svg>`;

const FILES: Record<string, string> = {
  "art/clean.svg": CLEAN,
  "art/unnamed.svg": UNNAMED,
  "art/script.svg": SCRIPT,
  "art/broken.svg": BROKEN,
  "art/inkscape.svg": INKSCAPE,
  "art/stuck.svg": INKSCAPE_UNNAMED,
  "Note.md": "# Note\n",
  "twin/a/twin.svg": CLEAN,
  "twin/b/twin.svg": CLEAN,
};

/** Ein Vault im Speicher; jeder Weg zu schreiben steht in `writes`. */
function vault() {
  const app = makeFakeApp();
  const text = new Map(Object.entries(FILES));
  const binary = new Map<string, ArrayBuffer>();
  const writes: string[] = [];
  const files = new Map<string, TFile>(Object.keys(FILES).map((p) => [p, new TFile(p)]));
  app.vault.getAbstractFileByPath = (p: string) => files.get(p) ?? null;
  app.vault.getFiles = () => [...files.values()];
  app.vault.getRoot = () => new TFolder("/");
  app.vault.read = async (f: TFile) => text.get(f.path) ?? "";
  app.vault.cachedRead = app.vault.read;
  app.vault.process = vi.fn(async () => { writes.push("process"); return ""; });
  app.vault.modify = vi.fn(async () => { writes.push("modify"); });
  app.vault.create = vi.fn(async () => { writes.push("create"); });
  app.metadataCache.getFirstLinkpathDest = (name: string) => [...files.values()].find((f) => f.path === name || f.name === name) ?? null;
  app.vault.adapter = {
    exists: async (p: string) => files.has(p) || binary.has(p),
    writeBinary: async (p: string, b: ArrayBuffer) => { writes.push(`write ${p}`); binary.set(p, b); },
    readBinary: async (p: string) => binary.get(p) as ArrayBuffer,
    remove: async (p: string) => { binary.delete(p); },
    rename: async (from: string, to: string) => { binary.set(to, binary.get(from) as ArrayBuffer); binary.delete(from); },
    mkdir: async () => {},
  };
  return { app, text, binary, writes };
}

const MANIFEST = { id: "svg-studio", name: "SVG Studio", version: "9.9.9" };

async function loaded() {
  const v = vault();
  const plugin = new SvgStudioPlugin(v.app as never, MANIFEST as never);
  await plugin.onload();
  return { ...v, plugin };
}

/** Dieselben Aktionen mit eingespieltem Zeichnen (happy-dom hat kein Canvas); das Schreiben ist das echte des Kits. */
function withRaster(raster: unknown = { ok: true, bytes: new Uint8Array([1, 2, 3]), mime: "image/png", width: 1024, height: 1024, cost: 1 }) {
  const v = vault();
  const rasterize = vi.fn(async () => raster);
  const plugin = new Plugin(v.app as never, MANIFEST as never);
  const session = freshSession({ kind: "new" });
  const deps: SvgCliDeps = {
    settings: () => ({ acceptAs: "file", showStatusBar: true, autoShow: true, llm: { endpoints: [] } }) as never,
    host: () => ({ session: () => session, running: () => false, applying: () => false, busy: () => false, kept: () => false }),
    model: () => "",
    panelOpen: () => false,
    image: { rasterize: rasterize as never },
  };
  const registered = registerCliActions(plugin as never, svgCliActions(deps), { state: () => cliState(deps) });
  return { ...v, plugin, rasterize, registered };
}

async function call(plugin: unknown, action: string, params: Record<string, string> = {}) {
  const out = await runCli(plugin, `svg-studio:${action}`, { ...params, format: "json" });
  const env = JSON.parse(out) as { ok: boolean; effect?: string; paths?: string[]; data: Record<string, unknown>; planned?: { effect: string; paths: string[] }; error?: { code: string; message: string; hint?: string } };
  expect(validateCliEnvelope(env)).toEqual([]);
  return env;
}

const COMMANDS = ["status", "check", "apply-preview", "export", "assign-names", "strip-editor-data"].map((a) => `svg-studio:${a}`);

beforeEach(() => { document.body.replaceChildren(); initStrings("en"); });

describe("registration", () => {
  it("binds the status command and the five actions without a defect", async () => {
    expect(withRaster().registered.defects).toEqual([]);
    const { plugin } = await loaded();
    expect(Object.keys((plugin as unknown as { cliHandlers: object }).cliHandlers)).toEqual(COMMANDS);
  });

  it("loads on an app without registerCliHandler", async () => {
    const v = vault();
    const plugin = new SvgStudioPlugin(v.app as never, MANIFEST as never);
    (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
    await plugin.onload();
    expect(Object.keys((plugin as unknown as { cliHandlers: object }).cliHandlers)).toEqual([]);
  });
});

function roundSession(): SvgSession {
  const start: SvgSession = { ...freshSession({ kind: "file", path: "art/unnamed.svg", label: "unnamed.svg" }), startText: UNNAMED };
  const added = addRound(start, { art: "names", instruction: "private words", basedOn: null, body: { form: "rule", rule: "assign-ids" } });
  if ("problem" in added) throw new Error(added.problem.code);
  return added;
}

describe("status", () => {
  it("shows switches and the state of the session, and satisfies the contract", async () => {
    const { plugin } = await loaded();
    const env = await call(plugin, "status");
    expect(validateCliStatus(env)).toEqual([]);
    expect(env.data.state).toEqual({
      run_under_way: false, write_under_way: false, rounds: 0, active_round: 0, session_target: "new", offered_target_waiting: false,
      panel_open: false, model: "", local_endpoints: 0, apply_new_svg_as: "file", show_status_bar: true, show_svg_in_notes_automatically: true,
    });
  });

  it("no answer carries an endpoint address, a key or the words of a prompt", async () => {
    const { plugin } = await loaded();
    plugin.settings.llm.endpoints = [{ id: "x", url: "http://user:hunter2@127.0.0.1:9/v1", apiKey: "sk-hunter2" } as never];
    plugin.host.setSession(roundSession());
    const answers = [
      await runCli(plugin, "svg-studio:status"),
      await runCli(plugin, "svg-studio:status", { format: "json" }),
      await runCli(plugin, "svg-studio:apply-preview", { format: "json" }),
      await runCli(plugin, "svg-studio:check", { path: "art/clean.svg", format: "json" }),
    ].join("\n");
    expect(answers).toContain("local_endpoints");
    expect(answers).not.toContain("hunter2");
    expect(answers).not.toContain("127.0.0.1");
    expect(answers).not.toContain("private words");
  });
});

describe("check", () => {
  it("answers nothing to report for a clean file and writes nothing", async () => {
    const { plugin, writes } = await loaded();
    const env = await call(plugin, "check", { path: "art/clean.svg" });
    expect(env).toMatchObject({ ok: true, effect: "none", data: { well_formed: true, sanitizer_accepts: true, unnamed_elements: 0, editor_data: false, duplicate_names: 0 } });
    expect(writes).toEqual([]);
  });

  it("counts unnamed elements, findings and editor data", async () => {
    const { plugin } = await loaded();
    expect((await call(plugin, "check", { path: "art/unnamed.svg" })).data).toMatchObject({ unnamed_elements: 2 });
    const script = (await call(plugin, "check", { path: "art/script.svg" })).data;
    expect(script).toMatchObject({ sanitizer_accepts: false, findings: [{ code: "forbidden-element" }] });
    expect((await call(plugin, "check", { path: "art/inkscape.svg" })).data).toMatchObject({ editor_data: true });
    expect((await call(plugin, "check", { path: "art/broken.svg" })).data).toMatchObject({ well_formed: false, sanitizer_accepts: null, unnamed_elements: null });
  });

  it("resolves file= like a link and has a text form", async () => {
    const { plugin } = await loaded();
    expect((await call(plugin, "check", { file: "clean.svg" })).data.path).toBe("art/clean.svg");
    expect(await runCli(plugin, "svg-studio:check", { path: "art/clean.svg" })).toContain("art/clean.svg: nothing to report.");
  });

  it("refuses a missing target, a wrong file, a bad limit and an unknown parameter", async () => {
    const { plugin } = await loaded();
    expect((await call(plugin, "check")).error?.code).toBe("usage");
    expect((await call(plugin, "check", { path: "Note.md" })).error?.code).toBe("usage");
    expect((await call(plugin, "check", { path: "art/none.svg" })).error?.code).toBe("not-found");
    expect((await call(plugin, "check", { path: "art/clean.svg", limit: "0" })).error?.code).toBe("usage");
    expect((await call(plugin, "check", { path: "art/clean.svg", bogus: "1" })).error?.code).toBe("usage");
  });
});

describe("apply-preview", () => {
  it("says there is nothing to apply without a round", async () => {
    const { plugin } = await loaded();
    expect(await call(plugin, "apply-preview")).toMatchObject({ ok: true, effect: "none", data: { applicable: false, reason: "nothing-to-apply", rounds: 0, target: { kind: "new" } } });
    expect((await call(plugin, "apply-preview", { bogus: "1" })).error?.code).toBe("usage");
  });

  it("applies the rounds to the text of now and writes nothing", async () => {
    const { plugin, writes } = await loaded();
    plugin.host.setSession(roundSession());
    const env = await call(plugin, "apply-preview");
    expect(env).toMatchObject({ ok: true, effect: "none", data: { applicable: true, changes_text: true, sanitizer_accepts: true, rounds: 1, target: { kind: "file", path: "art/unnamed.svg" } } });
    expect(writes).toEqual([]);
  });

  it("names a target that is gone and a result the sanitizer rejects", async () => {
    const { plugin, text } = await loaded();
    const session = roundSession();
    plugin.host.setSession({ ...session, target: { kind: "file", path: "art/gone.svg", label: "gone.svg" } });
    expect((await call(plugin, "apply-preview")).data).toMatchObject({ applicable: false, reason: "target-gone" });
    text.set("art/unnamed.svg", `<svg ${NS}><script>alert(1)</script><circle r="4"/><rect width="2" height="2"/></svg>`);
    plugin.host.setSession({ ...session });
    expect((await call(plugin, "apply-preview")).data).toMatchObject({ applicable: false, reason: "rejected", sanitizer_accepts: false });
  });

  it("names the problem when a round cannot be applied", async () => {
    const { plugin, text } = await loaded();
    plugin.host.setSession(roundSession());
    text.set("art/unnamed.svg", BROKEN);
    expect((await call(plugin, "apply-preview")).data).toMatchObject({ applicable: false, reason: "names-unreadable", failed_round: 1 });
  });

  it("is refused during a run", async () => {
    const { plugin } = await loaded();
    vi.spyOn(plugin.host, "busy").mockReturnValue(true);
    expect((await call(plugin, "apply-preview")).error?.code).toBe("refused");
  });
});

describe("export", () => {
  it("plans the picture without drawing or writing, and the real run writes that path", async () => {
    const s = withRaster();
    const dry = await call(s.plugin, "export", { path: "art/clean.svg", as: "png", "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, effect: "none", planned: { effect: "created", paths: ["art/clean.png"] } });
    expect(s.rasterize).not.toHaveBeenCalled();
    expect(s.writes).toEqual([]);
    const env = await call(s.plugin, "export", { path: "art/clean.svg", as: "png" });
    expect(env).toMatchObject({ ok: true, effect: "created", paths: ["art/clean.png"], data: { width: 1024, height: 1024, long_side: 1024 } });
    expect([...s.binary.keys()]).toEqual(["art/clean.png"]);
  });

  it("never overwrites: the next one gets a free name", async () => {
    const s = withRaster();
    await call(s.plugin, "export", { path: "art/clean.svg", as: "jpg" });
    const dry = await call(s.plugin, "export", { path: "art/clean.svg", as: "jpg", "dry-run": "true" });
    const env = await call(s.plugin, "export", { path: "art/clean.svg", as: "jpg" });
    expect(env.paths).toEqual(dry.planned?.paths);
    expect(env.paths).not.toEqual(["art/clean.jpg"]);
    expect(s.binary.size).toBe(2);
  });

  it("refuses what the sanitizer rejects, and writes nothing", async () => {
    const s = withRaster();
    expect((await call(s.plugin, "export", { path: "art/script.svg", as: "png" })).error?.code).toBe("refused");
    expect((await call(s.plugin, "export", { path: "art/script.svg", as: "png", "dry-run": "true" })).error?.code).toBe("refused");
    expect(s.writes).toEqual([]);
  });

  it("answers usage, not-found and an ambiguous name without writing", async () => {
    const s = withRaster();
    expect((await call(s.plugin, "export", { path: "art/clean.svg" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { path: "art/clean.svg", as: "pdf" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { path: "art/clean.svg", as: "toString" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { as: "png" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { path: "art/none.svg", as: "png" })).error?.code).toBe("not-found");
    expect((await call(s.plugin, "export", { path: "Note.md", as: "png" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { file: "twin.svg", as: "png" })).error?.code).toBe("usage");
    expect((await call(s.plugin, "export", { path: "art/clean.svg", as: "png", bogus: "1" })).error?.code).toBe("usage");
    expect(s.writes).toEqual([]);
  });

  it("a drawing that is too costly is refused, a drawing that fails is failed", async () => {
    const costly = withRaster({ ok: false, kind: "too-costly", detail: "over the limit" });
    expect((await call(costly.plugin, "export", { path: "art/clean.svg", as: "png" })).error?.code).toBe("refused");
    const broken = withRaster({ ok: false, kind: "decode-failed", detail: "no image" });
    expect(await call(broken.plugin, "export", { path: "art/clean.svg", as: "png" })).toMatchObject({ ok: false, effect: "unknown", error: { code: "failed" } });
    expect(costly.writes).toEqual([]);
  });
});

describe("the previews of the rules", () => {
  it("assign-names plans the names; the real call needs a review and writes nothing", async () => {
    const { plugin, writes } = await loaded();
    const dry = await call(plugin, "assign-names", { path: "art/unnamed.svg", "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, planned: { effect: "changed", paths: ["art/unnamed.svg"] }, data: { assigned_count: 2, assigned: ["circle-1", "rect-1"], sanitizer_accepts_result: true } });
    expect(await call(plugin, "assign-names", { path: "art/unnamed.svg" })).toMatchObject({ ok: false, error: { code: "needs-review" } });
    expect((await call(plugin, "assign-names", { path: "art/unnamed.svg", limit: "1", "dry-run": "true" })).data).toMatchObject({ assigned_count: 2, assigned: ["circle-1"] });
    expect(writes).toEqual([]);
  });

  it("assign-names: unchanged, unreadable, unknown parameter, no target", async () => {
    const { plugin, writes } = await loaded();
    expect(await call(plugin, "assign-names", { path: "art/clean.svg" })).toMatchObject({ ok: true, effect: "unchanged" });
    expect((await call(plugin, "assign-names", { path: "art/broken.svg" })).error?.code).toBe("refused");
    expect((await call(plugin, "assign-names", { path: "art/clean.svg", bogus: "1" })).error?.code).toBe("usage");
    expect((await call(plugin, "assign-names")).error?.code).toBe("usage");
    expect((await call(plugin, "assign-names", { path: "art/none.svg" })).error?.code).toBe("not-found");
    expect(writes).toEqual([]);
  });

  it("strip-editor-data plans the changes; the real call needs a review and writes nothing", async () => {
    const { plugin, writes } = await loaded();
    const dry = await call(plugin, "strip-editor-data", { path: "art/inkscape.svg", "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, planned: { effect: "changed", paths: ["art/inkscape.svg"] }, data: { sanitizer_accepts_result: true } });
    expect(dry.data.change_count).toBeGreaterThan(0);
    expect((await call(plugin, "strip-editor-data", { path: "art/inkscape.svg" })).error?.code).toBe("needs-review");
    expect(writes).toEqual([]);
  });

  it("strip-editor-data: unchanged, names first, unreadable", async () => {
    const { plugin, writes } = await loaded();
    expect(await call(plugin, "strip-editor-data", { path: "art/clean.svg" })).toMatchObject({ ok: true, effect: "unchanged" });
    expect((await call(plugin, "strip-editor-data", { path: "art/stuck.svg" })).error).toMatchObject({ code: "refused", hint: expect.stringContaining("assign names") });
    expect((await call(plugin, "strip-editor-data", { path: "art/broken.svg" })).error?.code).toBe("refused");
    expect((await call(plugin, "strip-editor-data", { path: "art/clean.svg", bogus: "1" })).error?.code).toBe("usage");
    expect(writes).toEqual([]);
  });
});
