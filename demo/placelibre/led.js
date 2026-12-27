/* Panneau lumineux à LED, comme à l'entrée des parkings : police matricielle 5×7 dessinée point par point.
   Aucune police externe : les caractères nécessaires sont décrits ici, ligne par ligne. */
(function () {
  const G = {
    "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
    ".": ["00000", "00000", "00000", "00000", "00000", "00000", "00100"],
    "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
    " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  };
  const ON = "#FFB000", OFF = "rgba(255, 176, 0, 0.09)";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let anim = null;

  function columns(text) {
    // texte -> matrice de colonnes allumées (7 lignes), 1 colonne d'espace entre les caractères
    const cols = [];
    for (const ch of text.toUpperCase()) {
      const g = G[ch] || G["?"];
      for (let x = 0; x < 5; x++) cols.push(g.map((row) => row[x] === "1"));
      cols.push(new Array(7).fill(false));
    }
    cols.pop();
    return cols;
  }

  /* Affiche `text` ; `minChars` fixe la largeur du panneau pour qu'il ne change pas de taille. */
  function show(canvas, text, { minChars = 10, sweep = true } = {}) {
    const cols = columns(text.padEnd(minChars, " "));
    const cssH = canvas.clientHeight || 80;
    const pitch = cssH / 7;                       // distance entre deux LED
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cols.length * pitch}px`;
    canvas.width = Math.round(cols.length * pitch * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rad = pitch * 0.36;

    const draw = (lit) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let x = 0; x < cols.length; x++) {
        for (let y = 0; y < 7; y++) {
          const on = cols[x][y] && x < lit;
          ctx.beginPath();
          ctx.arc(x * pitch + pitch / 2, y * pitch + pitch / 2, rad, 0, Math.PI * 2);
          ctx.fillStyle = on ? ON : OFF;
          if (on) { ctx.shadowColor = ON; ctx.shadowBlur = pitch * 0.6; } else { ctx.shadowBlur = 0; }
          ctx.fill();
        }
      }
    };
    if (anim) cancelAnimationFrame(anim);
    if (!sweep || reduce.matches) { draw(cols.length); return; }
    // Balayage de gauche à droite, comme un panneau qui se met à jour
    const t0 = performance.now(), dur = 520;
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      draw(Math.ceil(k * cols.length));
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  window.LedSign = { show };
})();
