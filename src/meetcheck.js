// ===================================================================== meetcheck.js
// Meetcheck: controle van de metingen vóór het vereffenen, per standplaats en per punt.
// Rekent met een robuuste proefvereffening (grote afwijkingen tellen steeds minder mee) en vergelijkt daarna
// ELKE ruwe meting met die coördinaten. Er wordt niets uitgeschakeld: de uitkomst is een voorstel per meting.
(function (V) {
  "use strict";
  const M = V.M;
  // Per keuze: welke soorten waarnemingen van die meting NIET meedoen.
  const WEG = {
    houden: () => false,
    afstand: (k) => k === "S",            // richting en hoogte blijven
    richting: (k) => k === "R",           // afstand en hoogte blijven
    hoogte: (k) => V.is2D(k),             // alleen de hoogte telt
    ligging: (k) => V.is1D(k),            // alleen de ligging telt
    uit: () => true,
  };
  const KEUZES = Object.keys(WEG);
  const median = (a) => (a.length ? M.median(a) : NaN);
  const dag = (t) => String(t || "").slice(0, 10);
  const isTps = (o) => (o.kind === "R" || o.kind === "S" || o.kind === "DH") && o.meta && o.meta.setup !== undefined && o.ref;

  // Metingen op naam `from` met deze refs horen bij een ander punt `to` (hergebruikte naam of verplaatst punt).
  function splits(net, list, log) {
    for (const s of list || []) {
      const refs = new Set(s.refs);
      let k = 0;
      for (const o of net.obs) {
        if (!refs.has(o.ref)) continue;
        if (o.to === s.from) { o.to = s.to; o.meta = { ...o.meta, gesplitst: s.from }; k++; }
        else if (o.frm === s.from && (o.kind === "GNSS" || o.kind === "GNSSH")) { o.frm = s.to; o.meta = { ...o.meta, gesplitst: s.from }; k++; }
      }
      if (!k) continue;
      const p = net.points[s.from];
      const xyz = s.xyz || [];
      net.point(s.to, { code: (p && p.code) || "", x: xyz[0] ?? NaN, y: xyz[1] ?? NaN, H: xyz[2] ?? NaN });
      if (log) log.push(`Meetcheck: ${s.from} gesplitst, ${refs.size} meting(en) heten nu ${s.to}`);
    }
  }

  // Keuzes per meting toepassen (zie WEG).
  function keuzes(net, keuze, log) {
    const n = {};
    const seen = new Set();
    const weg = net.obs.filter((o) => {
      const k = o.ref && keuze[o.ref];
      if (!k || !WEG[k] || k === "houden" || o.kind === "XY" || o.kind === "HH") return false;
      if (!seen.has(o.ref)) { seen.add(o.ref); n[k] = (n[k] || 0) + 1; }
      return WEG[k](o.kind);
    });
    if (!weg.length) return 0;
    const set = new Set(weg);
    net.obs = net.obs.filter((o) => !set.has(o));
    if (log) { const L = { afstand: "zonder afstand", richting: "zonder richting", hoogte: "alleen voor de hoogte", ligging: "alleen voor de ligging", uit: "helemaal uit" }; log.push("Meetcheck: " + Object.entries(n).map(([k, c]) => `${c} meting(en) ${L[k]}`).join(", ")); }
    return weg.length;
  }

  // Stokcorrectie per bestand: de stok stond `mm` langer dan ingevoerd → prismadoelen liggen lager.
  function stokCorrectie(net, mm) {
    let k = 0;
    for (const o of net.obs) if (o.kind === "DH" && o.meta && o.meta.edm === "prisma" && o.meta.th > 0) {
      o.value -= mm / 1000; o.meta = { ...o.meta, stok_mm: mm }; k++;
    }
    return k;
  }

  // Dezelfde puntnaam op twee plekken: groepen metingen die meer dan tol_m uit elkaar liggen (coördinaten uit het veld).
  // De groep met de laatste meting (of het bekende punt) houdt de naam; oudere groepen krijgen een letter.
  // Geeft { namen, bekendFout }: bekendFout = punt met bekende ligging, waar die ligging niet klopt met de metingen.
  const AFGEROND_M = 25;
  function naamgroepen(net, lists, tol_m, zelfde) {
    const per = new Map(), bekendFout = [];
    for (const o of net.obs) {
      const p = o.kind === "R" ? o.to : o.kind === "GNSS" ? o.frm : null;
      const v = p && (o.kind === "GNSS" ? [...o.value, NaN] : o.meta && o.meta.veld);
      if (!v || !M.isNum(v[0]) || !M.isNum(v[1])) continue;
      if (!per.has(p)) per.set(p, []);
      per.get(p).push({ ref: o.ref, t: (o.meta && o.meta.time) || "", v });
    }
    for (const o of net.obs) if (o.kind === "GNSSH" && per.has(o.frm)) for (const m of per.get(o.frm)) if (m.ref === o.ref) m.v[2] = o.value;
    const out = [];
    for (const [p, L] of per) {
      const G = [];
      for (const m of L) {
        const g = G.find((q) => q.some((x) => Math.hypot(x.v[0] - m.v[0], x.v[1] - m.v[1]) <= tol_m));
        if (g) g.push(m); else G.push([m]);
      }
      // bekend punt (uit de job of de lijst) op een andere plek: dat houdt de naam
      const b = lists[p];
      const heeftB = b && M.isNum(b[0]) && M.isNum(b[1]);
      const opB = heeftB ? G.find((g) => g.some((x) => Math.hypot(x.v[0] - b[0], x.v[1] - b[1]) <= tol_m)) : null;
      if (G.length < 2 && (!heeftB || opB)) continue;
      // Het bekende punt ligt niet precies op een groep metingen. Ligt er een groep dichtbij, dan is de ligging in het
      // bestand afgerond (NAP-bout) en is het hetzelfde punt: die groep houdt de naam, anders raakt de aansluiting los.
      // Ligt alles ver weg, dan is het een andere plek met dezelfde naam. Is alleen de hoogte bekend, dan is dat niet
      // zeker (`keuze`): de landmeter moet zelf zeggen of het hetzelfde punt is.
      const afst = (g) => Math.min(...g.map((x) => Math.hypot(x.v[0] - b[0], x.v[1] - b[1])));
      const naast = heeftB && !opB, q = net.points[p] || {};
      const gek = zelfde && zelfde.get(p); // de ligging die de landmeter als de juiste aanwees
      const naar = gek ? (g) => Math.min(...g.map((x) => Math.hypot(x.v[0] - gek[0], x.v[1] - gek[1]))) : afst;
      const dicht = naast ? [...G].sort((a, c) => naar(a) - naar(c))[0] : null;
      const isDicht = !!dicht && (afst(dicht) <= AFGEROND_M || !!gek);
      const ver = naast && !isDicht;
      if (isDicht && q.status_xy && q.status_xy !== "vrij") bekendFout.push({ punt: p, afstand_m: afst(dicht), xy: [0, 1].map((k) => median(dicht.map((x) => x.v[k]))), refs: [...new Set(dicht.map((x) => x.ref))] });
      const last = (g) => g.reduce((t, x) => (x.t > t ? x.t : t), "");
      const houdt = isDicht ? dicht : opB; // deze groep houdt de naam
      G.sort((a, c) => (a === houdt ? 1 : c === houdt ? -1 : last(a).localeCompare(last(c))));
      const weg = ver ? G : G.slice(0, -1);
      if (!weg.length) continue;
      const hoofd = ver ? b : G[G.length - 1][0].v;
      const twijfel = ver && q.status_xy === "vrij" && q.status_h !== "vrij";
      let nr = 0;
      for (const g of weg) {
        let to;
        do { to = p + (nr < 26 ? String.fromCharCode(65 + nr) : "_" + nr); nr++; } while (net.points[to]);
        const xyz = [0, 1, 2].map((i) => median(g.map((x) => x.v[i]).filter(M.isNum)));
        out.push({ from: p, to, refs: [...new Set(g.map((x) => x.ref))], xyz, dagen: [...new Set(g.map((x) => dag(x.t)).filter(Boolean))].sort(), afstand_m: Math.hypot(xyz[0] - hoofd[0], xyz[1] - hoofd[1]), keuze: twijfel });
      }
    }
    return { namen: out.sort((a, b) => a.from.localeCompare(b.from, "nl", { numeric: true })), bekendFout };
  }

  // Robuuste proefvereffening: herhaald rekenen, waarbij een waarneming met een grote toets een grotere σ krijgt.
  function robuust(net, dim, testing) {
    const kinds = dim === "2D" ? V.is2D : V.is1D;
    const w = net.clone();
    w.obs = w.obs.filter((o) => kinds(o.kind));
    if (!w.obs.length) return null;
    const s0 = new Map(w.obs.map((o) => [o, o.sigma]));
    const f = new Map(w.obs.map((o) => [o, 1]));
    let r = null;
    for (let it = 0; it < 14; it++) {
      const adj = new V.Adjustment(w, { testing, light: true });
      r = dim === "2D" ? adj.adjust2d(20) : adj.adjust1d();
      let d = 0;
      for (const x of r.obs_results) {
        if (x.obs.kind === "XY" || x.obs.kind === "HH" || !M.isNum(x.w)) continue;
        const blok = x.resid.length === 2, oud = f.get(x.obs) || 1;
        // toets met de oorspronkelijke σ: |v| / (σ₀·√red)
        const t = blok ? Math.sqrt(Math.max(x.w, 0)) * oud : Math.abs(x.resid[0]) / (s0.get(x.obs) * Math.sqrt(Math.max(x.redundancy, 0.02)));
        const nw = t <= 2.5 ? 1 : Math.min(Math.exp((t - 2.5) / (it < 4 ? 4 : 2)), 300);
        d = Math.max(d, Math.abs(Math.log(nw / oud)));
        f.set(x.obs, nw);
        x.obs.sigma = blok ? s0.get(x.obs).map((q) => q.map((v) => v * nw * nw)) : s0.get(x.obs) * nw;
      }
      if (d < 0.05 && it > 4) break;
    }
    return { r, f };
  }

  // Schat per bestand hoeveel de stok langer stond dan ingevoerd. De som van de gewogen kwadraten is kwadratisch
  // in die fout, dus drie berekeningen geven de beste waarde en de standaardafwijking. Geen kromming = niet te bepalen.
  function stokschatting(net, testing) {
    const w = net.clone();
    w.obs = w.obs.filter((o) => V.is1D(o.kind));
    const bron = new Map();
    for (const o of w.obs) if (o.kind === "DH" && o.meta.edm === "prisma" && o.meta.th > 0) { const b = o.meta.bron || ""; if (!bron.has(b)) bron.set(b, []); bron.get(b).push(o); }
    const E = () => { const r = new V.Adjustment(w, { testing, light: true }).adjust1d(); return r.F * r.redundancy; };
    const out = [];
    if (!bron.size) return out;
    const e0 = E(), h = 0.05;
    for (const [b, L] of bron) {
      const zet = (d) => L.forEach((o) => { o.value += d; });
      zet(-h); const ep = E(); zet(2 * h); const em = E(); zet(-h);
      const a = (ep + em - 2 * e0) / (2 * h * h), c = (ep - em) / (2 * h);
      if (!(a > 1e4)) { out.push({ bron: b, n: L.length, mm: NaN, s_mm: Infinity, winst: 0, E: e0 }); continue; } // σ > 10 mm: niet te bepalen
      const d = -c / (2 * a);
      out.push({ bron: b, n: L.length, mm: d * 1000, s_mm: 1000 / Math.sqrt(a), winst: c * c / (4 * a), E: e0 });
    }
    return out;
  }

  // net: samengevoegd netwerk (na hernoemen en splitsen), nog zonder uitgeschakelde metingen; bekende punten zijn al toegepast.
  // zelfde: Map naam → gemeten ligging, voor punten waarvan de landmeter al zei dat die de juiste is.
  // los: bekende punten waarvan de ligging niet bij de metingen past (gevonden in een vorige ronde van deze functie).
  function meetcheck(net0, lists, S, testing, zelfde, los = []) {
    const net = net0.clone();
    const tolL = S.mc_tol_xy_mm, tolH = S.mc_tol_h_mm;
    const { namen, bekendFout } = naamgroepen(net, lists || {}, S.mc_naam_m, zelfde);
    for (const f of los) if (!bekendFout.some((x) => x.punt === f.punt)) bekendFout.push({ ...f });
    // een bekend punt op de verkeerde plek zou de hele controle bederven: hier even niet vasthouden
    for (const f of bekendFout) {
      net.removeObs((o) => o.kind === "XY" && o.frm === f.punt);
      net.point(f.punt, { x: f.xy[0], y: f.xy[1], status_xy: "vrij", fix_xy: false });
    }
    splits(net, namen); // de controle rekent alvast met het voorstel, anders bederft een dubbele naam alles
    const r2 = robuust(net, "2D", testing), r1 = robuust(net, "1D", testing);
    const C = {};
    if (r2) for (const [n, c] of Object.entries(r2.r.coords)) C[n] = { x: c[0], y: c[1], H: NaN };
    if (r1) for (const [n, h] of Object.entries(r1.r.coords)) (C[n] = C[n] || { x: NaN, y: NaN }).H = h;
    // ---- per meting
    const by = new Map();
    for (const o of net.obs) if (isTps(o)) {
      if (!by.has(o.ref)) by.set(o.ref, { ref: o.ref, st: o.frm, p: o.to, t: o.meta.time || "", edm: o.meta.edm, th: o.meta.th, bron: o.meta.bron || "", purpose: o.meta.purpose, nee: o.meta.captivate_use === false && o.meta.purpose === "normal" });
      const m = by.get(o.ref);
      m[o.kind] = o; if (o.kind === "R") m.set = o.set_id;
    }
    const mets = [...by.values()], sets = new Map();
    for (const m of mets) {
      const a = C[m.st], b = C[m.p];
      m.dw = m.len = m.lig = m.dh = m.d = NaN;
      if (!a || !b) continue;
      if (m.R && M.isNum(a.x) && M.isNum(b.x)) {
        m.d = Math.hypot(b.x - a.x, b.y - a.y);
        m.az = Math.atan2(b.x - a.x, b.y - a.y) * V.RHO;
        if (!sets.has(m.set)) sets.set(m.set, []);
        sets.get(m.set).push(m);
      }
      if (m.S && M.isNum(m.d)) m.len = (m.S.value - m.d) * 1000;
      if (m.DH && M.isNum(a.H) && M.isNum(b.H)) m.dh = (m.DH.value - (b.H - a.H)) * 1000;
    }
    for (const L of sets.values()) {
      // oriëntatie = gewogen mediaan van (azimut − richting); het gewicht is de afstand in de robuuste uitkomst
      const v = L.map((m) => ({ o: V.wrapGon(m.az - m.R.value), g: 1 / (m.R.sigma * (1 + (M.isNum(m.len) ? Math.abs(m.len) / 10 : 0))) })), ref = v[0].o;
      for (const q of v) q.o = ref + V.wrapGon(q.o - ref);
      v.sort((a, b) => a.o - b.o);
      const tot = v.reduce((s, q) => s + q.g, 0); let c = 0, ori = v[0].o;
      for (const q of v) { c += q.g; if (c >= tot / 2) { ori = q.o; break; } }
      for (const m of L) { m.dw = V.wrapGon(m.R.value + ori - m.az) / V.RHO * m.d * 1000; m.lig = Math.hypot(m.dw, M.isNum(m.len) ? m.len : 0); }
    }
    // ---- past de bekende ligging van een punt bij de metingen? Een ligging op hele meters of decimeters valt niet op als
    // 'andere plek', maar trekt het netwerk wel scheef. De slechtste loslaten en opnieuw kijken, zolang er genoeg vast blijft.
    const bekend = Object.keys(net.points).filter((p) => net.points[p].status_xy !== "vrij");
    const steun = new Set([...bekend, ...net.obs.filter((o) => o.kind === "GNSS").map((o) => o.frm)]);
    if (r2 && los.length < 6) {
      let ergst = null;
      for (const p of bekend) {
        const L = mets.filter((m) => m.p === p && M.isNum(m.dw) && M.isNum(m.len)), q = net0.points[p];
        if (!L.length || steun.size < 4 || !M.isNum(q.x)) continue;
        const v = L.map((m) => { const az = m.az / V.RHO; return [C[p].x - q.x + (m.len * Math.sin(az) + m.dw * Math.cos(az)) / 1000, C[p].y - q.y + (m.len * Math.cos(az) - m.dw * Math.sin(az)) / 1000]; });
        const mid = [0, 1].map((k) => median(v.map((x) => x[k]))), d = Math.hypot(...mid);
        if (d <= Math.max(0.05, 3 * tolL / 1000)) continue;
        // één foute meting is geen fout bekend punt: bij meer metingen moeten er minstens twee hetzelfde zeggen
        if (L.length > 1 && v.filter((x) => Math.hypot(x[0] - mid[0], x[1] - mid[1]) < d / 3).length < 2) continue;
        if (!ergst || d > ergst.afstand_m) ergst = { punt: p, afstand_m: d, xy: [q.x + mid[0], q.y + mid[1]] };
      }
      if (ergst) return meetcheck(net0, lists, S, testing, zelfde, [...los, ergst]);
    }
    for (const f of bekendFout) { const c = C[f.punt], q = net0.points[f.punt]; if (c && M.isNum(c.x)) { f.xy = [c.x, c.y]; f.afstand_m = Math.hypot(c.x - q.x, c.y - q.y); } }
    // ---- vergelijken met andere standplaatsen
    const perPunt = new Map(), perSt = new Map();
    const slechtL = (m) => m.lig > tolL, slechtH = (m) => Math.abs(m.dh) > tolH;
    for (const m of mets) {
      m.afw = slechtL(m) || slechtH(m);
      for (const [map, k] of [[perPunt, m.p], [perSt, m.st]]) { if (!map.has(k)) map.set(k, []); map.get(k).push(m); }
    }
    const gnss = new Set(net.obs.filter((o) => o.kind === "GNSS").map((o) => o.frm));
    for (const m of mets) {
      const an = perPunt.get(m.p).filter((x) => x.st !== m.st);
      m.andere = new Set(an.map((x) => x.st)).size;
      m.passen = new Set(an.filter((x) => !x.afw).map((x) => x.st)).size;
      m.gnss = gnss.has(m.p);
      // Alleen iets voorstellen als minstens twee andere standplaatsen (of GNSS) elkaar bevestigen. Spreken twee
      // metingen elkaar tegen, dan is niet te zien welke fout is: houden en de data snooping laten beslissen.
      m.twijfel = m.afw && m.passen < 2 && !m.gnss;
      m.voorstel = !m.afw || m.twijfel ? "houden" : slechtL(m) && slechtH(m) ? "uit" : slechtH(m) ? "ligging"
        // alleen weglaten wat echt afwijkt: een goede richting houdt het netwerk sterk
        : Math.abs(m.dw) <= tolL && M.isNum(m.len) ? "afstand" : Math.abs(m.len) <= tolL ? "richting" : "hoogte";
    }
    // ---- één punt, twee plekken: metingen van verschillende dagen vormen elk een eigen groep
    const verplaatst = [];
    for (const [p, L] of perPunt) {
      const dagen = new Map();
      for (const m of L) if (M.isNum(m.dw) && M.isNum(m.len)) {
        const az = m.az / V.RHO; // dwars en lengte → verschuiving in X en Y
        m.dx = m.len * Math.sin(az) + m.dw * Math.cos(az); m.dy = m.len * Math.cos(az) - m.dw * Math.sin(az);
        const d = dag(m.t); if (!dagen.has(d)) dagen.set(d, []); dagen.get(d).push(m);
      }
      if (dagen.size < 2) continue;
      const ver = [...dagen].filter(([, g]) => g.every(slechtL) && g.length >= 2);
      const goed = L.filter((m) => !slechtL(m));
      if (!ver.length || goed.length < 2) continue;
      const g = ver.flatMap(([, x]) => x), mx = median(g.map((m) => m.dx)), my = median(g.map((m) => m.dy));
      if (Math.hypot(mx, my) < 2 * tolL) continue;
      if (g.some((m) => Math.hypot(m.dx - mx, m.dy - my) > Math.hypot(mx, my) / 2)) continue;
      const mh = median(g.map((m) => m.dh).filter(M.isNum));
      verplaatst.push({ from: p, refs: g.map((m) => m.ref), dagen: ver.map(([d]) => d).sort(), afstand_mm: Math.hypot(mx, my), xyz: [C[p].x + mx / 1000, C[p].y + my / 1000, M.isNum(mh) ? C[p].H + mh / 1000 : C[p].H] });
      for (const m of g) { m.plek2 = true; m.voorstel = "houden"; } // welke plek de juiste is, weet alleen de landmeter
    }
    // ---- ligging in de job of lijst klopt niet met de metingen (bijv. een NAP-bout met afgeronde X en Y).
    // Die ligging is hier alleen een beginwaarde, maar de voorcontrole zou er goede metingen op afkeuren.
    const benadering = [];
    for (const p of perPunt.keys()) {
      const q = net.points[p], c = C[p];
      if (!q || !c || q.status_xy !== "vrij" || bekendFout.some((f) => f.punt === p) || !M.isNum(q.x) || !M.isNum(c.x)) continue;
      const d = Math.hypot(q.x - c.x, q.y - c.y);
      if (d > Math.max(S.precheck_tol_m, 0.05)) benadering.push({ punt: p, xy: [c.x, c.y], afstand_m: d });
    }
    // ---- standplaatsen
    const standplaatsen = [...perSt].map(([st, L]) => {
      L.sort((a, b) => String(a.t).localeCompare(String(b.t)));
      const aansl = new Set(L.filter((m) => m.purpose !== "normal").map((m) => m.p)).size;
      return { st, bron: L[0].bron, t: L[0].t, n: L.length, afw: L.filter((m) => m.afw).length, nee: L.filter((m) => m.nee).length, aansl };
    }).sort((a, b) => String(a.t).localeCompare(String(b.t)) || a.st.localeCompare(b.st, "nl", { numeric: true }));
    // ---- GNSS-hoogte tegenover de robuuste hoogte, per bestand en dag
    const gh = new Map();
    for (const o of net.obs) if (o.kind === "GNSSH" && C[o.frm] && M.isNum(C[o.frm].H) && perPunt.has(o.frm)) {
      const k = (o.meta.bron || "") + "|" + dag(o.meta.time);
      if (!gh.has(k)) gh.set(k, []);
      gh.get(k).push((o.value - C[o.frm].H) * 1000);
    }
    const gnssH = [...gh].map(([k, v]) => ({ bron: k.split("|")[0], dag: k.split("|")[1], n: v.length, mm: median(v) }));
    // ---- punten die maar vanaf één plek gemeten zijn; punt met én zonder stok
    const enkel = [...perPunt].filter(([p, L]) => new Set(L.map((m) => m.set || m.st)).size < 2 && !gnss.has(p) && !(net.points[p] || {}).fix_xy).map(([p]) => p).sort((a, b) => a.localeCompare(b, "nl", { numeric: true }));
    const beide = [...perPunt].filter(([, L]) => L.some((m) => m.edm === "prisma" && m.th > 0) && L.some((m) => m.edm !== "prisma")).map(([p]) => p);
    for (const m of mets) { delete m.R; delete m.S; delete m.DH; delete m.az; }
    return { metingen: mets, standplaatsen, namen, verplaatst, benadering, bekendFout, gnssH, enkel, beide, stok: stokschatting(net, testing), coords: C, tolL, tolH, f2: r2 ? r2.f.size : 0 };
  }

  V.MC = { KEUZES, splits, keuzes, stokCorrectie, naamgroepen, robuust, meetcheck, dag };
})(globalThis.V = globalThis.V || {});
