// Browsertest: melding als de berekening niet uitkomt, op elk scherm waar anders 'aanvaard' staat.
// Vooraf: python3 tools/build.py. Verzonnen gegevens: benaderde coördinaat van P ligt ruim 1 km verkeerd.
const { chromium } = require("playwright");
const path = require("path");
const URL = "file://" + path.resolve(__dirname, "../dist/Vereffening.html");
const SHOTS = process.env.SHOTS || path.resolve(__dirname, "../shots");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
const tco = "A 0.000* 0.000* 0.000*\nB 100.000* 0.000* 0.000*\nP 900.000 -700.000 0.000\n";
const obs = "TS A P 0 0 S0 70.700 0.001 1.5\nTS B P 0 0 S0 70.700 0.001 1.5\nTS A P 0 0 S0 70.701 0.001 1.5\n";
(async () => {
  require("fs").mkdirSync(SHOTS, { recursive: true });
  const b = await chromium.launch();
  for (const [thema, w] of [["modern", 1280], ["veldwerk-donker", 412]]) {
    const p = await (await b.newContext({ viewport: { width: w, height: 860 } })).newPage();
    const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.addInitScript((t) => localStorage.setItem("vereffening.thema", t), thema);
    await p.goto(URL); await p.waitForTimeout(400);
    const fc = p.waitForEvent("filechooser");
    await p.click('[data-act="pick-files"]');
    await (await fc).setFiles([{ name: "proef.tco", mimeType: "text/plain", buffer: Buffer.from(tco) }, { name: "proef.obs", mimeType: "text/plain", buffer: Buffer.from(obs) }]);
    await p.waitForTimeout(500);
    if (await p.isVisible('[data-act="name-ok"]')) await p.click('[data-act="name-ok"]');
    await p.waitForTimeout(200);
    await p.click('[data-act="recalc"] >> visible=true'); await p.waitForTimeout(900);
    ok(await p.evaluate(() => V.APP.results[0] && V.APP.results[0].r2 && V.APP.results[0].r2.converged === false), `${thema}: berekening komt niet uit`);
    for (const v of ["vereffening", "controles", "export", "stappen"]) {
      const nav = p.locator(`.nav [data-v="${v}"], .crumb [data-v="${v}"]`).first();
      if (!(await nav.count())) { console.log("     geen knop voor", v); continue; }
      await nav.click(); await p.waitForTimeout(300);
      const t = await p.textContent("#app");
      ok(/komt niet uit/i.test(t), `${thema}: melding op scherm ${v}`);
      if (v !== "controles") ok(!/aanvaard/i.test(t), `${thema}: nergens 'aanvaard' op ${v}`);
      await p.screenshot({ path: `${SHOTS}/conv_${thema}_${v}.png` });
    }
    ok(!errs.length, `${thema}: geen fouten in de console ${errs.join(" | ")}`);
  }
  await b.close();
  console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
  process.exit(fail ? 1 : 0);
})();
