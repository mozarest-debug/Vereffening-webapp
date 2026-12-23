# Releases maken

Een release komt er vanzelf zodra er een nieuwe map `release/<versie>/` op `main` staat. De workflow `.github/workflows/release.yml` maakt dan de tag en de release, met de bestanden uit die map als bijlagen.

**Waarom zo:** een Claude-sessie mag naar `main` pushen, maar geen tags pushen of releases maken (GitHub geeft dan 403). De workflow doet het met de rechten van GitHub zelf.

## Zo maak je een release (ook vanuit een Claude-chat)
1. Bouw de openbare app: `npm run grids` en dan `python3 tools/build.py` → `dist/Vereffening.html` (zonder voorbeeldproject, zoals V1.4.1).
2. Maak de map `release/V1.4.2/` (de naam is de versie, met hoofdletter V) met:
   - `Vereffening V1.4.2.html` (de gebouwde app, algemene codelijst);
   - eventueel `Handleiding Vereffening V1.4.2.pdf`;
   - `NOTES.md`: de releasetekst (wat er nieuw is, hoe je hem gebruikt).
3. Werk `version` in `package.json` bij, commit en push naar `main`.
4. Controleer op GitHub (Actions → Release) dat de release er staat.

Bestaat de release al, dan doet de workflow niets. Proef zonder iets te maken: Actions → Release → *Run workflow* met "Alleen tonen" aan.

Let op: bestanden per stuk onder de 2 GB (limiet van GitHub); spaties in bestandsnamen worden op GitHub punten.
