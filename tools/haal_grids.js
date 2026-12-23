// Haalt dist/grids.js (en de map demo/ met het voorbeeldproject) uit een al gebouwde Vereffening.html.
// Zo kun je testen en bouwen zonder de gridbestanden van NSGI zelf te downloaden; ze horen niet los in de repository.
//
// Gebruik: node tools/haal_grids.js [pad/naar/Vereffening.html]
// Zonder pad: eerst de nieuwste app in release/, anders de bijlage van release V1.4.1 op GitHub.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const R = path.join(__dirname, "..");
const URL_ = "https://github.com/mozarest-debug/Vereffening-webapp/releases/download/V1.4.1/Vereffening.V1.4.1.html";
const SHA = "14738a2b9bcd5cbb855c1441ea034731072165296e87ef523a0f370b4b56964b"; // rdcorr2018 + nlgeo2018; wijzigt alleen bij nieuwe grids van NSGI

function nieuwsteRelease() {
  const d = path.join(R, "release");
  const dirs = fs.readdirSync(d).filter((n) => /^V\d/.test(n)).sort((a, b) => b.localeCompare(a, "nl", { numeric: true }));
  for (const n of dirs) { const f = fs.readdirSync(path.join(d, n)).find((x) => /\.html$/.test(x)); if (f) return path.join(d, n, f); }
  return null;
}
(async () => {
  const file = process.argv[2] || nieuwsteRelease();
  let html;
  if (file) html = fs.readFileSync(file, "utf8");
  else {
    const r = await fetch(URL_).catch((e) => ({ ok: false, status: e.message }));
    if (!r.ok) throw new Error(`Downloaden lukt niet (${r.status}). Geef zelf het pad op naar een Vereffening.html (staat bij Releases op GitHub).`);
    html = await r.text();
  }
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const grids = scripts.find((s) => s.includes("V.GRIDDATA="));
  if (!grids) throw new Error("Geen correctiegrids gevonden in dit bestand.");
  // controle op de gridwaarden zelf (niet op de tekst eromheen)
  const G = JSON.parse(grids.slice(grids.indexOf("V.GRIDDATA=") + 11).trim().replace(/;$/, ""));
  const sha = crypto.createHash("sha256").update([...G.rdcorr.b64, ...G.nlgeo.b64].join("|")).digest("hex");
  if (sha !== SHA) throw new Error(`De correctiegrids wijken af van de bekende versie; niet gebruikt (${sha}).`);
  fs.writeFileSync(path.join(R, "dist", "grids.js"), grids.trim() + "\n");
  console.log("dist/grids.js gemaakt uit", file || URL_);
  const demo = scripts.find((s) => s.includes("V.DEMO="));
  if (!demo) return;
  const D = JSON.parse(demo.slice(demo.indexOf("V.DEMO=") + 7).trim().replace(/;$/, ""));
  fs.mkdirSync(path.join(R, "demo"), { recursive: true });
  for (const [k, f] of [["nap", "NAP_peilmerken.csv"], ["wp", "waterpassing_DNA.GSI"], ["gnss", "gnss_statisch.xml"], ["tps", "total_station.xml"]]) fs.writeFileSync(path.join(R, "demo", f), D[k], "latin1");
  console.log("demo/ gemaakt (voorbeeldproject)");
})().catch((e) => { console.error(e.message); process.exit(1); });
