// vendored from obsidian-kit@0.173.1, src/apps/svg-studio/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die eigenen Regeln von SVG Studio (nur Theme-Variablen). Reines Literal: das Plugin erzeugt daraus und aus den `*_CSS`-Konstanten der Kit-Bausteine seine `styles.css`. */
export const SVG_STUDIO_CSS = `/* ── SVG Studio ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
/* Nur Theme-Variablen, keine festen Farben. */

/* Obsidians unsichtbares Messfeld neben jedem Dropdown ist so breit wie sein längster Text und machte die Einstellungsseite am Telefon seitlich verschiebbar. Links außerhalb zählt es nicht zur Rollbreite. */
.svg-studio-settings .dropdown.is-measuring {
  left: -10000px;
  top: 0;
}

.svg-studio-block {
  position: relative;
  display: inline-block;
  max-width: 100%;
}

.svg-studio-img {
  display: block;
  max-width: 100%;
  height: auto;
  /* Eigene Ebene: der Knopf darüber blendet beim Überfahren ein, und ohne eigene Ebene zeichnet Chromium das teure Bild dafür neu (Opus-Review 2026-11-05: Lücke 625–754 ms, mit will-change keine). */
  will-change: transform;
}

.svg-studio-block > .svg-studio-edit,
.internal-embed > .svg-studio-embed-button {
  position: absolute;
  top: var(--size-4-1);
  right: var(--size-4-1);
  opacity: 0;
  background: var(--background-primary);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  transition: opacity 0.15s ease;
}

.svg-studio-block:hover > .svg-studio-edit,
.svg-studio-block:focus-within > .svg-studio-edit,
.internal-embed:hover > .svg-studio-embed-button,
.internal-embed:focus-within > .svg-studio-embed-button,
.svg-studio-edit:focus-visible,
.svg-studio-embed-button:focus-visible {
  opacity: 1;
}

.internal-embed.image-embed {
  position: relative;
}

/* Unten links: in der Live-Vorschau liegen Obsidians Bearbeiten-Knopf (oben rechts) und Größen-Griff (unten rechts) über der Einbettung; unten links ist frei. */
.internal-embed > .svg-studio-embed-button {
  top: auto;
  right: auto;
  bottom: var(--size-4-1);
  inset-inline-start: var(--size-4-1);
}

/* Am Handy immer sichtbar und mindestens 44 × 44 groß (Tippfläche, Plan M2; wie die Kit-Knöpfe: 40 + 4 aus Theme-Größen); das Symbol bleibt klein und sitzt in der Mitte. */
.is-mobile .svg-studio-block > .svg-studio-edit,
.is-mobile .internal-embed > .svg-studio-embed-button {
  opacity: 1;
  min-width: calc(var(--size-4-10) + var(--size-4-1));
  min-height: calc(var(--size-4-10) + var(--size-4-1));
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

/* Darstellung in Notizen (Einstellungen): nur Anzeige. Die Farbe kommt aus dem Vorschau-Regler (Custom Property am body). */
.svg-studio-notes-bg .svg-studio-block > .svg-studio-img,
.svg-studio-notes-bg .internal-embed.svg-studio-svg-embed > img {
  background-color: var(--svg-studio-note-bg);
}

/* Kontur um Bilder ohne eigene Fläche. Die Textfarbe ist auf hellem Theme dunkel (Schatten) und auf dunklem hell (Schein). Mit Hintergrund in Notizen läge der Schein nur ums Rechteck. */
.svg-studio-notes-outline:not(.svg-studio-notes-bg) .svg-studio-block > .svg-studio-img.svg-studio-transparent,
.svg-studio-notes-outline:not(.svg-studio-notes-bg) .internal-embed.svg-studio-transparent > img {
  filter: drop-shadow(0 0 1px var(--text-normal)) drop-shadow(0 0 2px var(--text-normal));
}

/* Platzhalter statt Bild (Absturzmarke oder Notausschalter „SVG in Notizen automatisch anzeigen“): eine ruhige Fläche mit Hinweis und Knopf. */
.svg-studio-held {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--size-4-2);
  min-height: 6em;
  padding: var(--size-4-3);
  border: 1px dashed var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  color: var(--text-muted);
}

.svg-studio-held p {
  margin: 0;
}

.is-mobile .svg-studio-held button.svg-studio-show {
  min-height: calc(var(--size-4-10) + var(--size-4-1));
}

.svg-studio-error {
  padding: var(--size-4-2) var(--size-4-3);
  border: 1px solid var(--background-modifier-error);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  color: var(--text-normal);
}

.svg-studio-error-head {
  margin: 0 0 var(--size-4-1);
  color: var(--text-error);
}

.svg-studio-error ul {
  margin: 0 0 var(--size-4-2);
  padding-left: var(--size-4-5);
  color: var(--text-muted);
  font-size: var(--font-ui-small);
}

.svg-studio-error-actions {
  display: flex;
  gap: var(--size-4-2);
}

/* Bestand beim Öffnen: je Befund eine Karte mit Text und Knopf (nicht allein Farbe: der Text nennt den Befund, der Rand ist neutral). Der Platz dafür (okit-prompt-panel-notices) kommt vom Rahmen. */
.svg-studio-notice {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--size-4-2);
  padding: var(--size-4-2) var(--size-4-3);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  font-size: var(--font-ui-small);
}

.svg-studio-notice-text {
  align-self: stretch;
  overflow-wrap: anywhere;
}

.svg-studio-notice-list {
  margin: var(--size-4-1) 0 0;
  padding-inline-start: var(--size-4-4);
  color: var(--text-muted);
}

/* Vorschau im Shadow Root: der Kasten ist der Host; seine Hintergrundfarbe setzt das Plugin als Inline-Stil (Wahl des Nutzers, nur Vorschau). */
/* Der Wrapper im Licht-DOM schließt das SVG ein: contain: paint macht ihn zum Block für position: fixed und absolute im Shadow Root und schneidet Zeichnen und
   Treffer ab. Ein contain am Host selbst hebt das SVG mit :host { contain: none !important } auf. */
.svg-studio-stage-wrap {
  position: relative;
  contain: paint;
  /* Höhe und Scrollen sitzen am Wrapper im Licht-DOM: das SVG kann :host { max-height: none !important } setzen, den Wrapper erreicht es nicht (Opus-Gesamtreview 2026-11-05, Befund 7). */
  max-height: 24em;
  overflow: auto;
  border-radius: var(--radius-s);
}

.svg-studio-stage {
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  padding: var(--size-4-2);
}

.svg-studio-preview-head {
  margin-bottom: var(--size-4-1);
}

.svg-studio-bg-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--size-4-2);
}

.svg-studio-bg-toggle {
  font-size: var(--font-ui-small);
}

.svg-studio-bg-hex {
  width: 7em;
  font-family: var(--font-monospace);
  font-size: var(--font-ui-small);
}

.svg-studio-bg-hex.is-invalid {
  border-color: var(--text-error);
  box-shadow: inset 0 -2px 0 var(--text-error);
}

.svg-studio-measure {
  margin-top: var(--size-4-1);
  color: var(--text-muted);
  font-size: var(--font-ui-small);
  font-variant-numeric: tabular-nums;
}

/* Zahlenfelder des gewählten Elements (Spec § 7.5): Beschriftung über dem Feld, am breiten Panel nebeneinander. Fokus sichtbar, ungültig nicht nur über Farbe (Text darunter). */
.svg-studio-fields {
  margin-top: var(--size-4-2);
  padding: var(--size-4-2);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
}

.svg-studio-fields-head {
  margin-bottom: var(--size-4-1);
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}

.svg-studio-fields-hint {
  margin-top: var(--size-4-1);
  color: var(--text-faint);
  font-size: var(--font-ui-smaller);
}

.svg-studio-fields-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8em, 1fr));
  gap: var(--size-4-2);
}

.svg-studio-field {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-1);
  min-width: 0;
}

.svg-studio-field label {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}

.svg-studio-field-input {
  width: 100%;
  font-variant-numeric: tabular-nums;
}

.svg-studio-field-input:focus-visible {
  outline: 2px solid var(--interactive-accent);
  outline-offset: 1px;
}

.svg-studio-field-input.is-readonly {
  color: var(--text-muted);
  background: var(--background-secondary);
}

.svg-studio-field-input.is-invalid {
  border-color: var(--text-error);
  box-shadow: inset 0 -2px 0 var(--text-error);
}

.svg-studio-field-note {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}

.svg-studio-field-note:empty {
  display: none;
}

.svg-studio-field-input.is-invalid + .svg-studio-field-note {
  color: var(--text-error);
}

/* Prüfliste (Kit review-list): der Kommentar einer Karte steht unter dem Redline, Zeilenumbrüche bleiben. */
.svg-studio-card-comment {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
  white-space: pre-wrap;
}

.svg-studio-card-comment-label {
  font-weight: var(--font-semibold);
}

/* Ganzes Bild ersetzt: zwei kleine Vorschauen nebeneinander, am schmalen Panel untereinander. */
.svg-studio-compare {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(10em, 1fr));
  gap: var(--size-4-2);
}

.svg-studio-compare-cell {
  min-width: 0;
}

.svg-studio-compare-cell .svg-studio-stage-wrap {
  max-height: 10em;
}

.svg-studio-compare-label,
.svg-studio-compare-none {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}

/* Regelrunde: was die Regel ändert, als Redline-Zeilen. */
.svg-studio-rule {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-1);
  padding: var(--size-4-2);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
  font-size: var(--font-ui-small);
}

.svg-studio-rule-head {
  color: var(--text-muted);
  font-size: var(--font-ui-smaller);
}
.svg-studio-image-bg {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--size-4-2);
}
.svg-studio-image-bg-label { color: var(--text-muted); font-size: var(--font-ui-small); }
.svg-studio-picture-actions { display: flex; flex-wrap: wrap; gap: var(--size-4-2); }
`;
