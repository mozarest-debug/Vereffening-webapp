// Bouwt een fictieve Captivate-HeXML met grondslag én revisie in één job:
// twee vrije opstellingen op vier grondslagpunten, detailpunten (één vanuit beide opstellingen),
// een lijn, een GNSS-referentiestation, twee GNSS-grondslagpunten en een GNSS-detailpunt.
// Alle punten en coördinaten zijn verzonnen. Vereist dist/grids.js (zie README, Bouwen).
// Gebruik: node tools/make_grondslag_test.js   -> test/fixtures/hexml/revisie_fictief.xml
//         N=2000 node tools/make_grondslag_test.js -> /tmp/revisie_2000.xml (extra fictieve detailpunten, voor test/ui_zijslagen.js)
const V = require("../test/load.js");
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "..", "test", "fixtures", "hexml");
fs.mkdirSync(OUT, { recursive: true });

const RHO = 200 / Math.PI;
// [x, y, H, code]
const P = {
  "gs-0101": [150000.000, 440000.000, 1.200, "907"],
  "gs-0102": [150120.000, 440015.000, 1.350, "907"],
  "gs-0103": [150110.000, 440110.000, 1.280, "909"],
  "gs-0104": [149990.000, 440095.000, 1.150, "910"],
  "08122026_101500": [150040.000, 440040.000, 1.900, ""],
  "08122026_113000": [150085.000, 440070.000, 1.950, ""],
  "7001": [150050.000, 440030.000, 0.950, "2001"],
  "7002": [150060.000, 440032.000, 0.960, "2001"],
  "7003": [150055.000, 440050.000, 0.700, "300"],
  "7004": [150030.000, 440060.000, 1.050, "800"],
  "7005": [150070.000, 440055.000, 0.990, "416"],
  "7006": [150095.000, 440080.000, 1.010, "125"],
  "7007": [150100.000, 440060.000, 0.980, "2001"],
  "7010": [150075.000, 440045.000, 1.000, "908"],
};
const ST = [
  { id: "TPSSetupID_1_1", st: "08122026_101500", ori: 12.3456, t: "2026-12-08T10:15:00.00",
    obs: [["gs-0101", "resection"], ["gs-0102", "resection"], ["gs-0104", "resection"], ["gs-0103", "normal"], ["7001", "normal"], ["7002", "normal"], ["7003", "normal"], ["7004", "normal"], ["7005", "normal"], ["7010", "normal"]] },
  { id: "TPSSetupID_1_2", st: "08122026_113000", ori: 301.2345, t: "2026-12-08T11:30:00.00",
    obs: [["gs-0102", "resection"], ["gs-0103", "resection"], ["gs-0101", "resection"], ["gs-0104", "normal"], ["7005", "normal"], ["7006", "normal"], ["7007", "normal"]] },
];
const NBIG = +process.env.N || 0;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < NBIG; i++) { const nm = "R" + (10000 + i); P[nm] = [150000 + rnd() * 140, 440000 + rnd() * 130, 0.8 + rnd() * 0.5, "2001"]; ST[i % 2].obs.push([nm, "normal"]); }
const GNSS = [["gs-0102", "907"], ["gs-0104", "910"], ["7100", "300"]];
P["7100"] = [150140.000, 440040.000, 0.900, "300"];
P["RTCM-Ref 0001"] = [152000.000, 441000.000, 5.000, ""];

const fx = (v, d = 6) => v.toFixed(d);
let n = 0;
const cg = [], hp = [], survey = [], hsurvey = [];
const ts = (k) => `2026-12-08T10:${String(20 + Math.floor(k / 60)).padStart(2, "0")}:${String(k % 60).padStart(2, "0")}.00`;
function point(name, oid, code, role) {
  const [x, y, H] = P[oid];
  const [lat, lon, h] = V.TRANS.rdnapToEtrs89(x, y, H);
  cg.push(`<CgPoint name="${name}" oID="${oid}"${code ? ` code="${code}" desc="code ${code}"` : ""}${role ? ` role="${role}"` : ""} timeStamp="${ts(n)}">${fx(y)} ${fx(x)} ${fx(H)}</CgPoint>`);
  hp.push(`<Point uniqueID="${name}" class="${role === "control" ? "control" : role === "reference" ? "reference" : "measured"}" subclass="TPS" averageUsage="true">
<Coordinates><WGS84><Geodetic lat="${lat.toFixed(12)}" lon="${lon.toFixed(12)}" hghtE="${fx(h)}"/></WGS84><Local><Grid e="${fx(x)}" n="${fx(y)}" hghthO="${fx(H)}"/></Local></Coordinates>${code ? `\n<PointCode code="${code}" codeDesc="code ${code}" codeGroup="TEST" codeLinework="none"/>` : ""}
</Point>`);
}
// bekende grondslagcoördinaten in de job (class control), zoals na importeren
for (const g of ["gs-0101", "gs-0102", "gs-0103", "gs-0104"]) point(g, g, P[g][3], "control");

for (const s of ST) {
  const [x0, y0, H0] = P[s.st];
  survey.push(`<InstrumentSetup id="${s.id}" instrumentDetailsID="TPS_1" stationName="${s.st}" instrumentHeight="0.000000" orientationAzimuth="0">
<InstrumentPoint pntRef="${s.st}" timeStamp="${s.t}">${fx(y0)} ${fx(x0)} ${fx(H0)}</InstrumentPoint>
</InstrumentSetup>`);
  point(s.st, s.st, "", "measured");
  const grp = [`<ObservationGroup id="o${s.id}">`];
  const hobs = [];
  for (const [t, purpose] of s.obs) {
    const [x, y, H] = P[t];
    const dx = x - x0, dy = y - y0, dh = H - H0, D = Math.hypot(dx, dy);
    const az = (Math.atan2(dx, dy) * RHO + 400) % 400;
    const hz = (az - s.ori + 800) % 400;
    const sd = Math.hypot(D, dh), z = Math.acos(dh / sd) * RHO; // instrumenthoogte 0, doelhoogte 0, zonder kromming (korte afstanden)
    const ref = `${t}@${++n}`;
    if (purpose === "resection") grp.push(`<Backsight azimuth="${az.toFixed(12)}" targetHeight="0.000000" circle="${hz.toFixed(12)}" setupID="${s.id}">
<BacksightPoint name="${t}" pntRef="${t}">${fx(y)} ${fx(x)} ${fx(H)}</BacksightPoint>
</Backsight>`);
    grp.push(`<RawObservation setupID="${s.id}" purpose="${purpose}" targetHeight="0.000000" horizAngle="${hz.toFixed(12)}" zenithAngle="${z.toFixed(12)}" horizDistance="${fx(D)}" slopeDistance="${fx(sd)}" directFace="true" timeStamp="${ts(n)}">
<TargetPoint name="${t}" pntRef="${ref}">${fx(y)} ${fx(x)} ${fx(H)}</TargetPoint>
</RawObservation>`);
    hobs.push(`<RawObservation targetPntRef="${ref}" meanFace="true" edmKind="reflector" reflectorName="GPR1" reflectorConstant="0.000000"/>`);
    point(ref, t, P[t][3], "measured");
    if (!cg.some((c) => c.startsWith(`<CgPoint name="${t}" `))) point(t, t, P[t][3], "measured");
  }
  grp.push("</ObservationGroup>");
  survey.push(grp.join("\n"));
  hsurvey.push(`<InstrumentSetup uniqueID="${s.id}" tpsSetupMethod="resection">\n${hobs.join("\n")}\n</InstrumentSetup>`);
}

// GNSS: referentiestation (RTK-basis) + rover-bezettingen
const gps = [], vec = [], hgps = [];
{
  const [x, y, H] = P["RTCM-Ref 0001"];
  const [lat, lon, h] = V.TRANS.rdnapToEtrs89(x, y, H);
  gps.push(`<GPSSetup id="RefStationId-1" antennaHeight="0.000000" stationName="RTCM-Ref 0001">
<GPSPosition pntRef="RTCM-Ref 0001" wgsLatitude="${lat.toFixed(15)}" wgsLongitude="${lon.toFixed(15)}" wgsHeight="${fx(h)}">
<TargetPoint name="RTCM-Ref 0001" pntRef="RTCM-Ref 0001">${fx(y)} ${fx(x)} ${fx(H)}</TargetPoint>
</GPSPosition>
</GPSSetup>`);
  point("RTCM-Ref 0001", "RTCM-Ref 0001", "", "reference");
}
GNSS.forEach(([t, code], k) => {
  const [x, y, H] = P[t];
  const [lat, lon, h] = V.TRANS.rdnapToEtrs89(x, y, H);
  const id = `GPSSetupID_${100 + k}`;
  gps.push(`<GPSSetup id="${id}" GPSReceiverDetailsID="GPS_1" antennaHeight="2.000000" stationName="${t}">
<GPSPosition pntRef="${t}" wgsLatitude="${lat.toFixed(15)}" wgsLongitude="${lon.toFixed(15)}" wgsHeight="${fx(h)}">
<TargetPoint name="${t}" pntRef="${t}">${fx(y)} ${fx(x)} ${fx(H)}</TargetPoint>
<GPSQCInfoLevel2 covarianceXX="0.0000100" covarianceXY="0.0000010" covarianceXZ="0.0000020" covarianceYY="0.0000070" covarianceYZ="0.0000008" covarianceZZ="0.0000500" RMS="1.000000"/>
</GPSPosition>
</GPSSetup>`);
  vec.push(`<GPSVector setupID_A="RefStationId-1" setupID_B="${id}" dX="0" dY="0" dZ="0">
<TargetPoint name="${t}" pntRef="${t}">${fx(y)} ${fx(x)} ${fx(H)}</TargetPoint>
</GPSVector>`);
  hgps.push(`<GPSSetup uniqueID="${id}">\n<GPSPosition targetPntRef="${t}" tiltCompensated="false"/>\n</GPSSetup>`);
  if (!cg.some((c) => c.startsWith(`<CgPoint name="${t}" `))) point(t, t, code, "measured");
});

const xml = `<?xml version="1.0" encoding="utf-8"?>
<LandXML xmlns="http://www.landxml.org/schema/LandXML-1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="1.2" date="2026-12-08" time="12:00:00.00" readOnly="false" language="English">
<Units>
<Metric linearUnit="meter" areaUnit="squareMeter" volumeUnit="cubicMeter" angularUnit="grads" latLongAngularUnit="decimal degrees" temperatureUnit="celsius" pressureUnit="milliBars"/>
</Units>
<Application name="Leica Captivate LandXML Export" manufacturer="Leica Geosystems AG" version="9.12">
<Author company="fictief" timeStamp="2026-12-08T12:00:00.00"/>
</Application>
<CgPoints>
${cg.join("\n")}
</CgPoints>
<PlanFeatures name="Lijnen">
<PlanFeature name="2001_1"><CoordGeom><Line><Start pntRef="7001">0 0 0</Start><End pntRef="7002">0 0 0</End></Line><Line><Start pntRef="7002">0 0 0</Start><End pntRef="7007">0 0 0</End></Line></CoordGeom></PlanFeature>
</PlanFeatures>
<Survey>
<SurveyHeader name="FICTIEF revisie + grondslag"/>
<Equipment>
<InstrumentDetails id="TPS_1" manufacturer="fictief" model="TS fictief" serialNumber="0"/>
</Equipment>
${survey.join("\n")}
</Survey>
<Survey>
<SurveyHeader name="FICTIEF GNSS"/>
<Equipment>
<GPSReceiverDetails id="GPS_1" manufacturer="fictief" model="GNSS fictief" serialNumber="0"/>
</Equipment>
${gps.join("\n")}
${vec.join("\n")}
</Survey>
<HexagonLandXML xmlns="http://xml.hexagon.com/schema/HeXML-2.1" xmlns:landxml="http://www.landxml.org/schema/LandXML-1.2">
${hp.join("\n")}
<Survey>
${hsurvey.join("\n")}
${hgps.join("\n")}
</Survey>
<Parcel name="VLAK1"/>
<Codelist><CodeGroup name="TEST"><Code codeName="907" codeDesc="Grondslagpunt"/></CodeGroup></Codelist>
</HexagonLandXML>
</LandXML>
`;
const outFile = NBIG ? path.join(require("os").tmpdir(), `revisie_${NBIG}.xml`) : path.join(OUT, "revisie_fictief.xml");
fs.writeFileSync(outFile, xml);
console.log(outFile, xml.length, "tekens");
