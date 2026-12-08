// Vereffende HeXML: alleen coördinaten (en gevraagde correcties) veranderen; lijnwerk volgt de punten.
// Gebruik: node test/test_vereffende_hexml.js [lijnwerk-job.xml] [extra-echte-job.xml ...]
//   zonder argumenten: test/fixtures/hexml/revisie_fictief.xml en een kleine job met lijnen en een boog
const V = require("./load.js");
const fs = require("fs");
const path = require("path");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
const strip = (s) => s.replace(/<!-- vereffend:[^>]*-->/, "").replace(/^(\s*<\?xml[^>]*\?>)\s*/, "$1").replace(/-?\d+(?:\.\d+)?/g, "#");
const cg = (xml) => { const o = {}; xml.replace(/<CgPoint\b([^>]*)>([^<]*)<\/CgPoint>/g, (m, a, b) => { o[/name="([^"]*)"/.exec(a)[1]] = b.trim().split(/\s+/).map(Number); return m; }); return o; };

// 1. lijnwerk-job met een bekende verschuiving per punt
const LW = process.argv[2] || path.join(__dirname, "fixtures", "hexml", "lijnwerk_fictief.xml");
if (!fs.existsSync(LW)) {
  fs.writeFileSync(LW, `<?xml version="1.0" encoding="UTF-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" version="1.2">
<CgPoints>
<CgPoint name="P1" code="2001" role="measured">440000.000 150000.000 1.000</CgPoint>
<CgPoint name="P2" code="2001" role="measured">440010.000 150000.000 1.100</CgPoint>
<CgPoint name="P3" code="2001" role="measured">440010.000 150010.000 1.200</CgPoint>
<CgPoint name="P3@12" oID="P3" code="2001" role="measured">440010.001 150010.001 1.201</CgPoint>
<CgPoint name="P4" code="300" role="measured">440005.000 150005.000 1.300</CgPoint>
</CgPoints>
<PlanFeatures><PlanFeature name="2001_1"><CoordGeom><Line><Start pntRef="P1">440000.000 150000.000 1.000</Start><End pntRef="P2">440010.000 150000.000 1.100</End></Line>
<Curve rot="ccw"><Start pntRef="P2">440010.000 150000.000 1.100</Start><Center>440010.000 150005.000</Center><End pntRef="P3">440010.000 150010.000 1.200</End></Curve>
<IrregularLine><PntList3D>440000.000 150000.000 1.000 440005.000 150005.000 1.300</PntList3D></IrregularLine></CoordGeom></PlanFeature></PlanFeatures>
<HexagonLandXML xmlns="http://xml.hexagon.com/schema/HeXML-2.1"><Point uniqueID="P1"><Coordinates><Local><Grid e="150000.000000" n="440000.000000" hghtE="1.040000" hghthO="1.000000"/></Local></Coordinates><PointCode code="2001"/></Point></HexagonLandXML>
</LandXML>
`);
}
const lw = fs.readFileSync(LW, "utf8");
const old = cg(lw);
const sh = { dN: -0.02, dE: 0.01, dH: 0.005 };
const coords = {};
for (const [n, c] of Object.entries(old)) { const b = n.split("@")[0]; if (!coords[b]) coords[b] = { y: c[0] + sh.dN, x: c[1] + sh.dE, H: c[2] + sh.dH }; }
const r1 = V.vereffendeHexml(lw, coords, { label: "test" });
ok(strip(r1.xml) === strip(lw), "lijnwerk-job: buiten de getallen is het bestand teken voor teken gelijk");
const neu = cg(r1.xml);
ok(Object.entries(neu).every(([n, c]) => { const t = coords[n.split("@")[0]]; return Math.abs(c[0] - t.y) < 6e-4 && Math.abs(c[1] - t.x) < 6e-4 && Math.abs(c[2] - t.H) < 6e-4; }), `alle ${Object.keys(neu).length} punten (ook triplets) op de vereffende coördinaat`);
let se = true;
r1.xml.replace(/<(Start|End) pntRef="([^"]*)">([^<]*)</g, (m, t, ref, b) => { const v = b.trim().split(/\s+/).map(Number), c = neu[ref]; if (!c || v.some((x, i) => Math.abs(x - c[i]) > 1e-9)) se = false; return m; });
ok(se, "begin- en eindpunten van lijnen en bogen = hun punt");
const cOld = (/<Center>([^<]*)</.exec(lw) || [])[1], cNew = (/<Center>([^<]*)</.exec(r1.xml) || [])[1];
if (cOld) { const a = cOld.trim().split(/\s+/).map(Number), b = cNew.trim().split(/\s+/).map(Number); ok(Math.abs(b[0] - a[0] - sh.dN) < 1e-6 && Math.abs(b[1] - a[1] - sh.dE) < 1e-6, "middelpunt boog schuift mee"); }
const pl = (/<PntList3D>([^<]*)</.exec(r1.xml) || [])[1];
if (pl) { const v = pl.trim().split(/\s+/).map(Number), a = (/<PntList3D>([^<]*)</.exec(lw))[1].trim().split(/\s+/).map(Number); ok(v.every((x, i) => Math.abs(x - a[i] - [sh.dN, sh.dE, sh.dH][i % 3]) < 1e-6), "puntlijst van lijnwerk schuift mee"); }
const g = /<Grid e="([^"]*)" n="([^"]*)" hghtE="([^"]*)" hghthO="([^"]*)"/.exec(r1.xml);
if (g && /uniqueID="P1"/.test(lw)) ok(Math.abs(+g[1] - coords.P1.x) < 1e-6 && Math.abs(+g[2] - coords.P1.y) < 1e-6 && Math.abs(+g[4] - coords.P1.H) < 1e-6 && Math.abs(+g[3] - 1.045) < 1e-6, "HeXML-grid (e, n, hoogtes) bijgewerkt");
ok(/^<\?xml[^>]*\?>\n<!-- vereffend: \d+ van \d+ punten aangepast · test -->/.test(r1.xml), "commentaar 'vereffend' bovenin");
// correcties: puntnummer en code
if (old.P1 && old.P4) {
  const r2 = V.vereffendeHexml(lw, { ...coords, P1X: coords.P1 }, { renames: new Map([["P1", "P1X"]]), codes: { P4: "301" } });
  ok(/<CgPoint name="P1X"/.test(r2.xml) && /pntRef="P1X"/.test(r2.xml) && /uniqueID="P1X"/.test(r2.xml) && !/"P1"/.test(r2.xml), "hernoemd punt overal hernoemd (punt, lijn, HeXML-blok)");
  ok(/<CgPoint name="P4" code="301"/.test(r2.xml), "gecorrigeerde code doorgevoerd");
}

// 2. echte vereffening: revisie (en eventueel extra jobs). Opnieuw inlezen geeft dezelfde uitkomst.
const jobs = [path.join(__dirname, "fixtures", "hexml", "revisie_fictief.xml"), ...process.argv.slice(3)];
for (const f of jobs) {
  const name = path.basename(f);
  // GNSS-hoogtes meenemen: dan ligt de datum vast en hangt de uitkomst niet af van de benaderde coördinaten in het bestand
  const run = (text) => { const p = new V.Project(V.TRANS); p.stages.push(Object.assign(V.newStage("S"), { sources: [{ id: name + text.length, name, kind: "hexml", tag: "J", text, options: {} }], gnss_heights: "gebruiken" })); return p.run()[0]; };
  const text = fs.readFileSync(f, "utf8");
  const R = run(text);
  if (R.error) { ok(false, `${name}: ${R.error}`); continue; }
  const res = V.vereffendeHexml(text, R.coords, {});
  const c = cg(res.xml);
  let maxd = 0, n = 0;
  for (const [nm, v] of Object.entries(c)) { const t = R.coords[nm.split("@")[0]]; if (!t || !("x" in t)) continue; n++; maxd = Math.max(maxd, Math.abs(v[0] - t.y), Math.abs(v[1] - t.x), "H" in t ? Math.abs(v[2] - t.H) : 0); }
  ok(maxd < 1e-3, `${name}: ${n} punten = vereffende coördinaat (afronding ${(maxd * 1000).toFixed(3)} mm), ${res.changed} aangepast, grootste verschuiving ${res.shifts[0] ? (Math.hypot(res.shifts[0].dN, res.shifts[0].dE) * 1000).toFixed(1) + " mm (" + res.shifts[0].punt + ")" : "–"}`);
  ok(strip(res.xml) === strip(text), `${name}: buiten de getallen teken voor teken gelijk`);
  const R2 = run(res.xml);
  let dd = 0;
  for (const [nm, a] of Object.entries(R.coords)) { const b = R2.coords[nm]; if (!b) { dd = Infinity; break; } for (const k of ["x", "y", "H"]) if (k in a) dd = Math.max(dd, Math.abs(a[k] - b[k])); }
  ok(dd < 1e-5, `${name}: vereffende versie opnieuw inlezen geeft dezelfde vereffening (max ${(dd * 1000).toFixed(4)} mm; binnen de iteratietolerantie)`);
}
console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
process.exit(fail ? 1 : 0);
