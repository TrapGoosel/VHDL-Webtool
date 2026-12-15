# HKA - Labor Digitaltechnik (VHDL-Webtool)

Browserbasierte VHDL-2008- und Xilinx-7-Series-Entwicklungsumgebung mit Multi-File-Simulator, interaktivem RTL-Schaltplan, Zustandsautomaten-Ansicht, virtuellem FPGA-Board (Cmod A7-15T `xc7a15tcpg236-1`, Basys 3, Nexys A7), XDC-Constraints, Testbench-Ausführung, Wahrheitstabellen-Tester, Übungsaufgaben und Waveform-Analysator.

Alle Berechnungen (Lexing, Parsing, Elaborierung, Simulation und Synthese-Visualisierung) laufen vollständig clientseitig im Browser ohne Backend oder Server-Installation.

**Live-Anwendung:** [https://trapgoosel.github.io/VHDL-Webtool/](https://trapgoosel.github.io/VHDL-Webtool/)

---

## Über dieses Projekt

Diese Entwicklungsumgebung wurde komplett mit Gemini gecoded. Mich hat es gestört, dass es für VHDL-Dateien nur so halbherzige Möglichkeiten gab, diese gescheit zu simulieren und vorab zu testen, wenn man sich nicht gleich die über 100 GB große Vivado-Version herunterladen möchte. Deswegen habe ich mich hingesetzt und dieses Projekt gestartet.

Ich selbst habe keine große Ahnung von VHDL und generell vom Programmieren von Websites, daher ist alles KI-generiert. Trotzdem funktioniert nach vielen Tests alles zuverlässig und genau so, wie es im Labor gebraucht wird.

Mit sämtlichen Dateien in diesem Repository darf jeder machen, was er möchte: kopieren, verändern, weitergeben, selbst hosten oder in eigene Projekte übernehmen, ohne jede Einschränkung (siehe auch [LICENSE](LICENSE)).

---

## Funktionsumfang

- **VHDL-2008 & Xilinx 7-Series:** Unterstützung für `entity` / `architecture` / `package`, `generic map`, `port map`, `for ... generate`, `if ... generate`, `process`, Zustandsautomaten (`enum`), `std_logic_vector` und `numeric_std`.
- **Vivado-orientierter Projekt-Explorer:** Übersicht nach **Design Sources** (`.vhd`), **Constraints** (`.xdc`) und **Simulation Sources** (`_tb.vhd`) inklusive **Add Sources**-Assistent zur Port-Definition und Code-Vorschau.
- **Editor, Autocomplete, Formatter & Vivado-Linter:** CodeMirror-6-Editor mit Live-Diagnose, Syntax-Highlighting, Kontext-Vervollständigung (VHDL-2008 & XDC), Auto-Formatter (`Shift + Alt + F`), `Strg + S` Schnellspeichern sowie Vivado-Anfänger-Linter (Warnungen bei unbeabsichtigten Latches, fehlenden Signalen in der Sensitivitätsliste inkl. `process(all)`-Hinweis und Bitbreiten-Konflikten).
- **RTL-Schaltplan & LUT-Wahrheitstabellen:**
  - Umschaltbar zwischen **Xilinx 7-Series** (`LUT`, `FDRE`, `LDCE`, `CARRY4`, `INV`) und **Generic RTL**.
  - Anklickbare LUT-Blöcke öffnen die vollständige Wahrheitstabelle (`INIT` in Hex/Dezimal) inklusive Hervorhebung des aktuell anliegenden Eingangszustands.
  - Hierarchie-Drill-Down in Untermodule, Anzeige des kritischen Pfads, Sprungbrücken an Leitungskreuzungen, Vollnetz-Hervorhebung, `SVG`/`PNG`-Export und stufenloses Zoomen/Pannen per Mausrad, Trackpad und Touch.
- **FSM-Ansicht:** Automatische Extraktion und Visualisierung von endlichen Zustandsautomaten inklusive aktuellem Zustand während der Simulation und `SVG`/`PNG`-Export.
- **Virtuelles FPGA-Board & Constraints:** Mapping der Top-Entity-Ports über `.xdc`-Dateien auf Schalter, Taster, LEDs und 7-Segment-Anzeigen (Standard: **Digilent Cmod A7-15T / `xc7a15tcpg236-1`**, optional Basys 3 und Nexys A7), inklusive optionalem **Taster-Prellen** (Bounce-Simulation) und Tastatur-Shortcuts (`0`–`9`, `Space`).
- **Testbench, Waveform-Analysator & Wahrheitstabelle:**
  - Ausführung von VHDL-Testbenches mit `wait for` (auch in `for`- und `while`-Schleifen), `assert` und `report`.
  - Klick auf Meldungen/Fehler in der Konsole springt direkt zum Zeitpunkt in der Waveform; Busse per Klick aufklappbar, `HEX`/`BIN`/`DEC` pro Signal umschaltbar und zweiter Messcursor (`T1`/`T2`, `Δt`) per `Shift + Klick`.
  - Automatischer **Wahrheitstabellen-Tester** für kombinatorische Schaltungen (bis 8 Eingangs-Bits) mit direkter Übernahme per Klick und Markdown-Export.
- **Übungsaufgaben & Handbuch (Guide):** 5 praxisnahe Laboraufgaben mit automatischer Testfall-Prüfung, Hinweisen und Musterlösung sowie ein integrierter **Guide** auf Startseite und im Editor.
- **Export, Drag & Drop & Teilen ohne Server:** Import per Drag & Drop (`.vhd`, `.xdc`, `.json`) inkl. Lösch-Undo sowie Export als `SVG`, `PNG`, `.vcd`, `JSON`, fertige Vivado-Ordnerstruktur als `.zip` (`src/`, `constraints/`, `sim/`) und **Teilen per Link** über den URL-Hash.
- **Frei anpassbares Layout:** Seitenleiste, Editor, Visualisierung und Waveform lassen sich per Drag-Handle in der Größe anpassen oder einzeln ein- und ausklappen.

---

## Integrierte Beispielprojekte

Auf der Startseite stehen fünf direkt ladbare Beispielprojekte zur Verfügung:

| Projekt | Umfang | Beschreibung |
| :--- | :--- | :--- |
| **Ampelsteuerung (Multi-File)** | 4 Design, 1 XDC, 1 Testbench | Taktteiler, Steuer-FSM, 7-Segment-Decoder und Top-Level |
| **8-Bit Mini-CPU & ALU** | 4 Design, 1 XDC, 1 Testbench | Package, ALU, Registerfile und Control-FSM |
| **BCD Zähler & 7-Segment** | 3 Design, 1 XDC | Kaskadierter 2-stelliger BCD-Zähler (`00..99`) |
| **RapidRTL Snippet-Modus** | 1 Design | Kompakte Zuweisungen ohne Entity/Architecture-Boilerplate |
| **4-Bit Latch-Addierer (HKA Labor)** | 5 Design, 1 XDC, 1 Testbench | Halfadder, Fulladder, 4-Bit-Addierer und Latch mit Cmod-A7-15T-XDC |

---

## Schnellstart im Browser

1. [https://trapgoosel.github.io/VHDL-Webtool/](https://trapgoosel.github.io/VHDL-Webtool/) öffnen.
2. Auf dem Start-Dashboard ein **neues Projekt erstellen**, ein **Beispielprojekt laden** oder lokale `.vhd`-, `.xdc`- bzw. `.json`-Dateien importieren.
3. Über die obere Werkzeugleiste den Takt manuell schrittweise ausführen (**Halbtakt**, **1 Takt**, **Start**, **+20**) oder Eingangspins direkt im Schaltplan bzw. auf dem virtuellen Board schalten.
4. Eine vorhandene Testbench über **Run** (in *Simulation Sources*) oder **TB Run** starten, um `report`/`assert`-Ausgaben unter **Signale & Konsole** und den Zeitverlauf im **Waveform-Analysator** zu prüfen.

---

## Hinweise zu Testbenches

- Verzögerungen im Stimulus-Prozess werden mit `wait for <zeit> ns;` (z. B. `wait for 10 ns;`) angegeben; ein abschließendes `wait;` beendet den Stimulus-Lauf.
- Signalvergleiche sollten auf den Testbench-Signalen (z. B. `s_summand`, `s_carry`) stattfinden, die per `port map` mit der *Unit Under Test* (`uut`) verbunden sind.
- Fehlende `for`-Angaben bei `wait` sowie nicht deklarierte Signalnamen werden im Diagnosebereich und in der Simulations-Konsole als Warnung gemeldet.

---

## Lokale Entwicklung & Hosting (GitHub Pages)

```bash
npm install      # Abhängigkeiten installieren
npm run dev      # Lokalen Entwicklungsserver starten
npm test         # Unit-Tests (Vitest) ausführen
npm run build    # TypeScript-Prüfung und Produktions-Build nach dist/
```

Die Auslieferung über GitHub Pages erfolgt wahlweise automatisch über den Workflow in [.github/workflows/deploy.yml](.github/workflows/deploy.yml) (**Settings -> Pages -> Source: GitHub Actions**) oder direkt aus dem vorbereiteten [docs/](docs/)-Ordner (**Branch: `main`**, Ordner **`/docs`**).

---

## Lizenz

Dieses Projekt steht unter **The Unlicense** (Public Domain, siehe [LICENSE](LICENSE)). Du darfst mit allen Dateien machen, was du willst (nutzen, kopieren, anpassen, neu veröffentlichen oder kommerziell verwenden), ohne Rückfragen oder Verpflichtungen, allerdings auch ohne Gewährleistung.
