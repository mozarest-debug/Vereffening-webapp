// Vrij netwerk: snelle Cholesky-route moet gelijk zijn aan de eigenwaardemethode (Jacobi).
// Gebruik: node test/test_vrij_snel.js bestand.xml [...]
const V = require("./load.js");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
const same = (a, b) => (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) < 1e-9;
for (const f of process.argv.slice(2)) {
  const p = new V.Project(V.TRANS);
  p.stages.push(Object.assign(V.newStage("S"), { sources: [V.src(f, "hexml", "TPS")] }));
  const R = p.run()[0];
  const name = f.split("/").pop();
  for (const [lab, strip] of [["zoals ingelezen", false], ["volledig vrij", true]]) {
    const go = (jac) => {
      V.M.USE_JACOBI = jac; V.NO_SIDESHOTS = true;
      const net = R.net.clone();
      if (strip) {
        net.removeObs((o) => o.kind === "XY" || o.kind === "HH" || o.kind === "GNSS" || o.kind === "GNSSH");
        for (const q of Object.values(net.points)) { q.fix_xy = false; q.fix_h = false; q.status_xy = "vrij"; q.status_h = "vrij"; }
      }
      const adj = new V.Adjustment(net, { testing: new V.Testing(0.001, 0.8) });
      const t0 = performance.now(); const r2 = adj.adjust2d(20), r1 = adj.adjust1d();
      V.M.USE_JACOBI = false; V.NO_SIDESHOTS = false;
      return { r2, r1, ms: performance.now() - t0 };
    };
    const A = go(true), B = go(false);
    let dc = 0, ds = 0, dw = 0, dr = 0;
    for (const [a, b] of [[A.r2, B.r2], [A.r1, B.r1]]) {
      if (!a || !b) continue;
      for (const q of Object.keys(a.coords)) {
        const ca = [].concat(a.coords[q]), cb = [].concat(b.coords[q]), sa = [].concat(a.sd[q]), sb = [].concat(b.sd[q]);
        ca.forEach((v, i) => { dc = Math.max(dc, Math.abs(v - cb[i])); ds = Math.max(ds, Math.abs(sa[i] - sb[i])); });
      }
      a.obs_results.forEach((o, i) => { const u = b.obs_results[i]; if (Number.isFinite(o.w)) dw = Math.max(dw, Math.abs(o.w - u.w)); dr = Math.max(dr, Math.abs(o.redundancy - u.redundancy)); });
    }
    const fr = `${A.r2 && A.r2.free ? "2D vrij" : "2D vast"}, ${A.r1 && A.r1.free ? "1D vrij" : "1D vast"}`;
    console.log(`     ${name} · ${lab} (${fr}): ${A.ms.toFixed(0)} → ${B.ms.toFixed(0)} ms`);
    ok(dc < 1e-7, `${name} ${lab}: coördinaten gelijk (max ${(dc * 1000).toFixed(5)} mm)`);
    ok(ds < 1e-7, `${name} ${lab}: σ gelijk (max ${(ds * 1000).toFixed(5)} mm)`);
    ok(dw < 1e-6 && dr < 1e-8, `${name} ${lab}: toetsgrootheden en redundantie gelijk (Δw ${dw.toExponential(1)})`);
    ok(same(A.r2 ? A.r2.F : NaN, B.r2 ? B.r2.F : NaN) && same(A.r1 ? A.r1.F : NaN, B.r1 ? B.r1.F : NaN), `${name} ${lab}: F-toetsen gelijk`);
  }
}
console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
process.exit(fail ? 1 : 0);
