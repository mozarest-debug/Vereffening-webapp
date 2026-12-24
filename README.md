# Vereffening webapp

Offline webapp voor de vereffening van grondslagnetwerken. De app is één HTML-bestand dat zonder internet in de browser draait, ook op een veldcomputer.

- **Vereffening:** kleinste kwadraten, 2D in RD en 1D in NAP, vrij of aansluitend, met vaste, gewogen of getoetste aansluitpunten. Werkt in stappen (bijvoorbeeld waterpassing → GNSS → total station).
- **Toetsing (Delftse methode):** F-toets, w-toets (GNSS als 2D-bloktoets), MDB, redundantiegetallen, externe betrouwbaarheid, standaardellipsen, data snooping en een voorcontrole op grove fouten met een suggestie voor het juiste puntnummer.
- **Meetcheck (vóór het vereffenen):** vergelijkt elke ruwe meting met alle andere, per standplaats en per punt. Vindt hergebruikte puntnamen, een afgeronde ligging van een NAP-bout, een afwijkende stokhoogte of GNSS-hoogte per bestand en punten die per dag op een andere plek liggen. Doet een voorstel per meting (zonder afstand, zonder richting, alleen hoogte, alleen ligging of uit); er gebeurt niets zonder keuze van de gebruiker.
- **Transformatie:** eigen implementatie van de transformatie tussen ETRS89 en RD/NAP, met de correctiegrids van NSGI. Zelf gecontroleerd met de openbare testpunten, maar niet officieel gevalideerd.
- **Import:**
  - Leica Captivate HeXML/LandXML (total station en GNSS) en Leica GSI8/16 (total station en digitale waterpassing);
  - grondslag uit een job met revisie: bij een HeXML-bestand *Inlezen → alleen grondslag*, of op het instrument de stylesheet `captivate/Grondslag_HeXML_export_V1.xsl` (zie [captivate/LEESMIJ.md](captivate/LEESMIJ.md));
  - Trimble DiNi M5 (`.dat`, digitale waterpassing), Trimble Survey Controller DC (`.dc`, GNSS) en Trimble Access `.job` (total station, **experimenteel**);
  - MOVE3-projecten (`.tco` + `.obs`) en coördinatenlijsten (`.csv`, `.txt`).
- **Export:** vereffende HeXML (kopie van het Captivate-bestand met vereffende coördinaten, voor een eigen stylesheet), CSV/TXT met eigen indeling (kolommen, volgorde, scheidingsteken, decimaalteken, voorinstellingen), XLSX, DXF R12 (netwerkkaart met lagen en ellipsen) en een tekstrapport.
- **Werken:** rekenen gebeurt alleen met de knop **Herberekenen**; wijzigingen worden tot dan verzameld. Codes en puntnummers zijn achteraf voor het hele project te corrigeren (de ingelezen bestanden blijven ongewijzigd). Opslaan en Opslaan als met een eigen map (Chrome/Edge op Windows) of via Downloads.
- **Weergave:** vier stijlen, te kiezen via het logo linksboven: Modern (standaard), Classic, Veldwerk en Veldwerk donker.

Alle berekeningen gebeuren lokaal in de browser. Er worden geen gegevens verstuurd.

> **Geen garantie.** Controleer de uitkomsten zelf voordat je ze gebruikt voor uitzetwerk of voor officiële of contractuele doeleinden. Gebruik bij twijfel gecertificeerde software ter controle.

## Downloaden

De kant-en-klare app staat bij [Releases](../../releases): download `Vereffening.html` en open het in Chrome of Edge. Een nieuwe release maken: zie [`release/README.md`](release/README.md). Bouwen is alleen nodig als je de broncode wilt aanpassen.

## Mappen

```
src/            broncode van de app
  math.js         lineaire algebra en statistiek
  rdnap.js        transformatie ETRS89 ↔ RD/NAP, grid-interpolatie
  core.js         netwerk, 2D/1D-vereffening, toetsing, MDB, ellipsen, voorcontrole
  obs.js          instellingen, reducties, waarnemingen, benaderingen
  hexml.js        import Leica HeXML/LandXML
  gsi.js          import Leica GSI8/16 en coördinatenlijsten
  trimble.js      import Trimble DiNi M5, DC en .job (experimenteel)
  meetcheck.js    controle van de metingen vóór het vereffenen (Meetcheck)
  project.js      stappen, bekende punten, correcties, data snooping, cache, MOVE3-import
  export.js       CSV/TXT, XLSX, DXF, rapport
  app.js          gebruikersinterface
  style.css       opmaak en de vier stijlen
  fonts.css       ingebedde lettertypes Inter en Nunito (OFL, zie licenses/)
licenses/       licentieteksten van de lettertypes
dist/           gebouwde bestanden
  codes.js        algemene codelijst (vervang door je eigen lijst)
captivate/      stylesheet voor Captivate: grondslag exporteren zonder revisie (+ LEESMIJ)
tools/          bouwscripts
  build.py        bundelt alles tot dist/Vereffening.html
  pack_grids.js   zet de correctiegrids om naar dist/grids.js
  haal_grids.js   haalt de grids uit een gebouwde app (zonder zelf te downloaden bij NSGI)
  make_codes.py   zet een eigen Captivate-codelijst om naar dist/codes.js
  make_trimble_tests.js   maakt de fictieve Trimble-testbestanden
  make_grondslag_test.js  maakt een fictieve HeXML met grondslag en revisie
test/           tests
  fixtures/trimble/   fictieve Trimble-testbestanden (.dat, .dc, .csv)
  fixtures/hexml/     fictieve HeXML met grondslag en revisie
  test_trimble.js     test van de Trimble-imports
  test_convergentie.js  melding als de berekening niet uitkomt
  test_rdnap.js       test van de transformatie met de openbare testset
  test_correcties.js  correcties (puntnummer, code) en cache
  test_grondslag.js   alleen grondslag inlezen; vergelijking met de stylesheet
  ui.js, ui3.js, ui_v12.js, ui_grondslag.js   interfacetests (Playwright)
```

## Bouwen

Je hebt Python 3 en Node.js nodig. De app gebruikt geen externe bibliotheken.

1. Download de correctiegrids `rdcorr2018.txt` en `nlgeo2018.txt` bij [NSGI](https://www.nsgi.nl/). Ze zitten niet in de repository.
2. Zet de grids om (de waarden blijven ongewijzigd; alleen het formaat verandert):
   ```
   node tools/pack_grids.js pad/naar/rdcorr2018.txt pad/naar/nlgeo2018.txt
   ```
   Sneller: `npm run grids` haalt dezelfde grids uit de laatste gebouwde app; dan zijn stap 1 en 2 niet nodig.
3. Optioneel: gebruik je eigen Captivate-codelijst in plaats van de algemene lijst:
   ```
   python3 tools/make_codes.py pad/naar/codelijst.xml
   ```
   Je kunt een codelijst ook later in de app laden (Instellingen → Codelijst).
4. Bouw de app:
   ```
   python3 tools/build.py                # zonder voorbeeldproject
   python3 tools/build.py --demo MAP     # met voorbeeldproject
   ```
   Het resultaat is `dist/Vereffening.html`.

## Testen

```
npm install          # eenmalig
npm run grids        # haalt de correctiegrids uit de laatste gebouwde app (dist/grids.js)
npm test             # rekenkern en import
```

Op GitHub draait `npm test` vanzelf bij elke push en pull request (`.github/workflows/test.yml`). `test_correcties.js` heeft het voorbeeldproject nodig (map `demo/`) en wordt anders overgeslagen; het stylesheet-deel van `test_grondslag.js` vereist python3 met lxml.

Los te draaien:

```
node test/test_convergentie.js                                   # melding als de berekening niet uitkomt
node test/test_rdnap.js pad/naar/Z001_ETRS89andRDNAP.txt         # transformatie (openbare testset van NSGI)
node test/test_zijslagen.js BESTAND.xml                         # zijslagen apart rekenen = alles in één matrix
node test/test_vrij_snel.js BESTAND.xml                         # vrij netwerk: snelle Cholesky-route = eigenwaardemethode
npm run test:trimble                                              # Trimble-testbestanden opnieuw maken en testen
npm run test:grondslag                                            # grondslag-testbestand opnieuw maken en testen
npm run test:ui                                                   # interface; vereist een build met --demo
```

De vereffening is daarnaast vergeleken met een Python-referentie-implementatie en met commerciële vereffeningssoftware. Die vergelijkingen gebruiken echte projectgegevens; die zijn niet openbaar en zitten daarom niet in deze repository. Alle testbestanden in deze repository zijn verzonnen.

## Licentie en vermeldingen

De broncode valt onder de [GNU General Public License v3.0 of later](LICENSE). Je mag de software gebruiken, aanpassen en verspreiden. Verspreid je een aangepaste versie, dan moet je de broncode daarvan ook onder de GPL beschikbaar stellen. De software wordt geleverd zonder enige garantie.

Onderdelen van derden en merken staan in [NOTICE.md](NOTICE.md).
