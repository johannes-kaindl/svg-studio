# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of SVG Studio. Older versions do not receive backported fixes; please update to the latest release.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

SVG Studio sends a drawing and your instruction to a language model of your choice, and it displays SVG code that a model or another person wrote.

- **What is sent, and when:** your instruction, the SVG text of the drawing you work on, your style notes from the settings and the pictures you attach or let the plugin take of the drawing go to the endpoint when you start a run or press one of the picture buttons. The note around the drawing is not sent. Opening the panel or the settings also asks the endpoints whether they are reachable, which models they offer and how much text a model takes; no content goes along.
- **Where it goes:** to the endpoint you choose, from [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager) if it is installed, otherwise from the list in the plugin's settings. With the choice **Automatic**, another entry of the list can step in when the first one does not answer. The endpoint can be on your computer or on a server elsewhere.
- **API keys** entered in the plugin's own endpoint list are kept in Obsidian's secret storage, not in `data.json`. A key goes only over `https` or to your own computer, unless you allow plain `http` for that endpoint, and only to the server it was entered for (or one you allow with **Use it here too**).
- **Known secrets are replaced before sending.** API keys, tokens and private keys in a known format are masked in the request. This works by patterns: a secret without a known format, a name or an address is sent as it stands.
- **SVG code is checked before it is displayed or saved.** Scripts, event handlers, references to outside addresses and elements outside the accepted set are refused, and drawings that would take too long to draw are held back. Code of a drawing that stands in your note already is checked the same way before the plugin draws it.
- **What is written:** a drawing is changed only when you press **Apply** or confirm. Before a file is overwritten, its old state is kept in `snapshots/` in the plugin folder, up to 50 MB in total. These copies stay when you delete the drawing. Exported pictures and PDFs go beside the drawing under a free name.
- **The prompt history is off by default.** If you turn it on, instructions and results are stored as files in a folder of your vault, with known secrets masked.
- **Command line:** the plugin's commands can check a drawing, export it as a picture or PDF and preview changes. They do not apply a change to a drawing.

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
