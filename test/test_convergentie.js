// Een berekening die niet uitkomt moet gemeld worden en mag nooit 'aanvaard' heten.
const V = require("./load.js");
let fail = 0;
const ok = (c, t) => { console.log((c ? "OK  " : "FOUT") + " " + t); if (!c) fail++; };
function net(px, py) {
  const n = new V.Network();
  n.point("A", { x: 0, y: 0 }); n.point("B", { x: 100, y: 0 }); n.point("P", { x: px, y: py });
  n.setKnown("A", "2D", "vast"); n.setKnown("B", "2D", "vast");
  n.distance("A", "P", 70.7); n.distance("B", "P", 70.7); n.distance("A", "P", 70.701);
  return n;
}
const goed = new V.Adjustment(net(48, -52)).adjust2d(20);
ok(goed.converged === true && goed.F_ok, `goede benadering: komt uit in ${goed.iterations} iteraties, aanvaard`);
const fout = new V.Adjustment(net(900, -700)).adjust2d(20);
ok(fout.F < fout.F_crit, `benadering ruim 1 km fout: F lijkt goed (${fout.F.toFixed(2)})`);
ok(fout.converged === false && !fout.F_ok, "… maar wordt herkend als niet uitgekomen en niet aanvaard");
ok(/LET OP/.test(V.adjReport(fout)) && !/AANVAARD/.test(V.adjReport(fout)), "melding staat in het rapport");
ok(!/LET OP/.test(V.adjReport(goed)), "geen melding als het wel uitkomt");
// hele stap: coördinatenlijst + MOVE3-achtige invoer
const p = new V.Project(V.TRANS);
const tco = (x, y) => `A 0.000* 0.000* 0.000*\nB 100.000* 0.000* 0.000*\nP ${x} ${y} 0.000\n`;
const obs = ["A", "B", "A"].map((s, i) => `TS ${s} P 0 0 S0 ${i === 2 ? 70.701 : 70.7} 0.001 1.5`).join("\n");
for (const [x, y] of [[48, -52], [900, -700]]) p.stages.push(Object.assign(V.newStage(`S${x}`), { precheck: false, dims: "2D", sources: [{ id: "m" + x, name: "m3", kind: "move3", tag: "M", tco: tco(x, y), text: obs, options: { phase: "vast" } }] }));
const [a, b] = p.run();
ok(!a.error && a.r2.converged && !a.checks.warnings.length, "stap die uitkomt: geen waarschuwing");
ok(!b.error && !b.r2.converged && b.checks.warnings.some((w) => /komt niet uit/.test(w)) && b.log.some((l) => /komt niet uit/.test(l)), "stap die niet uitkomt: waarschuwing en regel in de rekenlog");
console.log(fail ? `${fail} FOUT(EN)` : "alles goed");
process.exit(fail ? 1 : 0);
