# VEKTOR·13

Ein Kartenduell gegen die KI, gebaut als Web-App fürs Handy. Läuft im Browser, lässt sich auf den Homescreen legen und funktioniert danach auch offline.

## Spielen

Seite im Handy-Browser öffnen, dann:

- **iPhone (Safari):** Teilen → „Zum Home-Bildschirm“
- **Android (Chrome):** Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“

## Regeln in Kurzform

- 13 Felder von A bis K, beide spielen auf dieselbe Leiste.
- Eine Karte darf nur auf ihr eigenes Feld, Joker auf jedes freie.
- Punkte: **7** genau mittig zwischen zwei Karten, **4** zwischen zwei Karten mit ungleichen Abständen, **2** mit Karte nur auf einer Seite, **1** für die erste Karte.
- **Tauschen** kostet 1 Punkt, einmal pro Zug. **Neu ziehen** geht nur, wenn keine Karte passt, und beendet den Zug.
- Ist die Leiste voll, endet die Runde. Nach 1, 3 oder 5 Runden gewinnt die höhere Gesamtpunktzahl.

## Klang

Alle Effektklänge entstehen live im Browser über die Web Audio API, es gibt keine Audiodateien im Repository. Als Hintergrundmusik kannst du im Menü eine eigene Audiodatei von deinem Gerät wählen, am besten MP3. Außerdem gehen M4A/AAC, WAV, AIFF, FLAC, OGG, Opus, WebM sowie die Tonspur von MP4- und MOV-Videos. Was der Browser nicht direkt abspielt, dekodiert die App selbst; AIFF liest sie mit einem eigenen Parser. Kopiergeschützte Dateien (Apple Music, Spotify) gehen nicht. Sie läuft in Schleife und wird nur lokal im Browser (IndexedDB) gespeichert, nicht hochgeladen. Effekte und Musik lassen sich getrennt schalten, im Spiel schaltet das Lautsprecher-Symbol alles stumm. Auf dem iPhone muss der Stummschalter an der Seite aus sein.

## Technik

Reines HTML, CSS und JavaScript, ohne Build-Schritt. Schrift: Rajdhani (SIL Open Font License, siehe `fonts/OFL.txt`), lokal eingebunden. `sw.js` cached alle Dateien für den Offline-Betrieb, `manifest.webmanifest` liefert Name und Icons für die Installation. Spielstand und Statistik liegen im `localStorage` des Geräts.
