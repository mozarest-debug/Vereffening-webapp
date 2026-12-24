// ===================================================================== app.js
// Interface van de webapp. Alles draait lokaal in de browser; er gaat niets over internet.
(function (V) {
  "use strict";
  const M = V.M;
  const VERSION = "1.6";
  const THEME_KEY = "vereffening.thema";
  const BUSY_KEY = "vereffening.rekenen";
  const PRESET_KEY = "vereffening.exportvoorinstellingen";
  const THEMES = [["modern", "Modern", "In de stijl van de NLCS-handleidingen", true], ["classic", "Classic", "De oorspronkelijke stijl van de app"], ["veldwerk", "Veldwerk", "Warm en rond, zoals de Veldwerk-app"], ["veldwerk-donker", "Veldwerk donker", "Zelfde stijl in donker: prettig bij weinig licht"]];
  const LS_KEY = "vereffening.project.v1";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const nl = (v, d = 1) => (M.isNum(v) ? v.toFixed(d).replace(".", ",").replace(/^-/, "−") : "–");
  const sg = (v, d = 1) => (M.isNum(v) ? (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d).replace(".", ",") : "–");
  const mm = (v, d = 1) => (M.isNum(v) ? nl(v * 1000, d) : "–");
  const natural = (a, b) => String(a).localeCompare(String(b), "nl", { numeric: true });
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ------------------------------------------------------------- toestand
  let S = null;          // projecttoestand (wordt opgeslagen)
  let RES = [];          // rekenresultaten per stap
  let PROJ = null;
  let TRANS = null;
  const UI = { pending: [], unsaved: false, fh: null, modal: null, themeOpen: false, psel: new Set(), view: "stappen", stage: 0, tab: "bestanden", dim: "2D", phase: "aansluitend", pfilter: "alle", psearch: "", showAllObs: false, settingsTarget: "project", mapLayers: { punten: true, nummers: true, waarnemingen: true, gnss: true, verworpen: true, ellipsen: true, raster: false }, ellScale: "auto", dxfVisible: true, dxf3d: true, exp: null };

  function defaultProject() {
    return { version: VERSION, name: "Nieuw project", settings: V.defaultSettings(), stages: [], codes: V.CODELIST || { name: "", codes: {} }, exportOpts: null, corrections: [], csv: null };
  }
  const codeDesc = (c) => (c && S.codes && S.codes.codes[c]) || "";
  const ROLE = { 900: "nap", 515: "nap", 906: "opstelplaats", 907: "grondslag", 909: "grondslag", 910: "grondslag", 911: "hoogte" };

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(S)); UI.saveErr = false; }
    catch (e) { UI.saveErr = true; }
  }
  function load() {
    try { const t = localStorage.getItem(LS_KEY); if (t) { const p = JSON.parse(t); return migrate(p); } } catch (e) { /* leeg of geblokkeerd */ }
    return defaultProject();
  }
  function migrate(p) {
    p.settings = Object.assign(V.defaultSettings(), p.settings || {});
    p.codes = p.codes && p.codes.codes ? p.codes : V.CODELIST || { name: "", codes: {} };
    p.stages = (p.stages || []).map((s) => Object.assign(V.newStage(s.name), s));
    p.corrections = Array.isArray(p.corrections) ? p.corrections : [];
    return p;
  }

  // ------------------------------------------------------------- rekenen
  function getTrans() {
    if (!TRANS) {
      const G = V.GRIDDATA;
      TRANS = new V.TransformatieRdNap(V.Grid.fromPacked(G.rdcorr.meta, G.rdcorr.b64), V.Grid.fromPacked(G.nlgeo.meta, G.nlgeo.b64));
    }
    return TRANS;
  }
  function compute() {
    PROJ = new V.Project(getTrans(), S.settings);
    PROJ.stages = S.stages;
    PROJ.corrections = S.corrections || [];
    const t0 = performance.now();
    // vlag: blijft staan als de browser tijdens het rekenen wordt afgesloten, zodat de app de volgende keer niet automatisch opnieuw gaat rekenen
    try { localStorage.setItem(BUSY_KEY, String(Date.now())); } catch (e) { /* geen opslag */ }
    try { RES = PROJ.run(); } catch (e) { RES = []; toast("Fout bij rekenen: " + e.message); console.error(e); }
    try { localStorage.removeItem(BUSY_KEY); } catch (e) { /* geen opslag */ }
    UI.lastMs = performance.now() - t0;
    UI.pending = [];
  }
  // Rekenen gebeurt alleen met de knop Herberekenen (en bij het openen van een project).
  // Elke wijziging komt in de lijst UI.pending; de oude uitkomst blijft grijs zichtbaar.
  function changed(opts = {}) {
    save();
    UI.unsaved = true;
    if (!opts.norecalc) {
      const why = opts.why || UI._why || "wijziging";
      UI.pending = UI.pending.filter((w) => w !== why);
      UI.pending.push(why);
    }
    render();
  }
  function recalc(msg) {
    const b = document.getElementById("busy");
    if (b) b.hidden = false;
    requestAnimationFrame(() => setTimeout(() => {
      compute(); render();
      if (msg !== false) toast(msg || `Doorgerekend in ${nl((UI.lastMs || 0) / 1000, 1)} s`, 2200);
    }, 20));
  }
  function toast(t, ms = 3500) {
    document.querySelectorAll(".toast").forEach((t0) => t0.remove());
    const el = document.createElement("div");
    el.className = "toast"; el.textContent = t; document.body.appendChild(el);
    setTimeout(() => el.remove(), ms);
  }
  const curStage = () => S.stages[UI.stage];
  // resultaten horen bij het stap-object, zodat verschuiven of verwijderen vóór het herberekenen niets door elkaar haalt
  const resOf = (st) => (st ? RES.find((r) => r && r.stage === st) : undefined);
  const curRes = () => resOf(curStage());

  // ------------------------------------------------------------- bestanden
  function decode(buf) {
    const u8 = new Uint8Array(buf);
    if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder("utf-16le").decode(u8);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); } catch (e) { return new TextDecoder("windows-1252").decode(u8); }
  }
  function detect(name, text) {
    const ext = (name.split(".").pop() || "").toLowerCase();
    if (ext === "tco") return "move3-tco";
    if (ext === "obs") return "move3";
    if (ext === "prj") return "skip";
    if (ext === "job") return "job";
    if (ext === "dwg" || ext === "jxl" || ext === "jpg" || ext === "jpeg" || ext === "pdf" || ext === "xlsx") return "skip";
    if (ext === "dc" || /^00NM/.test(text.slice(0, 4))) return "dc";
    if (/^For M5\|/m.test(text.slice(0, 4000))) return "dini";
    if (ext === "xml" || /^\s*<\?xml|<LandXML/i.test(text.slice(0, 2000))) return /LandXML/i.test(text.slice(0, 5000)) ? "hexml" : "codelist";
    const first = text.split(/\r?\n/).find((l) => l.trim()) || "";
    if (ext === "gsi" || /^\*?(11|41)[0-9.]{4}[+-]/.test(first.trim())) return "gsi";
    return "coords";
  }
  function makeTag(st, kind, text, name) {
    let base = "LIJST";
    if (kind === "hexml") base = /ObservationGroup/.test(text) ? "TPS" : "GNSS";
    else if (kind === "gsi") base = V.detectKind(V.readGsi(text.slice(0, 20000))) === "waterpassing" ? "WP" : "TS";
    else if (kind === "move3") base = "M3";
    else if (kind === "dini") base = "WP";
    else if (kind === "dc") base = "GNSS";
    else if (kind === "job") base = "TPS";
    else if (kind === "coords") base = /nap/i.test(name) ? "NAP" : "LIJST";
    const used = new Set(st.sources.map((s) => s.tag));
    let tag = base, k = 2;
    while (used.has(tag)) tag = base + k++;
    return tag;
  }
  async function addFiles(fileList, stageIdx) {
    const files = await Promise.all([...fileList].map(async (f) => {
      const buf = await f.arrayBuffer();
      if (/\.job$/i.test(f.name)) return { name: f.name, text: "", b64: V.bytesToB64(new Uint8Array(buf)) };
      return { name: f.name, text: decode(buf) };
    }));
    if (stageIdx === undefined) {
      if (!S.stages.length) S.stages.push(V.newStage((files[0] ? files[0].name.replace(/\.[^.]+$/, "") : "Meting").slice(0, 40)));
      stageIdx = UI.stage < S.stages.length ? UI.stage : 0;
    }
    const st = S.stages[stageIdx];
    const tcos = {};
    let n = 0;
    for (const f of files) if (detect(f.name, f.text) === "move3-tco") tcos[f.name.replace(/\.[^.]+$/, "").toLowerCase()] = f.text;
    for (const f of files) {
      const kind = detect(f.name, f.text);
      if (kind === "skip" || kind === "move3-tco") continue;
      if (kind === "codelist") { loadCodelist(f.text, f.name); continue; }
      const src = { id: uid(), name: f.name, kind, text: f.text, options: {}, disabled: false };
      if (kind === "job") src.b64 = f.b64;
      if (kind === "move3") {
        src.tco = tcos[f.name.replace(/\.[^.]+$/, "").toLowerCase()];
        if (!src.tco) { toast(`${f.name}: kies het .tco-bestand samen met het .obs-bestand`); continue; }
        src.options.phase = "gewogen";
      }
      src.tag = makeTag(st, kind, f.text, f.name);
      st.sources.push(src);
      n++;
    }
    UI.view = "stap"; UI.stage = stageIdx; UI.tab = "bestanden";
    if (!n) { render(); return; }
    toast(`${n} bestand${n > 1 ? "en" : ""} toegevoegd aan ${st.name}`);
    if (S.name === "Nieuw project" && !S.nameAsked) {
      S.nameAsked = true;
      const sg0 = suggestName(files.map((f) => f.name));
      UI.modal = { kind: "name", first: true, name: sg0.name, from: sg0.from };
    }
    changed({ why: `${n} bestand${n > 1 ? "en" : ""} toegevoegd aan ${st.name}` });
  }
  function loadCodelist(text, name) {
    try {
      const doc = V.parseXML(text), codes = {};
      for (const g of doc.getElementsByTagName("*")) {
        if (g.localName !== "Code") continue;
        const c = g.getAttribute("codeName");
        if (c) codes[c] = g.getAttribute("codeDesc") || "";
      }
      if (!Object.keys(codes).length) throw new Error("geen codes gevonden");
      S.codes = { name: name.replace(/\.xml$/i, ""), codes };
      toast(`Codelijst ${S.codes.name} geladen (${Object.keys(codes).length} codes)`);
      changed({ norecalc: true });
    } catch (e) { toast("Codelijst niet gelezen: " + e.message); }
  }
  function download(name, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  const safeName = (s) => String(s).replace(/[^\w\-]+/g, "_").replace(/^_+|_+$/g, "") || "project";
  function pickFiles(accept, multiple, cb) {
    const i = document.createElement("input");
    i.type = "file"; i.multiple = multiple; if (accept) i.accept = accept;
    i.onchange = () => cb(i.files);
    i.click();
  }

  // ------------------------------------------------------------- afgeleide info
  const notConv = (...rs) => rs.some((r) => r && r.converged === false);
  function stageStatus(R) {
    if (!R) return { cls: "", text: "nog niet berekend" };
    if (R.error) return { cls: "bad", text: R.error };
    const parts = [];
    let bad = false;
    for (const [lab, r, t] of [["2D", R.r2, R.r2_test], ["1D", R.r1, R.r1_test]]) {
      const x = t || r;
      if (!x) continue;
      if (notConv(r, t)) { bad = true; parts.push(`${lab} komt niet uit: coördinaten niet gebruiken`); continue; }
      if (x.redundancy === 0) { parts.push(`${lab} niet toetsbaar (r = 0)`); continue; }
      const nrej = x.obs_results.filter((o) => o.rejected).length;
      if (!x.F_ok || nrej) bad = true;
      parts.push(`${lab} ${x.F_ok ? "aanvaard" : "verworpen"} · F ${nl(x.F, 2)}` + (nrej ? ` · ${nrej} verworpen` : ""));
    }
    return { cls: bad ? "bad" : "ok", text: parts.join(" · ") || "geen waarnemingen" };
  }
  function stageWarnings(R) {
    const W = [];
    if (!R || R.error) return W;
    const c = R.checks;
    for (const l of c.leveling) for (const d of l.diagnoses) W.push(d.tekst);
    for (const g of c.gnssOcc) if (!g.ok) W.push(`${g.punt}: GNSS-bezettingen ${nl(g.dxy_mm, 0)} mm ligging / ${nl(g.dh_mm, 0)} mm hoogte uit elkaar`);
    for (const p of c.precheck) W.push(`Voorcontrole: ${p.station} → ${p.doel} ${p.kept ? "wijkt af (teruggezet)" : "uitgeschakeld"}` + (p.past_op ? ` · past op ${p.past_op}` : ""));
    if (c.snooping.length) W.push(`Data snooping: ${c.snooping.length} waarneming(en) verwijderd`);
    if (c.uncontrolled.length) W.push(`${c.uncontrolled.length} ongecontroleerd punt(en): ${c.uncontrolled.slice(0, 6).join(", ")}${c.uncontrolled.length > 6 ? " …" : ""}`);
    for (const w of c.warnings) W.push(w);
    if (c.gnssHctrl) for (const x of c.gnssHctrl.items) if (Math.abs(x.mm - c.gnssHctrl.median_mm) > c.gnssHctrl.tol_mm) W.push(`${x.punt}: GNSS-hoogte wijkt ${sg(x.mm - c.gnssHctrl.median_mm, 0)} mm af van de mediaan`);
    return W;
  }
  function delivers(R) {
    if (!R || R.error) return "";
    const pts = Object.entries(R.coords).filter(([n, c]) => c.code !== "906" && !n.includes("#") && (c.status_xy === "vrij" || c.status_h === "vrij"));
    const byCode = {};
    for (const [, c] of pts) { const k = c.code || "–"; byCode[k] = (byCode[k] || 0) + 1; }
    const sxy = pts.map(([, c]) => Math.max(c.sx || 0, c.sy || 0)).filter((v) => v > 0);
    const sh = pts.map(([, c]) => c.sH || 0).filter((v) => v > 0);
    const what = Object.entries(byCode).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${n}× ${k === "–" ? "zonder code" : k + (codeDesc(k) ? " " + codeDesc(k) : "")}`).join(" · ");
    return `${what}` + (sxy.length ? ` · σ ligging ${mm(Math.min(...sxy), 0)}–${mm(Math.max(...sxy), 0)} mm` : "") + (sh.length ? ` · σH ${mm(Math.min(...sh))}–${mm(Math.max(...sh))} mm` : "");
  }
  function pointInfo(R) {
    // per punt: code, bronnen, status, opmerkingen
    const out = {};
    if (!R || !R.net) return out;
    const net = R.net, c = R.checks;
    for (const [n, p] of Object.entries(net.points)) {
      if (p.code === "HI") continue;
      out[n] = { name: n, code: p.code || "", was: p.was || "", code_was: p.code_was, gnss: new Set(), tps: new Set(), wp: false, status_xy: p.status_xy, status_h: p.status_h, notes: [], res: R.coords[n] };
    }
    for (const o of net.obs) {
      const a = out[o.frm], b = out[o.to];
      if (o.kind === "GNSS") a && a.gnss.add(o.ref);
      if (o.kind === "R" && b) b.tps.add(o.set_id);
      if (o.kind === "DH" && o.label === "waterpassing") { if (a) a.wp = true; if (b) b.wp = true; }
    }
    for (const n of c.uncontrolled) if (out[n]) out[n].notes.push({ cls: "warn", t: "Ongecontroleerd: maar één opstelling" });
    for (const g of c.gnssOcc) if (!g.ok && out[g.punt]) out[g.punt].notes.push({ cls: "warn", t: `GNSS-bezettingen ${nl(g.dxy_mm, 0)}/${nl(g.dh_mm, 0)} mm uit elkaar` });
    for (const g of c.precheck) { if (out[g.doel]) out[g.doel].notes.push({ cls: "warn", t: `Meting vanaf ${g.station} ${g.kept ? "wijkt af" : "uitgeschakeld"} (voorcontrole)` }); if (g.past_op && out[g.past_op]) out[g.past_op].notes.push({ cls: "warn", t: `Meting ${g.station} → ${g.doel} past op dit punt` }); }
    for (const s of c.snooping) { const p = out[s.to] || out[s.frm]; if (p) p.notes.push({ cls: "warn", t: `Data snooping: ${s.kind} verwijderd` }); }
    const ov = (curStageOf(R) || {}).overrides || {};
    for (const n of Object.keys(ov)) if (out[n]) out[n].notes.push({ cls: "info", t: "Status handmatig aangepast" });
    for (const p of Object.values(out)) if (p.code === "906") p.notes.push({ cls: "", t: "Opstelpunt · standaard niet in export" });
    return out;
  }
  const curStageOf = (R) => (R && R.stage) || S.stages.find((s) => s.name === R.name);
  const allResults = () => RES.filter((r) => r && !r.error);

  // ------------------------------------------------------------- render
  const ICON = {
    logo: '<svg width="28" height="28" viewBox="0 0 28 28" fill="none" style="stroke:var(--logo)" stroke-width="2" aria-hidden="true"><path d="M4 22 L14 5 L24 22 Z"/><circle cx="14" cy="5" r="2.5" style="fill:var(--logo)"/><circle cx="4" cy="22" r="2.5" style="fill:var(--logo)"/><circle cx="24" cy="22" r="2.5" style="fill:var(--logo)"/></svg>',
    chev: '<svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    expand: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    ext: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    refresh: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  };
  function header() {
    const inStage = UI.view === "stap" && curStage();
    let nav;
    if (inStage) {
      nav = `<nav class="crumb" aria-label="Waar ben ik"><button class="nav-link" data-act="view" data-v="stappen">Stappen</button><span class="sep">›</span>
        <label><span class="sr" style="position:absolute;width:1px;height:1px;overflow:hidden">Stap kiezen</span><select data-act="pickstage">${S.stages.map((s, i) => `<option value="${i}" ${i === UI.stage ? "selected" : ""}>Stap ${i + 1} · ${esc(s.name)}</option>`).join("")}</select></label></nav>
        <nav class="nav" aria-label="Schermen van deze stap">${[["bestanden", "Bestanden"], ["meetcheck", "Meetcheck"], ["punten", "Punten"], ["vereffening", "Vereffening"], ["export", "Export"]].map(([k, l]) => `<button class="${UI.tab === k ? "on" : ""}" data-act="tab" data-v="${k}">${l}</button>`).join("")}</nav>`;
    } else {
      nav = `<nav class="nav" aria-label="Hoofdmenu">${[["stappen", "Stappen"], ["controles", "Controles"], ["instellingen", "Instellingen"]].map(([k, l]) => `<button class="${UI.view === k ? "on" : ""}" data-act="view" data-v="${k}">${l}</button>`).join("")}</nav>`;
    }
    const np = UI.pending.length;
    return `<header class="top noprint"><button class="logo" data-act="theme-menu" aria-haspopup="menu" aria-expanded="${UI.themeOpen}" title="Weergave kiezen">${ICON.logo} Vereffening ${ICON.chev}</button>${nav}
      <div class="projbox">Project: <button class="pname" data-act="rename-project" title="Naam wijzigen">${esc(S.name)}</button>${UI.unsaved ? '<span class="dot" title="Er zijn wijzigingen die nog niet in een projectbestand zijn opgeslagen" aria-label="niet opgeslagen"></span>' : ""}
        ${S.stages.length ? `<button class="recalc" data-act="recalc" title="Alle stappen opnieuw rekenen">${ICON.refresh} Herberekenen${np ? `<span class="n">${np}</span>` : ""}</button>` : ""}
        <button data-act="save-file" title="${UI.fh ? `Opslaan in ${esc(UI.fh.name)}` : "Project als bestand opslaan"}">Opslaan</button><button data-act="save-as">Opslaan als…</button><button data-act="open-file" title="Projectbestand openen">Openen</button><button data-act="new-project">Nieuw</button></div></header><div class="stripe noprint"></div>`;
  }
  function staleBar() {
    const np = UI.pending.length;
    if (!np || !S.stages.length) return "";
    const list = UI.pending.slice(-4).map(esc).join(" · ") + (np > 4 ? ` · en ${np - 4} meer` : "");
    return `<div class="stalebar noprint" role="status"><div><div class="what"><b>${np} wijziging${np > 1 ? "en" : ""} nog niet doorgerekend.</b> ${list}. De uitkomsten hieronder zijn van de vorige berekening.</div>
      <button class="btn sm" data-act="pending-clear" title="Lijst leegmaken zonder te rekenen">Negeren</button><button class="btn pri" data-act="recalc">${ICON.refresh} Herberekenen</button></div></div>`;
  }
  function render() {
    const app = document.getElementById("app");
    let body = "";
    try {
      if (UI.view === "stap" && !curStage()) UI.view = "stappen";
      if (UI.view === "stappen") body = viewStappen();
      else if (UI.view === "stap") body = { bestanden: viewBestanden, meetcheck: viewMeetcheck, punten: viewPunten, vereffening: viewVereffening, export: viewExport }[UI.tab]();
      else if (UI.view === "kaart") body = viewKaart();
      else if (UI.view === "controles") body = viewControles();
      else if (UI.view === "instellingen") body = viewInstellingen();
    } catch (e) { console.error(e); body = `<div class="msg bad">Interne fout bij tonen: ${esc(e.message)}</div>`; }
    const saveWarn = UI.saveErr ? `<div class="msg warn small">Dit project is te groot om automatisch in de browser te bewaren. Gebruik <b>Opslaan</b> om het als bestand te bewaren.</div>` : "";
    const y = window.scrollY;
    app.innerHTML = header() + staleBar() + `<main class="${UI.pending.length && RES.length ? "stale" : ""}">${saveWarn}${body}</main><div id="busy" class="busy" hidden><div>Rekenen…</div></div>` + modalHTML() + themePop();
    if (UI.keepScroll) { window.scrollTo(0, y); UI.keepScroll = false; }
    afterRender();
  }
  const noRes = (R) => `<div class="msg ${R && R.error ? "bad" : "warn"}">${R && R.error ? esc(R.error) : "Nog geen berekening voor deze stap."} ${UI.pending.length || !R ? `<button class="btn sm pri" data-act="recalc">Herberekenen</button>` : ""}</div>`;

  // ------------------------------------------------------------- stijl (logo-menu)
  const curTheme = () => document.documentElement.dataset.theme || "modern";
  function applyTheme(t) {
    if (!THEMES.some((x) => x[0] === t)) t = "modern";
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* privé-modus */ }
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = { modern: "#0b2545", classic: "#15202B", veldwerk: "#F6F2EC", "veldwerk-donker": "#1D1B19" }[t];
  }
  const PV = {
    modern: '<i style="height:14px;background:#0b2545"></i><i style="height:3px;width:60%;background:#6fae2b"></i><i style="flex:1;background:#f4f6f9;display:flex;gap:4px;padding:5px"><i style="flex:1;background:#fff;border-radius:2px"></i><i style="flex:1;background:#fff;border-radius:2px"></i></i>',
    classic: '<i style="height:14px;background:#15202B"></i><i style="flex:1;background:#F4F6F8;display:flex;gap:4px;padding:5px"><i style="flex:1;background:#fff;border-radius:2px;border-top:3px solid #0B5FA5"></i><i style="flex:1;background:#fff;border-radius:2px"></i></i>',
    veldwerk: '<i style="height:14px;background:#FFFDF9;border-bottom:1px solid #E7DFD5;display:flex;align-items:center;padding-left:5px"><i style="width:18px;height:5px;border-radius:99px;background:#2B2724"></i></i><i style="flex:1;background:#F6F2EC;display:flex;gap:4px;padding:5px"><i style="flex:1;background:#FFFDF9;border-radius:4px;border:1px solid #E7DFD5"></i><i style="flex:1;background:#C4532B;border-radius:4px"></i></i>',
    "veldwerk-donker": '<i style="height:14px;background:#272421;border-bottom:1px solid #3A3530;display:flex;align-items:center;padding-left:5px"><i style="width:18px;height:5px;border-radius:99px;background:#F1ECE6"></i></i><i style="flex:1;background:#1D1B19;display:flex;gap:4px;padding:5px"><i style="flex:1;background:#272421;border-radius:4px;border:1px solid #3A3530"></i><i style="flex:1;background:#E8875F;border-radius:4px"></i></i>',
  };
  function themePop() {
    if (!UI.themeOpen) return "";
    const cur = curTheme();
    return `<div class="themepop" role="menu" aria-label="Weergave" id="themepop"><div class="hd"><div class="kick">Weergave</div><div class="small muted" style="margin-top:2px">Alleen het uiterlijk verandert; je project en uitkomsten blijven hetzelfde.</div></div>
      <div class="opts">${THEMES.map(([k, l, d, std]) => `<button class="opt ${cur === k ? "on" : ""}" role="menuitemradio" aria-checked="${cur === k}" data-act="theme" data-v="${k}"><span class="pv" aria-hidden="true">${PV[k]}</span><span class="grow"><b>${l}</b>${std ? ' <span class="badge ok" style="margin-left:4px">standaard</span>' : ""}<br><span class="small muted">${d}</span></span>${cur === k ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' : ""}</button>`).join("")}</div>
      <div class="ft">Je keuze wordt onthouden op dit apparaat. Versie ${VERSION}.</div></div>`;
  }

  // ------------------------------------------------------------- Stappen
  function viewStappen() {
    if (!S.stages.length) {
      return `<div class="row"><h1 class="grow">Project en stappen</h1></div>
      <div class="drop" data-drop="new"><h2>Sleep één of meer meetbestanden hierheen om te beginnen</h2>
        <div class="muted">HeXML (Captivate) · GSI8/GSI16 (total station of waterpassing) · MOVE3 (.tco + .obs) · Trimble DiNi (.dat), DC (.dc), .job · coördinatenlijst (CSV/TXT)</div>
        <div class="row" style="justify-content:center"><button class="btn pri" data-act="pick-files">Bestanden kiezen</button><button class="btn" data-act="add-stage">Lege stap toevoegen</button><button class="btn" data-act="demo">Voorbeeldproject dijkweg laden</button></div>
        <div class="small muted">Alles blijft op dit apparaat. Er wordt niets verstuurd.</div></div>`;
    }
    const cards = S.stages.map((st, i) => {
      const R = resOf(st), s = stageStatus(R), W = stageWarnings(R);
      const nrules = st.known.filter((r) => !r.disabled).length;
      return `<article class="stage ${i === UI.stage ? "sel" : ""}" data-act="selstage" data-i="${i}">
        <div class="row"><span class="num">${i + 1}</span><h2 class="grow">${esc(st.name)}</h2></div>
        <div class="st resv" style="color:${s.cls === "ok" ? "var(--ok)" : s.cls === "bad" ? "var(--bad)" : "var(--mut)"}">${esc(s.text)}</div>
        <div>${st.sources.map((x) => `<div class="src"><span class="badge ${x.disabled ? "" : "blue"}">${esc(x.tag || x.kind)}</span><span class="n ${x.disabled ? "muted" : ""}">${esc(x.name)}${x.disabled ? " (uit)" : ""}</span></div>`).join("") || '<span class="muted small">Nog geen bestanden</span>'}</div>
        <div class="small muted">${nrules ? `${nrules} regel${nrules > 1 ? "s" : ""} voor bekende punten` : "Geen regels voor bekende punten"}${st.snooping ? ` · data snooping max ${st.snooping}` : ""}${st.gnss_heights === "controle" ? " · GNSS-hoogte alleen controle" : ""}</div>
        <div class="resv">${W.slice(0, 5).map((w) => `<div class="warnline">⚠ ${esc(w)}</div>`).join("")}${W.length > 5 ? `<div class="small muted">… en ${W.length - 5} meer (zie Controles)</div>` : ""}</div>
        ${R && !R.error ? `<div class="levert resv"><b>Levert</b> · ${esc(delivers(R))}</div>` : ""}
        <div class="row" style="margin-top:auto"><button class="btn sm pri" data-act="openstage" data-i="${i}">Openen</button><button class="btn sm" data-act="rename-stage" data-i="${i}">Naam</button>
          <button class="btn sm" data-act="move-stage" data-i="${i}" data-d="-1" ${i === 0 ? "disabled" : ""} aria-label="Naar voren">←</button><button class="btn sm" data-act="move-stage" data-i="${i}" data-d="1" ${i === S.stages.length - 1 ? "disabled" : ""} aria-label="Naar achteren">→</button>
          <button class="btn sm danger" data-act="del-stage" data-i="${i}">Verwijderen</button></div></article>`;
    }).join("");
    return `<div class="row"><div class="grow"><h1>Stappen</h1><div class="muted">Elke stap wordt apart vereffend en kan bekende punten leveren aan de volgende stap.</div></div>
      <button class="btn" data-act="add-stage">+ Stap toevoegen</button><button class="btn pri" data-act="recalc">${ICON.refresh} Herberekenen</button></div>
      <div class="stages">${cards}</div>${rulesEditor()}`;
  }
  function rulesEditor() {
    const st = curStage();
    if (!st) return "";
    const R = curRes();
    const prevNames = S.stages.slice(0, UI.stage).map((s) => s.name);
    const codes = [...new Set(Object.values((R && R.net && R.net.points) || {}).map((p) => p.code).filter((c) => c && c !== "HI"))].sort(natural);
    const found = (i) => { const x = R && R.checks && R.checks.rules.find((q) => q.rule === st.known[i]); return x ? x.names.length : null; };
    const rows = st.known.map((r, i) => {
      const f = found(i);
      return `<tr class="${r.disabled ? "off" : ""}">
        <td><input class="inl" style="width:150px" data-rule="${i}" data-k="points" value="${esc(Array.isArray(r.points) ? r.points.join(", ") : r.points)}" placeholder="* of 80* of 9697, 9699"></td>
        <td><select class="inl" data-rule="${i}" data-k="code"><option value="">alle codes</option>${codes.map((c) => `<option value="${esc(c)}" ${r.codes && r.codes[0] === c ? "selected" : ""}>${esc(c)} ${esc(codeDesc(c))}</option>`).join("")}</select></td>
        <td><select class="inl" data-rule="${i}" data-k="origin"><option value="lijst" ${r.origin === "lijst" ? "selected" : ""}>Coördinatenlijst / job</option><option value="vorige" ${r.origin === "vorige" ? "selected" : ""} ${UI.stage === 0 ? "disabled" : ""}>Alle vorige stappen</option>${prevNames.map((n) => `<option value="${esc(n)}" ${r.origin === n ? "selected" : ""}>Stap: ${esc(n)}</option>`).join("")}</select></td>
        <td><div class="seg sm">${["1D", "2D", "3D"].map((d) => `<button class="${r.dim === d ? "on" : ""}" data-act="rule-set" data-i="${i}" data-k="dim" data-v="${d}">${d}</button>`).join("")}</div></td>
        <td><select class="inl" data-rule="${i}" data-k="mode"><option value="vast" ${r.mode === "vast" ? "selected" : ""}>vast</option><option value="gewogen" ${r.mode === "gewogen" ? "selected" : ""}>gewogen</option><option value="vast_getoetst" ${r.mode === "vast_getoetst" ? "selected" : ""}>vast, wel toetsen</option></select></td>
        <td>${r.dim !== "1D" ? `<input class="inl mono" style="width:64px" data-rule="${i}" data-k="sxy_mm" value="${r.sxy_mm ?? ""}" placeholder="auto" title="σ ligging in mm (leeg = uit vorige stap)">` : ""} ${r.dim !== "2D" ? `<input class="inl mono" style="width:64px" data-rule="${i}" data-k="sh_mm" value="${r.sh_mm ?? ""}" placeholder="auto" title="σ hoogte in mm (leeg = uit vorige stap)">` : ""}</td>
        <td class="num">${f === null ? "–" : `${f} punt${f === 1 ? "" : "en"}`}</td>
        <td class="act"><button class="btn sm" data-act="rule-toggle" data-i="${i}">${r.disabled ? "Aan" : "Uit"}</button> <button class="btn sm danger" data-act="rule-del" data-i="${i}" aria-label="Regel verwijderen">✕</button></td></tr>`;
    }).join("");
    return `<section class="card"><div class="row"><h2 class="grow">Bekende punten · stap ${UI.stage + 1} ${esc(st.name)}</h2><button class="btn" data-act="rule-add">+ Regel</button></div>
      ${st.known.length ? `<div class="tablewrap" style="margin-top:10px"><table><thead><tr><th>Punten</th><th>Code</th><th>Uit</th><th>Dim.</th><th>Status</th><th>σ xy / H (mm)</th><th class="num">Gevonden</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="muted">Nog geen regels: de stap rekent dan alleen op de metingen zelf (bij GNSS + total station ligt het netwerk vast via de GNSS-punten).</p>`}
      <p class="help">Punten: <span class="mono">*</span> = alle, <span class="mono">80*</span> = patroon, of een lijst met komma's. <b>Vast</b> doet niet mee, <b>gewogen</b> wordt meevereffend en getoetst (σ leeg = de σ uit de vorige stap). <b>Vast, wel toetsen</b> werkt zoals MOVE3 fase 2: de aansluiting wordt eerst gewogen getoetst, de eindcoördinaten zijn met de punten vast.</p></section>`;
  }

  // ------------------------------------------------------------- Bestanden
  function viewBestanden() {
    const st = curStage(), R = curRes();
    const srcInfo = (s) => (R && R.checks ? R.checks.sources.find((x) => x.tag === s.tag) : null);
    const list = st.sources.map((s, i) => {
      const inf = srcInfo(s);
      let opts = "";
      if (s.kind === "gsi") {
        const kind = s.options.soort || "";
        opts = `<label class="field">Soort<select data-src="${i}" data-k="soort"><option value="" ${!kind ? "selected" : ""}>automatisch</option><option value="tps" ${kind === "tps" ? "selected" : ""}>total station</option><option value="waterpassing" ${kind === "waterpassing" ? "selected" : ""}>waterpassing</option></select></label>`;
        if (inf && inf.kind === "gsi-tps") opts += `<label class="field">Doel<select data-src="${i}" data-k="prism"><option value="1" ${s.options.prism !== false ? "selected" : ""}>prisma</option><option value="0" ${s.options.prism === false ? "selected" : ""}>reflectorloos</option></select></label>`;
        if (inf && inf.kind === "gsi-wp") opts += `<label class="check" style="align-self:end"><input type="checkbox" data-src="${i}" data-k="start_known" ${s.options.start_known ? "checked" : ""}> Starthoogte uit het bestand vastzetten</label>`;
      }
      if (s.kind === "hexml") {
        const g = !!s.options.grondslag;
        opts = `<label class="field" title="Alleen grondslag: opstellingen, aansluitpunten, punten met een grondslagcode of prefix en alle metingen daarnaar. Detailpunten van de revisie vallen weg.">Inlezen<select data-src="${i}" data-k="grondslag"><option value="0" ${!g ? "selected" : ""}>alles</option><option value="1" ${g ? "selected" : ""}>alleen grondslag</option></select></label>`;
        if (g) opts += `<label class="field" title="Puntcodes die grondslag zijn (spaties ertussen)">Grondslagcodes<input class="mono" style="width:215px" data-src="${i}" data-k="gscodes" value="${esc(s.options.gscodes !== undefined ? s.options.gscodes : V.GRONDSLAG_CODES)}"></label><label class="field" title="Puntnamen die hiermee beginnen zijn grondslag, bijv. GS GP">Naam begint met<input class="mono" style="width:90px" data-src="${i}" data-k="gsprefix" value="${esc(s.options.gsprefix || "")}"></label><label class="check" style="align-self:end" title="Ook punten die vanuit twee of meer opstellingen gemeten zijn"><input type="checkbox" data-src="${i}" data-k="gsmin" ${s.options.gsmin ? "checked" : ""}> Ook punten uit ≥ 2 opstellingen</label>`;
        if (inf && inf.grondslagExport) opts += `<span class="badge ok" style="align-self:end" title="Gemaakt met de stylesheet Grondslag_HeXML_export: de revisie zit er al niet meer in">grondslag-export</span>`;
      }
      if (s.kind === "move3") opts = `<label class="field">Bekende punten<select data-src="${i}" data-k="phase"><option value="gewogen" ${s.options.phase !== "vast" ? "selected" : ""}>gewogen (fase 1)</option><option value="vast" ${s.options.phase === "vast" ? "selected" : ""}>vast</option></select></label>`;
      if (s.kind === "dini") opts = `<label class="check" style="align-self:end"><input type="checkbox" data-src="${i}" data-k="start_known" ${s.options.start_known ? "checked" : ""}> Starthoogte uit het bestand vastzetten</label><label class="check" style="align-self:end" title="Korte DiNi-nummers (414, NAP) koppelen aan namen uit de coördinatenlijst (gp-0414, nap-…)"><input type="checkbox" data-src="${i}" data-k="map" ${s.options.map !== false ? "checked" : ""}> Puntnamen koppelen aan lijst</label>`;
      if (s.kind === "job") {
        const pr = inf && inf.prisms ? Object.keys(inf.prisms) : [];
        opts = pr.map((k) => { const c = s.options.constants && s.options.constants[k] !== undefined ? s.options.constants[k] : inf.prisms[k]; return `<label class="field" title="Absolute prismaconstante (Trimble-conventie) die bij de schuine afstand wordt opgeteld">${k} (mm)<input class="mono" style="width:70px" data-src="${i}" data-k="const:${k}" value="${nl(c, 1)}"></label>`; }).join("") + `<span class="badge warn" style="align-self:end" title="Het .job-formaat is niet gepubliceerd; de lezer is nagebouwd. Controleer de resultaten.">experimenteel</span>`;
      }
      const kindName = { hexml: "HeXML", gsi: "GSI", coords: "LIJST", move3: "MOVE3", dini: "DiNi", dc: "DC", job: "JOB" }[s.kind];
      return `<div class="srccard"><span class="badge blue">${kindName}</span><div class="grow" style="min-width:220px"><div class="mono" style="font-weight:600">${esc(s.name)}</div><div class="small muted">${esc(inf ? inf.summary : s.disabled ? "uitgeschakeld" : "")}${inf && inf.reflectors && inf.reflectors.length ? " · reflector: " + esc(inf.reflectors.join(", ")) : ""}</div></div>
        <label class="field">Label<input class="mono" style="width:90px" data-src="${i}" data-k="tag" value="${esc(s.tag)}"></label>${opts}
        <button class="btn sm" data-act="src-toggle" data-i="${i}">${s.disabled ? "Aanzetten" : "Uitzetten"}</button><button class="btn sm danger" data-act="src-del" data-i="${i}">Verwijderen</button></div>`;
    }).join("");
    const net = R && R.net;
    const cnt = (f) => (net ? net.obs.filter(f).length : 0);
    const stats = net ? [
      ["Richtingen", cnt((o) => o.kind === "R"), `${cnt((o) => o.kind === "R" && o.meta.faces === 2)} in 2 kijkerstanden`],
      ["Afstanden", cnt((o) => o.kind === "S"), S.settings.reduce_to_rd ? `gereduceerd naar RD (${nl(M.median(net.obs.filter((o) => o.kind === "S" && M.isNum(o.meta.scale_ppm)).map((o) => o.meta.scale_ppm)), 0)} ppm)` : "niet naar RD gereduceerd"],
      ["Hoogteverschillen", cnt((o) => o.kind === "DH"), `${cnt((o) => o.kind === "DH" && o.label === "trig")} trigonometrisch · ${cnt((o) => o.kind === "DH" && o.label !== "trig")} waterpassing`],
      ["GNSS", cnt((o) => o.kind === "GNSS"), `${new Set(net.obs.filter((o) => o.kind === "GNSS").map((o) => o.frm)).size} punten`],
      ["Punten", Object.values(net.points).filter((p) => p.code !== "HI").length, `${Object.values(net.points).filter((p) => p.code === "906").length} opstelpunten`],
    ] : [];
    const rules = st.known.filter((r) => !r.disabled);
    const pre = R && R.checks ? R.checks.precheck : [];
    return `<div class="row"><h1 class="grow">Bestanden van deze stap</h1></div>
      <div class="drop" data-drop="stage"><h2>Sleep één of meer meetbestanden hierheen</h2><div class="muted">HeXML (Captivate) · GSI8/GSI16 (total station of waterpassing) · MOVE3 (.tco + .obs) · Trimble DiNi (.dat), DC (.dc), .job · coördinatenlijst</div><button class="btn pri" data-act="pick-files">Bestanden kiezen</button></div>
      ${st.sources.length ? `<section class="card">${list}</section>` : ""}
      ${R && R.error ? `<div class="msg bad"><b>Deze stap kan niet worden berekend:</b> ${esc(R.error)}</div>` : ""}
      <section class="card"><div class="row"><span class="badge">${rules.length ? (UI.stage ? "UIT EERDERE STAPPEN / LIJST" : "BEKENDE PUNTEN") : "GEEN BEKENDE PUNTEN"}</span><div class="grow">${rules.map((r) => `${esc(Array.isArray(r.points) ? r.points.join(", ") : r.points)}${r.codes && r.codes.length ? " (code " + esc(r.codes.join(",")) + ")" : ""}: ${r.dim} ${r.mode === "vast_getoetst" ? "vast, wel toetsen" : r.mode} uit ${r.origin === "lijst" ? "lijst/job" : esc(r.origin)}`).join(" · ") || '<span class="muted">Er zijn geen regels; het netwerk ligt vast via GNSS of wordt vrij vereffend.</span>'}</div><button class="btn sm" data-act="view" data-v="stappen">Regels wijzigen</button></div></section>
      ${!R && st.sources.length ? `<div class="msg info">De bestanden zijn toegevoegd. Druk op <b>Herberekenen</b> om ze in te lezen en te vereffenen. <button class="btn sm pri" data-act="recalc">Herberekenen</button></div>` : ""}
      ${stats.length ? `<section class="card resv"><h2>Wat er is ingelezen</h2><div class="grid2" style="margin-top:10px">${stats.map(([l, n, s]) => `<div><div class="small muted">${l}</div><div class="mono" style="font-size:22px">${n}</div><div class="small muted">${esc(s)}</div></div>`).join("")}</div></section>` : ""}
      ${pre.length ? `<section class="msg warn"><b>Voorcontrole</b>${pre.map((g) => `<div class="row" style="margin-top:6px"><span class="grow">${esc(g.station)} → ${esc(g.doel)} wijkt ${nl(g.afwijking_m, 2)} m af ${g.kept ? "(toch gebruikt)" : "en is uitgeschakeld"}.${g.past_op ? ` Past op <b>${esc(g.past_op)}</b> (${nl(g.past_afstand_m * 1000, 0)} mm): verkeerd puntnummer?` : ""}</span>${g.past_op && !g.kept ? `<button class="btn sm" data-act="rename" data-ref="${esc(g.ref)}" data-from="${esc(g.doel)}" data-to="${esc(g.past_op)}">Hernoemen naar ${esc(g.past_op)}</button>` : ""}<button class="btn sm" data-act="precheck-keep" data-ref="${esc(g.ref)}">${g.kept ? "Weer uitschakelen" : "Toch gebruiken"}</button></div>`).join("")}</section>` : ""}
      ${stageOptions(st)}
      <div class="foot"><button class="btn" data-act="view" data-v="stappen">← Stappen</button><button class="btn pri" data-act="tab" data-v="meetcheck">Verder naar Meetcheck →</button></div>`;
  }
  function stageOptions(st) {
    const ov = st.settings ? Object.keys(st.settings).length : 0;
    return `<section class="card"><div class="row"><h2 class="grow">Instellingen voor deze stap</h2><button class="btn sm" data-act="stage-settings">${ov ? `${ov} afwijkende instelling${ov > 1 ? "en" : ""} · wijzigen` : "Precisies aanpassen voor deze stap"}</button></div>
      <div class="grid2" style="margin-top:10px">
        <label class="field">Vereffenen<select data-stage-k="dims"><option value="auto" ${st.dims === "auto" ? "selected" : ""}>2D en 1D (automatisch)</option><option value="2D" ${st.dims === "2D" ? "selected" : ""}>alleen 2D (ligging)</option><option value="1D" ${st.dims === "1D" ? "selected" : ""}>alleen 1D (hoogte)</option></select></label>
        <label class="field">Data snooping (max. te verwijderen)<input type="number" min="0" max="50" step="1" data-stage-k="snooping" value="${st.snooping || 0}"></label>
        <label class="field">GNSS-hoogtes<select data-stage-k="gnss_heights"><option value="gebruiken" ${st.gnss_heights !== "controle" ? "selected" : ""}>meenemen in 1D</option><option value="controle" ${st.gnss_heights === "controle" ? "selected" : ""}>alleen ter controle</option></select></label>
      </div>
      <div class="row" style="margin-top:8px;gap:18px">
        <label class="check"><input type="checkbox" data-stage-k="precheck" ${st.precheck ? "checked" : ""}> Voorcontrole op grove fouten</label>
        <label class="check"><input type="checkbox" data-stage-k="estimate_scale" ${st.estimate_scale ? "checked" : ""}> Schaalfactor afstanden meeschatten</label>
        <label class="check"><input type="checkbox" data-stage-k="follow_captivate" ${st.follow_captivate ? "checked" : ""}> Mijn nee's uit Captivate niet meerekenen</label>
      </div></section>`;
  }

  // ------------------------------------------------------------- Punten
  function viewPunten() {
    const st = curStage(), R = curRes();
    if (!R || R.error || !R.net) return `<h1>Punten en status</h1>${noRes(R)}${corrCard()}`;
    const info = pointInfo(R);
    let pts = Object.values(info).sort((a, b) => natural(a.name, b.name));
    const codes = [...new Set(pts.map((p) => p.code).filter(Boolean))].sort(natural);
    const total = pts.length;
    if (UI.pfilter === "meldingen") pts = pts.filter((p) => p.notes.some((n) => n.cls === "warn") || p.status_xy !== "vrij" || p.status_h !== "vrij");
    else if (UI.pfilter === "gecorrigeerd") pts = pts.filter((p) => p.was || p.code_was !== undefined);
    else if (UI.pfilter.startsWith("code:")) pts = pts.filter((p) => p.code === UI.pfilter.slice(5));
    if (UI.psearch) pts = pts.filter((p) => p.name.toLowerCase().includes(UI.psearch.toLowerCase()));
    for (const n of [...UI.psel]) if (!info[n]) UI.psel.delete(n);
    const ruleTxt = st.known.filter((r) => !r.disabled).map((r) => { const x = R.checks.rules.find((q) => q.rule === r); return `${x ? x.names.length : 0} punt(en) ${esc(Array.isArray(r.points) ? r.points.join(", ") : r.points)}: ${r.dim} ${r.mode === "vast_getoetst" ? "vast, wel toetsen" : r.mode} uit ${r.origin === "lijst" ? "lijst/job" : esc(r.origin)}`; }).join(" · ");
    const nap = Object.values(info).filter((p) => ROLE[p.code] === "nap" && p.status_h === "vrij");
    const segBtn = (n, key, cur) => `<div class="seg sm">${["vrij", "vast", "gewogen"].map((m) => `<button class="${cur === m ? "on " + m : ""}" data-act="ovr" data-n="${esc(n)}" data-k="${key}" data-v="${m}">${m}</button>`).join("")}</div>`;
    const ovs = st.overrides || {};
    const shown = pts.slice(0, 400);
    const allSel = shown.length && shown.every((p) => UI.psel.has(p.name));
    const rows = shown.map((p) => {
      const src = [];
      if (p.gnss.size) src.push(`<span class="badge blue">GNSS ×${p.gnss.size}</span>`);
      if (p.wp) src.push('<span class="badge">WP</span>');
      if (p.tps.size) src.push(`<span class="badge">TPS ×${p.tps.size}</span>`);
      const c = p.res || {};
      const sd = c.sx !== undefined ? (Math.max(c.sx, c.sy) > 0 ? `σ ${mm(Math.max(c.sx, c.sy))} mm` : "vast") : "";
      const sel = UI.psel.has(p.name);
      return `<tr class="${sel ? "sel" : ""}"><td class="ck"><input type="checkbox" data-psel="${esc(p.name)}" ${sel ? "checked" : ""} aria-label="${esc(p.name)} selecteren"></td>
        <td><button class="linkbtn" data-act="ren-point" data-n="${esc(p.name)}" title="Puntnummer wijzigen (hele project)">${esc(p.name)}</button>${p.was ? `<span class="badge was">was ${esc(p.was)}</span>` : ""}</td>
        <td>${esc(p.code)} <span class="small muted">${esc(codeDesc(p.code))}</span>${p.code_was !== undefined ? `<span class="badge was">was ${esc(p.code_was || "–")}</span>` : ""}</td><td>${src.join(" ")}</td>
        <td>${segBtn(p.name, "xy", p.status_xy)}<div class="small muted">${sd}${c.x === undefined ? " geen ligging" : ""}</div></td>
        <td>${segBtn(p.name, "h", p.status_h)}<div class="small muted">${c.sH !== undefined ? (c.sH > 0 ? `σH ${mm(c.sH)} mm` : "vast") : "geen hoogte"}</div></td>
        <td class="small">${p.notes.map((n) => `<div style="color:${n.cls === "warn" ? "var(--warn)" : "var(--mut)"}">${esc(n.t)}</div>`).join("")}${ovs[p.name] ? `<button class="btn sm" data-act="ovr-reset" data-n="${esc(p.name)}">Terug naar regels</button>` : ""}</td></tr>`;
    }).join("");
    const nsel = UI.psel.size;
    const allCodes = [...new Set([...Object.keys((S.codes && S.codes.codes) || {}), ...codes])].sort(natural);
    const selbar = nsel ? `<div class="selbar"><b>${nsel} punt${nsel > 1 ? "en" : ""} geselecteerd</b>
        <label class="row" style="gap:6px">Code geven <select data-act="selcode"><option value="">kies…</option>${allCodes.map((c) => `<option value="${esc(c)}" ${UI.selCode === c ? "selected" : ""}>${esc(c)} ${esc(codeDesc(c))}</option>`).join("")}<option value="__eigen">andere code…</option></select></label>
        <button class="btn sm pri" data-act="code-apply" ${UI.selCode ? "" : "disabled"}>Toepassen</button>${nsel === 1 ? `<button class="btn sm" data-act="ren-point" data-n="${esc([...UI.psel][0])}">Puntnummer wijzigen…</button>` : ""}<button class="btn sm" data-act="psel-clear">Selectie wissen</button></div>` : "";
    return `<div class="row"><div class="grow"><h1>Punten en status</h1><div class="muted">Status volgt uit de regels van deze stap; per punt kun je afwijken. Vast doet niet mee, gewogen wordt meegetoetst. Codes en puntnummers corrigeer je hier voor het <b>hele project</b>.</div></div></div>
      <div class="row"><div class="seg">${[["alle", `Alle ${total} punten`], ["meldingen", "Alleen meldingen en bekende"], ["gecorrigeerd", "Gecorrigeerd"]].map(([k, l]) => `<button class="${UI.pfilter === k ? "on" : ""}" data-act="pfilter" data-v="${k}">${l}</button>`).join("")}</div>
        <select class="inl" data-act="pfilter-code" style="min-height:40px"><option value="">Code…</option>${codes.map((c) => `<option value="${esc(c)}" ${UI.pfilter === "code:" + c ? "selected" : ""}>${esc(c)} ${esc(codeDesc(c))}</option>`).join("")}</select>
        <input class="inl" style="min-height:40px" placeholder="Zoek punt" data-act="psearch" value="${esc(UI.psearch)}"></div>
      <div class="msg info small"><b>Regels toegepast:</b> ${ruleTxt || "geen"} <button class="btn sm" data-act="view" data-v="stappen">Regels</button></div>
      ${nap.length ? `<div class="msg warn small">Er ${nap.length === 1 ? "is" : "zijn"} ${nap.length} punt(en) met een NAP-code (${nap.map((p) => esc(p.name)).join(", ")}) die nog niet vast staan. <button class="btn sm" data-act="nap-rule">Regel toevoegen: NAP-punten 1D vast</button></div>` : ""}
      ${selbar}
      <section class="card tight"><div class="tablewrap"><table><thead><tr><th class="ck"><input type="checkbox" data-act="psel-all" ${allSel ? "checked" : ""} aria-label="Alle getoonde punten selecteren"></th><th>Punt</th><th>Code</th><th>Bepaald met</th><th>Ligging (x, y)</th><th>Hoogte (H)</th><th>Opmerking</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="small muted" style="padding:8px 12px">${Math.min(pts.length, 400)} van ${total} punten getoond · tik op een puntnummer om het te hernoemen · GNSS ×2 = twee bezettingen · TPS ×n = aantal opstellingen · WP = waterpassing. Handmatig gewogen gebruikt σ ${nl(S.settings.default_sxy_mm || 10, 0)} mm (ligging) / ${nl(S.settings.default_sh_mm || 2, 0)} mm (hoogte) en de huidige coördinaten van het punt.</div></section>
      ${corrCard()}
      <div class="foot"><button class="btn" data-act="tab" data-v="bestanden">← Bestanden</button><button class="btn pri" data-act="tab" data-v="vereffening">Vereffenen →</button></div>`;
  }
  // ------------------------------------------------------------- correcties (hele project)
  function corrCard(inControles) {
    const C = S.corrections || [];
    if (!C.length) return inControles ? "" : "";
    const obsCount = (n) => RES.reduce((k, r) => k + (r && r.net ? r.net.obs.filter((o) => o.meta && o.meta.was === n).length : 0), 0);
    const rows = C.map((c) => `<div class="corr"><span class="badge ${c.type === "naam" ? "warn" : "blue"}">${c.type === "naam" ? "PUNTNUMMER" : "CODE"}</span>
      <span class="grow">${c.type === "naam" ? `<span class="mono">${esc(c.from)}</span> → <b class="mono">${esc(c.to)}</b> <span class="small muted">· ${obsCount(c.from)} waarnemingen</span>` : `<b class="mono">${esc(c.punt)}</b> · ${esc(c.from || "–")} → <b>${esc(c.to || "–")}</b> <span class="small muted">${esc(codeDesc(c.to))}</span>`}</span>
      <button class="btn sm" data-act="corr-undo" data-id="${esc(c.id)}">Ongedaan maken</button></div>`).join("");
    return `<section class="card"><div class="row"><h2 class="grow">Correcties in dit project (${C.length})</h2>${C.length > 1 ? `<button class="btn sm danger" data-act="corr-clear">Alles ongedaan maken</button>` : ""}</div>
      <p class="help" style="margin:4px 0 6px">Een correctie geldt in alle stappen en alle waarnemingen. De ingelezen bestanden blijven ongewijzigd; alle correcties staan ook in het rapport.</p>${rows}</section>`;
  }
  const hasCodeRules = () => S.stages.some((st) => st.known.some((r) => !r.disabled && r.codes && r.codes.length));
  function patchCodes(map) {
    // code-wijziging zonder herberekening: de uitkomsten blijven gelijk, alleen het label verandert
    for (const r of RES) {
      if (!r || !r.net) continue;
      for (const [n, c] of Object.entries(map)) {
        const p = r.net.points[n];
        if (!p) continue;
        if (c.undo) { if (p.code_was !== undefined) { p.code = p.code_was; delete p.code_was; } }
        else { if (p.code_was === undefined) p.code_was = p.code; p.code = c.to; if (p.code === p.code_was) delete p.code_was; }
        if (r.coords[n]) r.coords[n].code = p.code;
      }
    }
  }
  function originalCode(n) {
    const prev = (S.corrections || []).find((c) => c.type === "code" && c.punt === n);
    if (prev) return prev.from;
    for (const r of RES) if (r && r.net && r.net.points[n]) return r.net.points[n].code_was !== undefined ? r.net.points[n].code_was : r.net.points[n].code;
    return "";
  }
  function setCodes(names, code) {
    const C = S.corrections, map = {};
    for (const n of names) {
      const from = originalCode(n);
      const i = C.findIndex((c) => c.type === "code" && c.punt === n);
      if (i >= 0) C.splice(i, 1);
      if (code !== from) C.push({ id: uid(), type: "code", punt: n, from, to: code });
      map[n] = { to: code };
    }
    const why = `code ${names.length > 3 ? names.length + " punten" : names.join(", ")} → ${code || "geen"}`;
    if (hasCodeRules()) changed({ why });
    else { patchCodes(map); changed({ norecalc: true }); toast(`Code aangepast: ${why.slice(5)}`); }
  }
  function renameRefs(from, to) {
    for (const st of S.stages) {
      for (const r of st.known) if (Array.isArray(r.points)) r.points = r.points.map((x) => (x === from ? to : x));
      if (st.overrides && st.overrides[from]) { st.overrides[to] = st.overrides[from]; delete st.overrides[from]; }
      const mc = mcOf(st);
      for (const s of mc.splits) { if (s.from === from) s.from = to; if (s.to === from) s.to = to; }
      if (mc.benadering[from]) { mc.benadering[to] = mc.benadering[from]; delete mc.benadering[from]; }
      if (mc.vorig && from in mc.vorig) { mc.vorig[to] = mc.vorig[from]; delete mc.vorig[from]; }
    }
    for (const c of S.corrections) if (c.type === "code" && c.punt === from) c.punt = to;
  }
  function renamePoint(from, to) {
    to = String(to || "").trim();
    if (!to || to === from) return;
    S.corrections.push({ id: uid(), type: "naam", from, to });
    renameRefs(from, to);
    UI.psel.delete(from);
    changed({ why: `puntnummer ${from} → ${to}` });
  }
  function undoCorr(id) {
    const i = S.corrections.findIndex((c) => c.id === id);
    if (i < 0) return;
    const [c] = S.corrections.splice(i, 1);
    if (c.type === "naam") { renameRefs(c.to, c.from); changed({ why: `puntnummer ${c.from} terug` }); return; }
    if (hasCodeRules()) changed({ why: `code ${c.punt} terug naar ${c.from || "geen"}` });
    else { patchCodes({ [c.punt]: { undo: true } }); changed({ norecalc: true }); }
  }
  const pointExists = (n) => RES.some((r) => r && r.net && r.net.points[n]);

  // ------------------------------------------------------------- Meetcheck
  // Controle van de metingen vóór het vereffenen. De controle zelf (src/meetcheck.js) schakelt niets uit;
  // keuzes komen in st.mc en tellen mee na Herberekenen.
  const MND = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
  const MCDATA = new WeakMap(); // stap → { r: uitkomst, sig: waar hij bij hoort, ms }
  const dagTxt = (d) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ""); return m ? `${+m[3]} ${MND[+m[2] - 1]}` : ""; };
  // Een vrije opstelling heet in Captivate ddmmjjjj_uummss: dat tonen we als dag en tijd. Andere namen blijven zoals ze zijn.
  function stLabel(st, t) {
    const m = /^(\d\d)(\d\d)(20\d\d)_(\d\d)(\d\d)\d\d$/.exec(st || "");
    if (m && +m[2] >= 1 && +m[2] <= 12) return `${+m[1]} ${MND[+m[2] - 1]} · ${m[4]}:${m[5]}`;
    return st + (t ? ` (${dagTxt(t)})` : "");
  }
  const mcOf = (st) => { st.mc = Object.assign({ keuze: {}, splits: [], benadering: {} }, st.mc || {}); return st.mc; };
  const KEUZE = { houden: ["Houden", "Alles van deze meting telt mee"], afstand: ["Zonder afstand", "Richting en hoogte tellen mee, de afstand niet"], richting: ["Zonder richting", "Afstand en hoogte tellen mee, de richting niet"], hoogte: ["Alleen hoogte", "Richting en afstand tellen niet mee"], ligging: ["Alleen ligging", "De hoogte telt niet mee"], uit: ["Uit", "Niets van deze meting telt mee"] };
  // alles wat de uitkomst van de controle bepaalt (niet: de keuzes per meting zelf)
  const mcSig = (st) => JSON.stringify([st.sources.map((s) => [s.id || s.name, s.tag, s.disabled, s.options]), st.known, st.overrides, st.settings, st.gnss_heights, st.gnss_h_controle, st.exclude_refs, st.follow_captivate, st.renames, S.settings, S.corrections, st.mc && st.mc.splits, st.mc && st.mc.benadering]);
  function runMc(msg) {
    const st = curStage(), b = document.getElementById("busy");
    if (b) b.hidden = false;
    requestAnimationFrame(() => setTimeout(() => {
      const mist = st.known.some((q) => !q.disabled && q.origin !== "lijst") && S.stages.slice(0, UI.stage).some((s) => { const x = resOf(s); return !x || x.error; });
      if (mist) { render(); toast("Deze stap gebruikt punten uit een vorige stap. Druk eerst op Herberekenen.", 5000); return; }
      const t0 = performance.now();
      const P = new V.Project(getTrans(), S.settings);
      P.stages = S.stages; P.corrections = S.corrections || [];
      P.results = S.stages.slice(0, UI.stage).map(resOf).filter((r) => r && !r.error);
      try { localStorage.setItem(BUSY_KEY, String(Date.now())); } catch (e) { /* geen opslag */ }
      const R = P.meetcheck(UI.stage);
      try { localStorage.removeItem(BUSY_KEY); } catch (e) { /* geen opslag */ }
      if (R.error || !R.mc) { MCDATA.delete(st); render(); toast("Controleren lukt niet: " + (R.error || "geen metingen"), 5000); return; }
      MCDATA.set(st, { r: Object.assign(R.mc, { uitgezet: R.uitgezet || 0 }), sig: mcSig(st), ms: performance.now() - t0 });
      UI.keepScroll = true; render();
      toast(msg || `Gecontroleerd in ${nl((performance.now() - t0) / 1000, 1)} s`, 2200);
    }, 20));
  }
  const mcKeuze = (st, m) => (st.mc && st.mc.keuze && st.mc.keuze[m.ref]) || "houden";
  function mcSelect(st, m) {
    const k = mcKeuze(st, m);
    return `<select class="inl mcsel ${k === "houden" ? "" : "aan"}" data-mc="${esc(m.ref)}" aria-label="Wat telt mee van de meting naar ${esc(m.p)} om ${esc(m.t.slice(11, 16))}">${Object.entries(KEUZE).map(([v, [l, d]]) => `<option value="${v}" title="${esc(d)}" ${v === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  }
  function mcAdvies(st, m) {
    if (m.plek2) return `<button class="btn sm" data-act="mc-punt" data-n="${esc(m.p)}">Twee plekken?</button>`;
    if (m.twijfel) return '<span class="badge warn" title="Deze meting past niet, maar er zijn te weinig andere metingen om te zien welke fout is">Twijfel</span>';
    if (m.voorstel === "houden") return '<span class="badge ok">Houden</span>';
    return mcKeuze(st, m) === m.voorstel ? `<span class="badge blue">${KEUZE[m.voorstel][0]} ✓</span>` : `<button class="btn sm" data-act="mc-advies" data-ref="${esc(m.ref)}" title="${esc(KEUZE[m.voorstel][1])}">${KEUZE[m.voorstel][0]}</button>`;
  }
  const mcVal = (v, tol, teken) => `<td class="num" style="${Math.abs(v) > tol ? "color:var(--bad);font-weight:700" : ""}">${M.isNum(v) ? (Math.abs(v) < 0.5 ? "0" : teken ? sg(v, 0) : nl(v, 0)) : "–"}</td>`;
  const mcNee = (m) => (m.nee ? ' <span class="badge warn" title="In Captivate door jou op nee gezet">nee</span>' : "");
  function viewMeetcheck() {
    const st = curStage(), D = MCDATA.get(st), mc = mcOf(st);
    const oud = D && D.sig !== mcSig(st);
    const kop = `<div class="row"><div class="grow"><h1>Meetcheck</h1><div class="muted">Kijk eerst of je metingen kloppen, en vereffen daarna. Er wordt niets uitgezet zonder dat jij het kiest.</div></div>
      <button class="btn pri" data-act="mc-run" ${st.sources.length ? "" : "disabled"}>${ICON.refresh} ${D ? "Opnieuw controleren" : "Controleren"}</button></div>`;
    const foot = '<div class="foot"><button class="btn" data-act="tab" data-v="bestanden">← Bestanden</button><button class="btn pri" data-act="tab" data-v="vereffening">Naar vereffening →</button></div>';
    if (!D) return kop + `<div class="msg info">${st.sources.length ? "Druk op <b>Controleren</b>. De app rekent dan een proef en vergelijkt elke meting met alle andere. Bij grote jobs duurt dat even." : "Voeg eerst bestanden toe aan deze stap."}</div>` + foot;
    const V0 = UI.mcView || "overzicht";
    const seg = `<div class="seg">${[["overzicht", "Overzicht"], ["standplaats", "Per standplaats"], ["punt", "Per punt"]].map(([k, l]) => `<button class="${V0 === k ? "on" : ""}" data-act="mc-view" data-v="${k}">${l}</button>`).join("")}</div>`;
    const stale = oud ? `<div class="msg warn small">Er is iets veranderd sinds deze controle. <button class="btn sm" data-act="mc-run">Opnieuw controleren</button></div>` : "";
    return kop + stale + { overzicht: mcOverzicht, standplaats: mcStandplaats, punt: mcPunt }[V0](st, D.r, mc, seg) + foot;
  }
  function mcRij(cls, titel, tekst, knop, extra) {
    const l = { ok: "goed", warn: "let op", bad: "nakijken", info: "gedaan", nvt: "n.v.t." }[cls];
    return `<div class="mcrij"><span class="badge ${cls === "info" ? "blue" : cls}">${l}</span><div class="grow"><b>${titel}</b><div class="small">${tekst}</div>${extra || ""}</div>${knop || ""}</div>`;
  }
  const lijstje = (a, n = 12) => a.slice(0, n).map(esc).join(", ") + (a.length > n ? ` en ${a.length - n} meer` : "");
  function mcOverzicht(st, r, mc, seg) {
    const rij = [];
    // puntnamen
    const dicht = r.namen.filter((s) => !mc.splits.some((x) => x.from === s.from && x.to === s.to)), open = dicht.filter((s) => !s.keuze), vraag = dicht.filter((s) => s.keuze);
    if (vraag.length) rij.push(mcRij("bad", "Is dit hetzelfde punt?", "Van deze punten is de hoogte bekend, maar de ligging in het bestand is ver van je meting. Is het hetzelfde punt, dan klopt de ligging in het bestand niet. Is het een ander punt met dezelfde naam, splits het dan.", "", vraag.map((s) => `<div class="mcsub"><span class="mono">${esc(s.from)}</span> ligt in het bestand ${nl(s.afstand_m, 0)} m van je meting <button class="btn sm" data-act="mc-zelfde" data-n="${esc(s.from)}" data-t="${esc(s.to)}">Hetzelfde punt</button> <button class="btn sm" data-act="mc-split-een" data-n="${esc(s.from)}" data-t="${esc(s.to)}">Ander punt: splitsen</button></div>`).join("")));
    const bf = r.bekendFout;
    if (bf.length) rij.push(mcRij("bad", "Bekende ligging klopt niet met je meting", "De ligging van dit punt staat vast of telt mee, maar past niet op je meting. Vaak is die ligging afgerond, zoals bij een NAP-bout. Gebruik er dan alleen de hoogte van, anders trekt het je netwerk scheef. Het kan ook een foute meting zijn: kijk dan eerst bij Per punt.", "", bf.map((b) => `<div class="mcsub"><span class="mono">${esc(b.punt)}</span> ligt in het bestand ${nl(b.afstand_m, 2)} m naast je meting <button class="btn sm" data-act="mc-alleenh" data-n="${esc(b.punt)}">Alleen de hoogte gebruiken</button>${b.refs ? ` <button class="btn sm" data-act="mc-bf-split" data-n="${esc(b.punt)}">Ander punt: splitsen</button>` : ""}</div>`).join("")));
    if (open.length) rij.push(mcRij("bad", `${open.length} puntna${open.length > 1 ? "men" : "am"} op twee plekken gebruikt`, "Splitsen geeft de oudste metingen een eigen naam. Anders trekt de vereffening twee verschillende punten naar elkaar toe.", `<button class="btn pri" data-act="mc-split-all">${open.length > 1 ? "Alle splitsen" : "Splitsen"}</button>`,
      open.map((s) => `<div class="mcsub"><span class="mono">${esc(s.from)}</span> · ${s.refs.length} meting${s.refs.length > 1 ? "en" : ""}${s.dagen.length ? " van " + s.dagen.map(dagTxt).join(" en ") : ""} ${s.refs.length > 1 ? "liggen" : "ligt"} ${nl(s.afstand_m, s.afstand_m < 10 ? 1 : 0)} m verderop → wordt <span class="mono">${esc(s.to)}</span></div>`).join("")));
    if (mc.splits.length) rij.push(mcRij("info", "Gesplitste punten", "Deze metingen hebben een eigen puntnaam gekregen.", "", mc.splits.map((s, i) => `<div class="mcsub"><span class="mono">${esc(s.from)}</span> → <span class="mono">${esc(s.to)}</span> (${s.refs.length} meting${s.refs.length > 1 ? "en" : ""}) <button class="btn sm" data-act="mc-unsplit" data-i="${i}">Terug</button></div>`).join("")));
    if (!open.length && !vraag.length && !mc.splits.length && r.metingen.length) rij.push(mcRij("ok", "Puntnamen", "Geen naam is op twee plekken gebruikt."));
    // ligging uit bestand klopt niet
    const ben = r.benadering.filter((b) => !mc.benadering[b.punt]);
    if (ben.length) rij.push(mcRij("bad", "Ligging uit het bestand klopt niet met je meting", "Vaak is dit een NAP-bout met een afgeronde X en Y. De voorcontrole zou je goede meting dan weggooien, en daarmee ook de aansluiting op NAP.", '<button class="btn pri" data-act="mc-ben-all">Gemeten ligging gebruiken</button>',
      ben.map((b) => `<div class="mcsub"><span class="mono">${esc(b.punt)}</span> ligt in het bestand ${nl(b.afstand_m, 2)} m naast je meting</div>`).join("")));
    const gb = Object.keys(mc.benadering);
    if (gb.length) rij.push(mcRij("info", "Gemeten ligging als begin", lijstje(gb), '<button class="btn sm" data-act="mc-ben-undo">Terug</button>'));
    // stok
    const srcs = st.sources.map((s, i) => ({ s, i })).filter(({ s }) => s.kind === "hexml" && !s.disabled && r.stok.some((x) => x.bron === s.tag));
    const mis = r.stok.filter((x) => M.isNum(x.mm) && Math.abs(x.mm) >= 20 && Math.abs(x.mm) > 4 * x.s_mm).sort((a, b) => b.winst - a.winst);
    const veld = srcs.length ? `<div class="row" style="margin-top:8px;align-items:flex-end">${srcs.map(({ s, i }) => `<label class="field" title="Vul in hoeveel de stok langer stond dan in het veldboek ingevoerd. Korter: een min ervoor.">${esc(s.tag)}: stok langer (mm)<input class="mono" style="width:110px" inputmode="numeric" data-src="${i}" data-k="stok_mm" value="${s.options && s.options.stok_mm ? nl(s.options.stok_mm, 0) : ""}" placeholder="0"></label>`).join("")}</div>` : "";
    if (mis.length) {
      const x = mis[0], rest = r.stok.length > 1 ? "de andere bestanden" : "de rest";
      rij.push(mcRij("bad", `Stokhoogte van ${esc(x.bron)} past ${nl(Math.abs(x.mm), 0)} mm niet bij ${rest}`, `De hoogtes kloppen weer als de stok bij <b>${esc(x.bron)}</b> ${x.mm > 0 ? "langer" : "korter"} stond dan ingevoerd, óf als hij bij ${rest} juist ${x.mm > 0 ? "korter" : "langer"} stond (± ${nl(x.s_mm, 0)} mm). Welke van de twee het is, kan de app niet zien.`, "", veld));
    } else if (r.stok.length) rij.push(mcRij(r.beide.length ? "ok" : "warn", "Stokhoogte", r.beide.length ? "De bestanden passen onderling bij elkaar." : "De bestanden passen onderling bij elkaar. Stond de stok overal evenveel verkeerd, dan is dat niet te zien: meet daarvoor één punt met én zonder stok.", "", veld));
    // GNSS-hoogte
    const gn = r.gnssH.filter((g) => g.n >= 3), S0 = Object.assign({}, S.settings, st.settings || {});
    const ctrl = st.sources.filter((s) => s.options && s.options.gnss_h_ctrl);
    const gmis = gn.filter((g) => Math.abs(g.mm) > S0.mc_gnss_h_mm);
    if (gmis.length) rij.push(mcRij("warn", "GNSS-hoogte wijkt af van de tachymeter", gmis.map((g) => `${esc(g.bron)}: ${sg(g.mm, 0)} mm (mediaan van ${g.n})`).join(" · ") + ". Je kunt deze hoogtes alleen ter controle gebruiken; de ligging blijft dan meetellen.", "", `<div class="row" style="margin-top:8px">${gmis.map((g) => { const i = st.sources.findIndex((s) => s.tag === g.bron); return i < 0 ? "" : `<button class="btn sm" data-act="mc-gnssh" data-i="${i}">${esc(g.bron)}: alleen controle</button>`; }).join("")}</div>`));
    if (ctrl.length) rij.push(mcRij("info", "GNSS-hoogte alleen ter controle", lijstje(ctrl.map((s) => s.tag)), "", `<div class="row" style="margin-top:8px">${ctrl.map((s) => `<button class="btn sm" data-act="mc-gnssh" data-i="${st.sources.indexOf(s)}">${esc(s.tag)}: weer meerekenen</button>`).join("")}</div>`));
    if (!gmis.length && gn.length) rij.push(mcRij("ok", "GNSS-hoogte", gn.map((g) => `${esc(g.bron)} ${sg(g.mm, 0)} mm`).join(" · ") + " tegenover de tachymeter."));
    // punten op twee plekken
    if (r.verplaatst.length) rij.push(mcRij("warn", `${r.verplaatst.length} punt${r.verplaatst.length > 1 ? "en liggen" : " ligt"} per dag op een andere plek`, "Verplaatst, een andere sticker, of een fout in de aansluiting van die dag. Dat weet jij het beste.", "", `<div class="row" style="margin-top:8px">${r.verplaatst.map((v) => `<button class="btn sm" data-act="mc-punt" data-n="${esc(v.from)}">${esc(v.from)} · ${v.dagen.map(dagTxt).join(", ")} · ${nl(v.afstand_mm, 0)} mm</button>`).join("")}</div>`));
    // metingen
    const adv = r.metingen.filter((m) => m.voorstel !== "houden"), nog = adv.filter((m) => mcKeuze(st, m) !== m.voorstel), tw = r.metingen.filter((m) => m.twijfel);
    const nk = Object.values(mc.keuze).filter((k) => k && k !== "houden").length;
    if (!r.metingen.length) rij.push(mcRij("nvt", "Metingen", "Er zijn hier geen tachymetermetingen om te vergelijken. Waterpassing en GNSS controleer je bij Controles en Vereffening."));
    else rij.push(mcRij(nog.length ? "warn" : adv.length || tw.length ? "info" : "ok", "Metingen", `${r.metingen.length} metingen vanaf ${r.standplaatsen.length} standplaatsen. ${adv.length ? `Bij ${adv.length} is te zien dat de richting, afstand of hoogte niet klopt.` : "Geen duidelijke uitschieters."}${tw.length ? ` Bij ${tw.length} is er twijfel: die passen niet, maar er is te weinig controle.` : ""}${nk ? ` Aangepast: ${nk}.` : ""}${r.uitgezet ? ` Nog ${r.uitgezet} had je al uitgezet; die doen hier niet mee.` : ""}${(adv.length || tw.length) && !st.snooping ? " Zet ook data snooping aan (bij Bestanden): Meetcheck vindt alleen de duidelijke fouten." : ""}`,
      nog.length ? `<button class="btn pri" data-act="mc-adv-all">${nog.length} voorstel${nog.length > 1 ? "len" : ""} overnemen</button>` : "", `<div class="row" style="margin-top:8px"><button class="btn sm" data-act="mc-view" data-v="standplaats">Bekijk per standplaats</button>${nk ? '<button class="btn sm" data-act="mc-clear">Alles terug naar houden</button>' : ""}</div>`));
    const nee = r.metingen.filter((m) => m.nee), neeOk = nee.filter((m) => !m.afw);
    if (nee.length) rij.push(mcRij("ok", "Jouw nee's uit Captivate", `${nee.length} metingen staan op nee. Bij ${neeOk.length} klopt de ruwe meting toch: alleen de coördinaat in het veld was fout, en die rekent de vereffening opnieuw uit.`));
    if (r.enkel.length) rij.push(mcRij("warn", `${r.enkel.length} punt${r.enkel.length > 1 ? "en" : ""} zonder controle`, `Maar vanaf één standplaats gemeten: ${lijstje(r.enkel)}.`));
    return `<div class="row">${seg}</div><section class="card tight">${rij.join("")}</section>`;
  }
  function mcStandplaats(st, r, mc, seg) {
    const F = (UI.mcF = UI.mcF || { dag: "", afw: true, nee: false });
    const dagen = [...new Set(r.standplaatsen.map((s) => V.MC.dag(s.t)).filter(Boolean))].sort();
    if (F.dag && !dagen.includes(F.dag)) F.dag = "";
    let L = r.standplaatsen.filter((s) => (!F.dag || V.MC.dag(s.t) === F.dag) && (!F.afw || s.afw) && (!F.nee || s.nee));
    const sel = L.find((s) => s.st === UI.mcSt) || L[0];
    const bronnen = new Set(r.standplaatsen.map((s) => s.bron)).size > 1;
    const balk = `<div class="row">${seg}<span class="grow"></span><select class="inl" data-act="mc-dag" aria-label="Dag" style="min-height:40px"><option value="">Alle dagen</option>${dagen.map((d) => `<option value="${d}" ${d === F.dag ? "selected" : ""}>${dagTxt(d)} ${d.slice(0, 4)}</option>`).join("")}</select>
      <div class="presets"><button class="${F.afw ? "on" : ""}" aria-pressed="${F.afw}" data-act="mc-f" data-k="afw">Met afwijking</button><button class="${F.nee ? "on" : ""}" aria-pressed="${F.nee}" data-act="mc-f" data-k="nee">Mijn nee's</button></div></div>`;
    if (!sel) return balk + '<div class="msg ok">Geen standplaatsen met dit filter.</div>';
    const li = L.map((s) => `<button class="mcst ${s === sel ? "on" : ""}" data-act="mc-st" data-n="${esc(s.st)}"><span class="grow"><b>${esc(stLabel(s.st, s.t))}</b><br><span class="small muted">${s.n} metingen${bronnen ? " · " + esc(s.bron) : ""}</span></span>${s.afw ? `<span class="small" style="color:var(--bad);font-weight:600">${s.afw} afwijkend</span>` : '<span class="small" style="color:var(--ok);font-weight:600">goed</span>'}</button>`).join("");
    const ms = r.metingen.filter((m) => m.st === sel.st).sort((a, b) => a.t.localeCompare(b.t));
    const adv = ms.filter((m) => m.voorstel !== "houden" && mcKeuze(st, m) !== m.voorstel);
    const rows = ms.map((m) => `<tr><td><button class="linkbtn" data-act="mc-punt" data-n="${esc(m.p)}">${esc(m.p)}</button>${mcNee(m)}</td><td class="num">${esc(m.t.slice(11, 16))}</td><td class="num">${nl(m.d, 0)}</td>${mcVal(m.lig, r.tolL)}${mcVal(m.dh, r.tolH, true)}<td class="small">${m.andere ? `${m.passen} van ${m.andere} passen` : m.gnss ? "GNSS" : '<span class="muted">geen andere</span>'}</td><td>${mcAdvies(st, m)}</td><td>${mcSelect(st, m)}</td></tr>`).join("");
    return balk + `<div class="mcgrid"><section class="card tight mclijst" aria-label="Standplaatsen">${li}</section>
      <section class="card tight"><div class="row" style="padding:12px 14px"><div class="grow"><h2>Standplaats ${esc(stLabel(sel.st, sel.t))}</h2><div class="small muted">Naam in het veldboek: <span class="mono">${esc(sel.st)}</span> · bestand ${esc(sel.bron)} · ${sel.aansl} aansluitpunt${sel.aansl === 1 ? "" : "en"}</div></div>${adv.length ? `<button class="btn sm pri" data-act="mc-adv-st" data-n="${esc(sel.st)}">${adv.length} voorstel${adv.length > 1 ? "len" : ""} overnemen</button>` : ""}</div>
      <div class="tablewrap"><table><thead><tr><th>Punt</th><th class="num">Tijd</th><th class="num">Afstand m</th><th class="num">Ligging mm</th><th class="num">Hoogte mm</th><th>Andere standplaatsen</th><th>Voorstel</th><th>Telt mee</th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="small muted" style="padding:8px 14px">Ligging en hoogte: hoeveel de ruwe meting afwijkt van waar alle metingen samen het punt leggen. Rood vanaf ${nl(r.tolL, 0)} mm.</div></section></div>`;
  }
  function mcPunt(st, r, mc, seg) {
    const per = {};
    for (const m of r.metingen) (per[m.p] = per[m.p] || []).push(m);
    const afw = Object.keys(per).filter((p) => per[p].some((m) => m.afw)).sort(natural), alle = Object.keys(per).sort(natural);
    if (!alle.length) return `<div class="row">${seg}</div><div class="msg info">Geen metingen.</div>`;
    const p = per[UI.mcP] ? UI.mcP : afw[0] || alle[0];
    const L = per[p].sort((a, b) => a.t.localeCompare(b.t)), v = r.verplaatst.find((x) => x.from === p);
    const opt = (a) => a.map((n) => `<option value="${esc(n)}" ${n === p ? "selected" : ""}>${esc(n)}</option>`).join("");
    const balk = `<div class="row">${seg}<span class="grow"></span><label class="row" style="gap:8px">Punt <select class="inl" data-act="mc-pk" style="min-height:40px">${afw.length ? `<optgroup label="Met afwijking">${opt(afw)}</optgroup>` : ""}<optgroup label="Alle andere">${opt(alle.filter((n) => !afw.includes(n)))}</optgroup></select></label></div>`;
    const rows = L.map((m) => `<tr><td><button class="linkbtn" style="font-family:inherit" data-act="mc-st" data-n="${esc(m.st)}">${esc(stLabel(m.st, m.t))}</button>${mcNee(m)}</td><td class="num">${esc(m.t.slice(11, 16))}</td><td class="num">${nl(m.d, 0)}</td>${mcVal(m.lig, r.tolL)}${mcVal(m.dh, r.tolH, true)}<td>${m.plek2 ? '<span class="badge warn">Andere plek</span>' : mcAdvies(st, m)}</td><td>${mcSelect(st, m)}</td></tr>`).join("");
    // kaartje: waar legt elke meting het punt?
    const D = L.filter((m) => M.isNum(m.dw) && M.isNum(m.len)).map((m) => { const c = r.coords[m.st], q = r.coords[p], az = Math.atan2(q.x - c.x, q.y - c.y); return { m, dx: m.len * Math.sin(az) + m.dw * Math.cos(az), dy: m.len * Math.cos(az) - m.dw * Math.sin(az) }; });
    const dagen = [...new Set(L.map((m) => V.MC.dag(m.t)))];
    const max = Math.max(10, ...D.map((d) => Math.max(Math.abs(d.dx), Math.abs(d.dy)))), k = 130 / max, bar = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].filter((b) => b <= max).pop() || 5;
    const vorm = (d) => { const x = 160 + d.dx * k, y = 150 - d.dy * k, kl = d.m.lig > r.tolL ? "var(--bad)" : "var(--ok)", i = dagen.indexOf(V.MC.dag(d.m.t)) % 3; const t = `<title>${esc(stLabel(d.m.st, d.m.t))}: ${nl(d.m.lig, 0)} mm</title>`; return i === 0 ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" fill="${kl}" fill-opacity=".7">${t}</circle>` : i === 1 ? `<rect x="${(x - 5).toFixed(1)}" y="${(y - 5).toFixed(1)}" width="10" height="10" fill="${kl}" fill-opacity=".7">${t}</rect>` : `<path d="M${x.toFixed(1)} ${(y - 7).toFixed(1)}l6.5 11h-13z" fill="${kl}" fill-opacity=".7">${t}</path>`; };
    const vormNaam = ["●", "■", "▲"];
    const kaart = `<svg viewBox="0 0 320 320" role="img" aria-label="Waar elke meting punt ${esc(p)} legt" style="width:100%;max-height:320px;background:var(--bg);border-radius:var(--rb)"><path d="M160 10V290M20 150H300" stroke="var(--line2)" fill="none"/>${D.map(vorm).join("")}<path d="M${300 - bar * k} 304H300M${300 - bar * k} 299v10M300 299v10" stroke="var(--ink)" stroke-width="1.6" fill="none"/><text x="${292 - bar * k}" y="308" font-size="12" text-anchor="end" fill="var(--ink)">${bar} mm</text></svg>
      <div class="legend">${dagen.map((d, i) => `<span>${vormNaam[i % 3]} ${dagTxt(d) || "geen datum"}</span>`).join("")}</div>`;
    const knop = v ? `<p style="margin:0">De metingen van ${v.dagen.map(dagTxt).join(" en ")} liggen ${nl(v.afstand_mm, 0)} mm naast de andere. Is het punt verplaatst, of klopte de aansluiting die dag niet?</p><div class="row"><button class="btn pri" data-act="mc-split-plek" data-n="${esc(p)}">Splitsen in twee punten</button><button class="btn" data-act="mc-plek-hoogte" data-n="${esc(p)}">${v.dagen.map(dagTxt).join(" en ")} alleen hoogte</button></div>`
      : dagen.length > 1 ? `<label class="field">Is dit op één dag een ander punt?<select data-act="mc-split-dag" data-n="${esc(p)}"><option value="">Dag kiezen om te splitsen…</option>${dagen.map((d) => `<option value="${d}">${dagTxt(d)} ${d.slice(0, 4)}</option>`).join("")}</select></label>` : "";
    return balk + `<div class="mcgrid punt"><section class="card tight"><div style="padding:12px 14px"><h2>Punt ${esc(p)}</h2><div class="small muted">${L.length} meting${L.length > 1 ? "en" : ""} vanaf ${new Set(L.map((m) => m.st)).size} standplaats${new Set(L.map((m) => m.st)).size > 1 ? "en" : ""}</div></div>
      <div class="tablewrap"><table><thead><tr><th>Standplaats</th><th class="num">Tijd</th><th class="num">Afstand m</th><th class="num">Ligging mm</th><th class="num">Hoogte mm</th><th>Voorstel</th><th>Telt mee</th></tr></thead><tbody>${rows}</tbody></table></div></section>
      <section class="card" style="display:flex;flex-direction:column;gap:12px"><h2>${v ? "Twee plekken" : "Waar legt elke meting het punt?"}</h2>${kaart}${knop}</section></div>`;
  }
  // bestaat de naam in een andere stap? (de eigen stap niet: daar kan nog een oude uitkomst staan)
  const elders = (st, n) => RES.some((r) => r && r.net && r.stage !== st && r.net.points[n]);
  // vrije naam voor een gesplitst punt: P12 → P12A, P12B …
  function mcVrijeNaam(st, from) {
    const D = MCDATA.get(st), used = new Set([...(D ? Object.keys(D.r.coords) : []), ...mcOf(st).splits.map((s) => s.to)]);
    for (let i = 0; i < 26; i++) { const n = from + String.fromCharCode(65 + i); if (!used.has(n) && !elders(st, n)) return n; }
    return from + "_" + uid();
  }
  function mcSplits(st, L) {
    const mc = mcOf(st);
    for (const s of L) {
      const to = s.to && !mc.splits.some((x) => x.to === s.to) && !elders(st, s.to) ? s.to : mcVrijeNaam(st, s.from);
      mc.splits.push({ from: s.from, to, refs: [...s.refs], xyz: s.xyz });
      for (const r of s.refs) delete mc.keuze[r];
    }
    changed({ why: `Meetcheck: ${L.length > 1 ? L.length + " punten" : L[0].from} gesplitst` });
    runMc("Gesplitst en opnieuw gecontroleerd");
  }
  function mcClick(a, d, st) {
    const D = MCDATA.get(st), mc = mcOf(st), r = D && D.r;
    const neem = (L) => { for (const m of L) mc.keuze[m.ref] = m.voorstel; UI.keepScroll = true; changed({ why: "Meetcheck: keuze per meting" }); toast(`${L.length} voorstel${L.length === 1 ? "" : "len"} overgenomen. Druk op Herberekenen om ze mee te rekenen.`); };
    switch (a) {
      case "mc-run": runMc(); return;
      case "mc-view": UI.mcView = d.v; render(); window.scrollTo(0, 0); return;
      case "mc-st": UI.mcSt = d.n; if (UI.mcView !== "standplaats") { UI.mcView = "standplaats"; UI.mcF = { dag: "", afw: false, nee: false }; } else UI.keepScroll = true; render(); return;
      case "mc-punt": UI.mcP = d.n; UI.mcView = "punt"; render(); window.scrollTo(0, 0); return;
      case "mc-f": UI.mcF[d.k] = !UI.mcF[d.k]; render(); return;
    }
    if (!r) return;
    switch (a) {
      case "mc-advies": neem(r.metingen.filter((m) => m.ref === d.ref)); break;
      case "mc-adv-all": neem(r.metingen.filter((m) => m.voorstel !== "houden" && mcKeuze(st, m) !== m.voorstel)); break;
      case "mc-adv-st": neem(r.metingen.filter((m) => m.st === d.n && m.voorstel !== "houden" && mcKeuze(st, m) !== m.voorstel)); break;
      case "mc-clear": mc.keuze = {}; changed({ why: "Meetcheck: keuze per meting" }); break;
      case "mc-split-all": mcSplits(st, r.namen.filter((s) => !s.keuze && !mc.splits.some((x) => x.from === s.from && x.to === s.to))); break;
      case "mc-split-een": mcSplits(st, r.namen.filter((s) => s.from === d.n && s.to === d.t && !mc.splits.some((x) => x.from === s.from && x.to === s.to))); break;
      case "mc-bf-split": { const b = r.bekendFout.find((x) => x.punt === d.n); if (b && b.refs) mcSplits(st, [{ from: b.punt, refs: b.refs, xyz: [...b.xy, (r.coords[b.punt] || {}).H] }]); break; }
      case "mc-zelfde": { const s = r.namen.find((x) => x.from === d.n && x.to === d.t); if (s) { mc.benadering[s.from] = [s.xyz[0], s.xyz[1]]; changed({ why: "Meetcheck: gemeten ligging als begin" }); runMc(); } break; }
      case "mc-alleenh": for (const b of r.bekendFout.filter((x) => x.punt === d.n)) { mc.benadering[b.punt] = b.xy; st.overrides = st.overrides || {}; mc.vorig = mc.vorig || {}; mc.vorig[b.punt] = (st.overrides[b.punt] || {}).xy || null; (st.overrides[b.punt] = st.overrides[b.punt] || {}).xy = "vrij"; } changed({ why: "Meetcheck: alleen de hoogte van bekend punt" }); runMc(); break;
      case "mc-split-plek": { const v = r.verplaatst.find((x) => x.from === d.n); if (v) mcSplits(st, [v]); break; }
      case "mc-plek-hoogte": { const v = r.verplaatst.find((x) => x.from === d.n); if (v) { for (const q of v.refs) mc.keuze[q] = "hoogte"; UI.keepScroll = true; changed({ why: "Meetcheck: keuze per meting" }); } break; }
      case "mc-unsplit": { const [s] = mc.splits.splice(+d.i, 1); for (const x of mc.splits) if (x.from === s.to) x.from = s.from; changed({ why: `Meetcheck: ${s.to} weer ${s.from}` }); runMc("Teruggezet en opnieuw gecontroleerd"); break; }
      case "mc-ben-all": for (const b of r.benadering) mc.benadering[b.punt] = b.xy; changed({ why: "Meetcheck: gemeten ligging als begin" }); runMc(); break;
      case "mc-ben-undo": for (const [n, oud] of Object.entries(mc.vorig || {})) { const o = (st.overrides || {})[n]; if (!o || o.xy !== "vrij") continue; if (oud) o.xy = oud; else delete o.xy; if (!Object.keys(o).length) delete st.overrides[n]; } delete mc.vorig; mc.benadering = {}; changed({ why: "Meetcheck: ligging uit bestand" }); runMc(); break;
      case "mc-gnssh": { const s = st.sources[+d.i]; s.options = s.options || {}; s.options.gnss_h_ctrl = !s.options.gnss_h_ctrl; changed({ why: `${s.name}: GNSS-hoogte` }); runMc(); break; }
    }
  }

  // ------------------------------------------------------------- Vereffening
  function freeAdjust(R, dim) {
    const net = R.net.clone();
    net.removeObs((o) => o.kind === "XY" || o.kind === "HH" || o.kind === "GNSS" || o.kind === "GNSSH");
    for (const p of Object.values(net.points)) { p.fix_xy = false; p.fix_h = false; p.status_xy = "vrij"; p.status_h = "vrij"; }
    const st = curStage();
    const adj = new V.Adjustment(net, { testing: new V.Testing(S.settings.alpha0, S.settings.beta0), estimateScale: st.estimate_scale });
    if (dim === "2D") return net.obs.some((o) => o.kind === "R" || o.kind === "S") ? adj.adjust2d(20) : null;
    return net.obs.some((o) => o.kind === "DH") ? adj.adjust1d() : null;
  }
  function viewVereffening() {
    const st = curStage(), R = curRes();
    if (!R || R.error || !R.net) return `<h1>Vereffening en toetsing</h1>${noRes(R)}`;
    if (UI.dim === "2D" && !R.r2 && R.r1) UI.dim = "1D";
    if (UI.dim === "1D" && !R.r1 && R.r2) UI.dim = "2D";
    let res = UI.dim === "2D" ? R.r2 : R.r1;
    const test = UI.dim === "2D" ? R.r2_test : R.r1_test;
    let freeNote = "";
    if (UI.phase === "vrij") {
      try { res = freeAdjust(R, UI.dim); } catch (e) { res = null; }
      freeNote = res ? `<div class="msg info small">Vrije vereffening: alleen de terrestrische metingen (total station / waterpassing), zonder bekende punten en GNSS. Zo zie je de interne kwaliteit los van de aansluiting. De eindcoördinaten komen uit <b>Aansluitend</b>.</div>` : `<div class="msg warn">Geen terrestrische metingen in ${UI.dim} om vrij te vereffenen.</div>`;
    }
    const toggles = `<div class="row"><h1 class="grow">Vereffening en toetsing</h1>
      <div class="seg">${["2D", "1D"].map((d) => `<button class="${UI.dim === d ? "on" : ""}" data-act="dim" data-v="${d}" ${(d === "2D" ? R.r2 : R.r1) ? "" : "disabled"}>${d === "2D" ? "2D ligging" : "1D hoogte"}</button>`).join("")}</div>
      <div class="seg">${[["vrij", "Vrij"], ["aansluitend", "Aansluitend"]].map(([k, l]) => `<button class="${UI.phase === k ? "on" : ""}" data-act="phase" data-v="${k}">${l}</button>`).join("")}</div></div>`;
    if (!res) return toggles + (freeNote || `<div class="msg warn">Geen ${UI.dim}-waarnemingen in deze stap.</div>`);
    const T = UI.phase === "aansluitend" && test ? test : res;
    const nc = notConv(T, res);
    const nrej = T.obs_results.filter((o) => o.rejected).length;
    const maxEll = Object.entries(res.ellipse || {}).reduce((a, [n, e]) => (e[0] > a[1] ? [n, e[0]] : a), ["", 0]);
    const maxSH = UI.dim === "1D" ? Object.entries(res.sd).reduce((a, [n, s]) => (s > a[1] && R.net.points[n].code !== "HI" ? [n, s] : a), ["", 0]) : null;
    const blockCrit = T.obs_results.find((o) => o.resid.length === 2);
    const kpi = `<div class="kpis resv">
      <div class="kpi ${nc ? "bad" : T.redundancy === 0 ? "" : T.F_ok ? "ok" : "bad"}"><div class="l">F-toets${test && UI.phase === "aansluitend" ? " (bekende punten gewogen)" : ""}</div><div class="v">${T.redundancy && !nc ? nl(T.F, 2) : "–"}</div><div class="s">${nc ? "berekening komt niet uit" : T.redundancy ? `${T.F_ok ? "Aanvaard" : "Verworpen"} · kritiek ${nl(T.F_crit, 2)}` : "niet toetsbaar (r = 0)"}</div></div>
      <div class="kpi"><div class="l">Overtalligheid</div><div class="v">${T.redundancy}</div><div class="s">${res.iterations} iteratie${res.iterations > 1 ? "s" : ""}${res.free ? " · vrij netwerk" : ""}</div></div>
      <div class="kpi ${nrej ? "bad" : ""}"><div class="l">Verworpen toetsen</div><div class="v">${nrej}</div><div class="s">kritiek w ${nl(T.obs_results[0] ? new V.Testing(S.settings.alpha0, S.settings.beta0).k_w : NaN, 2)}${blockCrit ? ` · GNSS/bekend T/b ${nl(blockCrit.w_crit, 2)}` : ""}</div></div>
      ${UI.dim === "2D" ? `<div class="kpi"><div class="l">Grootste ellips (1σ)</div><div class="v">${mm(maxEll[1])} mm</div><div class="s">${esc(maxEll[0])}</div></div>` : `<div class="kpi"><div class="l">Grootste σH</div><div class="v">${mm(maxSH[1], 2)} mm</div><div class="s">${esc(maxSH[0])}</div></div>`}</div>`;
    let msg;
    const rejSorted = T.obs_results.filter((o) => o.rejected).sort((a, b) => Math.abs(b.w) / b.w_crit - Math.abs(a.w) / a.w_crit);
    if (nc) msg = `<div class="msg bad resv"><b>De berekening komt niet uit.</b> Na ${res.iterations} iteraties verschuiven de punten nog steeds. Gebruik deze coördinaten niet. Meestal klopt een puntnummer niet, is een meting grof fout of ligt een benaderde coördinaat ver weg; kijk bij Controles.</div>`;
    else if (T.redundancy === 0) msg = `<div class="msg warn resv"><b>Geen overtalligheid.</b> Er is niets te toetsen: de coördinaten volgen direct uit de metingen. Meet extra verbindingen of een tweede bezetting.</div>`;
    else if (!nrej && T.F_ok) msg = `<div class="msg ok resv"><b>Geen verworpen waarnemingen.</b> ${(() => { const kp = T.obs_results.filter((o) => o.obs.kind === "XY" || o.obs.kind === "HH"); return kp.length ? `Alle ${kp.length} bekende punten passen als gewogen aansluitpunt (grootste toets ${nl(Math.max(...kp.map((o) => Math.abs(o.w)).filter(M.isNum), 0), 2)}).` : ""; })()}</div>`;
    else {
      const w = rejSorted[0];
      msg = `<div class="msg bad resv"><b>${nrej ? `${nrej} verworpen waarneming${nrej > 1 ? "en" : ""}.` : "F-toets verworpen."}</b> ${w ? `Grootste toets: ${esc(V.obsLabel(w.obs))} (${esc(w.obs.ref || "aansluiting")}), ${nl(w.w, 2)}. Controleer deze eerst; schakel hem uit in de tabel of zet data snooping aan.` : "De metingen passen samen minder goed dan de a-priori precisies zeggen. Controleer de precisies in Instellingen."} ${UI.phase === "aansluitend" ? `<button class="btn sm" data-act="snoop-on">${st.snooping ? `Data snooping staat op max. ${st.snooping}` : "Data snooping aanzetten (max. 5)"}</button>` : ""}</div>`;
    }
    // uitgeschakeld
    const off = [];
    for (const g of R.checks.precheck) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">VOORCONTROLE</span><span class="grow">${esc(g.station)} → ${esc(g.doel)} · ${nl(g.afwijking_m, 2)} m afwijking${g.past_op ? " · past op " + esc(g.past_op) : ""}${g.kept ? " · toch gebruikt" : ""}</span><button class="btn sm" data-act="precheck-keep" data-ref="${esc(g.ref)}">${g.kept ? "Weer uitschakelen" : "Terugzetten"}</button></div>`);
    for (const s of R.checks.snooping) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">DATA SNOOPING</span><span class="grow">${esc(s.tekst)}</span><button class="btn sm" data-act="snoop-keep" data-ref="${esc(s.ref)}">Terugzetten</button></div>`);
    for (const r of st.exclude_refs) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">HANDMATIG</span><span class="grow mono">${esc(r)}</span><button class="btn sm" data-act="excl" data-ref="${esc(r)}">Terugzetten</button></div>`);
    (st.renames || []).forEach((rn, k) => off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">HERNOEMD</span><span class="grow">${esc(rn.ref)}: ${esc(rn.from)} → ${esc(rn.to)}</span><button class="btn sm" data-act="unrename" data-k="${k}">Ongedaan maken</button></div>`));
    for (const r of st.snoop_keep || []) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">BEHOUDEN</span><span class="grow mono">${esc(r)} wordt niet door data snooping verwijderd</span><button class="btn sm" data-act="snoop-keep" data-ref="${esc(r)}">Opheffen</button></div>`);
    const nMc = Object.values((st.mc && st.mc.keuze) || {}).filter((k) => k !== "houden").length;
    if (nMc) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">MEETCHECK</span><span class="grow">${nMc} meting${nMc > 1 ? "en tellen" : " telt"} niet of deels mee door jouw keuze</span><button class="btn sm" data-act="tab" data-v="meetcheck">Bekijken</button></div>`);
    if (st.follow_captivate && R.checks.captivateNo.length) off.push(`<div class="row small" style="border-top:1px solid var(--line);padding-top:8px"><span class="badge">CAPTIVATE NEE</span><span class="grow">${R.checks.captivateNo.length} metingen volgens Captivate-keuze uitgeschakeld</span></div>`);
    const offBox = off.length ? `<section class="card"><div class="row"><h2 class="grow">Uitgeschakeld in deze stap</h2><span class="small muted">elke regel is terug te zetten</span></div>${off.join("")}</section>` : "";
    // waarnemingen
    const capNo = new Set(R.checks.captivateNo);
    const excl = new Set(st.exclude_refs);
    let obs = [...T.obs_results].sort((a, b) => (M.isNum(b.w) ? Math.abs(b.w) / b.w_crit : -1) - (M.isNum(a.w) ? Math.abs(a.w) / a.w_crit : -1));
    const nObs = obs.length;
    if (!UI.showAllObs) obs = obs.slice(0, 25);
    const orow = (r) => {
      const o = r.obs, known = o.kind === "XY" || o.kind === "HH";
      const ref = o.ref || "";
      return `<tr class="${r.rejected ? "rej" : ""}"><td class="mono" style="font-size:13px">${esc(V.obsLabel(o))}${o.meta && o.meta.hernoemd ? ` <span class="badge warn">was ${esc(o.meta.hernoemd)}</span>` : ""}${o.meta && o.meta.was ? ` <span class="badge was">was ${esc(o.meta.was)}</span>` : ""}<div class="small muted">${known ? "bekend punt (gewogen)" : o.meta && o.meta.setup !== undefined && o.meta.time ? `<span title="${esc(ref)}">${esc(stLabel(o.frm, o.meta.time))} · gemeten om ${esc(o.meta.time.slice(11, 16))}</span>` : esc(ref)}${capNo.has(ref) ? ' · <span style="color:var(--warn)">Captivate: nee</span>' : ""}${o.meta && o.meta.faces === 1 ? " · 1 kijkerstand" : ""}</div></td>
        <td class="num">${known ? "–" : esc(V.residText(r))}</td><td class="num" style="${r.rejected ? "color:var(--bad);font-weight:600" : ""}">${nl(r.w, 2)}${r.resid.length === 2 ? " <span class='small muted'>T/b</span>" : ""}</td><td class="num">${nl(r.redundancy, 2)}</td><td class="num">${esc(V.mdbText(r))}</td><td class="num">${isFinite(r.ext_rel) ? mm(r.ext_rel) : "–"}</td>
        <td class="act">${known ? `<button class="btn sm" data-act="ovr" data-n="${esc(o.frm)}" data-k="${o.kind === "XY" ? "xy" : "h"}" data-v="vrij">Vrijlaten</button>` : ref ? `<button class="btn sm" data-act="excl" data-ref="${esc(ref)}" title="Schakelt richting, afstand en hoogteverschil van deze meting uit">Uit</button>` : ""}</td></tr>`;
    };
    const table = `<div class="card tight resv" style="flex:999 1 560px;min-width:0"><div class="row" style="padding:12px 16px"><h2 class="grow">Waarnemingen, gesorteerd op toetsgrootheid</h2><span class="small muted">${nObs} totaal</span></div>
      <div class="tablewrap"><table><thead><tr><th>Waarneming</th><th class="num">Verbetering</th><th class="num">Toets</th><th class="num">red.</th><th class="num">MDB</th><th class="num">ext. (mm)</th><th></th></tr></thead><tbody>${obs.map(orow).join("")}</tbody></table></div>
      ${nObs > 25 ? `<div style="padding:10px 16px"><button class="btn sm" data-act="allobs">${UI.showAllObs ? "Alleen de eerste 25 tonen" : `Alle ${nObs} waarnemingen tonen`}</button></div>` : ""}</div>`;
    const mapFig = UI.dim === "2D" ? `<figure class="card resv" style="flex:1 1 420px;min-width:0;margin:0;padding:12px;align-self:flex-start;position:sticky;top:76px"><div class="row" style="padding-bottom:8px"><h2 class="grow">Netwerkkaart</h2>
        <button class="iconbtn" data-act="view" data-v="kaart" aria-label="Kaart vergroten">${ICON.expand}</button><button class="iconbtn" data-act="map-window" aria-label="Kaart openen in nieuw venster">${ICON.ext}</button><button class="btn out" data-act="dxf">DXF</button></div>
        <div class="mapbox" id="map" style="height:440px"></div>${legend()}</figure>` : levelTable(res);
    const extra = res.extra && res.extra.scale ? `<div class="msg info small">Schaalfactor afstanden: <span class="mono">${res.extra.scale[0].toFixed(7)} ± ${res.extra.scale[1].toFixed(7)}</span> (${sg((res.extra.scale[0] - 1) * 1e6, 1)} ppm)</div>` : "";
    const ghc = UI.dim === "1D" && R.checks.gnssHctrl ? `<div class="msg info small">GNSS-hoogte min vereffende hoogte (alleen controle, ${R.checks.gnssHctrl.n} metingen): mediaan <b>${sg(R.checks.gnssHctrl.median_mm)} mm</b>, spreiding ${nl(R.checks.gnssHctrl.spread_mm)} mm.</div>` : "";
    return toggles + freeNote + kpi + msg + extra + ghc + offBox + `<div class="row" style="align-items:stretch;gap:16px">${mapFig}${table}</div>
      <div class="foot"><button class="btn" data-act="tab" data-v="punten">← Punten</button><button class="btn pri" data-act="tab" data-v="export">Naar export →</button></div>`;
  }
  function levelTable(res) {
    const rows = Object.keys(res.coords).filter((n) => curRes().net.points[n].code !== "HI").sort(natural).map((n) => `<tr><td class="mono">${esc(n)}</td><td class="num">${res.coords[n].toFixed(4).replace(".", ",")}</td><td class="num">${res.sd[n] ? mm(res.sd[n], 2) : "vast"}</td></tr>`).join("");
    return `<div class="card tight resv" style="flex:1 1 320px;min-width:0"><div style="padding:12px 16px"><h2>Hoogtes</h2></div><div class="tablewrap" style="max-height:520px;overflow:auto"><table><thead><tr><th>Punt</th><th class="num">H (m)</th><th class="num">σH (mm)</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
  function legend() {
    const P = mapPal();
    return `<div class="legend" style="padding-top:6px"><span><svg width="12" height="12"><polygon points="6,1 11,11 1,11" fill="${P.known}"/></svg> bekend / aansluiting</span><span><svg width="12" height="12"><circle cx="6" cy="6" r="4.5" fill="${P.nw}"/></svg> nieuw punt</span><span><svg width="12" height="12"><path d="M2 2L10 10M2 10L10 2" stroke="${P.st}" stroke-width="2"/></svg> opstelling</span><span><svg width="14" height="12"><path d="M1 6H13" stroke="${P.gnss}" stroke-width="2" stroke-dasharray="3 2"/></svg> GNSS</span><span><svg width="14" height="12"><path d="M1 6H13" stroke="${P.rej}" stroke-width="2.5"/></svg> verworpen</span><span><svg width="14" height="12"><ellipse cx="7" cy="6" rx="6" ry="3" fill="none" stroke="${P.ell}"/></svg> ellips</span></div>`;
  }

  // ------------------------------------------------------------- kaart (SVG, eigen pan/zoom)
  function mapModel(R) {
    const res = R.r2;
    if (!res) return null;
    const C = res.coords, net = R.net;
    const pts = Object.keys(C).map((n) => ({ n, x: C[n][0], y: C[n][1], p: net.points[n] || {}, e: res.ellipse[n], c: R.coords[n] }));
    const lines = new Map();
    for (const r of res.obs_results) {
      const o = r.obs;
      if ((o.kind === "R" || o.kind === "S") && C[o.frm] && C[o.to]) {
        const k = [o.frm, o.to].sort().join("\u0000");
        const L = lines.get(k) || { a: o.frm, b: o.to, rej: false, n: 0, maxw: 0 };
        L.rej = L.rej || r.rejected; L.n++; L.maxw = Math.max(L.maxw, Math.abs(r.w) || 0);
        lines.set(k, L);
      }
    }
    const gnss = new Set(res.obs_results.filter((r) => r.obs.kind === "GNSS").map((r) => r.obs.frm));
    const gnssRej = new Set(res.obs_results.filter((r) => r.obs.kind === "GNSS" && r.rejected).map((r) => r.obs.frm));
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { pts, lines: [...lines.values()], gnss, gnssRej, C, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  }
  function autoEll(model) {
    const ext = Math.max(model.bbox[2] - model.bbox[0], model.bbox[3] - model.bbox[1], 1);
    const emax = Math.max(...model.pts.map((p) => (p.e ? p.e[0] : 0)), 1e-6);
    const target = ext * 0.012 / emax;
    const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    return steps.reduce((a, b) => (Math.abs(Math.log(b / target)) < Math.abs(Math.log(a / target)) ? b : a));
  }
  const PAL_LIGHT = { bg: "#FBFCFD", grid: "#E8ECF0", line: "#9AA5B1", rej: "#E07B00", known: "#B42318", nw: "#0B5FA5", st: "#15202B", odd: "#8A3A00", even: "#6B21A8", gnss: "#1F7A3A", ell: "#5B3FB0", txt: "#3E4A56", bar: "#15202B", barbg: "rgba(255,255,255,.85)", foot: "#8A949E" };
  const PAL_DARK = { bg: "#211F1D", grid: "#34302C", line: "#6E655C", rej: "#FF9A3D", known: "#FF6B5E", nw: "#7FB8E8", st: "#F1ECE6", odd: "#E0A060", even: "#C59BF5", gnss: "#5CB880", ell: "#B9A2F0", txt: "#D6CEC5", bar: "#F1ECE6", barbg: "rgba(33,31,29,.85)", foot: "#A59B90" };
  const mapPal = () => (curTheme() === "veldwerk-donker" ? PAL_DARK : PAL_LIGHT);
  function mapSVG(model, view, W, H, layers, ellScale, sel, P = PAL_LIGHT) {
    const s = view.s, X = (x) => W / 2 + (x - view.cx) * s, Y = (y) => H / 2 - (y - view.cy) * s;
    const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui,Segoe UI,Roboto,Arial,sans-serif">`, `<rect width="${W}" height="${H}" fill="${P.bg}"/>`];
    // schaalstok
    const target = 120 / s, pow = Math.pow(10, Math.floor(Math.log10(target)));
    const bar = [1, 2, 5, 10].map((k) => k * pow).reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    if (layers.raster) {
      const step = bar;
      const x0 = Math.floor((view.cx - W / 2 / s) / step) * step, y0 = Math.floor((view.cy - H / 2 / s) / step) * step;
      for (let x = x0; x <= view.cx + W / 2 / s; x += step) out.push(`<line x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}" stroke="${P.grid}"/>`);
      for (let y = y0; y <= view.cy + H / 2 / s; y += step) out.push(`<line x1="0" y1="${Y(y)}" x2="${W}" y2="${Y(y)}" stroke="${P.grid}"/>`);
    }
    if (layers.waarnemingen || layers.verworpen) for (const L of model.lines) {
      if (L.rej ? !layers.verworpen : !layers.waarnemingen) continue;
      const a = model.C[L.a], b = model.C[L.b];
      out.push(`<line x1="${X(a[0]).toFixed(1)}" y1="${Y(a[1]).toFixed(1)}" x2="${X(b[0]).toFixed(1)}" y2="${Y(b[1]).toFixed(1)}" stroke="${L.rej ? P.rej : P.line}" stroke-width="${L.rej ? 2.5 : 1}"/>`);
    }
    if (layers.ellipsen) for (const p of model.pts) if (p.e) {
      const a = p.e[0] * ellScale * s, b = p.e[1] * ellScale * s, rot = p.e[2] * 0.9 - 90;
      out.push(`<ellipse cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" rx="${Math.max(a, 0.5).toFixed(1)}" ry="${Math.max(b, 0.5).toFixed(1)}" transform="rotate(${rot.toFixed(2)} ${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)})" fill="none" stroke="${P.ell}" stroke-width="1.2"/>`);
    }
    for (const p of model.pts) {
      const x = X(p.x), y = Y(p.y);
      if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue;
      const known = p.p.status_xy && p.p.status_xy !== "vrij";
      if (layers.gnss && model.gnss.has(p.n)) out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9" fill="none" stroke="${model.gnssRej.has(p.n) ? P.rej : P.gnss}" stroke-width="1.6" stroke-dasharray="3 2"/>`);
      if (layers.punten) {
        if (known) out.push(`<polygon points="${x},${y - 7} ${x + 6},${y + 4.5} ${x - 6},${y + 4.5}" fill="${P.known}"/>`);
        else if (p.p.code === "906") out.push(`<path d="M${x - 4.5} ${y - 4.5}L${x + 4.5} ${y + 4.5}M${x - 4.5} ${y + 4.5}L${x + 4.5} ${y - 4.5}" stroke="${P.st}" stroke-width="2"/>`);
        else if (p.p.code === "909") out.push(`<rect x="${x - 3.5}" y="${y - 3.5}" width="7" height="7" fill="${/[13579]$/.test(p.n) ? P.odd : P.even}"/>`);
        else out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${P.nw}"/>`);
        if (sel === p.n) out.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="12" fill="none" stroke="${P.nw}" stroke-width="2.5"/>`);
      }
      if (layers.nummers) out.push(`<text x="${(x + 7).toFixed(1)}" y="${(y - 7).toFixed(1)}" font-size="11" fill="${P.txt}">${esc(p.n)}</text>`);
    }
    out.push(`<g transform="translate(14 ${H - 16})"><rect x="-6" y="-20" width="${bar * s + 50}" height="30" fill="${P.barbg}"/><line x1="0" y1="0" x2="${bar * s}" y2="0" stroke="${P.bar}" stroke-width="3"/><text x="${bar * s + 6}" y="4" font-size="12" fill="${P.bar}">${bar >= 1 ? bar : bar.toFixed(2)} m</text>${layers.ellipsen ? `<text x="0" y="-8" font-size="11" fill="${P.ell}">ellipsen ×${ellScale}</text>` : ""}</g>`);
    out.push(`<text x="${W - 10}" y="${H - 10}" text-anchor="end" font-size="11" fill="${P.foot}">RD x/y · noord boven</text></svg>`);
    return out.join("");
  }
  function attachMap(el, R, opts = {}) {
    const model = mapModel(R);
    if (!model) { el.innerHTML = '<div class="empty muted">Geen ligging in deze stap.</div>'; return; }
    const ell = UI.ellScale === "auto" ? autoEll(model) : +UI.ellScale;
    const W0 = () => el.clientWidth || 600, H0 = () => el.clientHeight || 380;
    const fit = () => {
      const [x0, y0, x1, y1] = model.bbox;
      const s = Math.min((W0() - 110) / Math.max(x1 - x0, 1), (H0() - 110) / Math.max(y1 - y0, 1));
      return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s };
    };
    let view = el._view || fit(), sel = el._sel || null;
    const draw = () => {
      el._view = view;
      el.innerHTML = mapSVG(model, view, W0(), H0(), UI.mapLayers, ell, sel, mapPal()) +
        `<div class="maptools"><button data-z="1.5" aria-label="Inzoomen">+</button><button data-z="0.667" aria-label="Uitzoomen">−</button><button data-z="fit" aria-label="Passend maken" style="font-size:13px">▢</button></div>` +
        (sel ? infoBox(R, sel) : `<div class="small muted maphint">Tik op een punt voor details · slepen = verschuiven</div>`);
    };
    draw();
    el.onclick = (ev) => {
      const z = ev.target.closest("[data-z]");
      if (z) { const v = z.dataset.z; view = v === "fit" ? fit() : { ...view, s: view.s * +v }; draw(); return; }
      if (ev.target.closest(".mapinfo")) { if (ev.target.closest("[data-close]")) { sel = el._sel = null; draw(); } return; }
      if (el._dragged) return;
      const r = el.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
      let best = null, bd = 18;
      for (const p of model.pts) { const d = Math.hypot(W0() / 2 + (p.x - view.cx) * view.s - mx, H0() / 2 - (p.y - view.cy) * view.s - my); if (d < bd) { bd = d; best = p.n; } }
      sel = el._sel = best; draw();
    };
    el.onwheel = (ev) => { ev.preventDefault(); const k = ev.deltaY < 0 ? 1.25 : 0.8; const r = el.getBoundingClientRect(); const mx = ev.clientX - r.left - W0() / 2, my = ev.clientY - r.top - H0() / 2; const wx = view.cx + mx / view.s, wy = view.cy - my / view.s; const s = view.s * k; view = { s, cx: wx - mx / s, cy: wy + my / s }; draw(); };
    let drag = null;
    el.onpointerdown = (ev) => { if (ev.target.closest("button,.mapinfo")) return; drag = { x: ev.clientX, y: ev.clientY, v: { ...view } }; el._dragged = false; };
    el.onpointermove = (ev) => { if (!drag) return; const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) el._dragged = true; if (el._dragged) { view = { ...drag.v, cx: drag.v.cx - dx / view.s, cy: drag.v.cy + dy / view.s }; draw(); } };
    el.onpointerup = el.onpointerleave = () => { drag = null; setTimeout(() => (el._dragged = false), 0); };
  }
  function infoBox(R, n) {
    const c = R.coords[n] || {}, p = R.net.points[n] || {}, e = R.r2 && R.r2.ellipse[n];
    return `<div class="mapinfo"><div class="row"><b class="mono grow">${esc(n)}</b><button class="btn sm" data-close="1" aria-label="Sluiten">✕</button></div>
      <div>${esc(p.code)} ${esc(codeDesc(p.code))} · ligging ${esc(p.status_xy)} · hoogte ${esc(p.status_h)}</div>
      <div class="mono">x ${nl(c.x, 4)} · y ${nl(c.y, 4)}${M.isNum(c.H) ? ` · H ${nl(c.H, 4)}` : ""}</div>
      <div class="mono">σx ${mm(c.sx)} · σy ${mm(c.sy)}${M.isNum(c.sH) ? ` · σH ${mm(c.sH)}` : ""} mm</div>${e ? `<div class="mono">ellips ${mm(e[0])} × ${mm(e[1])} mm, ${nl(e[2], 0)} gon</div>` : ""}</div>`;
  }
  function viewKaart() {
    const R = curRes();
    const L = UI.mapLayers;
    const lay = [["punten", "Punten (vast / vrij)"], ["nummers", "Puntnummers"], ["waarnemingen", "Richtingen en afstanden"], ["gnss", "GNSS-metingen"], ["verworpen", "Verworpen waarnemingen"], ["ellipsen", "Standaardellipsen"], ["raster", "RD-raster"]];
    return `<div class="row"><button class="btn" data-act="back-from-map">← Terug naar resultaat</button><h1 class="grow">${esc(curStage() ? `Stap ${UI.stage + 1} · ${curStage().name}` : "")} · netwerkkaart</h1></div>
      <div class="row" style="align-items:stretch;gap:16px"><div class="mapbox" id="map" style="flex:1 1 600px;height:calc(100vh - 190px);min-height:420px"></div>
      <aside class="card" style="flex:0 1 300px;display:flex;flex-direction:column;gap:10px"><h2>Lagen</h2>${lay.map(([k, l]) => `<label class="check"><input type="checkbox" data-layer="${k}" ${L[k] ? "checked" : ""}> ${l}</label>`).join("")}
        <label class="field">Ellipsvergroting<select data-act="ellscale">${["auto", "1000", "2000", "5000", "10000", "20000"].map((v) => `<option value="${v}" ${UI.ellScale === v ? "selected" : ""}>${v === "auto" ? "automatisch" : "× " + v}</option>`).join("")}</select></label>
        ${legend()}
        <h2 style="margin-top:8px">Opslaan als DXF</h2><div class="help">In echte RD-coördinaten, één laag per onderdeel, zodat het netjes over je tekening valt.</div>
        <label class="check"><input type="checkbox" data-act="dxfvis" ${UI.dxfVisible ? "checked" : ""}> Alleen zichtbare lagen</label>
        <label class="check"><input type="checkbox" data-act="dxf3d" ${UI.dxf3d ? "checked" : ""}> Punten op NAP-hoogte (3D)</label>
        <button class="btn pri" data-act="dxf">DXF downloaden</button><button class="btn" data-act="map-window">Openen in nieuw venster</button></aside></div>`;
  }
  function mapWindow() {
    const R = curRes(), model = R && mapModel(R);
    if (!model) return;
    const ell = UI.ellScale === "auto" ? autoEll(model) : +UI.ellScale;
    const W = 1600, H = 1000;
    const [x0, y0, x1, y1] = model.bbox;
    const s = Math.min((W - 80) / Math.max(x1 - x0, 1), (H - 80) / Math.max(y1 - y0, 1));
    const svg = mapSVG(model, { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s }, W, H, UI.mapLayers, ell, null);
    const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Netwerkkaart · ${esc(curStage().name)}</title><style>html,body{margin:0;height:100%;background:#fff;font-family:system-ui,sans-serif}svg{width:100%;height:calc(100% - 36px);display:block}div{padding:8px 12px;font-size:14px;color:#3E4A56}</style></head><body><div>${esc(S.name)} · stap ${UI.stage + 1} ${esc(curStage().name)} · scroll om te zoomen, slepen om te verschuiven</div>${svg.replace("<svg ", '<svg id="m" preserveAspectRatio="xMidYMid meet" ')}<script>const s=document.getElementById("m");let vb=[0,0,${W},${H}],d=null;const set=()=>s.setAttribute("viewBox",vb.join(" "));s.addEventListener("wheel",e=>{e.preventDefault();const k=e.deltaY<0?0.8:1.25,r=s.getBoundingClientRect(),px=vb[0]+(e.clientX-r.left)/r.width*vb[2],py=vb[1]+(e.clientY-r.top)/r.height*vb[3];vb=[px-(px-vb[0])*k,py-(py-vb[1])*k,vb[2]*k,vb[3]*k];set()},{passive:false});s.addEventListener("pointerdown",e=>d={x:e.clientX,y:e.clientY,v:[...vb]});addEventListener("pointerup",()=>d=null);s.addEventListener("pointermove",e=>{if(!d)return;const r=s.getBoundingClientRect();vb=[d.v[0]-(e.clientX-d.x)/r.width*vb[2],d.v[1]-(e.clientY-d.y)/r.height*vb[3],vb[2],vb[3]];set()});<\/script></body></html>`;
    const w = window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
    if (!w) download(`netwerkkaart_${safeName(curStage().name)}.html`, html, "text/html");
  }
  function doDXF() {
    const R = curRes();
    if (!R || !R.r2) { toast("Deze stap heeft geen ligging (2D) om te tekenen"); return; }
    const model = mapModel(R), L = UI.mapLayers;
    const map = { punten: ["VER_PUNT_VAST", "VER_PUNT_VRIJ"], nummers: ["VER_TEKST"], waarnemingen: ["VER_WAARNEMING"], gnss: ["VER_GNSS"], verworpen: ["VER_VERWORPEN"], ellipsen: ["VER_ELLIPS"] };
    const layers = UI.dxfVisible ? Object.entries(map).filter(([k]) => L[k]).flatMap(([, v]) => v) : null;
    const ext = Math.max(model.bbox[2] - model.bbox[0], model.bbox[3] - model.bbox[1], 10);
    const txt = V.toDXF(R, { ellipseScale: UI.ellScale === "auto" ? autoEll(model) : +UI.ellScale, textHeight: Math.max(0.2, Math.min(2, ext / 400)), marker: Math.max(0.15, Math.min(1.5, ext / 600)), useHeights: UI.dxf3d, layers });
    download(`netwerk_${safeName(S.name)}_${safeName(curStage().name)}.dxf`, txt, "application/dxf");
  }

  // ------------------------------------------------------------- Export
  function expOpts() {
    if (!S.exportOpts) S.exportOpts = { codes: null, excludeGnssOnly: true, excludeKnown: false, markUncontrolled: true, withSd: true, scope: "stap", excludeOps: true };
    return S.exportOpts;
  }
  function exportData() {
    const o = expOpts();
    const results = o.scope === "alle" ? allResults() : [curRes()].filter((r) => r && !r.error);
    const all = V.exportRows(results, { excludeGnssOnly: false, markUncontrolled: o.markUncontrolled });
    const present = {};
    for (const r of all) present[r.code || ""] = (present[r.code || ""] || 0) + 1;
    let inc = o.codes;
    if (!inc) inc = Object.keys(present).filter((c) => ROLE[c] === "grondslag" || ROLE[c] === "hoogte" || (!ROLE[c] && c !== "906" && c !== ""));
    if (!inc.length) inc = Object.keys(present).filter((c) => c !== "906");
    const rows = V.exportRows(results, { includeCodes: inc, excludeGnssOnly: o.excludeGnssOnly, excludeKnown: o.excludeKnown, markUncontrolled: o.markUncontrolled });
    return { rows, present, inc, results };
  }
  function viewExport() {
    const R = curRes();
    if (!R || R.error) return `<h1>Export</h1>${noRes(R)}`;
    const o = expOpts();
    const { rows, present, inc, results } = exportData();
    const chips = Object.entries(present).sort((a, b) => natural(a[0], b[0])).map(([c, n]) => `<label class="${inc.includes(c) ? "on" : ""}"><input type="checkbox" data-expcode="${esc(c)}" ${inc.includes(c) ? "checked" : ""}> ${c ? esc(c) + " " + esc(codeDesc(c)) : "zonder code"} (${n})</label>`).join("");
    const status = results.map((r) => `${esc(r.name)}: ${esc(stageStatus(r).text)}`).join(" · ");
    const nexcl = results.reduce((s, r) => s + r.checks.precheck.filter((g) => !g.kept).length + r.checks.snooping.length, 0) + (o.scope === "alle" ? S.stages.reduce((s, st) => s + st.exclude_refs.length, 0) : curStage().exclude_refs.length);
    const unc = rows.filter((r) => r.controle === "nee").map((r) => r.punt);
    const nietUit = results.filter((r) => notConv(r.r2, r.r2_test));
    return `<div class="row"><h1 class="grow">Export</h1></div>
      ${nietUit.length ? `<div class="msg bad"><b>Niet gebruiken voor uitzetwerk.</b> De berekening komt niet uit in ${nietUit.map((r) => esc(r.name)).join(", ")}. De coördinaten hieronder kunnen ver fout zijn.</div>` : ""}
      <section class="card"><h2>Puntcodes</h2><div class="codechips" style="margin-top:8px">${chips}</div></section>
      <section class="card"><h2>Verder filteren</h2><div class="row" style="gap:18px;margin-top:6px">
        <label class="check"><input type="checkbox" data-exp="excludeGnssOnly" ${o.excludeGnssOnly ? "checked" : ""}> Alleen-GNSS-punten weglaten</label>
        <label class="check"><input type="checkbox" data-exp="excludeKnown" ${o.excludeKnown ? "checked" : ""}> Aansluitpunten (vast/gewogen) weglaten</label>
        <label class="check"><input type="checkbox" data-exp="markUncontrolled" ${o.markUncontrolled ? "checked" : ""}> Ongecontroleerde punten markeren</label>
        <label class="check"><input type="checkbox" data-exp="withSd" ${o.withSd ? "checked" : ""}> Standaardafwijkingen meenemen</label></div>
        <div class="row" style="margin-top:8px"><span>Resultaat van</span><div class="seg"><button class="${o.scope !== "alle" ? "on" : ""}" data-act="expscope" data-v="stap">Stap ${UI.stage + 1} · ${esc(curStage().name)}</button><button class="${o.scope === "alle" ? "on" : ""}" data-act="expscope" data-v="alle">Alle stappen samen</button></div></div>
        <p class="help">Bij “alle stappen samen” krijgt elk punt de laatst berekende waarde: bijvoorbeeld x, y uit de GNSS-stap en H uit de waterpassing.</p></section>
      <section class="card tight resv"><div class="row" style="padding:12px 16px"><h2 class="grow">Voorbeeld</h2><span class="small muted">${rows.length} punten · RD / NAP</span></div>
        <div class="tablewrap" style="max-height:420px;overflow:auto"><table><thead><tr><th>Punt</th><th>Code</th><th class="num">x</th><th class="num">y</th><th class="num">H</th>${o.withSd ? '<th class="num">σx / σy / σH (mm)</th>' : ""}<th>Controle</th></tr></thead><tbody>
        ${rows.slice(0, 300).map((r) => `<tr><td class="mono">${esc(r.punt)}</td><td>${esc(r.code)}</td><td class="num">${nl(r.x, 4)}</td><td class="num">${nl(r.y, 4)}</td><td class="num">${nl(r.H, 4)}</td>${o.withSd ? `<td class="num">${mm(r.sx)} / ${mm(r.sy)} / ${mm(r.sH)}</td>` : ""}<td style="${r.controle === "nee" ? "color:var(--warn);font-weight:600" : ""}">${esc(r.controle)}</td></tr>`).join("")}</tbody></table></div></section>
      <div class="msg ${nietUit.length ? "bad" : "info"} small">${status}.${nexcl ? ` Uitgeschakeld: ${nexcl} meting(en).` : ""}${unc.length ? ` ${unc.join(", ")} ${unc.length > 1 ? "staan" : "staat"} in de lijst met controle = nee.` : ""} Alles staat in het rapport.</div>
      <div class="row"><button class="btn pri" data-act="exp-csv">Coördinaten exporteren (.csv / .txt)…</button><button class="btn" data-act="exp-xlsx">Excel met rapport (.xlsx)</button><button class="btn" data-act="exp-report">Rapport (afdrukken / PDF)</button><button class="btn" data-act="exp-txt">Rapport (.txt)</button><button class="btn" data-act="dxf">Netwerk (.dxf)</button></div>
      ${curStage().sources.some((x) => x.kind === "hexml" && !x.disabled) ? `<section class="card"><div class="row"><div class="grow"><h2>Vereffende HeXML voor je eigen stylesheet</h2><div class="help" style="margin-top:4px">Een kopie van je Captivate-bestand waarin alleen de coördinaten van de gemeten punten (en het lijnwerk dat erbij hoort) zijn vervangen door de vereffende waarden. Daarop draai je je NLCS-stylesheet in Dynamo zoals altijd. Gecorrigeerde codes en puntnummers gaan mee.</div></div><button class="btn pri" data-act="exp-hexml">Vereffende HeXML (.xml)…</button></div></section>` : ""}`;
  }
  function doExport(kind) {
    const o = expOpts();
    const { rows, results } = exportData();
    const base = `${safeName(S.name)}_${o.scope === "alle" ? "alle_stappen" : safeName(curStage().name)}`;
    const rep = V.fullReport(PROJ, o.scope === "alle" ? allResults() : results, { name: S.name, version: VERSION, corrections: S.corrections });
    if (kind === "txt") return download(`${base}_rapport.txt`, rep);
    if (kind === "xlsx") {
      const cols = V.COLS.filter((c) => o.withSd || !c.endsWith("_mm"));
      const coordRows = [cols, ...rows.map((r) => V.rowValues(r, o.withSd).map(([, v]) => v))];
      const z = V.toXLSX([{ name: "Coördinaten", rows: coordRows, widths: cols.map((c) => (c === "x" || c === "y" ? 14 : 10)) }, { name: "Waarnemingen", rows: V.obsSheetRows(o.scope === "alle" ? allResults() : results) }, { name: "Rapport", rows: rep.split("\n").map((l) => [l]), widths: [160] }]);
      return download(`${base}.xlsx`, new Blob([z], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    }
    if (kind === "report") {
      const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Vereffeningsrapport ${esc(S.name)}</title><style>body{font-family:system-ui,sans-serif;margin:24px;color:#15202B}pre{font-family:Consolas,monospace;font-size:10.5px;white-space:pre-wrap}table{border-collapse:collapse;font-size:11px}td,th{border:1px solid #ccc;padding:3px 6px;text-align:right}td:first-child,th:first-child{text-align:left}@media print{button{display:none}}</style></head><body><button onclick="print()" style="padding:10px 16px;font-size:15px">Afdrukken / opslaan als PDF</button><h1>Vereffeningsrapport · ${esc(S.name)}</h1><h2>Coördinaten</h2><table><tr>${V.COLS.map((c) => `<th>${c}</th>`).join("")}</tr>${rows.map((r) => `<tr>${V.rowValues(r, true).map(([c, v]) => `<td>${typeof v === "number" ? nl(v, c.endsWith("_mm") ? 1 : 4) : esc(v)}</td>`).join("")}</tr>`).join("")}</table><h2>Berekening</h2><pre>${esc(rep)}</pre></body></html>`;
      const w = window.open(URL.createObjectURL(new Blob([html], { type: "text/html" })), "_blank");
      if (!w) download(`${base}_rapport.html`, html, "text/html");
    }
  }

  // ------------------------------------------------------------- CSV/TXT-export (dialoog)
  const PRESETS = {
    excel: { label: "Excel (NL)", cfg: { cols: ["punt", "code", "x", "y", "H", "sx", "sy", "sH", "controle"], sep: ";", dec: ",", digits: 4, header: true, bom: true, crlf: true, ext: "csv" } },
    captivate: { label: "Captivate-import", cfg: { cols: ["punt", "x", "y", "H", "code"], sep: ",", dec: ".", digits: 3, header: false, bom: false, crlf: true, ext: "csv" }, note: "Punt, Oost, Noord, Hoogte, Code met komma en decimale punt. Nog niet gecontroleerd met een exportbestand uit jouw Captivate: kijk de indeling na in het importformaat op het veldboek." },
    lijst: { label: "Coördinatenlijst (punt, x, y, H)", cfg: { cols: ["punt", "x", "y", "H"], sep: "\t", dec: ".", digits: 4, header: true, bom: false, crlf: true, ext: "txt" } },
  };
  const SEPS = [[";", ";"], [",", ","], ["\t", "tab"], [" ", "spatie"]];
  function userPresets() { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function saveUserPresets(p) { try { localStorage.setItem(PRESET_KEY, JSON.stringify(p)); } catch (e) { toast("Voorinstelling kon niet op dit apparaat worden bewaard"); } }
  const allColKeys = () => Object.keys(V.DELIM_COLS);
  function openExport() {
    const base = S.csv && S.csv.cols ? S.csv : PRESETS.excel.cfg;
    const cfg = JSON.parse(JSON.stringify(base));
    UI.modal = { kind: "export", cfg, preset: (S.csv && S.csv.preset) || "excel", order: [...cfg.cols, ...allColKeys().filter((k) => !cfg.cols.includes(k))] };
    render();
  }
  function exportModal(m) {
    const c = m.cfg, up = userPresets();
    const { rows } = exportData();
    const conflict = c.sep === "," && c.dec === ",";
    const txt = V.toDelimited(rows.slice(0, 6), { ...c, bom: false }, codeDesc);
    const fname = `${safeName(S.name)}_${expOpts().scope === "alle" ? "alle_stappen" : safeName(curStage().name)}.${c.ext}`;
    const pre = m.preset && PRESETS[m.preset];
    const presetBtns = [...Object.entries(PRESETS).map(([k, p]) => [k, p.label]), ...Object.keys(up).map((k) => ["u:" + k, "Eigen: " + k])]
      .map(([k, l]) => `<button class="${m.preset === k ? "on" : ""}" data-act="exp-preset" data-v="${esc(k)}">${esc(l)}</button>`).join("");
    const colRows = m.order.map((k, i) => { const on = c.cols.includes(k); return `<div class="c ${on ? "" : "off"}"><input type="checkbox" data-expcol="${k}" ${on ? "checked" : ""} id="ec_${k}"><label for="ec_${k}" class="grow">${esc(V.DELIM_COLS[k].label)}</label><span class="mv"><button data-act="exp-mv" data-k="${k}" data-d="-1" ${i === 0 ? "disabled" : ""} aria-label="${esc(V.DELIM_COLS[k].label)} omhoog">↑</button><button data-act="exp-mv" data-k="${k}" data-d="1" ${i === m.order.length - 1 ? "disabled" : ""} aria-label="${esc(V.DELIM_COLS[k].label)} omlaag">↓</button></span></div>`; }).join("");
    const segs = (key, opts, dis) => `<div class="seg">${opts.map(([v, l]) => `<button class="${c[key] === v ? "on" : ""}" data-act="exp-set" data-k="${key}" data-v="${esc(v)}" ${dis && dis(v) ? "disabled" : ""}>${esc(l)}</button>`).join("")}</div>`;
    return `<div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="mh"><div><div class="kick">Export · ${rows.length} punten</div><h2 id="mt">Coördinaten exporteren</h2></div><button class="x" data-act="modal-close" aria-label="Sluiten">×</button></div>
      <div class="mb"><div><div class="small muted" style="margin-bottom:6px">Voorinstelling</div><div class="presets">${presetBtns}</div>${pre && pre.note ? `<div class="help" style="margin-top:6px">${esc(pre.note)}</div>` : ""}</div>
      <div class="grid-exp"><div><h3>Kolommen en volgorde</h3><div class="help" style="margin:2px 0 8px">Vink aan wat erin moet; zet de volgorde met de pijltjes.</div><div class="cols">${colRows}</div></div>
      <div style="display:flex;flex-direction:column;gap:12px">
        <div><div class="small muted" style="margin-bottom:4px">Scheidingsteken</div>${segs("sep", SEPS, (v) => v === "," && c.dec === ",")}</div>
        <div><div class="small muted" style="margin-bottom:4px">Decimaal</div>${segs("dec", [[",", "komma"], [".", "punt"]], (v) => v === "," && c.sep === ",")}${conflict ? '<div class="warnline">Komma kan niet samen met komma als scheidingsteken.</div>' : '<div class="help">Komma kan niet samen met komma als scheidingsteken.</div>'}</div>
        <div class="row" style="gap:18px"><div><div class="small muted" style="margin-bottom:4px">Decimalen coördinaten</div>${segs("digits", [[3, "3 (mm)"], [4, "4"]])}</div><div><div class="small muted" style="margin-bottom:4px">Extensie</div>${segs("ext", [["csv", ".csv"], ["txt", ".txt"]])}</div></div>
        <label class="check"><input type="checkbox" data-expopt="header" ${c.header ? "checked" : ""}> Kopregel met kolomnamen</label>
        <label class="check"><input type="checkbox" data-expopt="bom" ${c.bom ? "checked" : ""}> BOM (zodat Excel tekens als σ en ë goed leest)</label>
        <label class="check"><input type="checkbox" data-expopt="crlf" ${c.crlf ? "checked" : ""}> Regeleinde Windows (CR LF)</label>
        <div class="small muted">Welke punten erin komen, stel je in op het exportscherm (codes en filters): nu ${rows.length} punten.</div></div></div>
      <div><div class="small muted" style="margin-bottom:4px">Voorbeeld · eerste regels van ${esc(fname)}</div><pre class="preview">${esc(txt.replace(/\t/g, "→   ")) || "(geen punten)"}</pre></div></div>
      <div class="mf"><button class="btn" data-act="exp-preset-save" style="margin-right:auto">Als voorinstelling bewaren…</button>${m.preset && m.preset.startsWith("u:") ? `<button class="btn danger" data-act="exp-preset-del">Voorinstelling verwijderen</button>` : ""}<button class="btn" data-act="modal-close">Annuleren</button><button class="btn pri" data-act="exp-do" ${conflict || !c.cols.length || !rows.length ? "disabled" : ""}>Exporteren</button></div></div>`;
  }
  function doCsvExport() {
    const m = UI.modal, c = m.cfg;
    const { rows } = exportData();
    const name = `${safeName(S.name)}_${expOpts().scope === "alle" ? "alle_stappen" : safeName(curStage().name)}.${c.ext}`;
    download(name, V.toDelimited(rows, c, codeDesc), c.ext === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8");
    S.csv = { ...c, preset: m.preset };
    UI.modal = null;
    changed({ norecalc: true });
    toast(`${rows.length} punten geëxporteerd naar ${name}`);
  }

  // ------------------------------------------------------------- dialogen
  // ------------------------------------------------------------- vereffende HeXML
  function openHexml() {
    const st = curStage(), R = curRes();
    const ren = V.renameMap(S.corrections || []);
    const codes = {};
    for (const c of S.corrections || []) if (c.type === "code") codes[c.punt] = c.to || "";
    const label = `Vereffening webapp ${VERSION} · ${S.name} · stap ${UI.stage + 1} ${st.name} · ${new Date().toLocaleString("nl-NL")}`;
    const files = st.sources.filter((x) => x.kind === "hexml" && !x.disabled).map((src) => {
      const r = V.vereffendeHexml(src.text, R.coords, { renames: ren, codes, label, splits: new Map(((st.mc && st.mc.splits) || []).flatMap((s) => s.refs.filter((r) => !src.tag || r.startsWith(src.tag + ":")).map((r) => [src.tag ? r.slice(src.tag.length + 1) : r, s.to]))) });
      return { name: src.name.replace(/\.xml$/i, "") + "_vereffend.xml", src: src.name, filtered: !!(src.options && src.options.grondslag), ...r };
    });
    UI.modal = { kind: "hexml", files };
    render();
  }
  function hexmlModal(m) {
    const mmv = (v) => (M.isNum(v) ? sg(v * 1000, 1) : "–");
    const blocks = m.files.map((f, i) => {
      const big = f.shifts.filter((s) => Math.hypot(s.dN, s.dE) > 0.05 || Math.abs(s.dH) > 0.05);
      const maxXY = f.shifts.length ? Math.max(...f.shifts.map((s) => Math.hypot(s.dN, s.dE))) : 0;
      const maxH = f.shifts.length ? Math.max(...f.shifts.map((s) => (M.isNum(s.dH) ? Math.abs(s.dH) : 0))) : 0;
      return `<div class="card" style="display:flex;flex-direction:column;gap:8px"><div class="row"><b class="mono grow">${esc(f.name)}</b><button class="btn pri" data-act="hexml-dl" data-i="${i}">Downloaden</button></div>
        <div class="small">${f.changed} van ${f.points} punten aangepast · grootste verschuiving ligging ${nl(maxXY * 1000, 1)} mm, hoogte ${nl(maxH * 1000, 1)} mm</div>
        ${big.length ? `<div class="msg warn small">${big.length} punt${big.length > 1 ? "en" : ""} verschuift meer dan 5 cm (${big.slice(0, 6).map((s) => esc(s.punt)).join(", ")}${big.length > 6 ? " …" : ""}). Controleer of dat klopt, bijvoorbeeld oude bekende punten tegenover het GNSS-kader.</div>` : ""}
        ${f.missing.length ? `<div class="msg info small">${f.missing.length} gemeten punt${f.missing.length > 1 ? "en zitten" : " zit"} niet in de vereffening en ${f.missing.length > 1 ? "blijven" : "blijft"} zoals Captivate ${f.missing.length > 1 ? "ze" : "het"} berekende${f.filtered ? " (ingelezen met 'alleen grondslag': lees zonder die keuze in om de revisie mee te nemen)" : ""}: ${f.missing.slice(0, 8).map(esc).join(", ")}${f.missing.length > 8 ? " …" : ""}.</div>` : ""}
        <div class="tablewrap" style="max-height:260px;overflow:auto"><table><thead><tr><th>Punt</th><th>Code</th><th class="num">ΔN (mm)</th><th class="num">ΔE (mm)</th><th class="num">ΔH (mm)</th><th class="num">ligging (mm)</th></tr></thead><tbody>
        ${f.shifts.slice(0, 200).map((s) => `<tr><td class="mono">${esc(s.punt)}</td><td>${esc(s.code)}</td><td class="num">${mmv(s.dN)}</td><td class="num">${mmv(s.dE)}</td><td class="num">${mmv(s.dH)}</td><td class="num">${nl(Math.hypot(s.dN, s.dE) * 1000, 1)}</td></tr>`).join("")}</tbody></table></div></div>`;
    }).join("");
    return `<div class="modal wide" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="mh"><div><div class="kick">Export · stap ${UI.stage + 1}</div><h2 id="mt">Vereffende HeXML</h2></div><button class="x" data-act="modal-close" aria-label="Sluiten">×</button></div>
      <div class="mb"><div class="help">ΔN/ΔE/ΔH = vereffend min Captivate. Alleen coördinaten (en gecorrigeerde codes/nummers) veranderen; metingen, codes, attributen en lijnwerk blijven verder gelijk. Bovenin het bestand staat een regel <span class="mono">&lt;!-- vereffend … --&gt;</span>.</div>${blocks}</div>
      <div class="mf"><button class="btn" data-act="hexml-csv" style="margin-right:auto">Verschuivingen (.csv)</button><button class="btn" data-act="modal-close">Sluiten</button></div></div>`;
  }

  function modalHTML() {
    const m = UI.modal;
    if (!m) return "";
    let inner = "";
    if (m.kind === "export") inner = exportModal(m);
    else if (m.kind === "hexml") inner = hexmlModal(m);
    else if (m.kind === "name") inner = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="mh"><div><div class="kick">${m.edit ? "Project" : m.first ? "Bij het eerste inladen" : "Nieuw project"}</div><h2 id="mt">Hoe heet dit project?</h2></div></div>
      <div class="mb"><label class="field">Projectnaam<input data-m="name" value="${esc(m.name)}" autocomplete="off"></label>
      <div class="help">${m.from ? `Voorgesteld uit de bestandsnaam <span class="mono">${esc(m.from)}</span>. ` : ""}De naam wordt gebruikt voor het projectbestand en de exports. Later aan te passen door op de naam bovenin te tikken.</div></div>
      <div class="mf"><button class="btn" data-act="modal-close">${m.edit ? "Annuleren" : "Later"}</button><button class="btn pri" data-act="name-ok">${m.edit ? "Opslaan" : "Verder"}</button></div></div>`;
    else if (m.kind === "rename") {
      const exists = m.to && m.to !== m.from && pointExists(m.to);
      inner = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="mh"><div><div class="kick">Hele project</div><h2 id="mt">Puntnummer wijzigen</h2></div><button class="x" data-act="modal-close" aria-label="Sluiten">×</button></div>
      <div class="mb"><div>Punt <b class="mono">${esc(m.from)}</b> komt voor in ${m.count} waarneming${m.count === 1 ? "" : "en"}${m.stages ? ` (${esc(m.stages)})` : ""}.</div>
      <label class="field">Nieuw puntnummer<input data-m="to" value="${esc(m.to)}" class="mono" autocomplete="off"></label>
      <div class="msg warn small" id="mergewarn" ${exists ? "" : "hidden"}>Dit puntnummer bestaat al. De twee punten worden samengevoegd tot één punt.</div>
      <div class="help">Alle waarnemingen in alle stappen krijgen het nieuwe nummer; de ingelezen bestanden blijven ongewijzigd. Regels en handmatige status voor dit punt gaan mee. Ongedaan maken kan onder <b>Correcties</b>.</div></div>
      <div class="mf"><button class="btn" data-act="modal-close">Annuleren</button><button class="btn pri" data-act="rename-ok" id="renok">${exists ? "Samenvoegen" : "Wijzigen"}</button></div></div>`;
    } else if (m.kind === "saveas") {
      const fs = !!window.showSaveFilePicker;
      inner = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="mh"><div><div class="kick">Project bewaren</div><h2 id="mt">Opslaan als</h2></div><button class="x" data-act="modal-close" aria-label="Sluiten">×</button></div>
      <div class="mb"><label class="field">Projectnaam<input data-m="name" value="${esc(m.name)}" autocomplete="off"></label>
      <label class="field">Bestandsnaam<input data-m="file" value="${esc(m.file)}" class="mono" autocomplete="off"></label>
      <div class="help">${fs ? "Na <b>Opslaan</b> kies je de map in het gewone venster van je computer. Daarna schrijft <b>Opslaan</b> steeds naar dit bestand." : "Deze browser kan geen map kiezen: het bestand komt in de map Downloads met deze naam."}</div></div>
      <div class="mf"><button class="btn" data-act="modal-close">Annuleren</button><button class="btn pri" data-act="saveas-ok">Opslaan</button></div></div>`;
    }
    return `<div class="modalbg" data-act="modal-bg">${inner}</div>`;
  }
  const projFileName = (n) => `${safeName(n || S.name)}.vereffening.json`;
  function suggestName(names) {
    for (const n of names) { const m = /([A-Za-z]{1,4}[-_ ]?\d{4,6})/.exec(n) || /(\d{5,6})/.exec(n); if (m) return { name: m[1].replace(/[-_ ]/g, "").toUpperCase(), from: n }; }
    return { name: "", from: "" };
  }
  async function writeHandle(h) {
    const w = await h.createWritable();
    await w.write(new Blob([JSON.stringify(S)], { type: "application/json" }));
    await w.close();
  }
  async function saveFile() {
    if (UI.fh) {
      try { await writeHandle(UI.fh); UI.unsaved = false; render(); toast(`Opgeslagen in ${UI.fh.name}`); return; }
      catch (e) { console.warn(e); toast("Opslaan in het bestand lukte niet; kies opnieuw een locatie"); }
    }
    UI.modal = { kind: "saveas", name: S.name === "Nieuw project" ? "" : S.name, file: projFileName() };
    render();
  }
  async function saveAsOk() {
    const m = UI.modal;
    const nm = (m.name || "").trim();
    if (nm) S.name = nm;
    let file = (m.file || "").trim() || projFileName();
    if (!/\.json$/i.test(file)) file += ".vereffening.json";
    save();
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: file, types: [{ description: "Vereffeningsproject", accept: { "application/json": [".json"] } }] });
        await writeHandle(h);
        UI.fh = h; UI.modal = null; UI.unsaved = false; render(); toast(`Opgeslagen als ${h.name}`); return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
        console.warn(e);
      }
    }
    download(file, JSON.stringify(S), "application/json");
    UI.modal = null; UI.unsaved = false; render(); toast(`${file} staat in Downloads`);
  }
  function openProject(text, handle) {
    try {
      S = migrate(JSON.parse(text));
      UI.fh = handle || null; UI.stage = 0; UI.view = "stappen"; UI.unsaved = false; UI.psel.clear(); RES = [];
      save(); render(); recalc(`Project ${S.name} geopend`);
    } catch (e) { toast("Dit is geen geldig projectbestand"); }
  }
  async function openFile() {
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ types: [{ description: "Vereffeningsproject", accept: { "application/json": [".json"] } }] });
        const f = await h.getFile();
        openProject(decode(await f.arrayBuffer()), h);
        return;
      } catch (e) { if (e && e.name === "AbortError") return; console.warn(e); }
    }
    pickFiles(".json", false, async (f) => { if (f[0]) openProject(decode(await f[0].arrayBuffer()), null); });
  }

  // ------------------------------------------------------------- Controles
  function viewControles() {
    if (!S.stages.length) return `<h1>Controles bij het inlezen</h1><div class="msg info">Nog geen stappen.</div>`;
    const secs = S.stages.map((st, i) => {
      const R = resOf(st);
      if (!R) return "";
      if (R.error) return `<section class="card"><span class="badge">STAP ${i + 1}</span> <h2 style="display:inline">${esc(st.name)}</h2><div class="msg bad" style="margin-top:8px">${esc(R.error)}</div></section>`;
      const c = R.checks, parts = [];
      for (const L of c.leveling) {
        const bad = L.sections.filter((s) => !s.ok);
        parts.push(`<h3>Waterpassing ${esc(L.tag)} · heen en terug per sectie</h3>
          <div class="small muted">${L.lines.length} traject(en) · ${nl(L.length_m / 1000, 2)} km${M.isNum(L.misclosure_mm) ? ` · sluitfout ${sg(L.misclosure_mm, 2)} mm (tolerantie ${nl(L.tol_mm, 1)} mm)` : ""}${L.repeat_n ? ` · dubbele aflezingen (BFFB): max. verschil ${nl(L.repeat_max_mm, 2)} mm over ${L.repeat_n} paren` : ""}</div>
          ${L.diagnoses.map((d) => `<div class="msg warn small" style="margin-top:6px"><b>Diagnose</b> ${esc(d.tekst)}</div>`).join("")}
          ${L.sections.length ? `<div class="tablewrap"><table style="margin-top:8px"><thead><tr><th>Sectie</th><th class="num">Lengte</th><th class="num">Heen + terug</th><th class="num">Tolerantie</th><th>Oordeel</th></tr></thead><tbody>${L.sections.map((s) => `<tr><td class="mono">${esc(s.van)} – ${esc(s.naar)}</td><td class="num">${nl(s.lengte_m, 0)} m</td><td class="num">${sg(s.verschil_mm, 2)} mm</td><td class="num">${nl(s.tol_mm, 2)}</td><td style="color:${s.ok ? "var(--ok)" : "var(--bad)"};font-weight:600">${s.ok ? "ok" : "te groot"}</td></tr>`).join("")}</tbody></table></div><div class="small muted">${bad.length} van ${L.sections.length} secties buiten tolerantie.</div>` : '<div class="small muted">Geen heen- en terugmeting gevonden om per sectie te vergelijken.</div>'}`);
      }
      if (c.gnssOcc.length) {
        parts.push(`<h3>GNSS · bezettingen vergelijken</h3><div class="small muted">Tolerantie ${nl(S.settings.gnss_tol_xy_mm, 0)} mm ligging / ${nl(S.settings.gnss_tol_h_mm, 0)} mm hoogte. Zet een bezetting uit als hij duidelijk afwijkt.</div>
          <div class="tablewrap"><table style="margin-top:8px"><thead><tr><th>Punt</th><th>Bezettingen</th><th class="num">Δ ligging</th><th class="num">Δ hoogte</th><th>Oordeel</th></tr></thead><tbody>${c.gnssOcc.map((g) => `<tr><td class="mono">${esc(g.punt)}</td><td>${g.bezettingen.map((b, k) => `<div class="row small" style="gap:6px">bez. ${k + 1}${b.epochs ? ` · ${b.epochs} ep.` : ""}${b.dH_ref_mm !== null ? ` · H − vorige stap ${sg(b.dH_ref_mm, 0)} mm` : ""} <button class="btn sm" data-act="excl-st" data-i="${i}" data-ref="${esc(b.ref)}">${st.exclude_refs.includes(b.ref) ? "Aanzetten" : "Uitzetten"}</button></div>`).join("")}</td><td class="num">${nl(g.dxy_mm, 0)} mm</td><td class="num">${nl(g.dh_mm, 0)} mm</td><td style="color:${g.ok ? "var(--ok)" : "var(--bad)"};font-weight:600">${g.ok ? "ok" : "buiten tolerantie"}</td></tr>`).join("")}</tbody></table></div>
          <p class="help">Met één bezetting per punt is een GNSS-fout pas vanaf ca. 5 cm aantoonbaar. Twee bezettingen op een ander tijdstip worden aangeraden.</p>`);
      }
      if (c.gnssHctrl) parts.push(`<h3>GNSS-hoogte ter controle</h3><div class="small">Mediaan GNSS min vereffend: <b>${sg(c.gnssHctrl.median_mm)} mm</b>, spreiding ${nl(c.gnssHctrl.spread_mm)} mm over ${c.gnssHctrl.n} metingen.</div>${c.gnssHctrl.items.filter((x) => Math.abs(x.mm - c.gnssHctrl.median_mm) > c.gnssHctrl.tol_mm).map((x) => `<div class="warnline">⚠ ${esc(x.punt)}: ${sg(x.mm, 0)} mm</div>`).join("")}`);
      const tps = [];
      if (c.precheck.length) tps.push(...c.precheck.map((g) => `<div class="msg warn small row"><span class="grow"><b>${esc(g.station)} → ${esc(g.doel)}</b> wijkt ${nl(g.afwijking_m, 2)} m af van de benadering${g.kept ? " (toch gebruikt)" : " en is uitgeschakeld"}.${g.past_op ? ` De meting past op <b>${esc(g.past_op)}</b> (${nl(g.past_afstand_m * 1000, 0)} mm): verkeerd puntnummer?` : ""}</span>${g.past_op && !g.kept ? `<button class="btn sm" data-act="rename" data-i="${i}" data-ref="${esc(g.ref)}" data-from="${esc(g.doel)}" data-to="${esc(g.past_op)}">Hernoemen naar ${esc(g.past_op)}</button>` : ""}<button class="btn sm" data-act="precheck-keep" data-i="${i}" data-ref="${esc(g.ref)}">${g.kept ? "Uit laten" : "Toch gebruiken"}</button></div>`));
      if (c.faceChecks.length) { const fc = c.faceChecks; tps.push(`<div class="small">Kijkerstanden: ${fc.length} doelen in 2 standen · max. collimatie c ${nl(Math.max(...fc.map((f) => Math.abs(f.c_mgon))))} mgon · index i ${nl(Math.max(...fc.map((f) => Math.abs(f.i_mgon))))} mgon · afstandsverschil ${nl(Math.max(...fc.map((f) => f.dS_mm)))} mm</div>`); }
      if (R.repeat.length) tps.push(`<div class="small"><b>Herhaalde metingen binnen een opstelling</b> (verloop wijst op een verdraaiend statief):</div><div class="tablewrap"><table><thead><tr><th>Opstelling</th><th>Doel</th><th class="num">Tijd</th><th class="num">ΔHz</th><th class="num">ΔS</th><th class="num">ΔH</th></tr></thead><tbody>${R.repeat.map((r) => `<tr><td class="mono small">${esc(r.setup)}</td><td class="mono">${esc(r.target)}</td><td class="num">${nl(r.minutes, 1)} min</td><td class="num" style="${Math.abs(r.d_hz_mgon) > 2 ? "color:var(--bad)" : ""}">${sg(r.d_hz_mgon)} mgon</td><td class="num">${sg(r.d_s_mm)} mm</td><td class="num">${sg(r.d_h_mm)} mm</td></tr>`).join("")}</tbody></table></div>`);
      const nR = R.net ? R.net.obs.filter((o) => o.kind === "R").length : 0;
      if (nR) {
        const refl = c.sources.flatMap((s) => s.reflectors || []);
        const prismWarn = c.warnings.filter((w) => w.startsWith("Prismaconstante"));
        tps.push(`<div class="grid2"><div><div class="small muted">Metingen</div><div class="mono" style="font-size:20px">${nR}${st.exclude_refs.length ? ` · ${st.exclude_refs.length} uit` : ""}</div></div>
          <div><div class="small muted">Ongecontroleerd</div><div class="mono" style="font-size:20px">${c.uncontrolled.length} punt${c.uncontrolled.length === 1 ? "" : "en"}</div><div class="small muted">${esc(c.uncontrolled.join(", "))}</div></div>
          <div><div class="small muted">Prismaconstantes</div><div class="mono" style="font-size:20px;color:${prismWarn.length ? "var(--bad)" : "var(--ok)"}">${prismWarn.length ? prismWarn.length + " afwijkend" : "ok"}</div><div class="small muted">${esc([...new Set(refl)].join(", "))}</div></div>
          <div><div class="small muted">Captivate “nee”</div><div class="mono" style="font-size:20px">${c.captivateNo.length}</div><div class="small muted">${st.follow_captivate ? "gevolgd (uitgeschakeld)" : "niet gevolgd: ruwe metingen worden gebruikt"}</div></div></div>`);
        for (const w of prismWarn) tps.push(`<div class="warnline">⚠ ${esc(w)}</div>`);
      }
      if (tps.length) parts.push(`<h3>Total station · voorcontrole en kijkerstanden</h3><div class="small muted">Drempel grove fout ${nl(S.settings.precheck_tol_m, 2)} m + ${nl(S.settings.precheck_tol_mm_per_m, 0)} mm/m</div>${tps.join("")}`);
      if (c.snooping.length) parts.push(`<h3>Data snooping</h3>${c.snooping.map((s) => `<div class="small">• ${esc(s.tekst)}</div>`).join("")}`);
      const other = c.warnings.filter((w) => !w.startsWith("Prismaconstante"));
      if (other.length) parts.push(`<h3>Overige meldingen</h3>${other.map((w) => `<div class="warnline">⚠ ${esc(w)}</div>`).join("")}`);
      parts.push(`<details><summary class="small">Rekenlog van deze stap</summary><pre class="log">${esc(R.log.join("\n"))}</pre></details>`);
      return `<section class="card" style="display:flex;flex-direction:column;gap:10px"><div class="row"><span class="badge">STAP ${i + 1}</span><h2 class="grow">${esc(st.name)}</h2><button class="btn sm" data-act="openstage" data-i="${i}">Openen</button></div>${parts.join("")}</section>`;
    }).join("");
    return `<div><h1>Controles bij het inlezen</h1><div class="muted">Wat de app vóór en tijdens de vereffening opmerkt. Elke melding kun je accepteren, aanpassen of terugdraaien.</div></div>${corrCard(true)}<div class="resv" style="display:flex;flex-direction:column;gap:16px">${secs}</div>`;
  }

  // ------------------------------------------------------------- Instellingen
  const SET_GROUPS = [
    ["Total station · a-priori precisie", [
      ["Richting (mgon)", "dir_2face_mgon", "dir_1face_mgon", "2 kijkerst.", "1 kijkerst."],
      ["Zenithoek (mgon)", "zen_2face_mgon", "zen_1face_mgon", "2 kijkerst.", "1 kijkerst."],
      ["Afstand prisma: a (mm) / b (ppm)", "dist_prism_mm", "dist_prism_ppm"],
      ["Afstand reflectorloos: a (mm) / b (ppm)", "dist_rl_mm", "dist_rl_ppm"],
      ["Centrering doel (mm): stok / sticker", "centr_pole_mm", "centr_rl_mm"],
      ["Doelhoogte (mm): stok / sticker", "th_pole_mm", "th_rl_mm"],
      ["Centrering instrument / instrumenthoogte (mm)", "centr_station_mm", "ih_mm"],
      ["Refractiecoëfficiënt k / onzekerheid", "refraction_k", "refraction_sk"]]],
    ["Waterpassing", [
      ["σ per aflezing: A (mm) / B (mm/√km)", "lev_a_mm", "lev_b_mm_sqrtkm"],
      ["C (mm/km) / wisselpunten: automatische nummers t/m (tekens)", "lev_c_mm_km", "lev_tp_maxlen"],
      ["Tolerantie heen/terug (mm·√km) / minimaal (mm)", "lev_tol_mm_sqrtkm", "lev_tol_min_mm"]]],
    ["GNSS", [
      ["Ondergrens σ ligging / σ hoogte (mm)", "gnss_min_xy_mm", "gnss_min_h_mm"],
      ["Centrering stok (mm) / controle GNSS-hoogte t.o.v. mediaan (mm)", "gnss_centr_mm", "gnss_h_ctrl_tol_mm"],
      ["Tolerantie bezettingen ligging / hoogte (mm)", "gnss_tol_xy_mm", "gnss_tol_h_mm"]]],
    ["Toetsing en voorcontrole", [
      ["α₀ / β₀ (B-methode)", "alpha0", "beta0"],
      ["Voorcontrole drempel: m + mm/m", "precheck_tol_m", "precheck_tol_mm_per_m"],
      ["Handmatig gewogen punt: σ ligging / σ hoogte (mm)", "default_sxy_mm", "default_sh_mm"]]],
  ];
  function viewInstellingen() {
    const t = UI.settingsTarget;
    const stIdx = t === "project" ? -1 : +t;
    const base = S.settings, ov = stIdx >= 0 && S.stages[stIdx] ? S.stages[stIdx].settings || {} : {};
    const val = (k) => (k in ov ? ov[k] : base[k] ?? (k === "default_sxy_mm" ? 10 : k === "default_sh_mm" ? 2 : ""));
    const inp = (k, lab) => `<input class="${k in ov ? "changed" : ""}" inputmode="decimal" aria-label="${esc(lab)}" data-set="${k}" value="${esc(String(val(k)).replace(".", ","))}">`;
    const groups = SET_GROUPS.map(([title, rows]) => `<section class="card"><h2>${title}</h2><div class="setgrid" style="margin-top:10px">${rows.map(([l, a, b, ha, hb]) => `${ha ? `<div></div><div class="hd">${ha}</div><div class="hd">${hb}</div>` : ""}<div>${l}</div><div>${inp(a, l)}</div><div>${b ? inp(b, l) : ""}</div>`).join("")}</div></section>`).join("");
    return `<div class="row"><div class="grow"><h1>Instellingen</h1><div class="muted">Standaard voor het hele project. Per stap kun je afwijken; dat staat dan in het rapport.</div></div>
      <label class="field">Toepassen op<select data-act="settarget"><option value="project" ${t === "project" ? "selected" : ""}>Heel project</option>${S.stages.map((s, i) => `<option value="${i}" ${t === String(i) ? "selected" : ""}>Stap ${i + 1} · ${esc(s.name)}</option>`).join("")}</select></label>
      ${stIdx >= 0 && Object.keys(ov).length ? `<button class="btn" data-act="set-reset-stage">Afwijkingen van deze stap wissen</button>` : ""}<button class="btn" data-act="set-defaults">Standaardwaarden herstellen</button></div>
      ${stIdx >= 0 ? `<div class="msg info small">Je past nu de instellingen van <b>stap ${stIdx + 1} ${esc(S.stages[stIdx].name)}</b> aan. Blauw gemarkeerde velden wijken af van het project.</div>` : ""}
      ${groups}
      <section class="card"><h2>Reducties en transformatie</h2><div style="margin-top:8px">
        <label class="check"><input type="checkbox" data-setb="reduce_to_rd" ${val("reduce_to_rd") ? "checked" : ""}> Afstanden reduceren naar RD (puntschaal + hoogtereductie, in Nederland ca. −80 tot −100 ppm)</label>
        <div class="small muted">Transformatie GNSS: eigen implementatie van de transformatie tussen ETRS89 en RD/NAP (met correctiegrids). Zelf gecontroleerd met de openbare testpunten, maar niet officieel gevalideerd.</div></div></section>
      <section class="card small"><h2>Over deze app</h2>
        <p><b>Licentie:</b> GNU General Public License v3.0 of later. De app wordt geleverd <b>zonder enige garantie</b>. Controleer de uitkomsten zelf voordat je ze gebruikt voor uitzetwerk, officiële of contractuele doeleinden; gebruik bij twijfel gecertificeerde software ter controle.</p>
        <p><b>Correctiegrids:</b> het correctiegrid rdcorr2018 en de quasi-geoïde nlgeo2018 zijn afkomstig van de Nederlandse Samenwerking Geodetische Infrastructuur (NSGI) en worden gebruikt onder een Creative Commons-licentie (<a href="https://creativecommons.org/licenses/by-nd/4.0/deed.nl" target="_blank" rel="noopener">CC BY-ND 4.0</a>, zoals vermeld bij de download). De waarden zijn ongewijzigd; alleen het bestandsformaat is omgezet naar een compacte vorm. NSGI is niet verantwoordelijk voor deze app.</p>
        <p><b>Trimble .job:</b> dit formaat is niet gepubliceerd; de lezer is afgeleid uit voorbeeldbestanden en is experimenteel. Gebruik bij voorkeur een officiële export (JobXML) of controleer de uitkomst.</p>
        <p><b>Merken:</b> Leica, Captivate, HeXML en GSI zijn merken van Leica Geosystems; Trimble, DiNi en Trimble Access van Trimble; MOVE3 van Sweco. Ze worden alleen genoemd om aan te geven welke bestanden de app leest. Deze app is niet verbonden aan of goedgekeurd door deze partijen.</p>
        <p><b>Lettertypes:</b> Inter (The Inter Project Authors) en Nunito (The Nunito Project Authors), beide onder de SIL Open Font License 1.1, zitten in het bestand zelf zodat de app ook offline zo oogt.</p>
        <p><b>Privacy:</b> alles wordt in deze browser berekend en bewaard; er gaat niets over internet. De gekozen weergave en eigen exportvoorinstellingen worden alleen op dit apparaat onthouden.</p></section>
      <section class="card"><h2>Codelijst</h2><div class="row" style="margin-top:8px"><span class="grow">${S.codes && S.codes.name ? `${esc(S.codes.name)} · ${Object.keys(S.codes.codes).length} codes` : "Geen codelijst"} · rollen: 900/515 NAP → voorstel 1D vast · 906 opstelplaats → niet exporteren · 907/909/910/911 → exporteren</span><button class="btn" data-act="load-codelist">Andere codelijst laden (.xml)</button></div></section>
      <section class="card small muted">Versie ${VERSION} · laatste berekening ${nl(UI.lastMs || 0, 0)} ms · alle berekeningen gebeuren in deze browser, zonder internet.</section>`;
  }

  // ------------------------------------------------------------- voorbeeldproject
  function demo() {
    const D = V.DEMO;
    if (!D) { toast("Geen voorbeeldbestanden in deze versie"); return; }
    S = defaultProject();
    S.name = "Dijkweg (simulatie)";
    const st1 = V.newStage("Waterpassing"), st2 = V.newStage("GNSS spijkers"), st3 = V.newStage("Total station");
    st1.sources = [{ id: uid(), name: "NAP_peilmerken.csv", kind: "coords", tag: "NAP", text: D.nap, options: {} }, { id: uid(), name: "waterpassing_DNA.GSI", kind: "gsi", tag: "WP", text: D.wp, options: {} }];
    st1.known = [{ points: "NAPSIM1, NAPSIM2", dim: "1D", mode: "vast_getoetst", origin: "lijst", sh_mm: 1 }];
    st1.snooping = 5;
    st2.sources = [{ id: uid(), name: "gnss_statisch.xml", kind: "hexml", tag: "GNSS", text: D.gnss, options: {} }];
    st2.dims = "2D"; st2.snooping = 3;
    st3.sources = [{ id: uid(), name: "total_station.xml", kind: "hexml", tag: "TPS", text: D.tps, options: {} }];
    st3.known = [{ points: "80*", dim: "2D", mode: "gewogen", origin: "GNSS spijkers" }, { points: "80*", dim: "1D", mode: "vast", origin: "Waterpassing" }];
    st3.snooping = 5;
    S.stages = [st1, st2, st3];
    S.nameAsked = true;
    UI.view = "stappen"; UI.stage = 0; UI.fh = null; UI.unsaved = false; RES = [];
    save(); render();
    recalc("Voorbeeldproject geladen: gesimuleerde metingen met expres geplante fouten");
  }

  // ------------------------------------------------------------- events
  function afterRender() {
    const on = $(".mclijst .mcst.on"); // gekozen standplaats in beeld houden, zonder de pagina te verschuiven
    if (on) { const l = on.parentElement; l.scrollTop = Math.max(0, on.offsetTop - l.clientHeight / 2 + on.offsetHeight / 2); }
    const hd = document.querySelector("header.top");
    if (hd) document.documentElement.style.setProperty("--toph", hd.offsetHeight + "px");
    const tp = document.getElementById("themepop"), lg = document.querySelector(".logo");
    if (tp && lg) { const r = lg.getBoundingClientRect(); tp.style.top = `${r.bottom + 6}px`; tp.style.left = `${Math.max(8, r.left)}px`; }
    const fi = document.querySelector(".modal [data-m]");
    if (fi) { fi.focus(); fi.select && fi.select(); }
    const m = document.getElementById("map");
    if (m && curRes()) attachMap(m, curRes());
    document.querySelectorAll("[data-drop]").forEach((el) => {
      el.ondragover = (e) => { e.preventDefault(); el.classList.add("over"); };
      el.ondragleave = () => el.classList.remove("over");
      el.ondrop = (e) => { e.preventDefault(); el.classList.remove("over"); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files, el.dataset.drop === "stage" ? UI.stage : undefined); };
    });
  }
  const num = (v) => { const x = Number(String(v).replace(",", ".").replace("−", "-").trim()); return Number.isFinite(x) ? x : null; };
  function onClick(ev) {
    const b = ev.target.closest("[data-act]");
    if (UI.themeOpen && !ev.target.closest("#themepop,.logo") && (!b || b.dataset.act !== "theme")) { UI.themeOpen = false; if (!b) { render(); return; } }
    if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
    const a = b.dataset.act, d = b.dataset;
    const st = curStage();
    if (a === "modal-bg" && ev.target !== b) return;
    if (UI.themeOpen && a !== "theme-menu" && a !== "theme") UI.themeOpen = false;
    if (a.startsWith("mc-")) { if (st) mcClick(a, d, st); return; }
    UI._why = whyClick(a, d, st);
    switch (a) {
      case "theme-menu": UI.themeOpen = !UI.themeOpen; render(); break;
      case "theme": applyTheme(d.v); UI.themeOpen = false; render(); break;
      case "pending-clear": UI.pending = []; render(); break;
      case "modal-close": case "modal-bg": UI.modal = null; render(); break;
      case "name-ok": { const nm = (UI.modal.name || "").trim(); if (nm) S.name = nm; UI.modal = null; changed({ norecalc: true }); break; }
      case "save-as": UI.modal = { kind: "saveas", name: S.name === "Nieuw project" ? "" : S.name, file: UI.fh ? UI.fh.name : projFileName() }; render(); break;
      case "saveas-ok": saveAsOk(); break;
      case "ren-point": {
        let cnt = 0; const stn = [];
        S.stages.forEach((s0, k) => { const r = resOf(s0); if (!r || !r.net) return; const c = r.net.obs.filter((o) => o.frm === d.n || o.to === d.n).length; if (c) { cnt += c; stn.push(`stap ${k + 1}`); } });
        UI.modal = { kind: "rename", from: d.n, to: d.n, count: cnt, stages: stn.join(", ") }; render(); break;
      }
      case "rename-ok": { const m = UI.modal; const to = String(m.to || "").trim(); if (!to || to === m.from) { UI.modal = null; render(); break; } UI.modal = null; renamePoint(m.from, to); break; }
      case "psel-clear": UI.psel.clear(); UI.selCode = ""; render(); break;
      case "code-apply": if (UI.selCode && UI.psel.size) { const names = [...UI.psel]; setCodes(names, UI.selCode === "__geen" ? "" : UI.selCode); UI.psel.clear(); UI.selCode = ""; } break;
      case "corr-undo": undoCorr(d.id); break;
      case "corr-clear": if (confirm("Alle correcties (codes en puntnummers) ongedaan maken?")) { for (const c of [...S.corrections].reverse()) if (c.type === "naam") renameRefs(c.to, c.from); S.corrections = []; changed({ why: "alle correcties ongedaan" }); } break;
      case "exp-preset": { const m = UI.modal; const k = d.v; const cfg = k.startsWith("u:") ? userPresets()[k.slice(2)] : PRESETS[k].cfg; if (!cfg) break; m.cfg = JSON.parse(JSON.stringify(cfg)); m.preset = k; m.order = [...m.cfg.cols, ...allColKeys().filter((x) => !m.cfg.cols.includes(x))]; render(); break; }
      case "exp-set": { const m = UI.modal; m.cfg[d.k] = d.k === "digits" ? +d.v : d.v; m.preset = ""; render(); break; }
      case "exp-mv": { const m = UI.modal; const i = m.order.indexOf(d.k), j = i + +d.d; if (j < 0 || j >= m.order.length) break; [m.order[i], m.order[j]] = [m.order[j], m.order[i]]; m.cfg.cols = m.order.filter((k) => m.cfg.cols.includes(k)); m.preset = ""; render(); break; }
      case "exp-preset-save": { const nm = prompt("Naam van de voorinstelling", "Uitzetlijst"); if (!nm) break; const up = userPresets(); up[nm] = JSON.parse(JSON.stringify(UI.modal.cfg)); saveUserPresets(up); UI.modal.preset = "u:" + nm; render(); toast(`Voorinstelling ${nm} bewaard op dit apparaat`); break; }
      case "exp-preset-del": { const up = userPresets(); delete up[UI.modal.preset.slice(2)]; saveUserPresets(up); UI.modal.preset = ""; render(); break; }
      case "exp-do": doCsvExport(); break;
      case "exp-hexml": openHexml(); break;
      case "hexml-dl": { const f = UI.modal.files[+d.i]; download(f.name, f.xml, "application/xml"); toast(`${f.name} opgeslagen`); break; }
      case "hexml-csv": {
        const L = ["bestand;punt;code;dN_mm;dE_mm;dH_mm;N;E;H"];
        const c = (v, k = 1) => (M.isNum(v) ? v.toFixed(k).replace(".", ",") : "");
        for (const f of UI.modal.files) for (const s of f.shifts) L.push([f.name, s.punt, s.code, c(s.dN * 1000), c(s.dE * 1000), c(s.dH * 1000), c(s.N, 4), c(s.E, 4), c(s.H, 4)].join(";"));
        download(`${safeName(S.name)}_verschuivingen.csv`, "\ufeff" + L.join("\r\n") + "\r\n", "text/csv;charset=utf-8");
        break;
      }
      case "view": UI.view = d.v; if (d.v === "stappen" && UI.stage >= S.stages.length) UI.stage = 0; render(); window.scrollTo(0, 0); break;
      case "tab": UI.view = "stap"; UI.tab = d.v; render(); window.scrollTo(0, 0); break;
      case "selstage": if (ev.target.closest("button")) return; UI.stage = +d.i; render(); break;
      case "openstage": UI.stage = +d.i; UI.view = "stap"; UI.tab = resOf(S.stages[+d.i]) && !resOf(S.stages[+d.i]).error ? "vereffening" : "bestanden"; render(); window.scrollTo(0, 0); break;
      case "add-stage": { const nm = prompt("Naam van de nieuwe stap", `Stap ${S.stages.length + 1}`); if (nm === null) return; S.stages.push(V.newStage(nm || `Stap ${S.stages.length + 1}`)); UI.stage = S.stages.length - 1; UI.view = "stap"; UI.tab = "bestanden"; changed(); break; }
      case "rename-stage": { const s = S.stages[+d.i], old = s.name, nm = prompt("Nieuwe naam", old); if (!nm || nm === old) return; for (const t of S.stages) for (const r of t.known) if (r.origin === old) r.origin = nm; s.name = nm; changed(); break; }
      case "move-stage": { const i = +d.i, j = i + +d.d; [S.stages[i], S.stages[j]] = [S.stages[j], S.stages[i]]; UI.stage = j; changed(); break; }
      case "del-stage": if (confirm(`Stap "${S.stages[+d.i].name}" verwijderen met alle bestanden en regels?`)) { S.stages.splice(+d.i, 1); UI.stage = Math.max(0, Math.min(UI.stage, S.stages.length - 1)); changed(); } break;
      case "recalc": recalc(); break;
      case "pick-files": pickFiles(".xml,.gsi,.GSI,.csv,.txt,.tco,.obs,.prj,.dat,.DAT,.dc,.DC,.job,.JOB", true, (f) => addFiles(f, UI.view === "stap" ? UI.stage : undefined)); break;
      case "demo": demo(); break;
      case "src-toggle": st.sources[+d.i].disabled = !st.sources[+d.i].disabled; changed(); break;
      case "src-del": if (confirm(`${st.sources[+d.i].name} uit deze stap verwijderen?`)) { st.sources.splice(+d.i, 1); changed(); } break;
      case "rule-add": st.known.push({ points: "*", dim: "3D", mode: UI.stage ? "gewogen" : "vast", origin: UI.stage ? "vorige" : "lijst", sxy_mm: null, sh_mm: null }); changed(); break;
      case "rule-del": st.known.splice(+d.i, 1); changed(); break;
      case "rule-toggle": st.known[+d.i].disabled = !st.known[+d.i].disabled; changed(); break;
      case "rule-set": st.known[+d.i][d.k] = d.v; changed(); break;
      case "nap-rule": { const R = curRes(), info = pointInfo(R); const names = Object.values(info).filter((p) => ROLE[p.code] === "nap").map((p) => p.name); st.known.push({ points: names.join(", "), dim: "1D", mode: "vast_getoetst", origin: "lijst", sh_mm: 1 }); changed(); toast("Regel toegevoegd: NAP-punten 1D vast, wel getoetst"); break; }
      case "ovr": { st.overrides = st.overrides || {}; const o = (st.overrides[d.n] = st.overrides[d.n] || {}); o[d.k] = d.v; changed(); break; }
      case "ovr-reset": delete st.overrides[d.n]; changed(); break;
      case "pfilter": UI.pfilter = d.v; render(); break;
      case "dim": UI.dim = d.v; render(); break;
      case "phase": UI.phase = d.v; render(); break;
      case "allobs": UI.showAllObs = !UI.showAllObs; render(); break;
      case "excl": { const i = st.exclude_refs.indexOf(d.ref); if (i >= 0) st.exclude_refs.splice(i, 1); else st.exclude_refs.push(d.ref); changed(); toast(i >= 0 ? `${d.ref} weer aan` : `${d.ref} uitgeschakeld`); break; }
      case "excl-st": { const s = S.stages[+d.i], i = s.exclude_refs.indexOf(d.ref); if (i >= 0) s.exclude_refs.splice(i, 1); else s.exclude_refs.push(d.ref); changed(); break; }
      case "precheck-keep": { const s = d.i !== undefined ? S.stages[+d.i] : st; s.precheck_keep = s.precheck_keep || []; const i = s.precheck_keep.indexOf(d.ref); if (i >= 0) s.precheck_keep.splice(i, 1); else s.precheck_keep.push(d.ref); changed(); break; }
      case "rename": { const s = d.i !== undefined ? S.stages[+d.i] : st; s.renames = s.renames || []; s.renames.push({ ref: d.ref, from: d.from, to: d.to }); changed(); toast(`${d.ref}: ${d.from} → ${d.to}`); break; }
      case "unrename": st.renames.splice(+d.k, 1); changed(); break;
      case "snoop-keep": { st.snoop_keep = st.snoop_keep || []; const i = st.snoop_keep.indexOf(d.ref); if (i >= 0) st.snoop_keep.splice(i, 1); else st.snoop_keep.push(d.ref); changed(); break; }
      case "snoop-on": if (!st.snooping) { st.snooping = 5; changed(); } break;
      case "back-from-map": UI.view = "stap"; UI.tab = "vereffening"; render(); break;
      case "map-window": mapWindow(); break;
      case "dxf": doDXF(); break;
      case "expscope": expOpts().scope = d.v; changed({ norecalc: true }); break;
      case "exp-csv": openExport(); break;
      case "exp-xlsx": doExport("xlsx"); break;
      case "exp-report": doExport("report"); break;
      case "exp-txt": doExport("txt"); break;
      case "stage-settings": UI.view = "instellingen"; UI.settingsTarget = String(UI.stage); render(); break;
      case "set-defaults": if (confirm("Alle projectinstellingen terugzetten naar de standaardwaarden?")) { S.settings = V.defaultSettings(); changed(); } break;
      case "set-reset-stage": S.stages[+UI.settingsTarget].settings = null; changed(); break;
      case "load-codelist": pickFiles(".xml", false, async (f) => { if (f[0]) loadCodelist(decode(await f[0].arrayBuffer()), f[0].name); }); break;
      case "rename-project": UI.modal = { kind: "name", edit: true, name: S.name === "Nieuw project" ? "" : S.name, from: "" }; render(); break;
      case "save-file": saveFile(); break;
      case "open-file": openFile(); break;
      case "new-project": if (!S.stages.length || confirm(`Nieuw project beginnen? Het huidige project wordt uit de browser verwijderd${UI.unsaved ? " en heeft wijzigingen die nog niet zijn opgeslagen" : ""}.`)) { S = defaultProject(); S.nameAsked = true; RES = []; UI.fh = null; UI.pending = []; UI.unsaved = false; UI.psel.clear(); UI.stage = 0; UI.view = "stappen"; UI.modal = { kind: "name", first: false, name: "", from: "" }; save(); render(); } break;
    }
    UI._why = null;
  }
  function whyClick(a, d, st) {
    const S0 = (i) => S.stages[+i] || {};
    switch (a) {
      case "add-stage": return "stap toegevoegd";
      case "rename-stage": return `naam stap ${+d.i + 1}`;
      case "move-stage": return "volgorde stappen";
      case "del-stage": return `stap ${S0(d.i).name} verwijderd`;
      case "src-toggle": return st && st.sources[+d.i] ? `${st.sources[+d.i].name} ${st.sources[+d.i].disabled ? "aan" : "uit"}` : "bestand";
      case "src-del": return st && st.sources[+d.i] ? `${st.sources[+d.i].name} verwijderd` : "bestand verwijderd";
      case "rule-add": case "rule-del": case "rule-toggle": case "rule-set": case "nap-rule": return `regels bekende punten stap ${UI.stage + 1}`;
      case "ovr": return `${d.n} ${d.k === "xy" ? "ligging" : "hoogte"} ${d.v}`;
      case "ovr-reset": return `${d.n} terug naar regels`;
      case "excl": case "excl-st": return `${d.ref} aan/uit`;
      case "precheck-keep": return `voorcontrole ${d.ref}`;
      case "rename": return `${d.ref}: ${d.from} → ${d.to}`;
      case "unrename": return "hernoemen meting ongedaan";
      case "snoop-keep": return `data snooping ${d.ref}`;
      case "snoop-on": return "data snooping aan";
      case "set-defaults": return "standaardinstellingen";
      case "set-reset-stage": return "instellingen stap gewist";
    }
    return null;
  }
  function onChange(ev) {
    const t = ev.target, d = t.dataset, st = curStage();
    if (d.psel !== undefined) { if (t.checked) UI.psel.add(d.psel); else UI.psel.delete(d.psel); UI.keepScroll = true; render(); return; }
    if (d.act === "psel-all") { document.querySelectorAll("[data-psel]").forEach((c) => { if (t.checked) UI.psel.add(c.dataset.psel); else UI.psel.delete(c.dataset.psel); }); UI.keepScroll = true; render(); return; }
    if (d.act === "selcode") {
      let v = t.value;
      if (v === "__eigen") { v = prompt("Code (leeg laten = geen code)", ""); if (v === null) { render(); return; } v = v.trim() || "__geen"; }
      UI.selCode = v; UI.keepScroll = true; render(); return;
    }
    if (d.expcol) { const m = UI.modal; const set = new Set(m.cfg.cols); if (t.checked) set.add(d.expcol); else set.delete(d.expcol); m.cfg.cols = m.order.filter((k) => set.has(k)); m.preset = ""; render(); return; }
    if (d.expopt) { UI.modal.cfg[d.expopt] = t.checked; UI.modal.preset = ""; render(); return; }
    if (d.m) return;
    UI._why = d.rule !== undefined ? `regels bekende punten stap ${UI.stage + 1}` : d.src !== undefined && st && st.sources[+d.src] ? `${st.sources[+d.src].name}: ${d.k === "tag" ? "label" : d.k === "stok_mm" ? "stokhoogte" : d.k.replace(/^const:/, "prismaconstante ")}` : d.stageK ? `stap ${UI.stage + 1}: ${{ dims: "vereffenen", snooping: "data snooping", gnss_heights: "GNSS-hoogtes", precheck: "voorcontrole", estimate_scale: "schaalfactor", follow_captivate: "nee's uit Captivate" }[d.stageK] || d.stageK}` : d.set || d.setb ? `instelling ${(t.getAttribute("aria-label") || d.set || d.setb).split(":")[0]}${UI.settingsTarget !== "project" ? ` (stap ${+UI.settingsTarget + 1})` : ""}` : null;
    if (d.mc !== undefined) { const mc = mcOf(st); if (t.value === "houden") delete mc.keuze[d.mc]; else mc.keuze[d.mc] = t.value; UI.keepScroll = true; changed({ why: "Meetcheck: keuze per meting" }); return; }
    if (d.act === "mc-dag") { UI.mcF.dag = t.value; render(); return; }
    if (d.act === "mc-pk") { UI.mcP = t.value; render(); return; }
    if (d.act === "mc-split-dag") {
      const D = MCDATA.get(st); if (!D || !t.value) return;
      const L = D.r.metingen.filter((m) => m.p === d.n && V.MC.dag(m.t) === t.value), c = D.r.coords[d.n];
      if (L.length && confirm(`De ${L.length} meting(en) van ${dagTxt(t.value)} naar ${d.n} een eigen puntnaam geven?`)) mcSplits(st, [{ from: d.n, refs: L.map((m) => m.ref), xyz: [c.x, c.y, c.H] }]); else { t.value = ""; }
      return;
    }
    if (d.act === "pickstage") { UI.stage = +t.value; render(); return; }
    if (d.act === "pfilter-code") { UI.pfilter = t.value ? "code:" + t.value : "alle"; render(); return; }
    if (d.act === "settarget") { UI.settingsTarget = t.value; render(); return; }
    if (d.act === "ellscale") { UI.ellScale = t.value; render(); return; }
    if (d.act === "dxfvis") { UI.dxfVisible = t.checked; return; }
    if (d.act === "dxf3d") { UI.dxf3d = t.checked; return; }
    if (d.layer) { UI.mapLayers[d.layer] = t.checked; render(); return; }
    if (d.rule !== undefined) {
      const r = st.known[+d.rule];
      if (d.k === "points") { const v = t.value.trim(); r.points = v.includes(",") && !/[*?]/.test(v) ? v.split(",").map((x) => x.trim()).filter(Boolean) : v || "*"; }
      else if (d.k === "code") r.codes = t.value ? [t.value] : null;
      else if (d.k === "sxy_mm" || d.k === "sh_mm") r[d.k] = t.value.trim() === "" ? null : num(t.value);
      else r[d.k] = t.value;
      changed(); return;
    }
    if (d.src !== undefined) {
      const s = st.sources[+d.src];
      if (d.k === "tag") { const v = t.value.trim().replace(/[:\s]/g, "") || s.tag; retag(st, s.tag, v); s.tag = v; }
      else if (d.k === "stok_mm") { const v = num(t.value || "0"); if (v === null) { toast("Ongeldig getal"); render(); return; } s.options = s.options || {}; if (v) s.options.stok_mm = v; else delete s.options.stok_mm; changed(); return; }
      else if (d.k === "prism") s.options.prism = t.value === "1";
      else if (d.k === "start_known") s.options.start_known = t.checked;
      else if (d.k === "soort") s.options.soort = t.value || undefined;
      else if (d.k === "phase") s.options.phase = t.value;
      else if (d.k === "map") s.options.map = t.checked;
      else if (d.k === "grondslag") s.options.grondslag = t.value === "1";
      else if (d.k === "gscodes") s.options.gscodes = t.value.trim().replace(/\s+/g, " ");
      else if (d.k === "gsprefix") s.options.gsprefix = t.value.trim();
      else if (d.k === "gsmin") s.options.gsmin = t.checked;
      else if (d.k.startsWith("const:")) { const v = num(t.value); s.options.constants = s.options.constants || {}; if (Number.isFinite(v)) s.options.constants[d.k.slice(6)] = v; else delete s.options.constants[d.k.slice(6)]; }
      changed(); return;
    }
    if (d.stageK) {
      const k = d.stageK;
      st[k] = t.type === "checkbox" ? t.checked : k === "snooping" ? Math.max(0, Math.round(num(t.value) || 0)) : t.value;
      changed(); return;
    }
    if (d.set) {
      const v = num(t.value);
      if (v === null) { toast("Ongeldig getal"); render(); return; }
      if (UI.settingsTarget === "project") S.settings[d.set] = v;
      else { const s = S.stages[+UI.settingsTarget]; s.settings = s.settings || {}; if (v === S.settings[d.set]) delete s.settings[d.set]; else s.settings[d.set] = v; if (!Object.keys(s.settings).length) s.settings = null; }
      changed(); return;
    }
    if (d.setb) {
      if (UI.settingsTarget === "project") S.settings[d.setb] = t.checked;
      else { const s = S.stages[+UI.settingsTarget]; s.settings = s.settings || {}; s.settings[d.setb] = t.checked; }
      changed(); return;
    }
    if (d.exp) { expOpts()[d.exp] = t.checked; changed({ norecalc: true }); return; }
    if (d.expcode !== undefined) {
      const o = expOpts(), { inc } = exportData();
      const set = new Set(inc);
      if (t.checked) set.add(d.expcode); else set.delete(d.expcode);
      o.codes = [...set];
      changed({ norecalc: true }); return;
    }
  }
  // Het label van een bestand zit in de verwijzing naar elke meting (label:punt@nummer): bij een nieuw label gaan de keuzes mee.
  function retag(st, van, naar) {
    if (van === naar) return;
    const f = (r) => (r.startsWith(van + ":") ? naar + r.slice(van.length) : r), mc = mcOf(st);
    mc.keuze = Object.fromEntries(Object.entries(mc.keuze).map(([r, k]) => [f(r), k]));
    for (const s of mc.splits) s.refs = s.refs.map(f);
    for (const k of ["exclude_refs", "precheck_keep", "snoop_keep"]) st[k] = (st[k] || []).map(f);
    for (const r of st.renames || []) r.ref = f(r.ref);
  }
  function onInput(ev) {
    const t = ev.target;
    if (t.dataset.m && UI.modal) {
      UI.modal[t.dataset.m] = t.value;
      if (UI.modal.kind === "rename") { const ex = t.value.trim() && t.value.trim() !== UI.modal.from && pointExists(t.value.trim()); const w = document.getElementById("mergewarn"), b = document.getElementById("renok"); if (w) w.hidden = !ex; if (b) b.textContent = ex ? "Samenvoegen" : "Wijzigen"; }
      return;
    }
    if (t.dataset.act === "psearch") {
      UI.psearch = t.value;
      clearTimeout(onInput.tm);
      onInput.tm = setTimeout(() => { render(); const i = document.querySelector('[data-act="psearch"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250);
    }
  }

  function onKey(ev) {
    if (ev.key === "Escape" && (UI.modal || UI.themeOpen)) { UI.modal = null; UI.themeOpen = false; render(); return; }
    if (ev.key === "Enter" && UI.modal && ev.target.dataset && ev.target.dataset.m) {
      ev.preventDefault();
      const ok = { name: "name-ok", rename: "rename-ok", saveas: "saveas-ok" }[UI.modal.kind];
      const btn = ok && document.querySelector(`[data-act="${ok}"]`);
      if (btn) btn.click();
    }
  }
  V.startApp = function () {
    let th = "modern";
    try { th = localStorage.getItem(THEME_KEY) || "modern"; } catch (e) { /* geen opslag */ }
    applyTheme(th);
    S = load();
    if (S.stages.length || S.name !== "Nieuw project") S.nameAsked = true;
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    document.addEventListener("change", onChange);
    document.addEventListener("input", onInput);
    window.addEventListener("resize", () => { const m = document.getElementById("map"); if (m && curRes()) { m._view = null; attachMap(m, curRes()); } });
    document.body.addEventListener("dragover", (e) => e.preventDefault());
    document.body.addEventListener("drop", (e) => { if (!e.target.closest("[data-drop]")) { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files, UI.view === "stap" ? UI.stage : undefined); } });
    render();
    let busy = null;
    try { busy = localStorage.getItem(BUSY_KEY); localStorage.removeItem(BUSY_KEY); } catch (e) { /* geen opslag */ }
    if (busy && S.stages.length) {
      UI.pending = ["de vorige berekening is niet afgerond (browser gesloten of vastgelopen); pas eventueel eerst iets aan"];
      UI.view = "stappen";
      render();
    } else if (S.stages.length) recalc(false);
  };
  V.APP = { get state() { return S; }, get results() { return RES; }, UI, render, compute, recalc, applyTheme };
})(globalThis.V = globalThis.V || {});
