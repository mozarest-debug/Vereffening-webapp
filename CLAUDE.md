# Vereffening webapp – uitleg voor Claude

Offline webapp (één HTML-bestand) die grondslagnetwerken vereffent. De eigenaar is Jan, landmeter en geen programmeur: leg keuzes uit in gewoon Nederlands en neem technische beslissingen zelf.

- **Werkwijze en geschiedenis** staan in het privé-archief `mozarest-debug/claude-archief`: lees daar `WERKWIJZE-CLAUDE.md` en `projecten/vereffening-grondslag-meting/` (README en besluiten.md). Geen toegang? Zeg dat meteen.
- **Deze repository is openbaar.** Nooit echte meetdata, bedrijfscodelijsten, het voorbeeldproject (`demo/`) of losse NSGI-grids committen.

## Aan de slag
```
npm install
npm run grids     # maakt dist/grids.js uit de laatste gebouwde app; niet zelf bij NSGI downloaden
npm test          # moet slagen vóór en na elke wijziging
python3 tools/build.py    # → dist/Vereffening.html
```
Is downloaden geblokkeerd, geef dan een pad mee: `node tools/haal_grids.js "pad/naar/Vereffening.html"`. In het archief staan gebouwde versies; die van v1.2 bevat ook het voorbeeldproject.

## Regels voor de rekenkern (`src/math.js`, `src/core.js`, `src/project.js`)
- Een optimalisatie mag de uitkomst niet veranderen. Reken de echte jobs uit het archief door met de oude en de nieuwe versie en vergelijk alles: coördinaten, σ, toetsen, data snooping en rekenlog. Script: `regressie.js` in de gespreksmap `2026-12-23-code-nalopen-claude-code`.
- De F-toets ziet niet of een berekening is uitgekomen (hij rekent met gelineariseerde verbeteringen). Daarom geeft `adjust2d` ook `converged`; `F_ok` is dan altijd `false`.
- Data snooping gaat door als een tussenronde niet uitkomt. Dat is expres: vaak is de grootste uitschieter de oorzaak (dubbel gebruikt puntnummer) en komt het daarna wel uit.
- Σ over het profiel (`M.profile`): nullen vóór het eerste element worden overgeslagen; dat verandert geen bit aan de uitkomst.

## Wijzigen en uitbrengen
- Werk in een branch met een pull request. Het versienummer staat in `src/app.js` (`VERSION`) en `package.json`.
- Uitbrengen: zie `release/README.md` (map `release/V<versie>/` op `main`).
- Schermwijzigingen in de bestaande stijl (`.msg`, `.kpi`, `.badge`, CSS-variabelen) en bekeken in minstens Modern en Veldwerk donker.
