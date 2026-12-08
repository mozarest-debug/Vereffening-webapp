# Grondslag exporteren uit een Captivate-job met revisie

Meet je tijdens een revisiemeting ook je grondslag in, dan staat alles in één job. Er zijn twee manieren om alleen de grondslag in de vereffening te krijgen:

| | Waar | Wat je krijgt |
|---|---|---|
| **A. Stylesheet** `Grondslag_HeXML_export_V1.xsl` | op het instrument (Captivate) | een klein HeXML-bestand met alleen de grondslag en alle waarnemingen daarnaar |
| **B. Filter in de app** | Vereffening-webapp, bij het bestand: *Inlezen → alleen grondslag* | de gewone HeXML-export van de hele job; de app laat de revisie weg |

Beide gebruiken dezelfde regels en geven hetzelfde netwerk (getest, zie `test/test_grondslag.js`).

## Wat telt als grondslag?

Een punt is grondslag als het aan **één** van deze regels voldoet:

1. het is een **opstelpunt** (ook een vrije opstelling);
2. het is gebruikt als **aansluitpunt** van een opstelling (vrije opstelling, bekend achterwaarts punt, controle);
3. de **puntcode** is een grondslagcode: standaard `900 906 907 908 909 910 911` (NAP, opstelplaats, grondslagpunt, meetpunt, meetsticker, meetspijker, waterpaspunt);
4. de **naam begint met** een opgegeven prefix (standaard uit);
5. het is gemeten vanuit **twee of meer opstellingen** (standaard uit).

Van elk grondslagpunt komen **alle** metingen mee, ook een gewone meting vanuit een revisie-opstelling (de controle op je grondslag). Metingen naar detailpunten, lijnen en vlakken vallen weg. Een GNSS-referentiestation (RTK-basis) blijft staan.

Gebruik je code 908 (meetpunt) ook voor revisie-hoogtepunten, haal hem dan uit de codes; anders komen die punten mee in de export.

## A. Stylesheet op de Captivate

**Eenmalig laden**
1. Zet `Grondslag_HeXML_export_V1.xsl` op een SD-kaart of USB-stick in de map `\CONVERT`.
2. Captivate: *Instellingen › Tools › Gebruikersobjecten overzetten*, object *XSL-stylesheets*, van SD/USB naar intern geheugen.
   Op de CC180 (Windows) kan het ook rechtstreeks: kopieer het bestand naar `…\Leica Captivate\Convert`.

**Exporteren**
1. *Jobs & Data › Data exporteren*, export met stylesheet.
2. Kies de job en de stylesheet **Grondslag HeXML V1**.
3. Bestandsnaam eindigt op `.xml`, bijvoorbeeld `IB26079_GRONDSLAG.xml`.

De stylesheet gebruikt geen JScript en werkt dus op Captivate voor Windows (CC180) én Linux (CS20). Menunamen kunnen per versie iets verschillen.

**Instellingen** staan bovenin het bestand (openen met Kladblok):

| Parameter | Standaard | Betekenis |
|---|---|---|
| `codes` | `900 906 907 908 909 910 911` | grondslagcodes, gescheiden door spaties |
| `prefixen` | leeg | begin van puntnamen die grondslag zijn, bijv. `GS GP` |
| `minOpstellingen` | `0` | `2` = ook elk punt dat vanuit twee of meer opstellingen gemeten is |
| `codelijst` | `ja` | `nee` laat de codelijst van de job weg (kleiner bestand) |

Het resultaat is een gewone Captivate-HeXML. De app herkent het en toont het label **grondslag-export**.

## B. Filter in de app

1. Exporteer de job als HeXML (de gewone XML-export van Captivate) en sleep het bestand in de app.
2. Na *Herberekenen* staat bij het bestand hoeveel punten op revisie lijken.
3. Zet *Inlezen* op **alleen grondslag**. Pas zo nodig de grondslagcodes, het naambegin of *Ook punten uit ≥ 2 opstellingen* aan en druk op *Herberekenen*.
4. De samenvatting en de rekenlog noemen welke revisiepunten zijn weggelaten. Het ingelezen bestand zelf blijft ongewijzigd.

## En DBX?

DBX is de eigen database van Captivate: een job is een map in `\DBX\` met meerdere binaire bestanden (een `.xcf`-indexbestand en `.X..`-bestanden).

- **Exporteren:** *Instellingen › Tools › Gebruikersobjecten overzetten*, object *Jobs*, van intern geheugen naar SD-kaart/USB. De job staat daarna in de map `\DBX` op de kaart. Kopieer de hele jobmap, niet één bestand.
- **Inlezen:** in Leica Infinity (importeren) of terug in Captivate (dezelfde functie, andersom). Andere programma's (Civil 3D, Carlson, MicroSurvey, StarNet) lezen DBX alleen via Leica-software of Leica-bibliotheken voor Windows.
- **In de Vereffening-webapp:** niet. Het DBX-formaat is niet gepubliceerd en er is geen openbare beschrijving of lezer. Een zelf nagebouwde lezer zou onbetrouwbaar zijn, zeker voor ruwe total-station-metingen.

Advies: bewaar de DBX-map als back-up van de job, en gebruik voor de vereffening de HeXML (A of B). Heb je alleen een DBX, zet de job dan terug op een Captivate en exporteer hem daar, of lees hem in Infinity in en exporteer daar LandXML. Controleer bij die laatste route of de ruwe waarnemingen in het bestand zitten (niet getest).
