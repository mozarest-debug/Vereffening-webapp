// Grondslag uit een job met revisie: filter in de app (Inlezen: alleen grondslag) en de
// Captivate-stylesheet captivate/Grondslag_HeXML_export_V1.xsl moeten hetzelfde netwerk geven.
// Vooraf: node tools/make_grondslag_test.js. De stylesheet-test draait met python3 + lxml (anders overgeslagen).
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const V = require("./load.js");
const FX = path.join(__dirname, "fixtures", "hexml", "revisie_fictief.xml");
const XSL = path.join(__dirname, "..", "captivate", "Grondslag_HeXML_export_V1.xsl");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
const S = V.defaultSettings();
const text = fs.readFileSync(FX, "utf8");
const sig = (r) => r.net.obs.map((o) => [o.kind, o.frm, o.to || "", o.ref, JSON.stringify(o.value)].join("|")).sort();
const DETAIL = ["7001", "7002", "7003", "7004", "7005", "7006", "7007"]; // 7010 heeft code 908 = grondslag

// 1. alles inlezen
const all = V.loadHexml(text, V.TRANS, S);
ok(JSON.stringify(all.grondslag.detail) === JSON.stringify(DETAIL), `zonder filter: ${all.grondslag.detail.length} punten herkend als revisie`);
ok(DETAIL.every((n) => n in all.net.points), "zonder filter staan de detailpunten in het netwerk");

// 2. alleen grondslag (standaardregels)
const gs = V.loadHexml(text, V.TRANS, S, { grondslag: true });
ok(JSON.stringify(gs.grondslag.weg) === JSON.stringify([...DETAIL, "7100"].sort()), `filter: weggelaten ${gs.grondslag.weg.join(", ")}`);
ok(!DETAIL.some((n) => n in gs.net.points), "filter: geen detailpunten meer in het netwerk");
ok("7010" in gs.net.points, "filter: punt met code 908 (meetpunt) doet standaard mee");
ok(["gs-0101", "gs-0102", "gs-0103", "gs-0104", "08122026_101500", "08122026_113000"].every((n) => n in gs.net.points), "filter: alle grondslagpunten en opstellingen blijven");
ok(gs.net.obs.some((o) => o.kind === "R" && o.frm === "08122026_101500" && o.to === "gs-0103"), "filter: gewone meting naar een grondslagpunt blijft (controle vanuit de revisie-opstelling)");
ok(Object.keys(gs.gnss).sort().join() === "gs-0102,gs-0104", "filter: GNSS-detailpunt weg, GNSS-grondslag blijft");

// 3. extra regels
const g2 = V.loadHexml(text, V.TRANS, S, { grondslag: true, minOpst: 2 });
ok("7005" in g2.net.points && !("7001" in g2.net.points), "≥ 2 opstellingen: dubbel gemeten detailpunt 7005 doet mee");
const g3 = V.loadHexml(text, V.TRANS, S, { grondslag: true, codes: "900 906 907 909 910 911" });
ok(!("7010" in g3.net.points), "code 908 uit de lijst: 7010 valt weg");
const g4 = V.loadHexml(text, V.TRANS, S, { grondslag: true, prefixen: "700" });
ok("7001" in g4.net.points && "7010" in g4.net.points, "prefix 700: 7001…7007 doen mee (7010 via code 908)");
const g5 = V.loadHexml(text, V.TRANS, S, { grondslag: true, codes: "" });
ok(["gs-0101", "gs-0102", "gs-0103", "gs-0104", "08122026_113000"].every((n) => n in g5.net.points), "zonder codes blijven aansluitpunten en opstellingen grondslag");

// 4. stylesheet geeft hetzelfde
let out = null;
try {
  out = execFileSync("python3", ["-c", `
import sys
from lxml import etree as ET
x = ET.XSLT(ET.parse(sys.argv[1]))
sys.stdout.write(bytes(x(ET.parse(sys.argv[2]))).decode("utf-8"))
`, XSL, FX], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
} catch (e) { console.log("--   stylesheet-test overgeslagen (python3 met lxml niet gevonden)"); }
if (out) {
  const st = V.loadHexml(out, V.TRANS, S);
  ok(st.grondslag.export, "stylesheet: uitvoer herkend als grondslag-export");
  ok(JSON.stringify(sig(st)) === JSON.stringify(sig(gs)), `stylesheet: zelfde ${sig(st).length} waarnemingen als het filter in de app`);
  ok(st.grondslag.detail.length === 0, "stylesheet: geen revisie meer in het bestand");
  ok(!/PlanFeature|<Parcel/.test(out), "stylesheet: lijnen en vlakken weg");
  ok(/RefStationId-1/.test(out) && /GPSVector/.test(out), "stylesheet: referentiestation en GNSS-vectoren van de grondslag blijven");
  const sv = V.loadHexml(out, V.TRANS, S, { grondslag: true });
  ok(JSON.stringify(sig(sv)) === JSON.stringify(sig(st)), "stylesheet + filter: niets extra weggelaten");
}

// 5. rekenen in een project
const p = new V.Project(V.TRANS);
const src = { id: "g", name: "revisie_fictief.xml", text, kind: "hexml", tag: "TPS", options: { grondslag: true } };
p.stages.push(Object.assign(V.newStage("Grondslag"), { sources: [src], known: [] }));
const r = p.run()[0];
ok(!r.error, "project rekent met 'alleen grondslag'" + (r.error ? `: ${r.error}` : ""));
if (!r.error) {
  ok(!DETAIL.some((n) => n in r.coords), "project: geen detailpunten in de uitkomst");
  ok(r.log.some((l) => /alleen grondslag: 8 revisiepunten/.test(l)), "project: rekenlog meldt de weggelaten revisie");
}
console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
process.exit(fail ? 1 : 0);
