# HKA - Labor Digitaltechnik (VHDL-Webtool)

Browserbasierte VHDL-2008 & Xilinx 7-Series Web-IDE mit Live-Simulator, RTL-Schaltplan (LUT/FDRE/LDCE/CARRY4 inklusive Wahrheitstabellen), FSM-Zustandsautomat, virtuellem FPGA-Board (Basys 3 / Nexys A7), XDC-Constraints, Testbench-Runner und Waveform-Analyzer.

- **Repository**: https://github.com/TrapGoosel/VHDL-Webtool
- **Live-Seite (nach GitHub-Pages-Aktivierung)**: https://trapgoosel.github.io/VHDL-Webtool/

## Änderungen auf GitHub hochladen (`git push`)

```bash
git add -A
git commit -m "Update VHDL-Webtool"
git push -u origin main
```

Beim ersten Push wird das bereits eingerichtete Remote-Repository `https://github.com/TrapGoosel/VHDL-Webtool.git` verwendet.

## GitHub Pages aktivieren

Im Repository auf GitHub unter **Settings -> Pages** hast du zwei Möglichkeiten:

### Option A (Empfohlen - Automatischer Build über GitHub Actions)
1. Unter **Build and deployment -> Source** die Option **GitHub Actions** wählen.
2. Durch `.github/workflows/deploy.yml` baut GitHub bei jedem Push auf `main` oder `master` automatisch und stellt die Seite unter `https://trapgoosel.github.io/VHDL-Webtool/` bereit.

### Option B (Sofort ohne Build-Pipeline über `/docs`)
1. Unter **Build and deployment -> Source** die Option **Deploy from a branch** wählen.
2. Bei **Branch** `main` und als Ordner **`/docs`** auswählen und mit **Save** bestätigen.
3. Der gebaute Stand liegt inklusive `.nojekyll` bereits im Ordner `docs/`.

## Lokale Entwicklung

```bash
npm install
npm run dev      # Entwicklungsserver starten
npm test         # Unit-Tests (Vitest) ausführen
npm run build    # Produktions-Build nach dist/ erstellen
```
