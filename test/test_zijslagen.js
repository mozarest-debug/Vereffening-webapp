// Zijslagen apart rekenen moet dezelfde uitkomst geven als alles in één matrix.
// Gebruik: node test/test_zijslagen.js bestand.xml [meer.xml ...]
const V = require("./load.js");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
function run(f, gh, rules) {
  const p = new V.Project(V.TRANS);
  p.stages.push(Object.assign(V.newStage("S"), { sources: [V.src(f, "hexml", "TPS")], gnss_heights: gh, known: rules || [], snooping: 3 }));
  const t0 = performance.now();
  const R = p.run()[0];
  return { R, ms: performance.now() - t0 };
}
for (const f of process.argv.slice(2)) {
  for (const [gh, rules, lab] of [["gebruiken", [], "GNSS-hoogtes mee"], ["controle", [], "GNSS-hoogte alleen controle (hoogte vrij)"]]) {
    V.NO_SIDESHOTS = true; const A = run(f, gh, rules);
    V.NO_SIDESHOTS = false; const B = run(f, gh, rules);
    if (A.R.error || B.R.error) { ok(false, `${f}: fout ${A.R.error || B.R.error}`); continue; }
    let dxy = 0, dh = 0, dsx = 0, dsh = 0, n = 0;
    const free2 = A.R.r2 && A.R.r2.free, free1 = A.R.r1 && A.R.r1.free;
    for (const [p, a] of Object.entries(A.R.coords)) {
      const b = B.R.coords[p]; if (!b) { dxy = Infinity; continue; } n++;
      if ("x" in a) { dxy = Math.max(dxy, Math.hypot(a.x - b.x, a.y - b.y)); dsx = Math.max(dsx, Math.abs(a.sx - b.sx), Math.abs(a.sy - b.sy)); }
      if ("H" in a) { dh = Math.max(dh, Math.abs(a.H - b.H)); dsh = Math.max(dsh, Math.abs(a.sH - b.sH)); }
    }
    const name = f.split("/").pop();
    console.log(`     ${name} · ${lab}: ${n} punten, zijslagen 2D ${B.R.r2 ? B.R.r2.side_shots || 0 : 0} / 1D ${B.R.r1 ? B.R.r1.side_shots || 0 : 0}, tijd ${A.ms.toFixed(0)} → ${B.ms.toFixed(0)} ms${free2 ? " (2D vrij)" : ""}${free1 ? " (1D vrij)" : ""}`);
    const tolC = () => 1e-6;
    ok(dxy < tolC(free2), `${name} ${lab}: ligging gelijk (max ${(dxy * 1000).toFixed(4)} mm)`);
    ok(dh < tolC(free1), `${name} ${lab}: hoogte gelijk (max ${(dh * 1000).toFixed(4)} mm)`);
    ok(dsx < 1e-6, `${name} ${lab}: σ ligging gelijk (max ${(dsx * 1000).toFixed(4)} mm)`);
    ok(dsh < 1e-6, `${name} ${lab}: σH gelijk (max ${(dsh * 1000).toFixed(4)} mm)`);
    ok(A.R.r2 ? Math.abs(A.R.r2.F - B.R.r2.F) < 1e-9 && A.R.r2.redundancy === B.R.r2.redundancy : true, `${name} ${lab}: F-toets en overtalligheid 2D gelijk`);
    ok(A.R.checks.snooping.length === B.R.checks.snooping.length, `${name} ${lab}: data snooping gelijk (${B.R.checks.snooping.length})`);
  }
}
// volledig vrij (zoals 'Vrij' in het scherm Vereffening): GNSS en bekende punten eruit
for (const f of process.argv.slice(2)) {
  const p = new V.Project(V.TRANS);
  p.stages.push(Object.assign(V.newStage("S"), { sources: [V.src(f, "hexml", "TPS")] }));
  const R = p.run()[0];
  const free = (flag) => {
    V.NO_SIDESHOTS = flag;
    const net = R.net.clone();
    net.removeObs((o) => o.kind === "XY" || o.kind === "HH" || o.kind === "GNSS" || o.kind === "GNSSH");
    for (const q of Object.values(net.points)) { q.fix_xy = false; q.fix_h = false; q.status_xy = "vrij"; q.status_h = "vrij"; }
    const adj = new V.Adjustment(net, { testing: new V.Testing(0.001, 0.8) });
    const t0 = performance.now(); const r2 = adj.adjust2d(20), r1 = adj.adjust1d();
    return { r2, r1, ms: performance.now() - t0 };
  };
  const A = free(true), B = free(false);
  V.NO_SIDESHOTS = false;
  let dxy = 0, dsx = 0, dh = 0, dsh = 0;
  for (const q of Object.keys(A.r2.coords)) { dxy = Math.max(dxy, Math.hypot(A.r2.coords[q][0] - B.r2.coords[q][0], A.r2.coords[q][1] - B.r2.coords[q][1])); dsx = Math.max(dsx, Math.abs(A.r2.sd[q][0] - B.r2.sd[q][0]), Math.abs(A.r2.sd[q][1] - B.r2.sd[q][1])); }
  for (const q of Object.keys(A.r1.coords)) { dh = Math.max(dh, Math.abs(A.r1.coords[q] - B.r1.coords[q])); dsh = Math.max(dsh, Math.abs(A.r1.sd[q] - B.r1.sd[q])); }
  const name = f.split("/").pop();
  console.log(`     ${name} · volledig vrij: zijslagen ${B.r2.side_shots || 0}, tijd ${A.ms.toFixed(0)} → ${B.ms.toFixed(0)} ms`);
  ok(dxy < 1e-5 && dh < 1e-5, `${name} vrij: coördinaten gelijk (ligging ${(dxy * 1000).toFixed(4)} mm, hoogte ${(dh * 1000).toFixed(4)} mm)`);
  ok(dsx < 1e-5 && dsh < 1e-5, `${name} vrij: σ gelijk (ligging ${(dsx * 1000).toFixed(4)} mm, hoogte ${(dsh * 1000).toFixed(4)} mm)`);
  const same = (x, y) => (Number.isNaN(x) && Number.isNaN(y)) || Math.abs(x - y) < 1e-9;
  ok(same(A.r2.F, B.r2.F) && same(A.r1.F, B.r1.F), `${name} vrij: F-toetsen gelijk`);
}
console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
process.exit(fail ? 1 : 0);
