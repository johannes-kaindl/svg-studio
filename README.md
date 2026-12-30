# SVG Studio

> 🇬🇧 English · [🇩🇪 Deutsch](README.de.md)

**Describe an icon, logo, diagram or floor plan in words and get an exact, editable SVG in your note — then refine it in rounds, by prompt or by changing single numbers, and accept or reject each change to a single element.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](LICENSE-DOCS) [![Release](https://img.shields.io/gitea/v/release/jkaindl/svg-studio?gitea_url=https%3A%2F%2Fgit.jkaindl.de&label=release)](https://git.jkaindl.de/jkaindl/svg-studio/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

A language model writes the SVG; SVG Studio keeps it exact. The SVG itself is the source (no private drawing language), every change is a replacement of a span of text against the current text, and what you did not ask to change stays byte for byte the same. It works with a local or any OpenAI-compatible model and carries no keys of its own.

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/hero-clip.webp" width="800" alt="The SVG Studio panel: “A robot painting a starry night on an easel” is typed and sent with Create, the drawing appears, then “Make the apron blue” is sent with Change and the robot's apron turns from orange to blue."></p>

<p align="center">Describe a picture, press Create, then ask for a change. The clip replays recorded answers from Claude Opus 5.6, which took 39 and 33 seconds, and shortens the waiting to about one second.</p>

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/hero.png" width="820" alt="SVG Studio next to a note with a floor-plan block: the panel shows the preview of a change round and a checklist of three changes to accept or reject."></p>

## Features

- **Create from words** — describe an icon, a diagram or a floor plan with measurements and get a sanitized SVG with a preview and a measure line.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/create.png" width="820" alt="The SVG Studio panel after a prompt: a floor plan appears as a preview with its measurements, ready to apply or discard.">

- **Refine in rounds** — each answer is a round; every changed element is a card you accept or reject on its own, with a comment that goes to the model with your next request. If elements have no `id` yet, changing adds the names first, as a round of its own.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/review.png" width="820" alt="Three proposed changes as cards with the old value struck through and the new one next to it; two are accepted, one rejected, and the preview shows the result.">

- **Edit numbers by hand** — click an element in the preview and change its coordinates, size, colours, text, position or rotation without a model.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/fields.png" width="820" alt="An element clicked in the preview shows its numeric fields (x, y, width, height, fill, stroke and more) for exact edits by hand.">

- **Exact and byte-faithful** — changes are applied all or nothing against the current text and read back; a hand edit is never lost.
- **Safe by construction** — another tool's SVG is parsed and sanitized before it is drawn; the sanitizer rejects instead of silently removing parts.
- **Works on what you have** — open an `.svg` file, an `svg-studio` code block or an embedded `![[name.svg]]`; repair an SVG from Inkscape or give every element a name, with or without a model.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/repair.png" width="820" alt="A code block that the sanitizer rejects: the note names the reason and offers Repair and Edit.">

- **Save as PNG, JPG or PDF** — from the file menu of an `.svg` file or with the commands *Save SVG as PNG / JPG / PDF* (open file, block at the cursor or embed). The result lands beside the note, never over an existing file. For PNG and JPG the longer side is at least 1024 px, larger drawings keep their size, JPG gets a white background. A PDF page has exactly the size of the drawing (96 px per inch): vector on desktop, a 300 dpi image on mobile (lower for very large drawings). An SVG without width and height or a `viewBox` has no page size and is not saved as PDF. The command line export writes PNG, JPG and PDF.
- **Apply as file or block** — a new SVG becomes a file in your attachment folder (with its link at the cursor) or a code block in the note.
- **From a picture** — add a photo or a drawn sketch to your instruction, draw over the current picture, or let the model look at it and improve it. These need a model that reads images.
- **Without a model** — turn the Mermaid diagram at the cursor into an SVG draft, or turn an embedded SVG file into a code block and back (the file is deleted only after asking, and only if nothing else uses it).
- **Your house style and history** — optional style requirements are added to create and change requests; the request history keeps your last 50 requests with their results as files in the vault, to use again (it can be turned off).

## Requirements

- **Obsidian 1.16.2+** (desktop and mobile).
- **A language model**: an OpenAI-compatible endpoint (for example a local server) set up in the plugin [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager) or in this plugin's own settings. Small models work, larger ones are more reliable; the panel shows measured results for models that were tested. An endpoint key is sent only over `https`, to this computer, or, for a plain `http` address on another device (such as a server in your home network), after you switch on *Allow unencrypted in the home network* for that endpoint, either in LLM Endpoint Manager or in this plugin's own endpoint list. A key belongs to the server it was entered for; after you change the address to another server, the row offers **Use it here too**.

## Install

### Community Plugins

Settings → Community plugins → Browse → „SVG Studio“.

### Manual

Put `main.js`, `manifest.json` and `styles.css` from the [latest release](https://git.jkaindl.de/jkaindl/svg-studio/releases) into `<vault>/.obsidian/plugins/svg-studio/`, then enable the plugin.

### BRAT (beta)

Add the GitHub mirror `johannes-kaindl/svg-studio` in [BRAT](https://github.com/TfTHacker/obsidian42-brat).

### From source

```bash
git clone https://git.jkaindl.de/jkaindl/svg-studio
cd svg-studio && npm install && npm run build
# main.js manifest.json styles.css → <vault>/.obsidian/plugins/svg-studio/
```

## Usage

1. Set up a language model (see Requirements).
2. Run the command **SVG Studio: New SVG**; the panel opens in the right sidebar.
3. Describe the image („A moon icon, 48 × 48, flat, one colour.“) and press **Create**.
4. Check the preview, change it with another request or by hand, then press **Apply**.

To change an SVG later, put the cursor in an `svg-studio` block or on an embedded `.svg` and run **SVG Studio: Edit SVG**, or use the **Edit** button on the block or the embed. More in [Getting started](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#getting-started).

### Configuration

| Setting | Effect | Default |
|---|---|---|
| Apply new SVG as | Which button is the main one when you apply a new SVG: a file in the attachment folder or a code block at the cursor. Both stay available. | File in the attachment folder |
| Show SVG in notes automatically | Off: a button instead of the image, so a drawing that freezes Obsidian can be edited or removed without opening it. | On |
| Preview background in notes too | Puts the preview background behind every SVG in your notes. The file is not changed. | Off |
| Outline around transparent images | In notes, images without a background of their own get a shadow or glow so that their lines stay readable. No effect while the preview background is shown in notes. The file is not changed. | Off |
| Style requirements | Colours, stroke widths, font. Added to create and change requests only when filled in. | empty |
| Background in new images | White puts a white area into every new image; it is part of the SVG. | None |
| Request history | How many requests to keep (0 turns it off), and in which folder. The files hold your requests and the results. | 50 |
| Language model | Endpoint, model and request settings (from LLM Endpoint Manager, if installed; with its model profiles, the profile of a model fills what you leave open here). | — |
| Model for runs with an image | A model that reads images, for requests with a photo, a sketch or a picture check. It applies only at the endpoint chosen above. | Same as above |

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings). The commands need Obsidian 1.12.2 or newer (this plugin needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English. In a vault that is not the default vault only `vault=<name>` **in the first position** reaches them; without it the command line answers `Error: Command … not found`. The exit code of the command line is 0 even for errors and stderr stays empty; `obsidian-shell run` turns such an answer into exit code 20. Add `format=json` for scripts and read `ok` in that answer.

| Command | Parameters | What it does |
|---|---|---|
| `svg-studio:status` | | Lists the commands, the switches of the plugin and the state of the open session |
| `svg-studio:check` | one of `path=`, `file=`; `limit=` | Reads one SVG file: well-formed, accepted by the sanitizer, elements without a name, duplicate names, editor data |
| `svg-studio:apply-preview` | `limit=` | Reads: what **Apply** would do now with the rounds of the open session, against the current text of its target |
| `svg-studio:export` | one of `path=`, `file=`; `as=png`, `as=jpg` or `as=pdf` (required); `dry-run` | Writes a picture or a one-page PDF beside the SVG file, under a free name; nothing is overwritten |
| `svg-studio:assign-names` | one of `path=`, `file=`; `limit=`; `dry-run` | Preview only: which elements would get a name |
| `svg-studio:strip-editor-data` | one of `path=`, `file=`; `limit=`; `dry-run` | Preview only: how the editor data (Inkscape, RDF metadata) would be removed |
| `svg-studio:create` | `instruction=` (required); `dry-run` | Starts a model run for a new SVG |
| `svg-studio:refine` | `path=` or `file=`; `instruction=` (required); `block=`; `dry-run` | Starts a model run that changes this SVG |
| `svg-studio:repair` | `path=` or `file=`; `block=`; `dry-run` | Starts a model run that repairs an SVG the sanitizer rejects |
| `svg-studio:cancel-run` | `dry-run` | Cancels the run under way |

`path=` is an exact path from the vault root, `file=` is resolved like a wikilink. With `block=<n>` the target is a note and the command works on its n-th `svg-studio` block. `limit=` caps the lists of an answer (default 50, at most 500).

```text
$ obsidian vault=<vault> svg-studio:check path=art/clean.svg
art/clean.svg: nothing to report.
```

A dry run of the export and the export itself (answers shortened to the fields that carry the result):

```text
$ obsidian vault=<vault> svg-studio:export path=art/clean.svg as=png dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"created","paths":["art/clean.png"]}, …}

$ obsidian vault=<vault> svg-studio:export path=art/clean.svg as=png format=json
{"ok":true,"effect":"created","paths":["art/clean.png"],"data":{"width":1024,"height":1024, …}, …}
```

A preview of a rule, called without `dry-run`, writes nothing and sends you to the panel:

```text
$ obsidian vault=<vault> svg-studio:assign-names path=art/unnamed.svg format=json
{"ok":false,"error":{"code":"needs-review", …},"needs_review":["art/unnamed.svg"],"data":{"assigned":["circle-1","rect-1"], …}, …}
```

- **Applying stays in the panel.** `assign-names` and `strip-editor-data` never write: with `dry-run` they answer with the plan, without it with `needs-review` and the same plan. There is no command that applies rounds or decides on a change.
- **Export:** `dry-run` names the file the real call would write. It does not draw the picture, so a drawing that is too large or too costly is refused only by the real call.
- **Model runs.** `create`, `refine` and `repair` send a request to your model and answer as soon as the run has started; `status` shows whether it is still running and how it ended. The result is a round in SVG Studio, nothing is written to the vault. A picture chosen in the panel is never sent from the command line.
- **No answer carries an endpoint address, a key, a prompt or a model answer.** The status shows the model name once the plugin has asked an endpoint in this session, and the number of own endpoint rows.

## How it works

The model answers with an SVG, or with a list of changes keyed by element `id`. SVG Studio checks the answer (well-formed, accepted by the sanitizer), shows it as a round, and writes only what you accept — through one path that re-reads the text of the target first and refuses to write if it changed in the meantime. In the panel only the checked tree is inserted, into an isolated shadow root; in a note the checked SVG is shown as an image. Architecture and decisions: [`docs/internal/architecture.md`](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/internal/architecture.md).

### Known limits

- **Drawing cost is an estimate, not a protection.** The sanitizer estimates how long an SVG takes to draw and rejects what is clearly too much (`too-costly`); a block that costs a quarter of the limit or more is drawn only after a click. The estimate was measured in Chromium and misses whole classes (shapes and clips set by CSS, large colour emoji, gradients with thousands of stops, CSS animations); WebKit (iOS) and Firefox were not measured, and a phone is probably several times slower than the measuring machine. What actually protects Obsidian is the safety net: a mark is written before an SVG is drawn, a watchdog notices a frozen window, and a block that froze Obsidian waits for a click the next time. It cannot catch a freeze shorter than about one second or one that starts late; a switch in the settings turns off automatic drawing in notes. SVGs embedded with `![[name.svg]]` are drawn by Obsidian itself and are not covered.
- **Model quality varies.** The panel shows what was measured for a model. If that line is missing, the model was not measured.

## Documentation

- [Documentation](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md) — start here, organised after Diátaxis.
- [Getting started](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#getting-started) — from installation to your first SVG.
- [Troubleshooting](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#troubleshooting) — something not working? Start here; it ends with where to get help.

## Contributing

Issues and pull requests on [git.jkaindl.de](https://git.jkaindl.de/jkaindl/svg-studio). Test-driven (`npm run gate`: lint, typecheck, tests, purity and bundle checks). See [`AGENTS.md`](AGENTS.md).

## License

- **Code:** AGPL-3.0-or-later ([`LICENSE`](LICENSE); dual-license option in [`LICENSING.md`](LICENSING.md)).
- **Docs/Text:** CC BY-SA 4.0 ([`LICENSE-DOCS`](LICENSE-DOCS)).

Copyright © 2026 Johannes Kaindl.
