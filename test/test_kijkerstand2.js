// Enkele meting in tweede kijkerstand (Captivate: zenithoek > 200 gon, directFace="false")
// moet dezelfde richting, afstand en hoogte geven als dezelfde meting in eerste kijkerstand.
const V = require("./load.js");
const S = V.defaultSettings();
let fout = 0;
const ok = (c, t) => { console.log((c ? "OK   " : "FOUT ") + t); if (!c) fout++; };
const mk = (hz, z) => { const n = new V.Network(); n.point("A"); n.point("B"); V.addTpsObservation(n, "A", "B", hz, z, 269.2759, 1.6, 0, S, { set_id: "s", faces: 1, prism: false, ref: "x" }); return n.obs; };
const a = mk(274.02379, 99.899215), b = mk(74.02379, 300.100785);
const g = (L, k) => L.find((o) => o.kind === k).value;
ok(Math.abs(g(a, "R") - g(b, "R")) < 1e-9, `richting gelijk (${g(a, "R").toFixed(5)} / ${g(b, "R").toFixed(5)} gon)`);
ok(Math.abs(g(a, "S") - g(b, "S")) < 1e-9 && g(b, "S") > 0, `afstand gelijk en positief (${g(b, "S").toFixed(4)} m)`);
ok(Math.abs(g(a, "DH") - g(b, "DH")) < 1e-9, `hoogteverschil gelijk (${g(b, "DH").toFixed(4)} m)`);
console.log(fout ? `${fout} fout(en)` : "alles goed"); process.exit(fout ? 1 : 0);
