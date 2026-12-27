/* Démo statique : remplace l'API de PlaceLibre par ses réponses enregistrées (data.json). */
(function () {
  "use strict";
  const real = window.fetch.bind(window);
  const data = real("data.json").then((r) => r.json());
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  sessionStorage.setItem("placelibre.cle", "demo");   // pas de clé d'accès dans la démo

  window.fetch = async (url, opts) => {
    const u = String(url);
    if (!u.startsWith("/api/v1/")) return real(url, opts);
    const d = await data;
    if (u.endsWith("/info")) return reply(d.info);
    if (u.endsWith("/layouts")) return reply(d.layouts);
    const found = d.analyses[opts.body.get("file").name];
    await new Promise((ok) => setTimeout(ok, 400));
    return found ? reply(found)
      : reply({ title: "Démo en ligne", detail: "seules les trois photos d'exemple sont disponibles ici" }, 501);
  };

  // « Analyser une autre photo » ramène au choix des exemples
  document.getElementById("another").addEventListener("click", (e) => { e.stopImmediatePropagation(); location.reload(); }, true);
})();
