// Meetcheck op een verzonnen netwerk: bekende fouten moeten gevonden worden, goede metingen met rust gelaten.
const V = require("./load.js");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK   " : "FOUT ") + t); if (!c) fail++; };
const S = V.defaultSettings(), RHO = V.RHO;
// vaste 'ruis' zodat de test elke keer gelijk is
let zaad = 7; const ruis = () => { zaad = (zaad * 16807) % 2147483647; return (zaad / 2147483647 - 0.5) * 2; };
const X0 = 120000, Y0 = 480000;
// tweezijdig netwerk langs een weg: punten om de 40 m aan beide kanten, standplaatsen ertussen
const P = {}; for (let i = 0; i < 12; i++) P["P" + (100 + i)] = [X0 + i * 40, Y0 + (i % 2 ? 18 : -18), 2 + 0.05 * i];
const ST = {}; for (let i = 0; i < 8; i++) ST[`${i < 4 ? "0106" : "0207"}2026_${10 + i}0000`] = [X0 + 40 + i * 50, Y0 + (i % 2 ? 4 : -4), 3.5];

function bouw(opt = {}) {
  zaad = 7;
  const net = new V.Network();
  const vast = (n, p) => net.point(n, { x: p[0], y: p[1], H: p[2] });
  for (const n in P) vast(n, P[n]);
  let nr = 0, si = 0;
  for (const st in ST) {
    const a = ST[st], ori = 37 * si, bron = si < 4 ? "A" : "B", dag = si < 4 ? "2026-06-01" : "2026-07-02";
    vast(st, a);
    const doe = (n, p, extra = {}) => {
      if (!net.points[n]) vast(n, p);
      const dx = p[0] - a[0], dy = p[1] - a[1], D = Math.hypot(dx, dy);
      if (D > 130) return;
      const th = extra.th ?? 0, prism = th > 0;
      const meta = { setup: st, purpose: extra.purpose || (nr % 3 ? "normal" : "resection"), captivate_use: extra.use ?? !!(nr % 3), time: `${dag}T1${si % 8}:${String(10 + (nr % 50)).padStart(2, "0")}:00`, bron, edm: prism ? "prisma" : "reflectorloos", th, veld: [p[0] + (extra.veld || 0), p[1], p[2]] };
      const ref = `${bron}:${n}@${++nr}`;
      net.direction(st, n, (((Math.atan2(dx, dy) * RHO - ori + ruis() * 0.0005) % 400) + 400) % 400, 0.8, st, ref, meta);
      net.distance(st, n, D + ruis() * 0.001 + (extra.fout || 0), 1.5, 1.5, ref, meta);
      net.heightDiff(st, n, p[2] - a[2] + ruis() * 0.001 + (extra.dh || 0) + (extra.stok || 0), 2, "trig", ref, meta);
      return ref;
    };
    for (const n in P) {
      const o = {};
      if (n === "P105" && si === 3) o.fout = 0.06;                       // foute afstand
      if (n === "P107" && si === 5) { o.veld = 0.35; o.purpose = "normal"; o.use = false; } // alleen de veldcoördinaat fout, door de landmeter op nee gezet
      const ref = doe(n, P[n], o);
      if (o.fout) bouw.fout = ref;
      if (o.veld) bouw.veld = ref;
    }
    // stokpunten: in bestand B stond de stok 5 cm langer dan ingevoerd
    for (const [n, i] of [["S1", 2], ["S2", 5], ["S3", 8]]) doe(n, [X0 + i * 40 + 5, Y0 + 30, 1.2], { th: 2, stok: opt.stok && bron === "B" ? 0.05 : 0 });
    // naam GS1 in juni en in juli op een andere plek
    if (opt.naam) doe("GS1", si < 4 ? [X0 + 130, Y0 + 40, 1] : [X0 + 330, Y0 + 40, 1.4]);
    si++;
  }
  for (const n of ["P100", "P104", "P108", "P111"]) { net.gnssXY(n, P[n][0], P[n][1], 0.01, 0.01, 0, `A:${n}`, { bron: "A" }); net.gnssH(n, P[n][2], 20, `A:${n}`, { bron: "A" }); }
  return net;
}
const T = new V.Testing(S.alpha0, S.beta0);

// 1. schoon netwerk met één foute afstand
let net = bouw(), r = V.MC.meetcheck(net, {}, S, T);
const m = (ref) => r.metingen.find((x) => x.ref === ref);
ok(m(bouw.fout).voorstel === "afstand" && Math.abs(m(bouw.fout).len - 60) < 4, `foute afstand gevonden: ${m(bouw.fout).len.toFixed(1)} mm → alleen de afstand weglaten`);
ok(r.metingen.filter((x) => x.afw).length === 1, "geen enkele goede meting aangewezen");
ok(m(bouw.veld).nee && !m(bouw.veld).afw && m(bouw.veld).voorstel === "houden", "'nee' met alleen een foute veldcoördinaat: ruwe meting houden");
ok(r.metingen.filter((x) => x.nee).length === 1, "aansluitmetingen (door Captivate zelf op nee) tellen niet als keuze van de landmeter");
ok(!r.namen.length && !r.benadering.length && !r.verplaatst.length, "geen valse meldingen over puntnamen of ligging");
ok(net.obs.length === bouw().obs.length, "de controle verandert niets aan het netwerk");

// 2. hergebruikte puntnaam
r = V.MC.meetcheck(bouw({ naam: true }), {}, S, T);
ok(r.namen.length === 1 && r.namen[0].from === "GS1" && r.namen[0].to === "GS1A" && Math.abs(r.namen[0].afstand_m - 200) < 1, "hergebruikte naam: oudste metingen worden GS1A");
ok(r.metingen.filter((x) => x.afw).length === 1, "hergebruikte naam bederft de andere metingen niet");
r = V.MC.meetcheck(bouw({ naam: true }), { GS1: [X0 + 700, Y0, 1] }, S, T);
ok(r.namen.length === 2, "bekend punt op een derde plek houdt de naam");

// 3. stokhoogte
const s0 = V.MC.meetcheck(bouw(), {}, S, T).stok, s1 = V.MC.meetcheck(bouw({ stok: true }), {}, S, T).stok;
const B = (s) => s.find((x) => x.bron === "B");
ok(s0.every((x) => !Number.isFinite(x.mm) || Math.abs(x.mm) < 4 * x.s_mm), "zonder stokfout geen melding");
ok(Math.abs(B(s1).mm - 50) < 5, `stokfout van 50 mm in bestand B geschat: ${B(s1).mm.toFixed(1)} ± ${B(s1).s_mm.toFixed(1)} mm`);
net = bouw({ stok: true }); for (const o of net.obs) o.meta && o.meta.bron === "B" || (o.meta = { ...o.meta, th: 0 });
V.MC.stokCorrectie(net, 50);
ok(Math.abs(net.obs.find((o) => o.kind === "DH" && o.to === "S3").value - bouw().obs.find((o) => o.kind === "DH" && o.to === "S3").value) < 1e-9, "stokcorrectie van 50 mm haalt de fout er precies uit");

// 4. bout met afgeronde ligging
net = bouw(); net.points.P102.x += 4;
r = V.MC.meetcheck(net, {}, S, T);
ok(r.benadering.length === 1 && r.benadering[0].punt === "P102" && Math.abs(r.benadering[0].afstand_m - 4) < 0.02, "ligging uit het bestand 4 m verkeerd: gemeld met de gemeten ligging");

// een bekend punt dichtbij is hetzelfde punt (afgeronde ligging) en mag nooit gesplitst worden: dan is de aansluiting weg.
// Ver weg is het een andere plek met dezelfde naam. Is alleen de hoogte bekend, dan moet de landmeter kiezen.
const metBekend = (ver, soort, zelfde) => {
  const n = bouw(), q = P.P102, k = [q[0] + ver, q[1], q[2]];
  n.points.P102.x = k[0];
  if (soort) n.setKnown("P102", soort, "vast", { x: k[0], y: k[1], H: k[2] });
  return V.MC.meetcheck(n, { P102: k }, S, T, zelfde);
};
for (const soort of [null, "1D"]) { r = metBekend(4, soort); ok(!r.namen.length && r.benadering.length === 1, `bekend punt 4 m ernaast (${soort || "geen regel"}): niet splitsen, gemeten ligging aanbieden`); }
r = metBekend(4, "3D"); ok(!r.namen.length && r.bekendFout.length === 1 && !r.benadering.length && r.metingen.filter((q) => q.afw).length === 1, "bekend punt 4 m ernaast (3D vast): alleen dat punt gemeld, de rest blijft goed");
for (const soort of [null, "3D"]) { r = metBekend(60, soort); ok(r.namen.length === 1 && !r.namen[0].keuze && r.metingen.filter((q) => q.afw).length === 1, `zelfde naam 60 m verderop (${soort || "geen regel"}): splitsen, de rest blijft goed`); }
r = metBekend(60, "1D"); ok(r.namen.length === 1 && r.namen[0].keuze === true, "60 m verderop en alleen de hoogte bekend: de landmeter kiest");
r = metBekend(60, "1D", new Map([["P102", P.P102.slice(0, 2)]])); ok(!r.namen.length && r.benadering.length === 1, "landmeter zegt 'hetzelfde punt': niet meer splitsen");
net = bouw({ naam: true });
r = V.MC.meetcheck(net, { GS1: [X0 + 130 + 4, Y0 + 40, 1] }, S, T);
ok(r.namen.length === 1 && Math.abs(r.namen[0].xyz[0] - (X0 + 330)) < 1, "bout en hergebruikte naam: de groep naast het bekende punt houdt de naam, ook als die ouder is");

// een vaste ligging die minder dan een meter ernaast ligt, is geen 'andere plek' maar trekt het netwerk wel scheef
const vastNet = (fout, opt) => { const n = bouw(opt); for (const p of ["P100", "P102", "P105", "P108", "P111"]) n.setKnown(p, "2D", "vast", { x: P[p][0] + (p === "P105" ? fout : 0), y: P[p][1] }); return V.MC.meetcheck(n, {}, S, T); };
for (const f of [0.34, 0.8]) { r = vastNet(f); ok(r.bekendFout.length === 1 && r.bekendFout[0].punt === "P105" && Math.abs(r.bekendFout[0].afstand_m - f) < 0.01, `vaste ligging ${f} m ernaast: juist dat punt gemeld`); }
r = vastNet(0); ok(!r.bekendFout.length, "goede vaste punten: geen melding");
r = vastNet(0.01); ok(!r.bekendFout.length, "vast punt 1 cm ernaast: geen melding");

// eerst 'gemeten ligging gebruiken', daarna het punt toch 3D vast op de afgeronde ligging: dat mag de voorcontrole niet omzeilen
{
  const p = new V.Project(V.TRANS), n = bouw(), fout = [P.P105[0] + 4, P.P105[1], P.P105[2]];
  n.points.P105.x = fout[0];
  p._load = () => ({ net: n, lists: { P105: fout } });
  const st = Object.assign(V.newStage("t"), { sources: [{ id: "a", name: "a", kind: "hexml", tag: "A", options: {} }], known: [{ origin: "lijst", dim: "3D", points: "P105", mode: "vast" }] });
  st.mc.benadering = { P105: [P.P105[0], P.P105[1]] };
  p.stages.push(st);
  const R = p.run()[0];
  ok(R.checks.precheck.some((g) => g.doel === "P105") && R.checks.warnings.some((w) => w.startsWith("P105")), "gemeten ligging + 3D vast: voorcontrole werkt nog en er is een waarschuwing" + (R.error ? " (" + R.error + ")" : ""));
  ok(p.meetcheck(0).mc.bekendFout.some((b) => b.punt === "P105"), "gemeten ligging + 3D vast: Meetcheck meldt het punt nog steeds");
}

// 5. keuzes toepassen
const tel = (k) => { const n = bouw(); V.MC.keuzes(n, { [bouw.fout]: k }); return n.obs.filter((o) => o.ref === bouw.fout).map((o) => o.kind).join(""); };
ok(["houden", "afstand", "richting", "hoogte", "ligging", "uit"].map(tel).join("|") === "RSDH|RDH|SDH|DH|RS|", "elke keuze laat precies de juiste onderdelen weg");
// 6. vereffende HeXML: gesplitste metingen krijgen hun eigen naam en coördinaat
const cgp = (n, r, N, E) => `<CgPoint name="${n}" oID="${n.split("@")[0]}" role="${r}">${N.toFixed(3)} ${E.toFixed(3)} 1.000</CgPoint>`;
const job = `<?xml version="1.0"?>\n<LandXML><CgPoints>${cgp("Q1", "control point", 500, 100)}${cgp("Q1@3", "measured", 500, 100)}${cgp("Q1@9", "measured", 500.07, 100)}${cgp("Q2", "control point", 900, 100)}${cgp("Q2@4", "measured", 300, 100)}${cgp("Q3", "control point", 700, 100)}${cgp("Q3@5", "measured", 700.001, 100)}</CgPoints></LandXML>`;
const x = V.vereffendeHexml(job, { Q1: { x: 100, y: 500.001, H: 1 }, Q1A: { x: 100, y: 500.072, H: 1 }, Q2A: { x: 100, y: 300.002, H: 1 }, Q3A: { x: 100, y: 700.003, H: 1 } }, { splits: new Map([["Q1@9", "Q1A"], ["Q2@4", "Q2A"], ["Q3@5", "Q3A"]]) }).xml;
const heeft = (n, N) => new RegExp(`name="${n}"[^>]*>${N.toFixed(3)} `).test(x);
ok(heeft("Q1", 500.001) && heeft("Q1@3", 500.001) && heeft("Q1A@9", 500.072), "export: alleen de gesplitste meting heet Q1A, met haar eigen coördinaat");
ok(heeft("Q2", 900) && heeft("Q2A@4", 300.002), "export: bekend punt elders houdt naam en ligging");
ok(heeft("Q3A", 700.003) && heeft("Q3A@5", 700.003), "export: zijn alle metingen gesplitst, dan gaat het gemiddelde punt mee");
console.log(fail ? `${fail} fout(en)` : "alles goed");
process.exit(fail ? 1 : 0);
