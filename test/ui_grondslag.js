// Browsertest: HeXML met revisie inlezen als 'alleen grondslag', en de uitvoer van de stylesheet herkennen.
// Vooraf: python3 tools/build.py en node tools/make_grondslag_test.js. CHROME=pad/naar/chrome is optioneel.
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const URL = "file://" + path.resolve(__dirname, "../dist/Vereffening.html");
const SHOTS = process.env.SHOTS || path.resolve(__dirname, "../shots");
const FX = path.join(__dirname, "fixtures", "hexml", "revisie_fictief.xml");
const XSL = path.join(__dirname, "..", "captivate", "Grondslag_HeXML_export_V1.xsl");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  p.on("dialog", (d) => d.accept());
  await p.goto(URL); await p.waitForTimeout(400);
  await p.click('[data-act="demo"]'); await p.waitForTimeout(1500);
  await p.click('[data-act="new-project"]'); await p.waitForTimeout(200);
  if (await p.isVisible(".modal")) { await p.click('.modal [data-act="modal-close"]'); await p.waitForTimeout(150); }
  await p.evaluate(() => { V.APP.state.nameAsked = true; });
  const add = async (name, text) => {
    const fc = p.waitForEvent("filechooser");
    await p.click('[data-act="pick-files"]');
    await (await fc).setFiles({ name, mimeType: "text/xml", buffer: Buffer.from(text) });
    await p.waitForTimeout(400);
    if (await p.isVisible(".modal")) { await p.click('.modal [data-act="modal-close"]'); await p.waitForTimeout(150); }
  };
  const recalc = async () => { await p.click('.projbox [data-act="recalc"]'); await p.waitForTimeout(1200); };
  await add("IB26001_revisie.xml", fs.readFileSync(FX, "utf8"));
  await recalc();
  await p.click('.nav [data-v="bestanden"]').catch(() => {}); await p.waitForTimeout(300);
  ok(await p.isVisible('select[data-k="grondslag"]'), "HeXML-bestand heeft de keuze Inlezen");
  ok(/8 punten lijken revisie/.test(await p.textContent(".srccard")), "melding: 8 punten lijken revisie");
  ok(await p.evaluate(() => "7001" in V.APP.results[0].coords), "zonder filter zit detailpunt 7001 in de uitkomst");

  await p.selectOption('select[data-k="grondslag"]', "1"); await p.waitForTimeout(300);
  ok(await p.isVisible('input[data-k="gscodes"]'), "grondslagcodes zichtbaar na 'alleen grondslag'");
  ok((await p.inputValue('input[data-k="gscodes"]')) === "900 906 907 909 910 911", "standaard grondslagcodes ingevuld");
  ok(await p.evaluate(() => V.APP.UI.pending.length === 1), "keuze wacht op Herberekenen");
  await recalc();
  ok(await p.evaluate(() => !("7001" in V.APP.results[0].coords) && "gs-0101" in V.APP.results[0].coords), "na herberekenen: alleen grondslag");
  ok(/alleen grondslag: 9 revisiepunten/.test(await p.textContent(".srccard")), "samenvatting noemt de weggelaten revisie");
  for (const th of ["modern", "classic", "veldwerk", "veldwerk-donker"]) {
    await p.evaluate((t) => { document.documentElement.dataset.theme = t; }, th);
    await p.waitForTimeout(150);
    await p.locator(".srccard").first().screenshot({ path: `${SHOTS}/grondslag_bron_${th}.png` });
    if (th === "modern") await p.screenshot({ path: `${SHOTS}/grondslag_bestanden_${th}.png` });
  }
  await p.evaluate(() => { document.documentElement.dataset.theme = "modern"; });

  // gsmin + code 908
  await p.check('input[data-k="gsmin"]'); await p.fill('input[data-k="gscodes"]', "900 906 907 908 909 910 911"); await p.press('input[data-k="gscodes"]', "Tab");
  await recalc();
  ok(await p.evaluate(() => "7005" in V.APP.results[0].coords && "7010" in V.APP.results[0].coords), "≥ 2 opstellingen en code 908: 7005 en 7010 doen mee");

  // uitvoer van de stylesheet
  let out = null;
  try { out = execFileSync("python3", ["-c", "import sys\nfrom lxml import etree as ET\nsys.stdout.write(bytes(ET.XSLT(ET.parse(sys.argv[1]))(ET.parse(sys.argv[2]))).decode())", XSL, FX], { encoding: "utf8" }); } catch (e) { console.log("--   stylesheet overgeslagen (python3/lxml)"); }
  if (out) {
    await add("IB26001_GRONDSLAG.xml", out);
    await recalc();
    await p.click('.nav [data-v="bestanden"]').catch(() => {}); await p.waitForTimeout(300);
    ok(await p.isVisible('.srccard >> nth=1 >> text=grondslag-export'), "uitvoer van de stylesheet krijgt het label grondslag-export");
    await p.locator(".srccard").nth(1).screenshot({ path: `${SHOTS}/grondslag_export_modern.png` });
  }
  ok(!errs.length, "geen fouten in de console" + (errs.length ? ": " + errs.join(" | ") : ""));
  await b.close();
  console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
  process.exit(fail ? 1 : 0);
})();
