/* PlaceLibre : logique de l'interface. Tout passe par l'API REST (/api/v1) : l'interface ne fait aucun calcul d'IA.
   Les places sont dessinées ici à partir des polygones renvoyés par l'API (include_polygons=true),
   ce qui permet le survol, les filtres et la mise en évidence d'une place. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const MAX_MB = 10;
  const TYPES = ["image/jpeg", "image/png"];
  const COLORS = { libre: "#3CB43C", "occupée": "#DC3232", check: "#FFA500" };
  const SAMPLES = [
    { file: "exemples/ufpr05_matin.jpg", label: "UFPR05, matin ensoleillé" },
    { file: "exemples/pucpr_midi.jpg", label: "PUCPR, midi" },
    { file: "exemples/ufpr04_nuageux.jpg", label: "UFPR04, nuageux" },
  ];

  const state = { file: null, image: null, result: null, filter: "all", selected: null, hover: null };
  const canvas = $("photo"), ctx = canvas.getContext("2d");

  /* ------------------------------------------------------------- accès */
  // La clé reste dans sessionStorage : propre à cet onglet, effacée à sa fermeture (pas de localStorage).
  const KEY = "placelibre.cle";
  const getKey = () => sessionStorage.getItem(KEY);

  class AuthError extends Error {}

  async function apiFetch(url, opts = {}) {
    const headers = new Headers(opts.headers || {});
    if (getKey()) headers.set("X-API-Key", getKey());
    const r = await fetch(url, { ...opts, headers });
    if (r.status === 401) {
      sessionStorage.removeItem(KEY);
      showGate("Clé refusée : elle est invalide ou a été révoquée.");
      throw new AuthError();
    }
    return r;
  }

  function showGate(message) {
    $("gate").hidden = false;
    $("gate-error").hidden = !message;
    $("gate-error").textContent = message || "";
    $("logout").hidden = true;
    $("key").value = "";
    $("key").focus();
  }

  $("gate-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    sessionStorage.setItem(KEY, $("key").value.trim());
    if (await connect()) $("gate").hidden = true;
  });
  $("logout").addEventListener("click", () => { sessionStorage.removeItem(KEY); location.reload(); });

  /* ------------------------------------------------------------- démarrage */
  async function init() {
    LedSign.show($("led"), "P --", { sweep: false });
    addSamples();
    if (!getKey()) { setStatus(false, "Non connecté"); showGate(); return; }
    await connect();
  }

  async function connect() {
    try {
      const [info, layouts] = await Promise.all([getJSON("/api/v1/info"), getJSON("/api/v1/layouts")]);
      document.title = info.app_name;
      document.querySelectorAll("[data-app-name]").forEach((el) => (el.textContent = info.app_name));
      $("layout").querySelectorAll("option:not([value=auto])").forEach((o) => o.remove());
      for (const L of layouts) {
        const o = document.createElement("option");
        o.value = L.name;
        o.textContent = `${L.name.replace("_cam", " · caméra ")} (${L.spaces} places)`;
        $("layout").append(o);
      }
      setStatus(true, `Modèle prêt · ${layouts.length} caméras connues`);
      $("logout").hidden = false;
      hideError();
      return true;
    } catch (e) {
      if (e instanceof AuthError) { setStatus(false, "Non connecté"); return false; }
      setStatus(false, "Service indisponible");
      showError("Le service d'analyse ne répond pas", "Lancez-le avec scripts\\serve.py, puis rechargez la page.");
      $("gate").hidden = true;
      return false;
    }
  }

  function addSamples() {
    for (const s of SAMPLES) {
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<img src="${s.file}" alt="" loading="lazy"><span></span>`;
      b.querySelector("span").textContent = s.label;
      b.addEventListener("click", async () => {
        const blob = await (await fetch(s.file)).blob();
        analyze(new File([blob], s.file.split("/").pop(), { type: "image/jpeg" }));
      });
      $("samples").append(b);
    }
  }

  async function getJSON(url) {
    const r = await apiFetch(url);
    if (!r.ok) throw new Error(url);
    return r.json();
  }

  function setStatus(ok, text) {
    $("status").className = `status ${ok ? "is-ok" : "is-down"}`;
    $("status").lastElementChild.textContent = text;
  }

  /* ------------------------------------------------------------- envoi */
  async function analyze(file) {
    hideError();
    if (!TYPES.includes(file.type)) {
      return showError("Format non accepté", "Choisissez une photo JPEG ou PNG.");
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      return showError("Photo trop lourde", `La photo fait ${(file.size / 1048576).toFixed(1)} Mo ; la limite est ${MAX_MB} Mo.`);
    }
    state.file = file;
    $("loading").hidden = false;
    LedSign.show($("led"), "...", { sweep: false });
    $("sign-sub").textContent = "Analyse en cours…";
    const body = new FormData();
    body.append("file", file);
    body.append("layout", $("layout").value);
    try {
      const r = await apiFetch("/api/v1/analyze?include_polygons=true", { method: "POST", body });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw apiError(r.status, data);
      state.image = await loadImage(file);
      state.result = data;
      state.selected = null;
      render();
    } catch (e) {
      LedSign.show($("led"), "P --", { sweep: false });
      $("sign-sub").textContent = "Aucun résultat pour cette photo.";
      if (e instanceof AuthError) return;
      showError(e.title || "Analyse impossible", e.detail || "Vérifiez que le service d'analyse est lancé.");
    } finally {
      $("loading").hidden = true;
    }
  }

  function apiError(status, data) {
    const titles = {
      400: "Photo illisible", 404: "Caméra inconnue", 413: "Photo trop lourde", 415: "Format non accepté",
      422: "Caméra non reconnue", 429: "Trop d'analyses", 503: "Service occupé",
    };
    const detail = data.error === "layout_not_recognized"
      ? "Cette photo ne correspond à aucune caméra connue. Choisissez la caméra dans la liste « Parking », ou vérifiez que la photo vient bien d'une caméra du parking."
      : (data.detail ? capitalize(data.detail) + "." : `Erreur ${status}.`);
    return { title: data.title || titles[status] || "Erreur du service", detail };
  }

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }

  /* ------------------------------------------------------------- affichage */
  function render() {
    const r = state.result;
    $("drop").hidden = true;
    $("viewer").hidden = false;
    $("panel-empty").hidden = true;
    $("panel-result").hidden = false;

    // Panneau lumineux
    LedSign.show($("led"), r.free === 0 ? "COMPLET" : `${r.free} LIBRE${r.free > 1 ? "S" : ""}`);
    $("led").setAttribute("aria-label", r.free === 0 ? "Parking complet" : `${r.free} places libres`);
    const sub = [`sur <strong>${r.total_spaces}</strong> places`];
    if (r.uncertain) sub.push(`entre <strong>${r.free_min}</strong> et <strong>${r.free_max}</strong> en comptant les places à vérifier`);
    else sub.push("toutes les places sont sûres");
    $("sign-sub").innerHTML = sub.join(" · ");

    $("message").textContent = r.message;
    const w = $("warnings");
    w.replaceChildren();
    for (const text of r.warnings) {
      const li = document.createElement("li");
      li.textContent = text;
      if (/ne correspond pas|sombre|floue|surexposée/.test(text)) li.classList.add("is-serious");
      w.append(li);
    }

    const checks = r.spaces.filter((s) => s.to_check);
    $("check-count").textContent = checks.length ? checks.length : "";
    $("check-empty").hidden = checks.length > 0;
    const list = $("check-list");
    list.replaceChildren();
    for (const s of checks) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-pressed", "false");
      b.dataset.id = s.id;
      b.innerHTML = `Place <span class="num"></span> · ${s.status === "libre" ? "plutôt libre" : "plutôt occupée"}`;
      b.querySelector(".num").textContent = s.id;
      b.title = `Probabilité d'être occupée : ${pct(s.probability_occupied)}`;
      b.addEventListener("click", () => select(state.selected === s.id ? null : s.id));
      li.append(b);
      list.append(li);
    }

    const f = $("facts");
    f.replaceChildren();
    const facts = [
      ["Caméra", r.layout.used + (r.layout.requested === "auto" ? " (reconnue)" : "")],
      ["Écart avec le plan", r.layout.camera_shift_px == null ? "non mesuré" : `${r.layout.camera_shift_px} px`],
      ["Taux d'occupation", pct(r.occupancy_rate)],
      ["Temps d'analyse", `${Math.round(r.timings_ms.total)} ms`],
      ["Modèle", r.model.nom],
    ];
    for (const [k, v] of facts) {
      const dt = document.createElement("dt"), dd = document.createElement("dd");
      dt.textContent = k;
      dd.textContent = v;
      f.append(dt, dd);
    }
    draw();
  }

  function colorOf(s) { return s.to_check ? COLORS.check : COLORS[s.status]; }
  function visible(s) {
    return state.filter === "all" || (state.filter === "free" && s.status === "libre" && !s.to_check)
      || (state.filter === "check" && s.to_check);
  }

  function draw() {
    const img = state.image, r = state.result;
    if (!img || !r) return;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    ctx.drawImage(img, 0, 0);
    const lw = Math.max(1.5, img.naturalWidth / 640);
    for (const s of r.spaces) {
      if (!s.polygon) continue;
      const on = visible(s), focus = s.id === state.selected || s.id === state.hover;
      path(s.polygon);
      ctx.globalAlpha = on ? (focus ? 0.5 : 0.3) : 0.06;
      ctx.fillStyle = colorOf(s);
      ctx.fill();
      ctx.globalAlpha = on ? 1 : 0.25;
      ctx.lineWidth = focus ? lw * 2.2 : lw;
      ctx.strokeStyle = focus ? "#FFFFFF" : colorOf(s);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (focus) label(s, lw);
    }
  }

  function path(poly) {
    ctx.beginPath();
    poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  }

  function label(s, lw) {
    const cx = s.polygon.reduce((a, p) => a + p[0], 0) / 4, cy = s.polygon.reduce((a, p) => a + p[1], 0) / 4;
    const size = Math.round(lw * 9);
    ctx.font = `600 ${size}px Bahnschrift, Arial, sans-serif`;
    const t = String(s.id), w = ctx.measureText(t).width + size * 0.8;
    ctx.fillStyle = "#2B2E33";
    ctx.fillRect(cx - w / 2, cy - size * 0.75, w, size * 1.5);
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(t, cx, cy);
  }

  /* ------------------------------------------------------------- interactions */
  function spaceAt(evt) {
    const rect = canvas.getBoundingClientRect();
    const x = (evt.clientX - rect.left) * (canvas.width / rect.width);
    const y = (evt.clientY - rect.top) * (canvas.height / rect.height);
    if (!state.result) return null;
    return state.result.spaces.find((s) => s.polygon && visible(s) && inside(x, y, s.polygon)) || null;
  }

  function inside(x, y, poly) {
    let ok = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) ok = !ok;
    }
    return ok;
  }

  canvas.addEventListener("mousemove", (evt) => {
    const s = spaceAt(evt);
    const id = s ? s.id : null;
    if (id !== state.hover) { state.hover = id; draw(); }
    const tip = $("tooltip");
    if (!s) { tip.hidden = true; return; }
    const level = { "élevée": "confiance élevée", moyenne: "confiance moyenne", faible: "confiance faible" }[s.confidence_level];
    tip.innerHTML = `<b>Place <span class="num"></span></b><br>${s.to_check ? "À vérifier : " : ""}${s.status}<br>`
      + `${level} (<span class="num">${pct(s.confidence)}</span>)`;
    tip.querySelector(".num").textContent = s.id;
    tip.hidden = false;
    const box = $("viewer").getBoundingClientRect();
    const left = Math.min(evt.clientX - box.left + 14, box.width - tip.offsetWidth - 4);
    tip.style.left = `${left}px`;
    tip.style.top = `${evt.clientY - box.top + 14}px`;
  });
  canvas.addEventListener("mouseleave", () => { state.hover = null; $("tooltip").hidden = true; draw(); });
  canvas.addEventListener("click", (evt) => { const s = spaceAt(evt); select(s && s.id !== state.selected ? s.id : null); });

  function select(id) {
    state.selected = id;
    document.querySelectorAll("#check-list button").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.id) === id)));
    draw();
  }

  document.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => {
    state.filter = b.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach((x) => {
      x.classList.toggle("is-on", x === b);
      x.setAttribute("aria-pressed", String(x === b));
    });
    draw();
  }));

  $("file").addEventListener("change", (e) => { if (e.target.files[0]) analyze(e.target.files[0]); e.target.value = ""; });
  $("another").addEventListener("click", () => $("file").click());
  $("layout").addEventListener("change", () => { if (state.file) analyze(state.file); });
  $("download").addEventListener("click", () => {
    canvas.toBlob((blob) => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `places_${state.result.layout.used}_${state.result.request_id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  });

  // Glisser-déposer : sur la zone vide, ou sur la photo pour en analyser une autre
  for (const zone of [$("drop"), $("viewer")]) {
    zone.addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("is-over"); });
    zone.addEventListener("dragleave", () => $("drop").classList.remove("is-over"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      $("drop").classList.remove("is-over");
      if (e.dataTransfer.files[0]) analyze(e.dataTransfer.files[0]);
    });
  }

  /* ------------------------------------------------------------- utilitaires */
  function showError(title, detail) {
    const el = $("error");
    el.replaceChildren();
    const t = document.createElement("strong");
    t.textContent = title;
    el.append(t, document.createTextNode(detail));
    el.hidden = false;
  }
  function hideError() { $("error").hidden = true; }
  function pct(x) { return `${Math.round(x * 100)} %`; }
  function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  init();
})();
