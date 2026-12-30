# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) (without a `v` prefix).

## [Unreleased]

## [0.14.1] — 2026-12-30

### Changed

- Documentation only, the plugin itself is unchanged: both READMEs start with a short clip that shows creating and changing a drawing, and the pictures of the panel show the current version.

## [0.14.0] — 2026-12-30

### Added

- Two new settings change only how SVGs look in notes (code blocks and embedded `.svg` files), never the file; both are off. **Preview background in notes too** puts the preview background behind them, and **Outline around transparent images** gives images without a background of their own a shadow on light themes and a glow on dark themes. `svg-studio:status` reports both.

### Changed

- The request history is on from the start and keeps 50 requests. Its files hold your requests and the results, so this content is now written to your vault by default (folder `SVG Studio/History`). Set **Entries to keep** to 0 to turn it off. A value that is already stored stays as it is; earlier versions store all settings on every save, so after any saved change the history stays off until you set a number.
- **New** no longer asks when the history holds every round of the panel: the rounds are saved first, then the panel is emptied. It still asks when the history is off, keeps fewer entries than there are rounds, or cannot store a round as it is.
- In the request section, each field says what it does, an empty field that the backend takes can be filled, and a locked one says why. Where a model has a thinking level, the separate field for `reasoning_effort` is gone; a value stored there keeps working and stays visible until you choose another level or reset it.

### Fixed

- An earlier result from the history can be used on an existing SVG, also without a request of your own before. Applying it stops if the SVG has changed in the meantime.
- The row **Model for runs with an image** keeps its description and says so when no endpoint answers for runs with an image, instead of calling the endpoint unreachable.
- The version list names the model for runs with an image on the rounds that it answered. Until now it named the model of the panel there.

## [0.13.0] — 2026-12-30

### Added

- New setting **Model for runs with an image** (under **Language model**): a request with a photo, a sketch or a picture check can use a model that reads images, while the panel keeps its text model. The default is **Same as above**.
- With model profiles in LLM Endpoint Manager (a manager version that offers them), the sampling values, thinking level, context window and answer length of the profile are sent with your requests; your own request settings take precedence. The request section names the profile a value comes from, and a thinking level you pick for such a model is remembered for that model.
- The panel names the model that answered each round, and the request history shows it next to the date.

### Changed

- Changing an SVG whose elements have no `id` now adds the missing names first, as its own step, instead of refusing. The file changes only when you apply the result. Names that the SVG already mentions, for example in a style block or a reference, are not reused.
- An API key in the plugin's own endpoint list belongs to the server it was entered for. If you change the address to another server, the row says so and offers **Use it here too**. Endpoints that are set up already keep working. A row whose key is not stored on this device says so.
- If the settings file (`data.json`) is there but cannot be read, SVG Studio no longer starts with default settings. A notice offers **Start over with default settings** (the damaged file is kept under another name), and the command **Check settings file** shows the notice again. As soon as a readable file arrives, the plugin starts by itself.
- While LLM Endpoint Manager waits for a readable settings file, SVG Studio no longer falls back to its own list of endpoints; nothing is sent until the manager has started.
- Text that goes into a note from a model, or from a file you turn into a code block, stays plain text there, so that other plugins do not run it as a query. In rare places an invisible character (U+2060) is added; pictures, files and exports are drawn and written without it.
- In a German interface, messages about a request that was not sent or was stopped (key over plain http, redirect, certificate, timeout, server off) are German sentences, and the hint for opening the settings says „Externe Erweiterungen“, as Obsidian does.

### Fixed

- The text of a running answer in the sidebar can be selected and copied.
- On a Mac, Cmd+Enter in the instruction field did nothing; it sends the request now.
- **Apply**, and turning an embed into a code block or back, report success only when the change is saved in the note. If the note cannot be saved, a message names it. They wait while Obsidian is still loading or saving the note.
- A note that is being edited in a Canvas card, in the page preview or in a second window is no longer overwritten by the older text of that view.
- Writing next to a numbered list no longer changes the numbers of your own lines.
- In an embedded section (`![[Note#Section]]`), and in a note with two identical blocks, the block you see is the one that changes; if that cannot be proven, nothing is written.
- A note or file that is not saved as UTF-8 is not changed any more (its umlauts were lost); the panel points it out before anything is sent.
- After you changed the endpoint, a run with a picture still went to the old one until the next start.
- The picture of a drawing that goes to the model has a white background; some models read transparency as black.
- A server that accepts the connection but never answers no longer holds up the first request for minutes.
- An endpoint address that cannot be read is named as such, instead of saying that the key is not sent unencrypted.
- A long text cut in the middle of an emoji no longer makes a request fail with HTTP 400.
- A request history entry without an instruction is named after its target.
- When the panel refuses to write, the reason stands next to the buttons.
- On a phone, the buttons of the sketch window no longer sit under the clock and the battery.
- The rows in **Versions** are centred. On Windows, restoring a saved version can no longer write to a hidden file through its short name.
- Rare losses of settings were fixed, mainly with settings synced from another device or a failed save: a change that could not be saved is now reported.

### Security

- More secrets are masked before a request goes to the model or into the request history: further `curl` logins, password fields and JSON passwords, and credentials in front of a host name.
- A request with a key goes only to `http` and `https` addresses, and error messages no longer repeat an address with a user name or password, or a header value.

### Known limits

- With a description in English, labels in the drawing can still come out in German.

## [0.12.0] — 2026-12-25

### Added

- If SVG Studio is turned off or updated while the panel still holds results you have not applied, a notice says how many were lost.

### Changed

- On phones and tablets, a model server that needs an API key must now allow requests from the app (CORS). Servers without a key work as before.

### Fixed

- When you convert an embedded SVG file into a code block, the file is deleted only after the block has been read back from the note on disk. Before, the file could be lost without the block if you switched to reading view, and the note could lose text if you switched to another note at that moment. If you switch to reading view while it converts, nothing is replaced and a notice says so.
- Applying an answer from the panel as a new file or a new block writes only into the note that was open when you clicked. If you switch notes at that moment, a block stays in the panel and a new file is kept, and a notice says so. Before, the panel could report success without the block or link being in the note, or a note could lose its text.
- A request is saved to the request history even if the disk refuses the file name made from its text; the entry then carries only its time stamp. Before, it was not saved.
- If you rename a drawing to the name of a deleted one, it keeps its saved copies. Before, the automatic clean-up could remove most of them. **Versions** now marks the copies of the deleted drawing with "probably an earlier file of this name".
- If a settings file from another device arrives while the plugin is saving your change, the plugin now reads the file only after saving. Before, your change could be set back to the old value.

### Security

- With an API key, loading the model list and checking the server no longer follow a redirect to another server. Before, the key could be sent on to it.
- On phones and tablets, a request with an API key no longer follows a redirect. Before, your drawing and the key could be sent on to another address.
- An SVG with an element inside `<style>` is rejected, because a browser applies other rules than the ones the check reads.
- More secrets are masked before a request goes to the model or into the request history: `api_key` and `client_secret` fields, `Authorization: Basic` headers, and passwords in `curl` commands and `--password` options.

## [0.11.0] — 2026-12-24

### Security

- SVGs with network access are rejected.

### Added

- New commands turn an embedded SVG file into a code block and back; the file is deleted only after asking and only if nothing else uses it.
- New command: turn the Mermaid diagram at the cursor into an SVG draft, without a model.
- New setting: style requirements, added to create and change requests.
- New setting: white background in new images; the preview switch is now labelled as preview background.
- Request history (off by default) with a command to open it.
- Send a photo or sketch with a request, draw over a picture, or let a vision model check and improve it.
- Command line: `block=<n>`, `create`, `refine`, `repair` and `cancel-run`.

### Changed

- Requires Obsidian 1.16.2 or newer.
- SVG blocks with a small viewBox are shown at least 240 px on the longer side.
- The quality note for qwen3.8-27b reflects the sampling the panel actually sends (`top_p` 0.8).

### Fixed

- The model row refreshes after settings are changed from outside.
- The documentation no longer mentions “ask every time” or example lines, and names the command line actions that call a model.

## [0.10.1] — 2026-12-22

### Docs

- The command line export lists as=pdf, and the README and troubleshooting explain when an endpoint key is sent over plain http.

## [0.10.0] — 2026-12-17

### Added

- The command line export also writes PDF (`as=pdf`).
- Embedded SVGs show an edit button at the bottom left, so Obsidian's own edit button in Live Preview no longer covers it.

### Security

- The endpoint key is only sent over https, to this device, or when the endpoint is allowed in the LLM Endpoint Manager.

## [0.9.2] — 2026-12-15

### Security

- When the list of crash markers was full, the marker for the SVG being drawn was dropped immediately, which switched off the protection against SVGs that crash or freeze Obsidian. The new marker is now always kept.

### Changed

- A new SVG whose name would be one that Windows reserves (such as `con` or `nul`) now gets an underscore (`con_.svg`) instead of the suffix `-svg`.

## [0.9.1] — 2026-12-13

### Changed

- An empty answer area no longer keeps its minimum height after a run.

### Fixed

- Documents rewritten from a model answer keep their non-breaking hyphens and narrow no-break spaces instead of having them silently replaced.

## [0.9.0] — 2026-12-11

### Added

- The help setting has a new button **Request a feature**.

### Changed

- The panel no longer shows a measurement note for unmeasured models or the example box.

### Fixed

- After restoring an earlier version, the prompt panel can apply again without being reopened, and applying never writes into a different block.

## [0.8.0] — 2026-12-10

### Added

- Export an SVG as PDF, with the command **Save SVG as PDF** or **Save as PDF** in the file menu of an `.svg` file. The page has exactly the size of the drawing: vector on desktop, a 300 dpi image on mobile.

### Fixed

- The preview names the undeclared namespace prefix when it rejects an SVG for it.
- The rotate field is read-only when CSS moves the pivot point.
- The settings page no longer scrolls sideways on phones.

## [0.7.0] — 2026-12-08

### Changed

- The settings page is now laid out in areas — Storage, Appearance and Connection, with the help line on top — and uses the same overview as the other plugins of this family. All settings keep their names and stored values; nothing to migrate.
- The whole plugin now runs as the app `svg-studio` of the shared library obsidian-kit (0.136.0, with code-kit 0.115.0); the plugin itself only mounts it. Commands, settings, stored data and the command line actions are unchanged.
- The answer area of the panel has a copy button for the raw answer of the current round.
- The panel has a **Versions** button for a target with a file path: the versions saved before the plugin overwrites a file can be listed and restored.

## [0.6.1] — 2026-12-05

### Security

- A crafted SVG could bypass the cost limit of the sanitizer and freeze the Obsidian window. Version 0.6.0 and earlier are affected, updating is recommended (shared CSS reader, code-kit 0.107.0).

## [0.6.0] — 2026-12-05

### Added

- **Commands at Obsidian's command line interface**: `svg-studio:status`, `svg-studio:check` (is an SVG file well-formed and accepted by the sanitizer, which elements lack a name, editor data), `svg-studio:apply-preview` (what **Apply** would do now), `svg-studio:export` (save an SVG file as PNG or JPG beside it, under a free name, with `dry-run`), and the previews `svg-studio:assign-names` and `svg-studio:strip-editor-data`. Applying a change to an existing SVG stays in the panel.

### Changed

- Shared libraries move to code-kit 0.105.0 and obsidian-kit 0.126.0. The language-model block on the settings tab now keeps the same inner spacing and divider line as the rows next to it.

## [0.5.0] — 2026-12-02

### Added

- **Save as PNG or JPG**: the file menu of an `.svg` file and the commands *Save SVG as PNG* / *Save SVG as JPG* (open file, `svg-studio` block at the cursor or embed) write a picture beside the note without overwriting anything. The longer side is at least 1024 px, larger drawings keep their size, JPG gets a white background. The SVG is sanitized first; a picture that is too costly to draw is refused with a reason. PDF is not offered yet.

### Changed

- **Requires Obsidian 1.15.1 or newer** (the current public version). The settings tab is drawn by Obsidian itself from its definitions.
- Opening the panel keeps an existing panel as it is and, if Obsidian offers no sidebar leaf, opens it as a tab (shared `openSidebarView`, shared library obsidian-kit 0.116.0).

### Security

- An SVG element with more than 1,000 attributes is now rejected (`too-large`): a 789 KB picture built that way could freeze Obsidian for 17 seconds (shared sanitizer, code-kit 0.97.0).

## [0.4.0] — 2026-12-01

### Fixed

- **Two saves to the same new file name no longer overwrite each other** (shared library obsidian-kit 0.115.0, path reservation since 0.114.0): Obsidian's `vault.create` does not refuse a second create of the same path while the first is still running, so a second "As file" in another panel or plugin at the same moment could silently replace the first file. The name is now reserved while the file is written, and the second save gets the next free name.
- **An embedded SVG whose file name contains `?` gets its edit button again**: the button used to cut the name at the `?` and looked for the wrong file. Links are now resolved the same way as in other plugins (shared `resolveLinkTarget`): alias, heading, percent encoding and `./` included; a cache-buster such as `bild.svg?v=2` still finds `bild.svg`.
- **Inserting as a block into a note in a pop-out window** follows the note you used last, without a remembered fallback (shared `mainMarkdownView`).

### Changed

- The model bar shows the reason for its warning as a line below the bar instead of only as a tooltip on the warning sign (shared library obsidian-kit 0.115.0).
- On phones, the panel keeps clear of the floating navigation bar also on devices without a home bar (shared library obsidian-kit 0.115.0).

## [0.3.0] — 2026-11-25

### Fixed

- **Text you type into the instruction field while a run is going stays there after the result** (shared libraries code-kit 0.91.1 and obsidian-kit 0.111.0): the panel used to clear the whole field when a round came in, so a follow-up instruction typed during a long run was lost. Only the instruction that was sent is cleared now.
- **Inserting at the cursor respects fenced code under a list item** (obsidian-kit 0.109.0): a cursor inside an unclosed code fence below a list item is now refused instead of writing the SVG block into the code.

## [0.2.3] — 2026-11-24

### Security

- **The SVG guard now reads a reference the way the browser does, so the cost limit can no longer be bypassed with a non-breaking space** (shared library code-kit 0.89.0): `filter="url(#f<NBSP>)"` names the element whose id ends in the non-breaking space; the guard used to follow the cheap `f` instead and drew an SVG that is far too costly. Such a block now shows the "too costly" error box. `url(<NBSP>data:…)` stays rejected as before.

## [0.2.2] — 2026-11-24

### Security

- **A secret glued to a word is now redacted before it is sent** (shared library code-kit 0.87.0): `key_sk-proj-…`, `my_AKIA…` and `x_Bearer …` stayed in clear text before, and an IBAN behind `_` (`iban_DE89…`) was not read as an IBAN. Ordinary words that end in `sk` (`task-…`) stay untouched.

## [0.2.1] — 2026-11-19

### Fixed

- **In a short window the footer of the order panel no longer covers the order field and the send button.** In a window of about 300 × 420 pixels, in German, the sticky footer with the write buttons took most of the height; the buttons now sit in two rows below a one-line hint, and the field stays visible (shared prompt panel frame, obsidian-kit 0.105.0).

## [0.2.0] — 2026-11-19

### Changed

- The panel now runs on the kit's shared prompt panel frame. A running request, the rounds and the half-typed text survive closing the view; reopening it shows where you left off.
- A new SVG has two buttons, "As file" and "As block", instead of a question dialog. The setting "Apply as" only decides which one is the main button; an earlier saved "Ask every time" counts as "File".
- Without an open note "As block" is disabled and the reason stands next to it. A block behind a list marker is not written (own message).
- Replacing a block in a note now takes a backup copy of the note first (before: only when overwriting a file).
- After "As block" in reading mode, and after applying in general, the panel keeps working on the block or file it just created.
- The hint buttons (for example "Assign names") keep working when you click them straight out of the editor: a change of the active tab no longer redraws them under the mouse.
- The wording "This can take minutes with local models." is now "With local models this can take minutes."; the request field is empty after a success.
- Updated the vendored kit to obsidian-kit 0.99.2 and code-kit 0.78.0.

### Added

- Status bar entry ("SVG Studio: running" / "Result waiting") while the view is closed; can be switched off in the settings ("Status bar", on by default).

### Fixed

- The review list and the number fields unlock again after a run.

## [0.1.5] — 2026-11-18

### Changed

- Accepting into an open note writes in the editor (Ctrl/Cmd+Z takes it back) and refuses when you kept typing after the snapshot. A note open in source mode is read and written as the editor shows it (obsidian-kit 0.93.0); Obsidian saves such a Windows-line-ending note with Unix line endings.
- Backup copies are kept per file; older backup copies move into the new folder layout (plugin folder `snapshots/by-file/`) on the first save. The thinning now applies to each file on its own (6 recent, 7 days, 4 weeks, 6 months; at most 50 per file, none older than 185 days, 50 MiB in total), so an older folder may hold fewer copies than before. (obsidian-kit 0.91.0)
- Updated the vendored kit to obsidian-kit 0.95.0 and code-kit 0.75.0. The fence reader now comes from the code-kit fence module: a code fence with a tab between the fence and the language, or with tab indentation, is read the way Obsidian reads it (the block button and Accept find such a block).

### Fixed

- The model dropdown and the model choice now name and bind the endpoint the manager really uses (before: the first enabled one, even when it was unreachable). A model choice made while its endpoint is switched off or deleted now applies to the automatically chosen endpoint. (obsidian-kit 0.89.0)

## [0.1.4] — 2026-11-14

### Fixed

- The stylesheet carried a stray template placeholder (`${COPY_BUTTON_CSS}`) copied from the kit's stream area block. It is not valid CSS: the store scan flagged it as "Unknown word" and dropped the review from Passed to Caution, and the rule after it (the small copy button in the thinking summary) could be ignored. The placeholder is gone, the copy button styles stand as their own block.

## [0.1.3] — 2026-11-14

### Changed

- The model dropdown in the panel lists every model of every endpoint, grouped by endpoint (obsidian-kit 0.87.0). Choosing a model also binds its endpoint for this plugin only; a choice whose endpoint was switched off or deleted no longer sends the old model name to the automatic endpoint. The row redraws itself when the endpoint manager changes.
- Deleted and inserted words in the change list use text colours with a contrast of at least 4.5 : 1 in light and dark themes (obsidian-kit 0.83.0).
- Updated the vendored kit to obsidian-kit 0.88.0 and code-kit 0.68.0 (the SVG sanitizer stays on 0.59.0).

### Fixed

- The colour fields (fill, stroke) in the panel no longer accept a word that is not a CSS colour. Typing `rot` used to write `fill="rot"`, which draws black without any hint; now the field says it is not a colour. The check asks the renderer (`CSS.supports`), so every name the browser knows keeps working.

## [0.1.2] — 2026-11-12

### Added

- Refining or repairing an image now checks the size of the request against the context window the model has loaded (asked from the endpoint, LM Studio and Ollama). If the input cannot fit even by a generous estimate, nothing is sent and the panel says how many tokens it needs and how many the model has; before, the server answered with an error or cut the input silently. If the endpoint does not report a context length, the request is sent as before.
- The panel lists duplicate `id`s of an opened SVG: their number fields are locked because the element is ambiguous, and now the notice says so.

### Fixed

- An `id` that starts with `@` or `#` is reported as a syntax error: it collides with the keys the plugin uses for elements without a name and for the fixed places (root, `<style>`, `<title>`, `<desc>`).
- The "Edit in SVG Studio" buttons also appear in pop-out windows that are already open when the plugin is switched on, and a leaf without a loaded view no longer stops the buttons from being added.
- Reasons given to you when the model's answer is rejected (for example "not well-formed", "rejected by the sanitizer") are shown in the language of the interface; the sentence sent back to the model stays German.
- A SVG whose style sheet is over the size limit shows one reason, not two (the second entry with unbounded cost repeated the first).
- A change that names a missing element lists at most 20 existing keys and the number of the rest instead of every key of the document.

## [0.1.1] — 2026-11-05

### Fixed

- Internal: the type check of the scripts (`scripts/gui-smoke.ts`, `scripts/shots.ts`, which import the central CDP bridge of the maintainer's workspace) moved out of `typecheck:test` into its own `typecheck:scripts`, which is skipped without that bridge. 0.1.0 carried no GitHub release because the CI gate failed on those imports (TS2307); 0.1.0 stays as a tag, the release follows as 0.1.1.

## [0.1.0] — 2026-11-05

### Added

- Code blocks with the language `svg-studio` are shown as an image (the SVG is checked by the sanitizer first; a rejected SVG shows the reasons and buttons to repair or edit it instead of a picture). The image never runs scripts and its styles cannot reach Obsidian.
- A button "Edit in SVG Studio" on code blocks and on embedded `.svg` files (also in pop-out windows), and a context-menu entry "Edit SVG" on `.svg` files.
- Commands "New SVG" and "Edit SVG" (German: "Neues SVG", "SVG bearbeiten"); "Edit SVG" works on the active `.svg` file, in a `svg-studio` block at the cursor, or on an embedded `.svg` at the cursor.
- Settings: help row first, then "Apply new SVG as" (file in the attachment folder, code block at the cursor, ask every time). The panel itself is a shell for now.
- Panel (first part): a sidebar view with the target line, the model row (model, reload, thinking level, "other endpoint"), the quality line, the prompt field (Cmd/Ctrl+Enter sends), a streaming answer area with status and Stop, the list of rounds and Apply/Discard buttons. An invalid answer goes back to the model up to twice ("Attempt 2 of 3: answer invalid …"); an answer that is invalid and was cut off at the limit is not asked again ("Too big for one round with this model"). Changing an image whose elements have no `id` asks nothing and says so. The settings get the section "Language model" (endpoints, model, request). Sampling is the one that was measured: temperature 0.2, thinking off, 16384 tokens.

- Apply: a new SVG becomes a file in the attachment folder (name from the first line of your prompt, never overwrites, numbered when taken) with `![[name.svg]]` at the cursor of the note you used last, or a `svg-studio` code block at the cursor, or you are asked each time. Without an open note only the file is created (a code block is greyed out with the reason). If that note is in reading view, the block or link is added at the end of the note and the message says so. An existing code block is rewritten only if it is still the one the panel opened ("Block changed" otherwise); an existing file gets a backup copy first (plugin folder `snapshots/`) and keeps your hand edits made since. The finished text is checked by the sanitizer before anything is written; if it fails, nothing is written. A round that replaces the whole image, or "Assign names" followed by further rounds, stops when the file was changed by hand since the round (nothing is lost silently). Applying twice in a row or during a run writes once or not at all.
- Opening an existing SVG shows what is wrong with it: unreadable or rejected by the sanitizer (button "Repair", asks the model, you check the result as a round), elements without a name (button "Assign names", no model) and editor data from Inkscape (button "Remove editor data", no model, the result is shown as a list of changes).

- Review list: every change of a round is a card ("Circle mond: r 40 → 60", "Shape changed", "Rectangle door: added", "Moved to the front"), accepted by default and rejectable one by one, with "Reject all", a jump to the element in the preview, a word diff for changed values, and one card "Whole image replaced" with before/after previews when a round cannot be split. Rejections go into the next request ("Feedback on the last round"). Cards of a round that a later round builds on are locked. A card can carry a comment: "Comment" opens a multi-line dialog, the comment stays on the card (an accepted change stays accepted) and goes into the next request together with the rejections. A round that replaces the whole image has no comment button.
- Number fields: click an element in the preview and edit its values (circle cx, cy, r; ellipse; rect x, y, width, height, rx; line; text position, size and text; fill, stroke, stroke-width; move and rotate for paths, polygons, polylines and groups; the rotation turns around the middle of the element as the browser measures it). Entering a value (Enter or leaving the field) changes exactly one attribute; consecutive edits gather in one round "By hand: mond r 60, door x 80" that you can step back from like any other round. Values with units or percent, and elements with a transform the fields cannot show (matrix, skew, scale), are read-only with the reason.
- Opening an existing SVG shows its preview, the background controls, the measure line and the number fields right away, before any round has run: pick an element, change a number, and the first edit becomes the first round ("By hand: …"). A SVG that is unreadable or rejected by the sanitizer keeps showing the repair card instead of a preview; a new SVG keeps the empty state.
- Safety net against drawings that freeze Obsidian: before an SVG is drawn (code block in a note, panel preview, before/after cells) a mark is written to a device-local IndexedDB database (committed to disk immediately, so it survives a hard quit; it is not synced; `localStorage` would not, Chromium delays it by up to a minute). A watchdog timer then measures how late its ticks arrive: the mark is removed after about two seconds of a responsive main thread, not when the image fires "load". A gap of one second or more (between 1.0 and 1.25 seconds depending on when it starts relative to the timer), or sustained load (more than about a third of the time late: frames of 350 milliseconds or longer in Chromium), turns the mark into a lasting one, also when you switch notes while the window is frozen. If Obsidian froze and was quit while the mark stood, or the mark is lasting, the block shows "This image blocked the display last time." with a button "Show anyway" instead of drawing it again; a mark never blocks for longer than a week. Measured in an Obsidian test instance: quitting in an orderly way (signal or browser close) while the watchdog still observes leaves no mark behind; a block that freezes the window leaves a mark written within 60 ms after the note was opened, which survives `kill -9` 0.3 and 1.5 seconds later; the restarted instance shows the placeholder instead of drawing again, and without the mark the same block freezes it. The freeze in that test is simulated (the main thread is blocked for 12 seconds when the image gets its source): since code-kit 0.58.0 the sanitizer refuses the heavy style rules that used to freeze the window, and the slow drawings it still accepts (for example a CSS `clip-path: polygon()` of 6000 points on 2000 rectangles, 12 seconds in Chromium with software raster) did not stall the main thread of Obsidian (longest timer gap 298 ms, longest frame gap 250 ms over 16 seconds), so no real freeze that the sanitizer accepts is known. Measured in Chromium: masks, dashed strokes, filters and heavy style rules are caught from about one second; sustained load with frames of 350, 500 and 700 milliseconds was caught in 9 of 9 runs, while single spikes of 0.85 seconds, two spikes of 0.6 seconds and ordinary load of 20 to 150 milliseconds per tick left the mark to be removed after about two to four seconds; 38 real SVG files drawn one at a time never became lasting. Known limits: freezes shorter than about one second; a freeze that starts after the watch window (a CSS animation with a long delay); an image below the visible area that is only drawn when you scroll to it; several blocks drawn at once share every gap, so one expensive block can make harmless blocks next to it lasting too (one click on "Show anyway"); redrawing an image that is already shown. New setting "Show SVG in notes automatically" (on by default): switch it off and every block shows a button instead of the image. If IndexedDB is unavailable the marks live in memory only. SVGs embedded with `![[name.svg]]` are drawn by Obsidian itself and are not covered.
- Drawing cost (code-kit 0.58.0): the sanitizer now estimates how long an SVG takes to draw and rejects one that would freeze the display although it is small and well-formed (nested masks, markers on long lines, clip paths, feImage chains, filters on many shapes, heavy style sheets, dashes, positioned glyphs). A rejected SVG shows "too-costly: this SVG would take too long to draw (…). Use fewer nested masks, markers or filters and fewer blurred shapes." (German: "dieses SVG wäre zu aufwendig zu zeichnen …"); the same hint goes to the model when it asks again or repairs. A block that is allowed but costs a quarter of the limit or more (the estimate is about one microsecond of drawing time per unit, the limit one million, so a quarter is roughly 0.15 to 0.4 seconds at a pixel ratio of 1, and longer on a high-resolution screen; the time is spent rasterizing, which delays the image and makes scrolling stutter but did not freeze the window in the measurements; the most expensive of 38 real SVG files was under 4 % of the limit) shows "This SVG is expensive to draw (about 35 % of the allowed cost), so it is shown in the note only after a click." with the button "Show"; the safety net above still applies to the click. The preview in the panel and the before/after cells wait for the same click ("This SVG is expensive to draw …, so the preview is shown only after a click"), and one click releases that text in all three places until Obsidian restarts. A SVG that is too large or has too many references or style rules for the estimate is reported with what is too big instead of advice about masks, and "Repair" is not offered for it.
- A SVG file or block that begins with a byte order mark (written by some Windows tools and exports) is accepted and drawn; Apply keeps the mark in the file, also when a round replaces the whole text.
- Known limit of the cost estimate: it is an estimate measured in Chromium, not a protection. SVG that it accepts and Chromium 153 draws for 1.5 s to over 20 s include shapes, clips and masks set by CSS (`d`, `clip-path: polygon()`, `mask-image` with a gradient), text used as a clip or mask, large colour emoji, `textPath` on a long path, gradients with thousands of stops, selector lists in `:is()`, scales the estimate does not follow (`maskContentUnits`, CSS `scale`, `preserveAspectRatio="none"`, units without a `viewBox`) and CSS animations (the cost is paid every frame). It assumes the picture is shown about 600 px wide and counts every filtered shape as filling the picture, so many small shadowed shapes can be refused without need. WebKit (iOS) and Firefox were not measured, and a phone is probably three to five times slower than the measuring machine (an estimate, not measured here), so on mobile the threshold for the click is an estimate too. The safety net above is the protection; the estimate and the click only make it rarer.
- Pure core: element diff with a completeness check (the answer of the model is split into entries you accept or reject one by one), canonical form, the prompts of the measurement, answer reader and validators (`protocol.ts`).
- Pure core: round model for the panel (rounds with accept/reject per entry, hand edits, rule rounds for ids and editor metadata, apply against the text that stands now) and removal of editor metadata (Inkscape `sodipodi:`/`inkscape:`) as a visible rule round.
- Pure core: quality line from the measurement of 2026-11-02 (what was measured per model and task, tied to the measured prompt); not shown yet.
- Pure core: element scanner with UTF-16 source offsets and stable element keys, byte-preserving change lists (`change`, `add`, `remove`, `move`) with an all-or-nothing round-trip guard, id assignment and `data-unit`, canvas measurement from `viewBox` or `width`/`height`.
- SVG sanitizer `svg-guard` vendored from code-kit (rejects instead of stripping).
- Measurement lab for local models (`npm run lab`) with recorded answers from two models.

### Changed

- Internal: code-kit 0.59.0 (was 0.52.1 as base pin; the modules with their own pin keep them). Skipped releases: 0.53.0 to 0.56.0 added modules that the plugin already takes by their own pin (`fences`, `rounds`, `panel-session`, `run-slot`, `measured-quality`, `word-diff`, `css-color`) or does not use; 0.57.0 is Python only (`smf`) and does not concern the plugin; 0.58.0 and 0.59.0 change `svg-guard` (0.59.0: `too-costly` carries `kind`, `cost` and `limit` instead of only an English text; cost model, `too-costly`, byte order mark, loops through `mask`, `clip-path`, `marker`, `filter`, `feImage`, a `var()` that expands too far, a `<style>` that nests more than 100 levels) and adds a header stamp to the other modules of the base pin.
- Internal: `redact` and `rotation` from code-kit 0.60.0 (no regex lookbehind any more: iOS Safari before 16.4 does not parse one and the whole bundle would fail to load there; same matches, the e-mail rule has two capture groups that the library handles); `eslint-plugin-obsidianmd` 0.5.0.
- Internal: obsidian-kit 0.80.1 (was 0.80.0): a block that moved while a round was open (you typed a line above it) is found again when exactly one block matches, so Apply still writes to it and the rounds are kept; with two identical blocks it still says "Block moved".
- Fixed: the review list paired `<style>` elements by position, so accepting only some of the changes could lose a style that both texts contain or duplicate it; styles are now paired by content.
- Fixed: a large replaced or wrapped element showed no detail on its card, so a colour changed on the side stayed invisible; the card now shows the differences, shortened with "…".
- Fixed: the "Edit in SVG Studio" button on an embedded file resolved the link against the active note instead of the note that holds the embed, and kept the file it found when the embed was decorated; it now resolves on click. The note that Apply writes to is the one you used last, also in a pop-out window.
- Fixed: a SVG could lift the height limit of the preview with a style rule of its own; the limit now sits on the wrapper around the preview. A SVG over the size limit no longer offers "Repair" (it would have sent the whole text to the model).
- Fixed: on the review cards the struck and the inserted value stood next to each other without a separator ("x 165145"); they now read "x 165 → 145".
- Internal: obsidian-kit 0.80.0 (was 0.79.2) with the text-input dialog `promptText` (`prompt-text`, now vendored with its CSS) for the comment button; the rest of the kit release is the same code with a new header line.
- Internal: the language-model connection and the panel modules (`llm-connection`, `model-bar`, `thinking-control`, `stream-area`, `version-list`, `request-section`, `chat-host` and their dependencies) from obsidian-kit 0.79.1, the matching code-kit modules (endpoint, sampling profiles, SSE, redaction, …) from code-kit 0.55.0.
- Internal: vendored code-kit 0.52.1 and obsidian-kit 0.78.0 (retry on an invalid answer, status indicator, choice dialog, block writer, unwrapping of model answers, measured-quality (0.55.0), fences, panel-session, rounds and run-slot (0.54.0) from code-kit); `svg-guard` and `safe-markdown` are byte-identical to the 0.45.0 snapshot apart from the header line. No visible effect: the plugin has no user interface yet and carried none of the building blocks. Skipped kit releases read: code-kit 0.46.0 to 0.52.1 (audio, recording, diarization, MIDI/DAWproject, loopback and asset helpers, test timing, `answer-retry`) and obsidian-kit 0.76.0 to 0.78.0 (chat window and model bar on phones, host spacing, chat leaf placement, `canonVaultDir`) — none touches a module this plugin vendors, and the audio and Python releases do not concern it at all.
- Internal: vendored obsidian-kit 0.79.1 (was 0.78.0) with help row, settings walker, confirm dialog, segmented control, accept-into-note, review list, redline, file snapshot (grandfather-father-son rotation), fence scan. The skipped kit releases 0.76.0 to 0.79.1 read: choice dialog and status indicator (0.76.0), chat window and model bar on phones (0.76.0, 0.76.1, 0.77.1), chat leaf placement (0.77.0), `canonVaultDir` (0.78.0), accept-into-note, file snapshot, fence scan and the decision state of the review list (0.79.0), snapshot rotation by grandfather-father-son (0.79.1). The plugin carried none of the chat window and model-bar modules, so nothing changes for you; the new modules are used from the next steps on.
- Fixed: a new SVG (embed or code block) inserted at the cursor of a note with properties (front matter) now lands behind the properties instead of in front of them or inside them (obsidian-kit 0.79.2; Obsidian opens such a note with the cursor on the first line behind the properties, so this only hit a cursor moved into the properties by hand). Internal: obsidian-kit pin 0.79.2 (was 0.79.1); the kit release changes `insertAtCursor` only, plus the `getFrontMatterInfo` test double.

### Fixed

- An `svg-studio` block whose SVG has only a `viewBox` (no `width` or `height`, how models usually write it) or has `width="100%" height="100%"` was drawn 0 px wide and so invisible in the note; the width of the `viewBox` now sets the image width (the height follows, `max-width: 100%` still caps it). A fixed `width` or `height` (also with a unit such as `em`) is left as it is; an embedded `![[name.svg]]` was never affected.
- On a phone, the panel keeps free space at the bottom as high as the open keyboard, so "Apply" can be scrolled above the decimal keypad after typing in a number field (the keypad has no Done key; measured on an iPhone: the button sat under the keyboard).

