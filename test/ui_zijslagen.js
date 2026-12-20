// Browsertest: grote revisiejob (veel zijslagen) rekent snel, ook 'Vrij', en de app blijft niet hangen bij het openen.
// Gebruik: node test/ui_zijslagen.js pad/naar/revisie.xml   (maak er een met: N=2000 node tools/make_grondslag_test.js)
const { chromium } = require("playwright");
const path = require("path");
const fs = require("fs");
const URL = "file://" + path.resolve(__dirname, "../dist/Vereffening.html");
const FILE = process.argv[2];
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(URL); await p.waitForTimeout(400);
  const fc = p.waitForEvent("filechooser");
  await p.click('[data-act="pick-files"]');
  await (await fc).setFiles({ name: path.basename(FILE), mimeType: "text/xml", buffer: fs.readFileSync(FILE) });
  await p.waitForTimeout(400);
  if (await p.isVisible('[data-act="modal-close"]')) await p.click('[data-act="modal-close"]');
  const n = await p.evaluate(() => { const st = V.APP.state.stages[0]; st.gnss_heights = "controle"; return st.sources.length; });
  ok(n === 1, "revisiejob ingeladen");
  const t0 = Date.now();
  await p.click('.projbox [data-act="recalc"]');
  await p.waitForFunction(() => V.APP.results.length === 1, null, { timeout: 120000 });
  const ms = Date.now() - t0;
  const info = await p.evaluate(() => { const R = V.APP.results[0]; return { err: R.error, n: Object.keys(R.coords).length, z2: R.r2 && R.r2.side_shots, z1: R.r1 && R.r1.side_shots }; });
  ok(!info.err && info.n > 1000, `berekend: ${info.n} punten, zijslagen 2D ${info.z2} / 1D ${info.z1}, ${ms} ms`);
  ok(ms < 15000, "binnen 15 s in de browser");
  for (const v of ["vereffening", "punten", "export"]) {
    const t = Date.now();
    await p.evaluate((x) => { V.APP.UI.view = "stap"; V.APP.UI.stage = 0; V.APP.UI.tab = x; V.APP.render(); }, v);
    ok(Date.now() - t < 5000, `scherm ${v} in ${Date.now() - t} ms`);
  }
  await p.evaluate(() => { V.APP.UI.tab = "vereffening"; V.APP.render(); });
  const t1 = Date.now();
  await p.click('[data-act="phase"][data-v="vrij"]');
  ok(Date.now() - t1 < 10000 && await p.isVisible(".kpis"), `vrije vereffening in ${Date.now() - t1} ms`);
  // vastgelopen berekening: vlag blijft staan → bij openen niet automatisch rekenen
  await p.evaluate(() => localStorage.setItem("vereffening.rekenen", String(Date.now())));
  await p.reload(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => V.APP.results.length === 0), "na vastlopen: bij openen niet automatisch gerekend");
  ok(await p.isVisible(".stalebar") && /niet afgerond/.test(await p.textContent(".stalebar")), "melding 'vorige berekening niet afgerond' met knop Herberekenen");
  ok(await p.evaluate(() => localStorage.getItem("vereffening.rekenen") === null), "vlag opgeruimd");
  await p.reload(); await p.waitForTimeout(3000);
  ok(await p.evaluate(() => V.APP.results.length === 1), "daarna weer normaal: rekent bij openen");
  ok(!errs.length, "geen fouten" + (errs.length ? ": " + errs.join(" | ") : ""));
  await b.close();
  console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
  process.exit(fail ? 1 : 0);
})();
