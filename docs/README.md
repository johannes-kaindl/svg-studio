# SVG Studio — documentation

Organised after [Diátaxis](https://diataxis.fr/): learning, doing, looking up and understanding are four different needs, so they get four kinds of pages.

**New here?** → [Getting started](#getting-started) — from installation to your first SVG in a note.

**Something not working?** → [Troubleshooting](#troubleshooting) — symptoms, causes, fixes, and where to get help.

| | |
|---|---|
| **[How-to guides](how-to/index.md)** | Task-oriented. How do I change one element by hand, repair an SVG from Inkscape, or turn off automatic drawing? |
| **[Reference](reference/index.md)** | Information-oriented. Commands, settings, the `svg-studio` code block, the fields you can edit by hand. |
| **[Explanation](explanation/index.md)** | Understanding-oriented. Why the SVG itself is the source, why changes are edited in place, and what the safety net can and cannot do. |

Maintainer notes (in German): [architecture](internal/architecture.md), [decisions](internal/decisions.md), [lab](internal/LAB.md), [open ideas](internal/ideen.md).

## Getting started

SVG Studio needs a language model. It has no keys of its own: endpoints and models come from the plugin [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager), or from a list of endpoints in this plugin's own settings (any OpenAI-compatible server, for example a local one).

1. Install the plugin: Settings → Community plugins → Browse → „SVG Studio“ → Install → Enable.
2. Set up a language model: install LLM Endpoint Manager and add an endpoint there, or open Settings → Community plugins → SVG Studio and add one under „Language model“. The panel shows „No language model is set up yet.“ until one is reachable.
3. Open the command palette and run **SVG Studio: New SVG**. The panel opens in the right sidebar.
4. Type what you want in the field „Your instruction“, for example *A moon icon, 48 × 48, flat, one colour.* and press **Create**. Small local models can take minutes; **Stop** ends the run.
5. Check the preview. Press **Apply** to put the result in your vault, or write a change request (for example *Make the door 10 cm wider.*) and press **Change** to start another round.

You should now see the SVG in your note: as a file in the attachment folder with its link at the cursor, or as a code block with the language `svg-studio`, depending on the setting „Apply new SVG as“ (default: file in the attachment folder).

To change an SVG later, put the cursor in an `svg-studio` block or on an embedded `.svg` file and run **SVG Studio: Edit SVG**, or use the **Edit** button that appears on the block and on `![[name.svg]]` embeds. Every change a round makes is shown as a card; you accept or reject each one on its own.

## Troubleshooting

### No language model is set up yet.

**Cause:** The panel found no usable endpoint, or the model list could not be read. The line below it („Reason: …“) names the cause.

**Fix:** Open Settings → Community plugins → SVG Studio (the panel's „Open settings“ button does this) and check the endpoint under „Language model“. If you use LLM Endpoint Manager, check there that the endpoint is enabled and reachable.

### The key is not sent / an endpoint in your home network stopped answering.

**Cause:** The endpoint has a key and a plain `http` address on another device. SVG Studio sends a key only over `https`, to this computer, or if you allow it for that endpoint; otherwise no request is made. The endpoint row shows „The key is not sent: this address is plain http to another device.“

**Fix:** Use an `https` address, or switch on *Allow unencrypted in the home network* on that endpoint's row (in LLM Endpoint Manager, or under Settings → Community plugins → SVG Studio → „Language model“ for your own list). The permission lapses when the address moves to another host. Anyone on the network path can read the key over `http`.

### This SVG cannot be shown: the sanitizer rejected it.

**Cause:** SVG Studio only draws SVG that passes its sanitizer, and rejects instead of removing parts. Typical reasons: a `<style>` block with a `/*` comment, `<a>` or `<image>` elements, Inkscape namespaces (`sodipodi:`, `inkscape:`), a backslash in an attribute or in CSS, or an SVG that would take too long to draw (`too-costly`).

**Fix:** Open the block with the **Repair** button. For editor data from Inkscape the panel offers „Remove editor data“, which needs no model. For `too-costly`, use fewer nested masks, markers or filters and fewer blurred shapes.

### This SVG is expensive to draw … it is shown in the note only after a click.

**Cause:** A block that costs about a quarter of the allowed drawing cost or more is drawn only after you click **Show**. The cost is an estimate, see [the safety net](explanation/index.md#the-safety-net).

**Fix:** Click **Show**. If you want a lighter picture, ask the model for fewer masks, filters and blurred shapes.

### This image blocked the display last time.

**Cause:** Obsidian froze while this SVG was being drawn. SVG Studio noticed on the next start and holds the image back.

**Fix:** Click **Edit** to simplify it in the panel, or **Show anyway** if you want to draw it again. Under Settings → SVG Studio, „Show SVG in notes automatically“ turns automatic drawing off for all notes.

### {n} element(s) have no name (id). Changing needs a name on every element.

**Cause:** Changes are anchored to the `id` of each element, and an SVG from another tool often has none. A change request normally adds the missing names by itself, as a round of its own; this message appears when they cannot be added, for example because the SVG has a syntax error.

**Fix:** Press **Assign names** (no model is involved; you see the change as a round and apply it) or **Repair** if the SVG is broken.

### Nothing was written (Block changed / The target changed while applying / The note is in reading view)

**Cause:** SVG Studio writes only if the text it would change is still the text the round started from. A hand edit in the meantime, a block that moved, or a note in reading view stops it before anything is written.

**Fix:** Read the line in the notice, switch the note to editing if it says reading view, then press **Apply** again. Rounds you have not applied stay in the panel.

### SVG Studio has not started, because its settings file cannot be read.

**Cause:** `data.json` in the plugin folder is damaged, half written or empty, for example after a sync conflict or a full disk. The plugin does not run with default settings in that case.

**Fix:** Restore the file from a backup or from the version history of Obsidian Sync; the plugin then starts by itself. Or choose **Start over with default settings** in the notice (the command **SVG Studio: Check settings file** shows it again). The damaged file is kept as `data-unreadable-….json` in the plugin folder; it can contain keys or tokens, so delete it when you no longer need it.

## Getting help

Still stuck? [Open an issue](https://github.com/johannes-kaindl/svg-studio/issues) with your Obsidian version, the plugin version (Settings → Community plugins) and what you expected to happen.
