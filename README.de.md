# SVG Studio

> [🇬🇧 English](README.md) · 🇩🇪 Deutsch

**Beschreibe ein Icon, Logo, Schema oder einen Grundriss in Worten und bekomme ein exaktes, bearbeitbares SVG in deine Notiz — verbessere es dann in Runden, per Prompt oder an einzelnen Zahlen, und nimm jede Änderung eines Elements einzeln an oder lehne sie ab.**

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](LICENSE-DOCS) [![Release](https://img.shields.io/gitea/v/release/jkaindl/svg-studio?gitea_url=https%3A%2F%2Fgit.jkaindl.de&label=release)](https://git.jkaindl.de/jkaindl/svg-studio/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian%201.16.2%2B%20·%20desktop%20%26%20mobile-7c3aed)

Ein Sprachmodell schreibt das SVG, SVG Studio hält es exakt. Das SVG selbst ist die Quelle (keine eigene Zeichensprache), jede Änderung ersetzt eine Textspanne gegen den aktuellen Text, und was du nicht ändern wolltest, bleibt Byte für Byte gleich. Es arbeitet mit einem lokalen oder beliebigen OpenAI-kompatiblen Modell und trägt keine eigenen Schlüssel.

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/hero-clip.webp" width="800" alt="Das SVG-Studio-Panel (Oberfläche englisch aufgenommen): „A robot painting a starry night on an easel“ wird getippt und mit Create abgeschickt, die Zeichnung erscheint, dann geht „Make the apron blue“ mit Change ab, und die Schürze des Roboters wird von Orange zu Blau."></p>

<p align="center">Ein Bild beschreiben, „Create“ drücken, dann um eine Änderung bitten. Der Clip spielt aufgezeichnete Antworten von Claude Opus 5.6 ab, die 39 und 33 Sekunden brauchten, und rafft das Warten auf rund eine Sekunde.</p>

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/hero.png" width="820" alt="SVG Studio neben einer Notiz mit einem Grundriss-Block: Das Panel zeigt die Vorschau einer Änderungsrunde und eine Prüfliste mit drei Änderungen zum Annehmen oder Ablehnen."></p>

## Features

- **Aus Worten erzeugen** — beschreibe ein Icon, ein Schema oder einen Grundriss mit Maßen und bekomme ein bereinigtes SVG mit Vorschau und Maßzeile.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/create.png" width="820" alt="Das SVG-Studio-Panel nach einem Prompt: Ein Grundriss erscheint als Vorschau mit seinen Maßen, bereit zum Übernehmen oder Verwerfen.">

- **In Runden verbessern** — jede Antwort ist eine Runde; jedes geänderte Element ist eine Karte, die du einzeln annimmst oder ablehnst, mit Kommentar, der bei deiner nächsten Anfrage zum Modell geht. Haben Elemente noch keine `id`, ergänzt das Ändern die Namen zuerst, als eigene Runde.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/review.png" width="820" alt="Drei vorgeschlagene Änderungen als Karten mit durchgestrichenem altem und daneben neuem Wert; zwei sind angenommen, eine abgelehnt, die Vorschau zeigt das Ergebnis.">

- **Zahlen von Hand ändern** — klicke ein Element in der Vorschau an und ändere Koordinaten, Größe, Farben, Text, Position oder Drehung ohne Modell.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/fields.png" width="820" alt="Ein in der Vorschau angeklicktes Element zeigt seine Zahlenfelder (x, y, Breite, Höhe, Füllung, Kontur und mehr) für genaue Änderungen von Hand.">

- **Exakt und byte-treu** — Änderungen gelten ganz oder gar nicht gegen den aktuellen Text und werden zurückgelesen; eine Handänderung geht nie verloren.
- **Sicher gebaut** — fremdes SVG wird vor dem Zeichnen geparst und bereinigt; der Bereiniger lehnt ab, statt Teile still zu entfernen.
- **Arbeitet am Bestand** — öffne eine `.svg`-Datei, einen `svg-studio`-Codeblock oder ein eingebettetes `![[name.svg]]`; repariere ein SVG aus Inkscape oder gib jedem Element einen Namen, mit oder ohne Modell.

<img src="https://raw.githubusercontent.com/johannes-kaindl/svg-studio/main/docs/images/repair.png" width="820" alt="Ein Codeblock, den der Bereiniger ablehnt: Die Notiz nennt den Grund und bietet Reparieren und Bearbeiten an.">

- **Als PNG, JPG oder PDF speichern** — über das Kontextmenü einer `.svg`-Datei oder die Befehle *SVG als PNG / JPG / PDF speichern* (offene Datei, Block am Cursor oder Einbettung). Das Ergebnis liegt neben der Notiz, eine vorhandene Datei wird nie überschrieben. Bei PNG und JPG ist die längere Seite mindestens 1024 px, größere Zeichnungen behalten ihre Maße, JPG bekommt weißen Hintergrund. Eine PDF-Seite hat genau die Maße der Zeichnung (96 px je Zoll): am Desktop als Vektor, am Mobilgerät als Bild mit 300 dpi (bei sehr großen Zeichnungen weniger). Ein SVG ohne Breite und Höhe oder `viewBox` hat keine Seitengröße und wird nicht als PDF gespeichert. Der Export über die Kommandozeile schreibt PNG, JPG und PDF.
- **Übernehmen als Datei oder Block** — ein neues SVG wird zur Datei im Anhangordner (mit Link am Cursor) oder zum Codeblock in der Notiz.
- **Aus einem Bild** — gib deinem Auftrag ein Foto oder eine gezeichnete Skizze mit, zeichne über das aktuelle Bild oder lass das Modell es ansehen und verbessern. Dafür braucht es ein Modell, das Bilder liest.
- **Ohne Modell** — mach aus dem Mermaid-Diagramm am Cursor einen SVG-Entwurf, oder verwandle eine eingebettete SVG-Datei in einen Codeblock und zurück (die Datei wird nur nach Rückfrage gelöscht und nur, wenn nichts sonst sie benutzt).
- **Eigener Stil und Verlauf** — optionale Stilvorgaben gehen bei Erzeugen und Ändern mit; der Auftrags-Verlauf behält deine letzten 50 Aufträge mit ihren Ergebnissen als Dateien im Vault, zum Wiederverwenden (er lässt sich abschalten).

## Voraussetzungen

- **Obsidian 1.16.2+** (Desktop und Mobil).
- **Ein Sprachmodell**: ein OpenAI-kompatibler Endpunkt (etwa ein lokaler Server), eingerichtet im Plugin [LLM Endpoint Manager](https://github.com/johannes-kaindl/llm-endpoint-manager) oder in den Einstellungen dieses Plugins. Kleine Modelle funktionieren, größere sind verlässlicher; das Panel zeigt gemessene Ergebnisse für Modelle, die getestet wurden. Ein Endpunkt-Schlüssel wird nur über `https`, an diesen Rechner oder, bei einer reinen `http`-Adresse auf einem anderen Gerät (etwa einem Server im Heimnetz), erst gesendet, wenn du für diesen Endpunkt *Unverschlüsselt im Heimnetz erlauben* einschaltest, im LLM Endpoint Manager oder in der eigenen Endpunktliste dieses Plugins. Ein Schlüssel gehört zu dem Server, für den er eingegeben wurde; änderst du die Adresse auf einen anderen Server, bietet die Zeile **Hier auch verwenden** an.

## Installation

### Community-Plugins

Einstellungen → Community-Plugins → Durchsuchen → „SVG Studio“.

### Manuell

`main.js`, `manifest.json` und `styles.css` aus dem [letzten Release](https://git.jkaindl.de/jkaindl/svg-studio/releases) nach `<Vault>/.obsidian/plugins/svg-studio/` legen und das Plugin aktivieren.

### BRAT (Beta)

Den GitHub-Mirror `johannes-kaindl/svg-studio` in [BRAT](https://github.com/TfTHacker/obsidian42-brat) eintragen.

### Aus dem Quelltext

```bash
git clone https://git.jkaindl.de/jkaindl/svg-studio
cd svg-studio && npm install && npm run build
# main.js manifest.json styles.css → <Vault>/.obsidian/plugins/svg-studio/
```

## Benutzung

1. Richte ein Sprachmodell ein (siehe Voraussetzungen).
2. Führe den Befehl **SVG Studio: Neues SVG** aus; das Panel öffnet sich in der rechten Seitenleiste.
3. Beschreibe das Bild („A moon icon, 48 × 48, flat, one colour.“) und drücke **Erzeugen**.
4. Prüfe die Vorschau, ändere sie mit einer weiteren Anfrage oder von Hand und drücke dann **Übernehmen**.

Um ein SVG später zu ändern, setze den Cursor in einen `svg-studio`-Block oder auf ein eingebettetes `.svg` und führe **SVG Studio: SVG bearbeiten** aus, oder nimm den Knopf **Bearbeiten** am Block oder an der Einbettung. Mehr unter [Getting started](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#getting-started) (englisch).

### Einstellungen

| Einstellung | Wirkung | Standard |
|---|---|---|
| Neues SVG übernehmen als | Welcher Knopf beim Übernehmen eines neuen SVG der Hauptknopf ist: Datei im Anhangordner oder Codeblock am Cursor. Beide bleiben verfügbar. | Datei im Anhangordner |
| SVG in Notizen automatisch anzeigen | Aus: statt des Bildes ein Knopf, damit sich ein Bild, das Obsidian einfriert, bearbeiten oder entfernen lässt, ohne es zu öffnen. | An |
| Vorschau-Hintergrund auch in Notizen | Legt den Vorschau-Hintergrund hinter jedes SVG in deinen Notizen. Die Datei bleibt unverändert. | Aus |
| Kontur um durchsichtige Bilder | In Notizen bekommen Bilder ohne eigene Fläche einen Schatten oder Schein, damit ihre Linien lesbar bleiben. Ohne Wirkung, solange der Vorschau-Hintergrund in den Notizen liegt. Die Datei bleibt unverändert. | Aus |
| Stilvorgaben | Farben, Strichstärken, Schrift. Werden beim Erzeugen und Ändern nur mitgeschickt, wenn hier etwas steht. | leer |
| Hintergrund in neuen Bildern | „Weiß“ setzt eine weiße Fläche in jedes neue Bild; sie ist Teil des SVG. | Ohne |
| Auftrags-Verlauf | Wie viele Aufträge aufbewahrt werden (0 schaltet ihn aus) und in welchem Ordner. Die Dateien enthalten deine Aufträge und die Ergebnisse. | 50 |
| Sprachmodell | Endpunkt, Modell und Anfrageeinstellungen (aus LLM Endpoint Manager, wenn installiert; mit seinen Modellprofilen füllt das Profil eines Modells, was du hier offen lässt). | — |
| Modell für Läufe mit Bild | Ein Modell, das Bilder liest, für Anfragen mit Foto, Skizze oder Bildprüfung. Gilt nur am oben gewählten Endpunkt. | Wie oben |

## Kommandozeile

Das Plugin meldet Befehle am Obsidian-CLI an (in den allgemeinen Einstellungen von Obsidian einzuschalten). Die Befehle brauchen Obsidian ab 1.12.2 (das Plugin braucht ohnehin 1.16.2). Sie laufen als `obsidian <befehl>` gegen die laufende Desktop-App und antworten auf Englisch. In einem Vault, der nicht der Standard-Vault ist, erreicht sie nur `vault=<name>` **an erster Stelle**; ohne antwortet das CLI `Error: Command … not found`. Der Exit-Code des CLI ist auch bei Fehlern 0 und stderr leer; `obsidian-shell run` macht daraus Exit 20. Mit `format=json` kommt ein Umschlag für Skripte.

| Befehl | Parameter | Wirkung |
|---|---|---|
| `svg-studio:status` | | Befehle, Schalter und Stand der offenen Sitzung |
| `svg-studio:check` | `path=` oder `file=`; `limit=` | Liest eine SVG-Datei: wohlgeformt, vom Bereiniger angenommen, Elemente ohne Namen, doppelte Namen, Editor-Angaben |
| `svg-studio:apply-preview` | `limit=` | Liest: was **Übernehmen** jetzt mit den Runden der Sitzung täte |
| `svg-studio:export` | `path=` oder `file=`; `as=png`, `as=jpg` oder `as=pdf` (Pflicht); `dry-run` | Schreibt ein Bild oder ein einseitiges PDF neben die SVG-Datei, unter einem freien Namen; nichts wird überschrieben |
| `svg-studio:assign-names` | `path=` oder `file=`; `limit=`; `dry-run` | Nur Vorschau: welche Elemente einen Namen bekämen |
| `svg-studio:strip-editor-data` | `path=` oder `file=`; `limit=`; `dry-run` | Nur Vorschau: wie die Editor-Angaben entfernt würden |
| `svg-studio:create` | `instruction=` (Pflicht); `dry-run` | Startet einen Modelllauf für ein neues SVG |
| `svg-studio:refine` | `path=` oder `file=`; `instruction=` (Pflicht); `block=`; `dry-run` | Startet einen Modelllauf, der dieses SVG ändert |
| `svg-studio:repair` | `path=` oder `file=`; `block=`; `dry-run` | Startet einen Modelllauf, der ein vom Bereiniger abgelehntes SVG repariert |
| `svg-studio:cancel-run` | `dry-run` | Bricht den laufenden Lauf ab |

Angewendet wird nur im Panel: Die beiden Vorschau-Befehle antworten ohne `dry-run` mit `needs-review`. `create`, `refine` und `repair` schicken eine Anfrage an dein Modell und antworten, sobald der Lauf gestartet ist; das Ergebnis ist eine Runde im SVG Studio, in den Vault wird nichts geschrieben. Der Probelauf des Exports zeichnet nicht, ein zu großes oder zu aufwendiges Bild lehnt erst der echte Aufruf ab. Mit `block=<n>` ist das Ziel eine Notiz, gemeint ist ihr n-ter `svg-studio`-Block. Ein im Panel gewähltes Bild geht nie vom CLI aus an ein Modell. Keine Antwort trägt eine Endpunkt-Adresse, einen Schlüssel, einen Auftragstext oder eine Modellantwort.

## So funktioniert es

Das Modell antwortet mit einem SVG oder mit einer Liste von Änderungen, geschlüsselt nach der `id` des Elements. SVG Studio prüft die Antwort (wohlgeformt, vom Bereiniger angenommen), zeigt sie als Runde und schreibt nur, was du annimmst — über einen Weg, der den Text des Ziels vorher neu liest und nicht schreibt, wenn er sich inzwischen geändert hat. Im Panel wird nur der geprüfte Baum eingefügt, in einen isolierten Shadow Root; in einer Notiz erscheint das geprüfte SVG als Bild. Aufbau und Entscheidungen: [`docs/internal/architecture.md`](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/internal/architecture.md).

### Bekannte Grenzen

- **Die Zeichenkosten sind eine Schätzung, kein Schutz.** Der Bereiniger schätzt, wie lange ein SVG zum Zeichnen braucht, und lehnt ab, was deutlich zu viel ist (`too-costly`); ein Block, der ein Viertel der Grenze oder mehr kostet, wird erst nach einem Klick gezeichnet. Die Schätzung wurde in Chromium gemessen und übersieht ganze Klassen (per CSS gesetzte Formen und Clips, große Farb-Emoji, Verläufe mit Tausenden Stopps, CSS-Animationen); WebKit (iOS) und Firefox wurden nicht gemessen, und ein Telefon ist wahrscheinlich um ein Mehrfaches langsamer als der Messrechner. Was Obsidian tatsächlich schützt, ist das Sicherheitsnetz: vor dem Zeichnen wird eine Marke geschrieben, ein Wächter bemerkt ein eingefrorenes Fenster, und ein Block, der Obsidian eingefroren hat, wartet beim nächsten Mal auf einen Klick. Es fängt kein Einfrieren unter etwa einer Sekunde und keines, das spät beginnt; ein Schalter in den Einstellungen schaltet das automatische Zeichnen in Notizen ab. Mit `![[name.svg]]` eingebettete SVGs zeichnet Obsidian selbst, sie sind nicht abgedeckt.
- **Die Modellqualität schwankt.** Das Panel zeigt, was für ein Modell gemessen wurde. Fehlt diese Zeile, wurde das Modell nicht gemessen.

## Dokumentation

- [Dokumentation](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md) — hier anfangen, nach Diátaxis gegliedert (englisch).
- [Getting started](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#getting-started) — von der Installation bis zum ersten SVG.
- [Troubleshooting](https://github.com/johannes-kaindl/svg-studio/blob/main/docs/README.md#troubleshooting) — etwas klappt nicht? Hier anfangen; am Ende steht, wo es Hilfe gibt.

## Mitwirken

Issues und Pull Requests auf [git.jkaindl.de](https://git.jkaindl.de/jkaindl/svg-studio). Testgetrieben (`npm run gate`: Lint, Typprüfung, Tests, Reinheits- und Bundle-Prüfung). Siehe [`AGENTS.md`](AGENTS.md).

## Lizenz

- **Code:** AGPL-3.0-or-later ([`LICENSE`](LICENSE); Dual-License-Option in [`LICENSING.md`](LICENSING.md)).
- **Doku/Text:** CC BY-SA 4.0 ([`LICENSE-DOCS`](LICENSE-DOCS)).

Copyright © 2026 Johannes Kaindl.
