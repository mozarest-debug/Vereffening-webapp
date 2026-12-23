// ===================================================================== core.js
// Netwerk, kleinste-kwadratenvereffening (2D en 1D) met Delftse toetsing, voorcontrole.
(function (V) {
  "use strict";
  const M = V.M;
  const RHO = 200 / Math.PI;
  const wrapGon = (v) => ((((v + 200) % 400) + 400) % 400) - 200;
  const mod = (v, m) => ((v % m) + m) % m;

  // ------------------------------------------------------------- toetsing
  class Testing {
    constructor(alpha0 = 0.001, beta0 = 0.80) {
      this.alpha0 = alpha0; this.beta0 = beta0;
      this.k_w = M.normPpf(1 - alpha0 / 2);
      this.lambda0 = (this.k_w + M.normPpf(beta0)) ** 2;
      this._cache = {};
    }
    critF(r) {
      if (r <= 0) return NaN;
      if (!(r in this._cache)) this._cache[r] = M.ncx2Isf(this.beta0, r, this.lambda0) / r;
      return this._cache[r];
    }
    critBlock(b) { return this.critF(b); }
  }

  // ------------------------------------------------------------- netwerk
  function newPoint(name) {
    return { name, x: NaN, y: NaN, H: NaN, fix_xy: false, fix_h: false, code: "", status_xy: "vrij", status_h: "vrij" };
  }
  class Network {
    constructor() { this.points = {}; this.obs = []; }
    clone() {
      const n = new Network();
      for (const [k, p] of Object.entries(this.points)) n.points[k] = { ...p };
      n.obs = this.obs.map((o) => ({ ...o, meta: { ...o.meta } }));
      return n;
    }
    point(name, kw) {
      const p = this.points[name] || newPoint(name);
      if (kw) Object.assign(p, kw);
      this.points[name] = p;
      return p;
    }
    setKnown(name, dim, mode, o = {}) {
      dim = dim.toUpperCase();
      const p = this.point(name);
      const kinds = new Set();
      if (dim !== "1D") kinds.add("XY");
      if (dim !== "2D") kinds.add("HH");
      this.obs = this.obs.filter((q) => !(kinds.has(q.kind) && q.frm === name));
      if (dim !== "1D") {
        if (o.x != null) p.x = +o.x;
        if (o.y != null) p.y = +o.y;
        p.status_xy = mode; p.fix_xy = mode === "vast";
        if (mode === "gewogen") this.knownXY(name, p.x, p.y, o.sxy_mm / 1000);
      }
      if (dim !== "2D") {
        if (o.H != null) p.H = +o.H;
        p.status_h = mode; p.fix_h = mode === "vast";
        if (mode === "gewogen") this.knownH(name, p.H, o.sh_mm);
      }
      return p;
    }
    pointSources(name) {
      const s = new Set();
      for (const o of this.obs) {
        if (o.frm !== name && o.to !== name) continue;
        if (o.kind === "GNSS" || o.kind === "GNSSH") s.add("GNSS");
        else if (o.kind === "R" || o.kind === "S" || (o.kind === "DH" && o.label === "trig")) s.add("TPS");
        else if (o.kind === "DH") s.add("WP");
      }
      return s;
    }
    add(o) { o.meta = o.meta || {}; o.to = o.to || ""; o.set_id = o.set_id || ""; o.label = o.label || ""; o.ref = o.ref || ""; this.obs.push(o); return o; }
    direction(st, tg, gon, sigma_mgon, set_id, ref, meta) { return this.add({ kind: "R", frm: st, to: tg, value: +gon, sigma: sigma_mgon / 1000, set_id: set_id || st, ref, meta }); }
    distance(a, b, m, a_mm = 1, b_ppm = 1.5, ref, meta) { return this.add({ kind: "S", frm: a, to: b, value: +m, sigma: Math.hypot(a_mm / 1000, b_ppm * 1e-6 * m), ref, meta }); }
    gnssXY(p, x, y, sx, sy, sxy = 0, ref, meta) {
      sy = sy == null ? sx : sy;
      return this.add({ kind: "GNSS", frm: p, value: [+x, +y], sigma: [[sx * sx, sxy], [sxy, sy * sy]], ref, meta });
    }
    knownXY(p, x, y, sx, sy) { sy = sy == null ? sx : sy; return this.add({ kind: "XY", frm: p, value: [+x, +y], sigma: [[sx * sx, 0], [0, sy * sy]] }); }
    heightDiff(a, b, dh, sigma_mm, label = "waterpassing", ref, meta) { return this.add({ kind: "DH", frm: a, to: b, value: +dh, sigma: sigma_mm / 1000, label, ref, meta }); }
    gnssH(p, H, sigma_mm, ref, meta) { return this.add({ kind: "GNSSH", frm: p, value: +H, sigma: sigma_mm / 1000, ref, meta }); }
    knownH(p, H, sigma_mm) { return this.add({ kind: "HH", frm: p, value: +H, sigma: sigma_mm / 1000 }); }
    removeObs(pred) { const n = this.obs.length; this.obs = this.obs.filter((o) => !pred(o)); return n - this.obs.length; }
  }

  const is2D = (k) => k === "R" || k === "S" || k === "GNSS" || k === "XY";
  const is1D = (k) => k === "DH" || k === "GNSSH" || k === "HH";
  const isBlock = (k) => k === "GNSS" || k === "XY";

  // inverse 2x2
  const inv2 = (S) => { const d = S[0][0] * S[1][1] - S[0][1] * S[1][0]; return [[S[1][1] / d, -S[0][1] / d], [-S[1][0] / d, S[0][0] / d]]; };

  // S-transformatie naar de minimum-norm-oplossing over álle coördinaat-onbekenden (ook zijslagen),
  // zodat een vrij netwerk dezelfde datum krijgt als wanneer alles in één matrix was gerekend.
  // items: [{ X: [..dim], X0: [..dim], G: [[..k] per dim], J: [{c: kolom, v: [..dim]}], E: dim×dim }]
  function sTransform(items, Q, n, k, dim) {
    const solveK = (A, b) => { // k×k stelsel, Gauss met pivoting
      const m = A.map((r, i) => [...r, b[i]]);
      for (let c = 0; c < k; c++) {
        let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
        [m[c], m[p]] = [m[p], m[c]];
        for (let r = 0; r < k; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let j = c; j <= k; j++) m[r][j] -= f * m[c][j]; }
      }
      return m.map((r, i) => r[k] / r[i]);
    };
    const A = Array.from({ length: k }, () => new Array(k).fill(0)), gd = new Array(k).fill(0);
    const B = Array.from({ length: n }, () => new Float64Array(k)); // B = Σ Jᵢᵀ Gᵢ
    for (const it of items) for (let a = 0; a < dim; a++) {
      for (let u = 0; u < k; u++) { gd[u] += it.G[a][u] * (it.X[a] - it.X0[a]); for (let v = 0; v < k; v++) A[u][v] += it.G[a][u] * it.G[a][v]; }
      for (const { c, v } of it.J) for (let u = 0; u < k; u++) B[c][u] += v[a] * it.G[a][u];
    }
    const Ainv = Array.from({ length: k }, (_, j) => solveK(A, Array.from({ length: k }, (_, i) => (i === j ? 1 : 0))));
    const AinvT = (u, v) => Ainv[v][u]; // Ainv symmetrisch
    const cvec = solveK(A, gd);
    const QB = Array.from({ length: n }, () => new Float64Array(k));
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const q = Q[r * n + c]; if (q === 0) continue; for (let u = 0; u < k; u++) QB[r][u] += q * B[c][u]; }
    const H = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let r = 0; r < n; r++) for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) H[u][v] += B[r][u] * QB[r][v];
    for (const it of items) for (let a = 0; a < dim; a++) for (let b = 0; b < dim; b++) { const e = it.E[a][b]; if (e) for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) H[u][v] += it.G[a][u] * e * it.G[b][v]; }
    const AHA = Array.from({ length: k }, (_, u) => Array.from({ length: k }, (_, v) => { let t = 0; for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) t += AinvT(u, i) * H[i][j] * AinvT(j, v); return t; }));
    for (const it of items) {
      // nieuwe coördinaten
      it.Xn = it.X.map((x, a) => x - it.G[a].reduce((t, g, u) => t + g * cvec[u], 0));
      // Qall_ii (dim×dim), (Q G)_i (dim×k)
      const Qii = Array.from({ length: dim }, () => new Array(dim).fill(0)), QG = Array.from({ length: dim }, () => new Array(k).fill(0));
      for (let a = 0; a < dim; a++) {
        for (const ja of it.J) {
          for (let u = 0; u < k; u++) QG[a][u] += ja.v[a] * QB[ja.c][u];
          for (let b = 0; b < dim; b++) for (const jb of it.J) Qii[a][b] += ja.v[a] * Q[ja.c * n + jb.c] * jb.v[b];
        }
        for (let b = 0; b < dim; b++) { Qii[a][b] += it.E[a][b]; for (let u = 0; u < k; u++) QG[a][u] += it.E[a][b] * it.G[b][u]; }
      }
      it.Qn = Array.from({ length: dim }, (_, a) => Array.from({ length: dim }, (_, b) => {
        let t = Qii[a][b];
        for (let u = 0; u < k; u++) for (let v = 0; v < k; v++) t += -it.G[a][u] * AinvT(u, v) * QG[b][v] - QG[a][u] * AinvT(u, v) * it.G[b][v] + it.G[a][u] * AHA[u][v] * it.G[b][v];
        return t;
      }));
    }
  }
  const ellipseOf = (qa, qc, qb) => {
    const h = Math.sqrt(((qa - qc) / 2) ** 2 + qb * qb), l1 = (qa + qc) / 2 + h, l2 = (qa + qc) / 2 - h;
    let vx, vy;
    if (Math.abs(qb) > 1e-30) { vx = qb; vy = l1 - qa; } else if (qa >= qc) { vx = 1; vy = 0; } else { vx = 0; vy = 1; }
    return [Math.sqrt(Math.max(l1, 0)), Math.sqrt(Math.max(l2, 0)), mod(Math.atan2(vx, vy) * RHO, 200)];
  };

  // ------------------------------------------------------------- vereffening
  class Adjustment {
    constructor(net, opts = {}) {
      this.net = net;
      this.t = opts.testing || new Testing();
      this.estimateScale = !!opts.estimateScale;
      this.light = !!opts.light; // tussenstap van data snooping: externe betrouwbaarheid niet uitrekenen
    }

    // Zijslagen (punt met precies één richting en één afstand vanaf één opstelling, verder niets) hebben
    // geen overtalligheid en geen invloed op de rest. Ze worden buiten de matrix gehouden en daarna polair
    // berekend, met de standaardafwijking via voortplanting. Bij revisiejobs scheelt dat enorm veel rekentijd.
    _sideShots2d(obs) {
      const pts = this.net.points, by = new Map(), bad = new Set();
      for (const o of obs) {
        if (o.kind === "R" || o.kind === "S") {
          bad.add(o.frm);
          if (!by.has(o.to)) by.set(o.to, []);
          by.get(o.to).push(o);
        } else bad.add(o.frm);
      }
      const side = new Map();
      for (const [p, L] of by) {
        if (bad.has(p) || !pts[p] || pts[p].fix_xy || L.length !== 2) continue;
        const r = L.find((o) => o.kind === "R"), d = L.find((o) => o.kind === "S");
        if (r && d && r.frm === d.frm) side.set(p, { r, d });
      }
      return side;
    }

    adjust2d(maxIter = 20, tol = 1e-5) {
      const all = this.net.obs.filter((o) => is2D(o.kind));
      const side = this._sideShots2d(all);
      if (!side.size || V.NO_SIDESHOTS) return this._adjust2d(all, maxIter, tol);
      const skip = new Set();
      for (const { r, d } of side.values()) { skip.add(r); skip.add(d); }
      const res = this._adjust2d(all.filter((o) => !skip.has(o)), maxIter, tol);
      if (res.free && res._nullity !== 3) { V.NO_SIDESHOTS = true; try { return this._adjust2d(all, maxIter, tol); } finally { V.NO_SIDESHOTS = false; } }
      const Q = res._Q, idx = res._idx, n = Q ? Math.round(Math.sqrt(Q.length)) : 0;
      const items = [];
      const kInfo = res.extra.scale; // [1/(1+k), σ]
      const k1 = kInfo ? 1 / kInfo[0] : 1;
      for (const [p, { r, d }] of side) {
        const st = r.frm, cs = res.coords[st];
        const O = res.extra.orientations[r.set_id];
        if (!cs || O === undefined) continue;
        const az = (O + r.value) / RHO, s = d.value / k1, sa = Math.sin(az), ca = Math.cos(az);
        const x = cs[0] + s * sa, y = cs[1] + s * ca;
        // afgeleiden naar [xs, ys, oriëntatie (gon), schaal k] en naar de waarnemingen [r (gon), s]
        const J = [[1, 0, s * ca / RHO, -s * sa / k1], [0, 1, -s * sa / RHO, -s * ca / k1]];
        const cols = [idx[st + "\u0000x"], idx[st + "\u0000y"], idx["\u0001o" + r.set_id], res._kIdx >= 0 ? res._kIdx : undefined];
        const q = [[0, 0], [0, 0]];
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
          let t = 0;
          for (let i = 0; i < 4; i++) { if (cols[i] === undefined) continue; for (let j = 0; j < 4; j++) { if (cols[j] === undefined) continue; t += J[a][i] * Q[cols[i] * n + cols[j]] * J[b][j]; } }
          q[a][b] = t;
        }
        const Jo = [[s * ca / RHO, sa], [-s * sa / RHO, ca]], so = [r.sigma * r.sigma, d.sigma * d.sigma];
        const E = [[0, 0], [0, 0]];
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) E[a][b] = Jo[a][0] * so[0] * Jo[b][0] + Jo[a][1] * so[1] * Jo[b][1];
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) q[a][b] += E[a][b];
        const Jc = []; for (let i = 0; i < 4; i++) if (cols[i] !== undefined) Jc.push({ c: cols[i], v: [J[0][i], J[1][i]] });
        const p0 = this.net.points[p];
        items.push({ p, X: [x, y], X0: [M.isNum(p0.x) ? p0.x : x, M.isNum(p0.y) ? p0.y : y], J: Jc, E });
        const qa = q[0][0], qc = q[1][1], qb = q[0][1];
        res.coords[p] = [x, y];
        res.sd[p] = [Math.sqrt(Math.max(qa, 0)), Math.sqrt(Math.max(qc, 0))];
        const h = Math.sqrt(((qa - qc) / 2) ** 2 + qb * qb), l1 = (qa + qc) / 2 + h, l2 = (qa + qc) / 2 - h;
        let vx, vy;
        if (Math.abs(qb) > 1e-30) { vx = qb; vy = l1 - qa; } else if (qa >= qc) { vx = 1; vy = 0; } else { vx = 0; vy = 1; }
        res.ellipse[p] = [Math.sqrt(Math.max(l1, 0)), Math.sqrt(Math.max(l2, 0)), mod(Math.atan2(vx, vy) * RHO, 200)];
        res.unknowns.push([p, "x"], [p, "y"]);
        for (const o of [r, d]) res.obs_results.push({ obs: o, resid: [0], w: NaN, w_crit: this.t.k_w, redundancy: 0, mdb: Infinity, ext_rel: Infinity, rejected: false });
      }
      if (res.free) {
        // netwerkpunten erbij en S-transformatie (translatie x, y en rotatie) over alle punten
        for (const p of Object.keys(res.coords)) {
          if (side.has(p) || idx[p + "\u0000x"] === undefined) continue;
          const p0 = this.net.points[p];
          items.push({ p, X: [...res.coords[p]], X0: [p0.x, p0.y], J: [{ c: idx[p + "\u0000x"], v: [1, 0] }, { c: idx[p + "\u0000y"], v: [0, 1] }], E: [[0, 0], [0, 0]] });
        }
        const xm = M.mean(items.map((i) => i.X[0])), ym = M.mean(items.map((i) => i.X[1]));
        for (const it of items) it.G = [[1, 0, -(it.X[1] - ym)], [0, 1, it.X[0] - xm]];
        sTransform(items, Q, n, 3, 2);
        for (const it of items) {
          res.coords[it.p] = it.Xn;
          const q = it.Qn;
          res.sd[it.p] = [Math.sqrt(Math.max(q[0][0], 0)), Math.sqrt(Math.max(q[1][1], 0))];
          res.ellipse[it.p] = ellipseOf(q[0][0], q[1][1], q[0][1]);
        }
      }
      res.side_shots = side.size;
      delete res._Q; delete res._idx; delete res._kIdx; delete res._nullity;
      return res;
    }

    _adjust2d(obs, maxIter = 20, tol = 1e-5) {
      const net = this.net;
      const used = new Set();
      for (const o of obs) { used.add(o.frm); if (o.to) used.add(o.to); }
      const pts = [...used].sort();
      const C = {};
      for (const p of pts) {
        const q = net.points[p];
        if (!q || !(M.isNum(q.x) && M.isNum(q.y))) throw new Error(`Punt ${p} heeft geen benaderde x,y`);
        C[p] = [q.x, q.y];
      }
      const idx = {}, unk = [];
      for (const p of pts) if (!net.points[p].fix_xy) { idx[p + "\u0000x"] = unk.length; unk.push([p, "x"]); idx[p + "\u0000y"] = unk.length; unk.push([p, "y"]); }
      const sets = [...new Set(obs.filter((o) => o.kind === "R").map((o) => o.set_id))].sort();
      for (const s of sets) { idx["\u0001o" + s] = unk.length; unk.push(["o", s]); }
      const kIdx = this.estimateScale && obs.some((o) => o.kind === "S") ? unk.length : -1;
      if (kIdx >= 0) unk.push(["K", "k"]);
      const n = unk.length;
      const ix = (p) => idx[p + "\u0000x"], iy = (p) => idx[p + "\u0000y"];
      // beginwaarden oriëntaties
      const orient = {};
      for (const s of sets) {
        const v = [];
        for (const o of obs) if (o.kind === "R" && o.set_id === s) {
          const a = C[o.frm], b = C[o.to];
          v.push(wrapGon(Math.atan2(b[0] - a[0], b[1] - a[1]) * RHO - o.value));
        }
        const ref = v[0];
        orient[s] = mod(ref + M.mean(v.map((x) => wrapGon(x - ref))), 400);
      }
      let kScale = 0;
      // gewichten per blok
      const W = obs.map((o) => (isBlock(o.kind) ? inv2(o.sigma) : 1 / (o.sigma * o.sigma)));
      const coordMask = unk.map((u) => u[0] !== "o" && u[0] !== "K");

      // A als lijst van rijen [[kolom, waarde], ...], l
      const build = () => {
        const rows = [], l = [];
        for (const o of obs) {
          if (o.kind === "R" || o.kind === "S") {
            const a = C[o.frm], b = C[o.to];
            const dx = b[0] - a[0], dy = b[1] - a[1], s2 = dx * dx + dy * dy, s = Math.sqrt(s2);
            const row = [];
            let gx, gy;
            if (o.kind === "R") {
              const az = Math.atan2(dx, dy) * RHO;
              l.push(wrapGon(o.value - mod(az - orient[o.set_id], 400)));
              gx = dy / s2 * RHO; gy = -dx / s2 * RHO;
              row.push([idx["\u0001o" + o.set_id], -1]);
            } else {
              l.push(o.value - s * (1 + kScale));
              gx = dx / s * (1 + kScale); gy = dy / s * (1 + kScale);
              if (kIdx >= 0) row.push([kIdx, s]);
            }
            if (ix(o.to) !== undefined) { row.push([ix(o.to), gx]); row.push([iy(o.to), gy]); }
            if (ix(o.frm) !== undefined) { row.push([ix(o.frm), -gx]); row.push([iy(o.frm), -gy]); }
            rows.push(row);
          } else {
            const c = C[o.frm];
            l.push(o.value[0] - c[0]); l.push(o.value[1] - c[1]);
            if (ix(o.frm) !== undefined) { rows.push([[ix(o.frm), 1]]); rows.push([[iy(o.frm), 1]]); }
            else { rows.push([]); rows.push([]); }
          }
        }
        return { rows, l };
      };
      const normal = (rows, l) => {
        const N = new Float64Array(n * n), b = new Float64Array(n);
        let i = 0;
        obs.forEach((o, k) => {
          if (isBlock(o.kind)) {
            const P = W[k], r0 = rows[i], r1 = rows[i + 1];
            const R = [r0, r1];
            for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
              const p = P[u][v];
              if (p === 0) continue;
              for (const [cu, au] of R[u]) { b[cu] += au * p * l[i + v]; for (const [cv, av] of R[v]) N[cu * n + cv] += au * p * av; }
            }
            i += 2;
          } else {
            const w = W[k];
            for (const [cu, au] of rows[i]) { b[cu] += au * w * l[i]; for (const [cv, av] of rows[i]) N[cu * n + cv] += au * w * av; }
            i += 1;
          }
        });
        return { N, b };
      };
      const solve = (Q, b) => { const x = new Float64Array(n); for (let r = 0; r < n; r++) { let s = 0; for (let c = 0; c < n; c++) s += Q[r * n + c] * b[c]; x[r] = s; } return x; };

      let it = 0, inv, converged = false;
      for (it = 1; it <= maxIter; it++) {
        const { rows, l } = build();
        const { N, b } = normal(rows, l);
        // in de iteraties alleen oplossen; de inverse (voor de toetsing) pas aan het eind
        let dx = M.USE_JACOBI ? null : M.solveNormal(N, b, n, coordMask);
        if (!dx) { inv = M.invNormal(N, n, coordMask); dx = solve(inv.Q, b); }
        let mx = 0;
        unk.forEach((u, j) => {
          if (u[0] === "o") orient[u[1]] = mod(orient[u[1]] + dx[j], 400);
          else if (u[0] === "K") kScale += dx[j];
          else { C[u[0]][u[1] === "x" ? 0 : 1] += dx[j]; mx = Math.max(mx, Math.abs(dx[j])); }
        });
        if (mx < tol) { converged = true; break; }
      }
      if (it > maxIter) it = maxIter;
      const { rows, l } = build();
      const { N, b } = normal(rows, l);
      inv = M.invNormal(N, n, coordMask);
      const Qx = inv.Q;
      const dxs = solve(Qx, b);
      const e = l.map((v, i) => v - rows[i].reduce((s, [c, a]) => s + a * dxs[c], 0));
      const stats = this._statistics(obs, rows, e, W, Qx, n, unk, idx, inv, true);
      const sd = {}, ell = {};
      for (const p of pts) {
        if (ix(p) !== undefined) {
          const a = Qx[ix(p) * n + ix(p)], c = Qx[iy(p) * n + iy(p)], bq = Qx[ix(p) * n + iy(p)];
          sd[p] = [Math.sqrt(Math.max(a, 0)), Math.sqrt(Math.max(c, 0))];
          const h = Math.sqrt(((a - c) / 2) ** 2 + bq * bq);
          const l1 = (a + c) / 2 + h, l2 = (a + c) / 2 - h;
          let vx, vy;
          if (Math.abs(bq) > 1e-30) { vx = bq; vy = l1 - a; } else if (a >= c) { vx = 1; vy = 0; } else { vx = 0; vy = 1; }
          ell[p] = [Math.sqrt(Math.max(l1, 0)), Math.sqrt(Math.max(l2, 0)), mod(Math.atan2(vx, vy) * RHO, 200)];
        } else sd[p] = [0, 0];
      }
      const coords = {};
      for (const p of pts) coords[p] = [C[p][0], C[p][1]];
      return {
        // Niet uitgekomen: de F-toets rekent met gelineariseerde verbeteringen en ziet dat niet → nooit 'aanvaard'.
        dim: "2D", coords, sd, ellipse: ell, ...stats, F_ok: stats.F_ok && converged, converged, unknowns: unk, free: inv.free, iterations: it,
        extra: { orientations: orient, scale: kIdx >= 0 ? [1 / (1 + kScale), Math.sqrt(Qx[kIdx * n + kIdx])] : null },
        _Q: Qx, _idx: idx, _kIdx: kIdx, _nullity: inv.nullity,
      };
    }

    adjust1d() {
      const all = this.net.obs.filter((o) => is1D(o.kind));
      // zijslag in hoogte: punt met precies één hoogteverschil en verder niets
      const cnt = new Map();
      for (const o of all) { cnt.set(o.frm, (cnt.get(o.frm) || 0) + 1); if (o.to) cnt.set(o.to, (cnt.get(o.to) || 0) + 1); }
      const pts = this.net.points, side = new Map();
      for (const o of all) {
        if (o.kind !== "DH") continue;
        const p = cnt.get(o.to) === 1 && !pts[o.to].fix_h && cnt.get(o.frm) > 1 ? o.to : cnt.get(o.frm) === 1 && !pts[o.frm].fix_h && cnt.get(o.to) > 1 ? o.frm : null;
        if (p) side.set(p, o);
      }
      if (!side.size || V.NO_SIDESHOTS) return this._adjust1d(all);
      const skip = new Set(side.values());
      const red = all.filter((o) => !skip.has(o));
      const res = this._adjust1d(red);
      const Q = res._Q, idx = res._idx, n = Q ? Math.round(Math.sqrt(Q.length)) : 0;
      const items = [];
      for (const [p, o] of side) {
        const other = o.to === p ? o.frm : o.to, sign = o.to === p ? 1 : -1;
        if (!(other in res.coords)) continue;
        res.coords[p] = res.coords[other] + sign * o.value;
        const qo = idx[other] !== undefined ? Q[idx[other] * n + idx[other]] : 0;
        items.push({ p, other, X: [res.coords[p]], X0: [M.isNum(pts[p].H) ? pts[p].H : res.coords[p]], J: idx[other] !== undefined ? [{ c: idx[other], v: [1] }] : [], E: [[o.sigma * o.sigma]] });
        res.sd[p] = Math.sqrt(Math.max(qo, 0) + o.sigma * o.sigma);
        res.unknowns.push([p, "H"]);
        res.obs_results.push({ obs: o, resid: [0], w: NaN, w_crit: this.t.k_w, redundancy: 0, mdb: Infinity, ext_rel: Infinity, rejected: false });
      }
      if (res.free) {
        // vrije componenten (zonder vaste of absolute hoogte) bepalen; per component één verschuiving
        const par = new Map(), find = (a) => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
        const add = (a) => { if (!par.has(a)) par.set(a, a); };
        for (const o of red) { add(o.frm); if (o.to) { add(o.to); par.set(find(o.frm), find(o.to)); } }
        const abs = new Set();
        for (const o of red) if (o.kind !== "DH") abs.add(find(o.frm));
        for (const a of par.keys()) if (pts[a].fix_h) abs.add(find(a));
        const comps = [...new Set([...par.keys()].map(find))].filter((c) => !abs.has(c));
        if (comps.length !== res._nullity) { V.NO_SIDESHOTS = true; try { return this._adjust1d(all); } finally { V.NO_SIDESHOTS = false; } }
        const ci = new Map(comps.map((c, i) => [c, i]));
        for (const p of Object.keys(idx)) items.push({ p, X: [res.coords[p]], X0: [M.isNum(pts[p].H) ? pts[p].H : 0], J: [{ c: idx[p], v: [1] }], E: [[0]] });
        const kk = comps.length;
        for (const it of items) { const c = ci.get(find(it.other || it.p)); it.G = [Array.from({ length: kk }, (_, u) => (u === c ? 1 : 0))]; }
        sTransform(items, Q, n, kk, 1);
        for (const it of items) { res.coords[it.p] = it.Xn[0]; res.sd[it.p] = Math.sqrt(Math.max(it.Qn[0][0], 0)); }
      }
      res.side_shots = side.size;
      delete res._Q; delete res._idx; delete res._nullity;
      return res;
    }

    _adjust1d(obs) {
      const net = this.net;
      const set = new Set();
      for (const o of obs) { set.add(o.frm); if (o.to) set.add(o.to); }
      const pts = [...set].sort();
      const idx = {}, unk = [];
      for (const p of pts) if (!net.points[p].fix_h) { idx[p] = unk.length; unk.push([p, "H"]); }
      const n = unk.length;
      const H0 = {};
      for (const p of pts) { const h = net.points[p].H; H0[p] = M.isNum(h) ? h : 0; }
      const W = obs.map((o) => 1 / (o.sigma * o.sigma));
      const rows = [], l = [];
      for (const o of obs) {
        const row = [];
        if (o.kind === "DH") {
          l.push(o.value - (H0[o.to] - H0[o.frm]));
          if (idx[o.to] !== undefined) row.push([idx[o.to], 1]);
          if (idx[o.frm] !== undefined) row.push([idx[o.frm], -1]);
        } else {
          l.push(o.value - H0[o.frm]);
          if (idx[o.frm] !== undefined) row.push([idx[o.frm], 1]);
        }
        rows.push(row);
      }
      const N = new Float64Array(n * n), b = new Float64Array(n);
      rows.forEach((row, i) => { for (const [cu, au] of row) { b[cu] += au * W[i] * l[i]; for (const [cv, av] of row) N[cu * n + cv] += au * W[i] * av; } });
      const inv = M.invNormal(N, n, null);
      const Qx = inv.Q;
      const dx = new Float64Array(n);
      for (let r = 0; r < n; r++) { let s = 0; for (let c = 0; c < n; c++) s += Qx[r * n + c] * b[c]; dx[r] = s; }
      const Hs = { ...H0 };
      for (const p in idx) Hs[p] += dx[idx[p]];
      const e = l.map((v, i) => v - rows[i].reduce((s, [c, a]) => s + a * dx[c], 0));
      const stats = this._statistics(obs, rows, e, W, Qx, n, unk, idx, inv, false);
      const sd = {};
      for (const p of pts) sd[p] = idx[p] !== undefined ? Math.sqrt(Math.max(Qx[idx[p] * n + idx[p]], 0)) : 0;
      return { dim: "1D", coords: Hs, sd, ellipse: {}, ...stats, unknowns: unk, free: inv.free, iterations: 1, extra: {}, _Q: Qx, _idx: idx, _nullity: inv.nullity };
    }

    _statistics(obs, rows, e, W, Qx, n, unk, idx, inv, dim2) {
      const m = rows.length;
      const r = m - (n - inv.nullity);
      let ePe = 0, i = 0;
      obs.forEach((o, k) => {
        if (isBlock(o.kind)) { const P = W[k]; ePe += e[i] * (P[0][0] * e[i] + P[0][1] * e[i + 1]) + e[i + 1] * (P[1][0] * e[i] + P[1][1] * e[i + 1]); i += 2; }
        else { ePe += e[i] * e[i] * W[k]; i += 1; }
      });
      const s02 = r > 0 ? ePe / r : NaN;
      const Fcrit = this.t.critF(r);
      // Qx * a (a = rij van A)
      // Q is symmetrisch: rij c in plaats van kolom c (loopt aaneengesloten door het geheugen)
      const Qa = (row) => { const v = new Float64Array(n); for (const [c, a] of row) { const o = c * n; for (let j = 0; j < n; j++) v[j] += Qx[o + j] * a; } return v; };
      const aQa = (r1, v) => r1.reduce((s, [c, a]) => s + a * v[c], 0);
      const coordPts = unk.filter((u) => u[0] !== "o" && u[0] !== "K").map((u) => u[0]);
      const ptsU = [...new Set(coordPts)];
      const jx = dim2 ? ptsU.map((p) => idx[p + "\u0000x"]) : [], jy = dim2 ? ptsU.map((p) => idx[p + "\u0000y"]) : [];
      const maxShift = (dx) => {
        if (this.light) return NaN;
        let best = 0;
        if (dim2) for (let j = 0; j < jx.length; j++) best = Math.max(best, Math.hypot(dx[jx[j]], dx[jy[j]]));
        else for (let j = 0; j < n; j++) best = Math.max(best, Math.abs(dx[j]));
        return best;
      };
      const out = [];
      i = 0;
      obs.forEach((o, k) => {
        if (!isBlock(o.kind)) {
          const w = W[k], v = Qa(rows[i]);
          const qe = o.sigma * o.sigma - aQa(rows[i], v);
          const q = w * w * qe;
          let wt, mdb, ext;
          if (q < 1e-14 || qe * w < 1e-9) { wt = NaN; mdb = Infinity; ext = Infinity; } // r ≈ 0: niet toetsbaar
          else {
            wt = (w * e[i]) / Math.sqrt(q);
            mdb = Math.sqrt(this.t.lambda0 / q);
            ext = this.light ? NaN : maxShift(v.map((x) => x * w * mdb));
          }
          const crit = this.t.k_w;
          out.push({ obs: o, resid: [e[i]], w: wt, w_crit: crit, redundancy: qe * w, mdb, ext_rel: ext, rejected: M.isNum(wt) && Math.abs(wt) > crit });
          i += 1;
        } else {
          const P = W[k], r0 = rows[i], r1 = rows[i + 1];
          const v0 = Qa(r0), v1 = Qa(r1);
          const S = o.sigma;
          const Qe = [[S[0][0] - aQa(r0, v0), S[0][1] - aQa(r0, v1)], [S[1][0] - aQa(r1, v0), S[1][1] - aQa(r1, v1)]];
          const mul = (A, B) => [[A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1]], [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1]]];
          const Qb = mul(mul(P, Qe), P);
          const Pe = [P[0][0] * e[i] + P[0][1] * e[i + 1], P[1][0] * e[i] + P[1][1] * e[i + 1]];
          let T, mdb, ext, rank = 2;
          const det = Qb[0][0] * Qb[1][1] - Qb[0][1] * Qb[1][0];
          if (Math.abs(det) < 1e-30 || !(Qb[0][0] > 0) || !(Qb[1][1] > 0)) { T = NaN; mdb = [Infinity, Infinity]; ext = Infinity; }
          else {
            // Bloktoets via de redundantie-eigenwaarden (Qb v = λ P v): een richting met λ ≈ 0 is niet
            // controleerbaar en wordt weggelaten (anders deelt de toets ruis door bijna nul); T/b met b = rang.
            const c00 = Math.sqrt(P[0][0]), c10 = P[1][0] / c00, c11 = Math.sqrt(Math.max(P[1][1] - c10 * c10, 1e-300));
            const ci = [[1 / c00, 0], [-c10 / (c00 * c11), 1 / c11]]; // C⁻¹ met P = C Cᵀ
            const Mq = mul(mul(ci, Qb), [[ci[0][0], ci[1][0]], [ci[0][1], ci[1][1]]]);
            const tr = Mq[0][0] + Mq[1][1], dif = Math.sqrt(((Mq[0][0] - Mq[1][1]) / 2) ** 2 + Mq[0][1] * Mq[0][1]);
            const lam = [tr / 2 + dif, tr / 2 - dif];
            let u0;
            if (Math.abs(Mq[0][1]) > 1e-300) u0 = [Mq[0][1], lam[0] - Mq[0][0]]; else u0 = Mq[0][0] >= Mq[1][1] ? [1, 0] : [0, 1];
            const un = Math.hypot(u0[0], u0[1]); u0 = [u0[0] / un, u0[1] / un];
            const U = [u0, [-u0[1], u0[0]]];
            const z = [ci[0][0] * Pe[0] + ci[0][1] * Pe[1], ci[1][0] * Pe[0] + ci[1][1] * Pe[1]];
            let Tsum = 0;
            rank = 0;
            for (let kk = 0; kk < 2; kk++) if (lam[kk] > 1e-6) { const pz = U[kk][0] * z[0] + U[kk][1] * z[1]; Tsum += pz * pz / lam[kk]; rank++; }
            T = rank ? Tsum / rank : NaN;
            mdb = [Math.sqrt(this.t.lambda0 / Qb[0][0]), Math.sqrt(this.t.lambda0 / Qb[1][1])];
            ext = 0;
            for (let c = 0; c < 2; c++) {
              const dx = new Float64Array(n);
              for (let j = 0; j < n; j++) dx[j] = (v0[j] * P[0][c] + v1[j] * P[1][c]) * mdb[c];
              ext = Math.max(ext, maxShift(dx));
            }
          }
          const R = mul(Qe, P);
          const crit = this.t.critBlock(rank || 2);
          out.push({ obs: o, resid: [e[i], e[i + 1]], w: T, w_crit: crit, redundancy: (R[0][0] + R[1][1]) / 2, mdb, ext_rel: ext, rejected: M.isNum(T) && T > crit });
          i += 2;
        }
      });
      return { sigma0_hat2: s02, redundancy: r, F: s02, F_crit: Fcrit, F_ok: s02 <= Fcrit, obs_results: out };
    }
  }

  // ------------------------------------------------------------- voorcontrole
  function precheck(net, tol_m = 0.30, tol_rel = 0.002, suggest_tol_m = 0.15) {
    const pts = net.points;
    const ok = (p) => pts[p] && M.isNum(pts[p].x) && M.isNum(pts[p].y);
    const dist = new Map();
    for (const o of net.obs) if (o.kind === "S") dist.set(o.ref + "\u0000" + o.frm + "\u0000" + o.to, o.value);
    const sets = new Map();
    for (const o of net.obs) {
      if (o.kind === "R" && ok(o.to)) {
        const D = dist.get(o.ref + "\u0000" + o.frm + "\u0000" + o.to);
        if (D) {
          const a = o.value / RHO;
          if (!sets.has(o.set_id)) sets.set(o.set_id, []);
          sets.get(o.set_id).push([o, [D * Math.sin(a), D * Math.cos(a)], D]);
        }
      }
    }
    const out = [];
    for (const lst of sets.values()) {
      if (lst.length < 3) continue;
      const L = lst.map((x) => x[1]), G = lst.map(([o]) => [pts[o.to].x, pts[o.to].y]), Dd = lst.map((x) => x[2]);
      let use = lst.map(() => true), dev = [], P = [];
      for (let it = 0; it < 5; it++) {
        const sel = (A) => A.filter((_, k) => use[k]);
        const Lu = sel(L), Gu = sel(G);
        const mL = [M.mean(Lu.map((v) => v[0])), M.mean(Lu.map((v) => v[1]))];
        const mG = [M.mean(Gu.map((v) => v[0])), M.mean(Gu.map((v) => v[1]))];
        let num = 0, den = 0;
        Lu.forEach((lv, k) => {
          const lx = lv[0] - mL[0], ly = lv[1] - mL[1], gx = Gu[k][0] - mG[0], gy = Gu[k][1] - mG[1];
          num += lx * gy - ly * gx; den += lx * gx + ly * gy;
        });
        const rot = Math.atan2(num, den), c = Math.cos(rot), s = Math.sin(rot);
        const t0 = [mG[0] - (c * mL[0] - s * mL[1]), mG[1] - (s * mL[0] + c * mL[1])];
        P = L.map((lv) => [c * lv[0] - s * lv[1] + t0[0], s * lv[0] + c * lv[1] + t0[1]]);
        dev = P.map((pv, k) => Math.hypot(pv[0] - G[k][0], pv[1] - G[k][1]));
        const med = M.median(dev.filter((_, k) => use[k]));
        const nw = dev.map((d, k) => d <= Math.max(tol_m + tol_rel * Dd[k], 3 * med));
        const cnt = nw.filter(Boolean).length;
        if (cnt < 3 || nw.every((v, k) => v === use[k])) break;
        use = nw;
      }
      lst.forEach(([o, , D], k) => {
        if (dev[k] > tol_m + tol_rel * D) {
          let best = null, bd = 1e9;
          for (const [nm, q] of Object.entries(pts)) {
            if (nm === o.frm || !M.isNum(q.x)) continue;
            const d = Math.hypot(P[k][0] - q.x, P[k][1] - q.y);
            if (d < bd) { best = nm; bd = d; }
          }
          out.push({ ref: o.ref, station: o.frm, doel: o.to, afwijking_m: dev[k], past_op: bd < suggest_tol_m + tol_rel * D && best !== o.to ? best : null, past_afstand_m: bd, set_id: o.set_id });
        }
      });
    }
    return out;
  }

  V.RHO = RHO; V.wrapGon = wrapGon; V.mod = mod;
  V.Testing = Testing; V.Network = Network; V.Adjustment = Adjustment; V.precheck = precheck;
  V.is2D = is2D; V.is1D = is1D;
})(globalThis.V = globalThis.V || {});
