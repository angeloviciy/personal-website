/* The readings bookcase, rendered as ASCII in the manner of the home
 * page (hercules.js), after Giuseppe Maria Crespi's trompe-l'oeil
 * library shelves (Bologna, c. 1725): a walnut case of vellum and
 * leather volumes, some upright, some leaning, some lying in stacks,
 * a sheet hanging over a ledge, an inkwell and a quill.
 *
 * As on the home page, a full-colour still life is painted with Canvas
 * 2D at 2x3 samples per character cell, then WebGL2 picks for each cell
 * the printable-ASCII glyph whose own 2x3 ink distribution is nearest,
 * coloured with the cell's average colour. Each shelf is one section of
 * readings; the page decides what a click on one does.
 *
 *   const shelf = Bookcase(canvas, { shelves: 3, onHover(i), onPick(i) });
 *   shelf.setHover(i);  // -1 for none
 *   shelf.bays();       // [{top, bottom}] of each shelf, CSS px in the canvas
 *   shelf.start(); shelf.stop();
 */
window.Bookcase = function (canvas, opts) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const N = opts.shelves || 3;
  const MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';
  const GLYPHS = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k)).join("");
  const SX = 2, SY = 3;
  const BG = [255, 254, 253]; // the page's --bg

  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const shade = (c, t) => (t > 0 ? mix(c, [255, 246, 226], t) : mix(c, [24, 14, 8], -t));
  function hash(i, j, k) {
    let h = (i * 374761393 + j * 668265263 + k * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // ------------------------------------------------------------- geometry
  // World units: the case is 1 tall, x from 0 to A (its aspect).
  const CASE = {
    cornice: 0.055, // the moulding along the top
    plinth: 0.06, // the base
    side: 0.045, // the uprights
    board: 0.024, // a shelf board's front edge
  };
  let A = 0.9;
  let bays = []; // [{y0, y1}] world: the open space of each shelf

  function geometry() {
    const top = CASE.cornice + 0.012, bottom = 1 - CASE.plinth;
    const h = (bottom - top - CASE.board * (N - 1)) / N;
    bays = [];
    for (let k = 0; k < N; k++) {
      const y0 = top + k * (h + CASE.board);
      bays.push({ y0, y1: y0 + h });
    }
  }

  // ---------------------------------------------------------------- layout
  let W, H, dpr, Wd, Hd, cwd, chd, cw, ch, cols, rows, SW, SH, S;
  const paint = document.createElement("canvas");
  const pctx = paint.getContext("2d");
  let still; // the painting, cached once per layout
  let motes = [];
  let hover = -1;

  function worldTransform(g) {
    g.setTransform((SW / W) * S, 0, 0, (SH / H) * S, 0, 0);
  }

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    if (!W || !H) return false;
    Wd = Math.round(W * dpr);
    Hd = Math.round(H * dpr);
    canvas.width = Wd;
    canvas.height = Hd;
    // The glyphs of the home page's figures: half the size of its scene's.
    const fontCss = window.innerWidth < 700 ? 3.6 : 4.5;
    cwd = Math.max(2, Math.round(Math.max(3, Math.round(fontCss * 0.62 * dpr)) / 2));
    chd = Math.max(3, Math.round(Math.max(5, Math.round(fontCss * 1.0 * dpr)) / 2));
    cw = cwd / dpr;
    ch = chd / dpr;
    cols = Math.ceil(Wd / cwd);
    rows = Math.ceil(Hd / chd);
    SW = cols * SX;
    SH = rows * SY;
    // The paint canvas spans whole cells, a hair past the visible canvas.
    W = (cols * cwd) / dpr;
    H = (rows * chd) / dpr;
    paint.width = SW;
    paint.height = SH;
    S = canvas.clientHeight;
    A = canvas.clientWidth / S;
    geometry();
    const c = document.createElement("canvas");
    c.width = SW;
    c.height = SH;
    const g = c.getContext("2d");
    worldTransform(g);
    paintStill(g);
    still = c;
    motes = [];
    for (let k = 0; k < 46; k++) motes.push({ x: hash(k, 1, 90), y: hash(k, 2, 90), s: hash(k, 3, 90), ph: hash(k, 4, 90) * 6.28 });
    glSetup();
    return true;
  }

  // ------------------------------------------------------------- painting
  function linear(g, x0, y0, x1, y1, stops) {
    const grd = g.createLinearGradient(x0, y0, x1, y1);
    for (const [o, c] of stops) grd.addColorStop(o, c);
    return grd;
  }
  function oval(g, x, y, rx, ry, rot, style) {
    g.beginPath();
    g.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, Math.PI * 2);
    g.fillStyle = style;
    g.fill();
  }

  const WOOD = { dark: [96, 60, 22], mid: [156, 104, 44], light: [206, 156, 82], edge: [228, 190, 120] }; // oak
  const BACK = [150, 110, 60];

  function paintStill(g) {
    const x0 = CASE.side, x1 = A - CASE.side;
    // The back of the case, lit from the upper left.
    g.fillStyle = linear(g, x0, 0, x1, 1, [[0, rgb(shade(BACK, 0.12))], [0.55, rgb(BACK)], [1, rgb(shade(BACK, -0.3))]]);
    g.fillRect(x0, CASE.cornice, x1 - x0, 1 - CASE.cornice - CASE.plinth);
    backBoards(g, x0, x1);
    // Each shelf: shadow under the board above, the books, the board's lip.
    bays.forEach((b, k) => {
      g.fillStyle = linear(g, 0, b.y0, 0, b.y0 + 0.07, [[0, "rgba(20,10,4,0.55)"], [1, "rgba(20,10,4,0)"]]);
      g.fillRect(x0, b.y0, x1 - x0, 0.07);
      g.fillStyle = linear(g, x0, 0, x0 + 0.06, 0, [[0, "rgba(20,10,4,0.45)"], [1, "rgba(20,10,4,0)"]]);
      g.fillRect(x0, b.y0, 0.06, b.y1 - b.y0);
      fillShelf(g, b, k, x0 + 0.004, x1 - 0.004);
    });
    // Boards, between the shelves.
    for (let k = 0; k < N - 1; k++) board(g, x0, x1, bays[k].y1, CASE.board);
    paintFrame(g);
    // The sheet of music hangs over the last board, down into the lowest
    // shelf (On Poetry).
    const mk = Math.max(0, N - 2);
    sheet(g, x0 + 0.05 + (A - 0.9) * 0.1, bays[mk].y1, mk);
  }

  // The back: upright planks, mottled with age, so it isn't one flat
  // tone (which the glyph pass would set as rows of a single letter).
  function backBoards(g, x0, x1) {
    const y0 = CASE.cornice, y1 = 1 - CASE.plinth;
    const n = Math.max(4, Math.round((x1 - x0) / 0.12));
    for (let i = 0; i < n; i++) {
      const xa = x0 + ((x1 - x0) * i) / n, xb = x0 + ((x1 - x0) * (i + 1)) / n;
      g.fillStyle = rgb(shade(BACK, (hash(i, 1, 85) - 0.5) * 0.16));
      g.fillRect(xa, y0, xb - xa, y1 - y0);
      g.fillStyle = "rgba(30,16,6,0.6)";
      g.fillRect(xa, y0, 0.0025, y1 - y0);
      g.fillStyle = rgb(shade(BACK, 0.2), 0.5);
      g.fillRect(xa + 0.0025, y0, 0.0015, y1 - y0);
    }
    for (let i = 0; i < 260; i++) {
      const x = x0 + hash(i, 2, 85) * (x1 - x0), y = y0 + hash(i, 3, 85) * (y1 - y0);
      oval(g, x, y, 0.004 + hash(i, 5, 85) * 0.02, 0.01 + hash(i, 6, 85) * 0.05, 0, "rgba(40,22,10,0.14)");
    }
    // The light, falling from the upper left, and dark in the far corner.
    g.fillStyle = linear(g, x0, y0, x1, y1, [[0, "rgba(255,236,200,0.08)"], [0.5, "rgba(255,236,200,0)"], [0.8, "rgba(20,10,4,0)"], [1, "rgba(20,10,4,0.3)"]]);
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  function board(g, x0, x1, y, t) {
    g.fillStyle = rgb(WOOD.mid);
    g.fillRect(x0, y, x1 - x0, t);
    g.fillStyle = rgb(WOOD.edge);
    g.fillRect(x0, y, x1 - x0, t * 0.18);
    g.fillStyle = linear(g, 0, y + t * 0.5, 0, y + t, [[0, "rgba(40,22,10,0)"], [1, "rgba(40,22,10,0.7)"]]);
    g.fillRect(x0, y + t * 0.5, x1 - x0, t * 0.5);
    grain(g, x0, y + t * 0.2, x1 - x0, t * 0.75, 7);
  }

  function grain(g, x, y, w, h, k) {
    for (let i = 0; i < 40 * w; i++) {
      const yy = y + hash(i, k, 80) * h;
      const xx = x + hash(i, k, 81) * w;
      g.fillStyle = rgb(hash(i, k, 82) < 0.5 ? WOOD.dark : WOOD.light, 0.35);
      g.fillRect(xx, yy, 0.02 + hash(i, k, 83) * 0.08, 0.0012);
    }
  }

  // The walnut case: uprights, cornice, plinth, all with moulded edges.
  function paintFrame(g) {
    const s = CASE.side;
    for (const [x, lit] of [[0, true], [A - s, false]]) {
      g.fillStyle = linear(g, x, 0, x + s, 0, lit
        ? [[0, rgb(WOOD.mid)], [0.25, rgb(WOOD.light)], [0.7, rgb(WOOD.mid)], [1, rgb(WOOD.dark)]]
        : [[0, rgb(WOOD.dark)], [0.35, rgb(WOOD.mid)], [0.8, rgb(shade(WOOD.mid, -0.15))], [1, rgb(WOOD.dark)]]);
      g.fillRect(x, CASE.cornice * 0.6, s, 1 - CASE.cornice * 0.6 - CASE.plinth * 0.5);
      grain(g, x + s * 0.15, CASE.cornice, s * 0.7, 1 - CASE.cornice - CASE.plinth, lit ? 11 : 12);
      // The inner edge of the upright, where it meets the shelves.
      g.fillStyle = rgb(lit ? WOOD.dark : shade(WOOD.dark, -0.3));
      g.fillRect(lit ? x + s - 0.004 : x, CASE.cornice, 0.004, 1 - CASE.cornice - CASE.plinth);
    }
    // Cornice: a projecting moulding, lit along its top.
    const c = CASE.cornice, over = 0.014;
    g.fillStyle = linear(g, 0, 0, 0, c, [[0, rgb(WOOD.edge)], [0.18, rgb(WOOD.light)], [0.45, rgb(WOOD.mid)], [0.62, rgb(WOOD.dark)], [0.75, rgb(WOOD.light)], [1, rgb(WOOD.dark)]]);
    g.fillRect(-over, 0.004, A + over * 2, c);
    grain(g, 0, c * 0.3, A, c * 0.25, 13);
    // Plinth.
    const p = CASE.plinth, yb = 1 - p;
    g.fillStyle = linear(g, 0, yb, 0, 1, [[0, rgb(WOOD.edge)], [0.12, rgb(WOOD.light)], [0.35, rgb(WOOD.mid)], [1, rgb(WOOD.dark)]]);
    g.fillRect(-over * 0.6, yb, A + over * 1.2, p - 0.004);
    grain(g, 0, yb + p * 0.35, A, p * 0.5, 14);
    // The lowest shelf's floor.
    g.fillStyle = rgb(WOOD.edge);
    g.fillRect(CASE.side, yb - 0.003, A - 2 * CASE.side, 0.003);
  }

  // ---------------------------------------------------------------- books
  // Vellum, mostly, as in Crespi; then calf, dark calf, morocco, green.
  const BINDINGS = [
    [0.52, [[196, 162, 106], [184, 148, 94], [172, 136, 86], [204, 174, 122]], "vellum"],
    [0.72, [[176, 126, 78], [150, 104, 62], [190, 146, 96]], "calf"],
    [0.84, [[112, 66, 30], [92, 54, 24]], "calf"],
    [0.9, [[150, 156, 160], [120, 128, 134]], "calf"],
    [1.0, [[14, 110, 70], [10, 88, 62]], "calf"],
  ];
  function binding(q) {
    const r = hash(q, 1, 40);
    const [, set, kind] = BINDINGS.find(([p]) => r <= p);
    return { c: set[Math.floor(hash(q, 2, 40) * set.length)], kind };
  }

  // A spine in local coordinates: the rect (0, -h) .. (w, 0).
  function spine(g, w, h, q) {
    const { c, kind } = binding(q);
    g.fillStyle = linear(g, 0, 0, w, 0, [[0, rgb(shade(c, -0.3))], [0.12, rgb(shade(c, 0.12))], [0.4, rgb(c)], [0.85, rgb(shade(c, -0.3))], [1, rgb(shade(c, -0.55))]]);
    g.fillRect(0, -h, w, h);
    // Head and tail caps.
    g.fillStyle = rgb(shade(c, -0.35));
    g.fillRect(0, -h, w, Math.min(0.006, h * 0.03));
    g.fillRect(0, -Math.min(0.005, h * 0.025), w, Math.min(0.005, h * 0.025));
    if (kind === "calf") {
      // Raised bands, each a dark seam under a lit ridge.
      const nb = 3 + Math.floor(hash(q, 3, 40) * 3);
      for (let i = 0; i < nb; i++) {
        const y = -h * (0.15 + (0.7 * (i + 0.5)) / nb);
        g.fillStyle = rgb(shade(c, -0.5));
        g.fillRect(0, y, w, 0.004);
        g.fillStyle = rgb(shade(c, 0.35));
        g.fillRect(0, y - 0.003, w, 0.003);
      }
      // A title piece, sometimes gilt.
      if (hash(q, 4, 40) < 0.6) {
        const y = -h * 0.8;
        g.fillStyle = rgb(hash(q, 5, 40) < 0.5 ? [150, 46, 30] : [40, 30, 22]);
        g.fillRect(w * 0.1, y, w * 0.8, h * 0.06);
        g.fillStyle = rgb([214, 176, 90], 0.9);
        for (let i = 0; i < 3; i++) g.fillRect(w * (0.2 + i * 0.22), y + h * 0.025, w * 0.14, 0.0025);
      }
    } else {
      // Vellum: a pasted paper label written in ink, and the creases.
      const ly = -h * (0.82 - hash(q, 6, 40) * 0.12), lh = h * (0.1 + hash(q, 7, 40) * 0.1);
      g.fillStyle = rgb(shade(c, 0.28));
      g.fillRect(w * 0.12, ly, w * 0.76, lh);
      g.fillStyle = "rgba(52,34,24,0.85)";
      const lines = 2 + Math.floor(hash(q, 8, 40) * 3);
      for (let i = 0; i < lines; i++) {
        const lw = w * (0.3 + hash(q, 9 + i, 40) * 0.45);
        g.fillRect(w * 0.18, ly + lh * ((i + 0.6) / (lines + 0.4)), lw, 0.003);
      }
      for (let i = 0; i < 3; i++) {
        g.fillStyle = rgb(shade(c, -0.25), 0.5);
        g.fillRect(w * (0.2 + hash(q, 20 + i, 40) * 0.6), -h * (0.1 + hash(q, 23 + i, 40) * 0.5), 0.0016, h * 0.25);
      }
    }
    // Wear.
    for (let i = 0; i < 6; i++) {
      g.fillStyle = rgb(shade(c, -0.4), 0.4);
      g.fillRect(hash(q, 30 + i, 40) * w * 0.9, -h * hash(q, 40 + i, 40), w * 0.08, 0.004);
    }
  }

  // The leaves seen from the top or fore-edge: cream, ruled with lines.
  function pages(g, x, y, w, h, q) {
    g.fillStyle = rgb([226, 212, 178]);
    g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(150,124,88,0.5)";
    for (let i = 0; i < 4; i++) g.fillRect(x, y + h * (0.2 + i * 0.2) + (hash(q, i, 41) - 0.5) * h * 0.1, w, 0.0012);
  }

  function shadowRect(g, x, y, w, h) {
    // Lit from the upper left, every book throws its shadow right.
    g.fillStyle = "rgba(24,12,4,0.38)";
    g.fillRect(x + 0.008, y + 0.006, w + 0.004, h);
    g.fillStyle = "rgba(24,12,4,0.2)";
    g.fillRect(x + 0.016, y + 0.012, w + 0.006, h);
  }

  function upright(g, x, floor, w, h, q) {
    shadowRect(g, x, floor - h, w, h);
    g.save();
    g.translate(x, floor);
    spine(g, w, h, q);
    g.restore();
  }

  function leaning(g, px, floor, w, h, a, q) {
    // Tipped left about its bottom-left corner.
    g.save();
    g.translate(px + 0.01, floor);
    g.rotate(-a);
    g.fillStyle = "rgba(24,12,4,0.4)";
    g.fillRect(0, -h, w, h);
    g.restore();
    g.save();
    g.translate(px, floor);
    g.rotate(-a);
    spine(g, w, h, q);
    pages(g, 0, -h - 0.006, w * 0.94, 0.006, q); // its top edge shows the leaves
    g.restore();
  }

  function lying(g, x, y, len, t, q, foreEdge) {
    // A book on its side: we see its spine, or the fore-edge of its pages.
    shadowRect(g, x, y - t, len, t);
    if (foreEdge) {
      const { c } = binding(q);
      g.fillStyle = rgb(shade(c, -0.2));
      g.fillRect(x, y - t, len, t);
      pages(g, x + 0.003, y - t + t * 0.18, len - 0.006, t * 0.64, q);
    } else {
      g.save();
      g.translate(x + len, y);
      g.rotate(-Math.PI / 2);
      g.scale(1, 1);
      spine(g, t, len, q);
      g.restore();
    }
  }

  function inkwell(g, x, floor) {
    const r = 0.028;
    oval(g, x + r * 1.1, floor - 0.002, r * 1.5, r * 0.3, 0, "rgba(24,12,4,0.5)");
    g.fillStyle = linear(g, x - r, 0, x + r, 0, [[0, "rgb(40,40,44)"], [0.3, "rgb(120,122,128)"], [0.5, "rgb(58,58,64)"], [1, "rgb(18,18,22)"]]);
    g.beginPath();
    g.moveTo(x - r, floor);
    g.lineTo(x - r * 0.9, floor - r * 1.2);
    g.quadraticCurveTo(x, floor - r * 1.6, x + r * 0.9, floor - r * 1.2);
    g.lineTo(x + r, floor);
    g.closePath();
    g.fill();
    g.fillStyle = "rgb(30,30,34)";
    g.fillRect(x - r * 0.35, floor - r * 1.75, r * 0.7, r * 0.4);
    g.fillStyle = "rgba(230,232,236,0.85)";
    g.fillRect(x - r * 0.6, floor - r * 1.05, r * 0.12, r * 0.7);
    // The quill standing in it.
    g.save();
    g.translate(x, floor - r * 1.6);
    g.rotate(0.38);
    g.fillStyle = "rgb(236,232,220)";
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(-0.018, -0.07, 0.004, -0.15);
    g.quadraticCurveTo(0.02, -0.08, 0.003, 0);
    g.closePath();
    g.fill();
    g.strokeStyle = "rgba(150,140,120,0.9)";
    g.lineWidth = 0.0018;
    g.beginPath();
    g.moveTo(0.0015, 0);
    g.quadraticCurveTo(0.001, -0.08, 0.004, -0.15);
    g.stroke();
    g.restore();
  }

  function scroll(g, x, floor, len, q) {
    const r = 0.016;
    shadowRect(g, x, floor - r * 2, len, r * 2);
    g.fillStyle = linear(g, 0, floor - 2 * r, 0, floor, [[0, "rgb(246,238,214)"], [0.5, "rgb(222,206,170)"], [1, "rgb(150,126,92)"]]);
    g.fillRect(x, floor - 2 * r, len, 2 * r);
    oval(g, x + len, floor - r, r * 0.45, r, 0, "rgb(206,186,146)");
    oval(g, x + len, floor - r, r * 0.2, r * 0.45, 0, "rgb(120,96,66)");
  }

  // A loose sheet (Crespi's is music) hanging over a shelf's lip.
  function sheet(g, x, lip, q) {
    const w = 0.13, drop = 0.11;
    g.fillStyle = "rgba(24,12,4,0.35)";
    g.beginPath();
    g.moveTo(x + 0.01, lip);
    g.lineTo(x + w + 0.02, lip);
    g.lineTo(x + w + 0.01, lip + drop + 0.01);
    g.lineTo(x + 0.03, lip + drop * 0.9);
    g.closePath();
    g.fill();
    g.fillStyle = linear(g, x, lip, x + w, lip + drop, [[0, "rgb(246,240,222)"], [1, "rgb(214,200,168)"]]);
    g.beginPath();
    g.moveTo(x, lip - 0.004);
    g.lineTo(x + w, lip - 0.004);
    g.quadraticCurveTo(x + w + 0.012, lip + drop * 0.5, x + w - 0.005, lip + drop);
    g.lineTo(x + 0.02, lip + drop * 0.86);
    g.quadraticCurveTo(x + 0.006, lip + drop * 0.4, x, lip - 0.004);
    g.closePath();
    g.fill();
    // Staves and a few notes.
    g.strokeStyle = "rgba(60,44,32,0.7)";
    g.lineWidth = 0.0012;
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i < 5; i++) {
        const y = lip + 0.016 + s * 0.042 + i * 0.0055;
        g.beginPath();
        g.moveTo(x + 0.012, y);
        g.lineTo(x + w - 0.008, y + 0.004);
        g.stroke();
      }
      for (let i = 0; i < 7; i++) {
        oval(g, x + 0.02 + i * 0.015, lip + 0.018 + s * 0.042 + hash(i, s, q + 50) * 0.02, 0.0028, 0.002, -0.4, "rgba(40,28,20,0.9)");
      }
    }
  }

  // Fill one shelf from left to right, in runs, as Crespi's are filled:
  // stands of upright volumes, a few leaning on them, small piles lying
  // flat, and on the lowest shelf the inkwell and a roll of paper.
  function fillShelf(g, b, k, xl, xr) {
    const floor = b.y1, bh = b.y1 - b.y0;
    let x = xl, q = k * 1000, run = 0;
    const lowest = k === N - 1;
    let placedInk = !lowest;
    while (x < xr - 0.02) {
      const r = hash(run, k, 60);
      run++;
      const room = xr - x;
      if (!placedInk && x > xl + (xr - xl) * 0.42) {
        inkwell(g, x + 0.04, floor);
        x += 0.09;
        placedInk = true;
        continue;
      }
      if (r < 0.62 || room < 0.12) {
        // A stand of upright volumes, of a set's matching heights.
        const n = 4 + Math.floor(hash(run, k, 61) * 8);
        const hh = bh * (0.74 + hash(run, k, 62) * 0.22);
        for (let i = 0; i < n && x < xr - 0.012; i++, q++) {
          const w = Math.min(xr - x, 0.02 + hash(q, k, 63) * 0.032);
          const h = Math.min(bh - 0.012, hh * (0.92 + hash(q, k, 64) * 0.1));
          upright(g, x, floor, w, h, q);
          x += w + (hash(q, k, 65) < 0.2 ? 0.003 : 0);
        }
      } else if (r < 0.8) {
        // Two to four leaning on the stand before them.
        const n = 2 + Math.floor(hash(run, k, 66) * 3);
        const a = 0.18 + hash(run, k, 67) * 0.35;
        for (let i = 0; i < n && x < xr - 0.08; i++, q++) {
          const w = 0.026 + hash(q, k, 68) * 0.03;
          const h = Math.min((bh - 0.02) / Math.cos(a), bh * (0.8 + hash(q, k, 69) * 0.2));
          const px = x + h * Math.sin(a) * (i === 0 ? 0.92 : 0) + (i === 0 ? 0 : 0);
          leaning(g, px, floor, w, h, a, q);
          x = px + w / Math.cos(a);
        }
        x += 0.006;
      } else if (r < 0.95) {
        // A pile lying flat.
        const n = 3 + Math.floor(hash(run, k, 70) * 5);
        const len = Math.min(room - 0.01, bh * (0.38 + hash(run, k, 71) * 0.18));
        let y = floor;
        for (let i = 0; i < n && floor - y < bh * 0.72; i++, q++) {
          const t = 0.018 + hash(q, k, 72) * 0.022;
          const l = len * (0.86 + hash(q, k, 73) * 0.14);
          const off = (hash(q, k, 74) - 0.5) * 0.02;
          lying(g, x + (len - l) / 2 + off, y, l, t, q, hash(q, k, 75) < 0.4);
          y -= t;
        }
        x += len + 0.01;
      } else if (lowest && room > 0.2) {
        scroll(g, x, floor, 0.15, run);
        x += 0.17;
      } else {
        x += 0.006 + hash(run, k, 76) * 0.012; // a gap
      }
    }
  }

  // Dust in the light, drifting down across the case.
  function paintMotes(g, t) {
    for (const p of motes) {
      const y = ((p.y + t * (0.004 + p.s * 0.006)) % 1) * 0.9 + 0.05;
      const x = (p.x * 0.75 + 0.06 + 0.02 * Math.sin(t * 0.3 + p.ph) + (y - 0.5) * 0.08) * A;
      oval(g, x, y, 0.0018 + p.s * 0.0016, 0.0018 + p.s * 0.0016, 0, `rgba(250,236,200,${0.3 + p.s * 0.4})`);
    }
  }

  function paintFrameAt(t) {
    const g = pctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, SW, SH);
    g.drawImage(still, 0, 0);
    worldTransform(g);
    if (hover >= 0 && bays[hover]) {
      // The shelf in hand warms toward the site's red.
      const b = bays[hover];
      g.save();
      g.globalCompositeOperation = "multiply";
      g.fillStyle = "rgb(255,214,204)";
      g.fillRect(CASE.side, b.y0, A - 2 * CASE.side, b.y1 - b.y0 + CASE.board);
      g.restore();
    }
    paintMotes(g, t);
  }

  // -------------------------------------------------------------- WebGL2
  let gl, progCell, progDraw, cellTex, cellFbo, sceneTex, atlasTex, vao, shapeA, shapeB;

  function glyphAtlas(w, h, weight) {
    const a = document.createElement("canvas");
    a.width = 16 * w;
    a.height = 6 * h;
    const g = a.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff";
    g.font = `${weight} ${Math.round(h * 0.92)}px ${MONO}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (let k = 0; k < 95; k++) g.fillText(GLYPHS[k], (k % 16) * w + w / 2, Math.floor(k / 16) * h + h / 2 + h * 0.04);
    return a;
  }

  function shapeVectors(a, cwd, chd) {
    const g = a.getContext("2d", { willReadFrequently: true });
    const d = g.getImageData(0, 0, a.width, a.height).data;
    const v = [];
    let max = 0;
    for (let k = 0; k < 95; k++) {
      const ox = (k % 16) * cwd, oy = Math.floor(k / 16) * chd;
      const r = [0, 0, 0, 0, 0, 0], n = [0, 0, 0, 0, 0, 0];
      for (let y = 0; y < chd; y++) {
        for (let x = 0; x < cwd; x++) {
          const ri = Math.min(2, Math.floor((y / chd) * 3)) * 2 + Math.min(1, Math.floor((x / cwd) * 2));
          r[ri] += d[4 * ((oy + y) * a.width + ox + x) + 3] / 255;
          n[ri]++;
        }
      }
      for (let i = 0; i < 6; i++) { r[i] /= n[i]; max = Math.max(max, r[i]); }
      v.push(r);
    }
    const A_ = new Float32Array(96 * 4), B_ = new Float32Array(96 * 4);
    v.forEach((r, k) => {
      A_.set([r[0] / max, r[1] / max, r[2] / max, r[3] / max], k * 4);
      B_.set([r[4] / max, r[5] / max, 0, 0], k * 4);
    });
    return [A_, B_];
  }

  const VS = `#version 300 es
    in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

  // As on the home page, less its cut-out mode. Unpainted (transparent)
  // samples count as the page, so the case's edges meet white.
  const FS_CELL = `#version 300 es
    precision highp float;
    uniform sampler2D uScene;
    uniform vec2 uCells;
    uniform vec2 uScenePx;
    uniform vec4 uA[96];
    uniform vec4 uB[96];
    uniform float uSeed;
    uniform vec3 uBg;
    out vec4 o;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec2 c = floor(gl_FragCoord.xy);
      float rowTop = uCells.y - 1.0 - c.y;
      vec3 col = vec3(0.0);
      float s[6];
      float mx = 0.0;
      for (int i = 0; i < 6; i++) {
        vec2 px = vec2(c.x * 2.0 + float(i % 2), rowTop * 3.0 + float(i / 2)) + 0.5;
        vec4 t4 = texture(uScene, px / uScenePx);
        vec3 t = mix(uBg, t4.rgb / max(t4.a, 1e-4), t4.a);
        col += t;
        float lum = dot(t, vec3(0.299, 0.587, 0.114));
        float mn = min(t.r, min(t.g, t.b));
        float ink = clamp(1.0 - (0.55 * mn + 0.45 * lum), 0.0, 1.0);
        ink = pow(ink, 1.7) * 1.1;
        s[i] = ink;
        mx = max(mx, ink);
      }
      col /= 6.0;
      if (mx < 0.012) { o = vec4(0.0); return; }
      float n = hash(c + uSeed) - 0.5;
      vec4 qa, qb;
      for (int i = 0; i < 6; i++) {
        float v = mx * pow(s[i] / mx, 1.5);
        v = clamp(v + n * 0.12 * (0.3 + mx), 0.0, 1.0);
        if (i < 4) qa[i] = v; else qb[i - 4] = v;
      }
      float best = 1e9; int bi = 0;
      for (int k = 0; k < 95; k++) {
        vec4 da = qa - uA[k];
        vec2 db = qb.xy - uB[k].xy;
        float e = dot(da, da) + dot(db, db) + 0.035 * mx * hash(c * 1.7 + float(k) * 13.1 + uSeed);
        if (e < best) { best = e; bi = k; }
      }
      vec3 g = pow(col, vec3(1.6));
      // A little more chroma, so the oak and bindings hold against the white.
      float y = dot(g, vec3(0.299, 0.587, 0.114));
      g = clamp(mix(vec3(y), g, 1.35), 0.0, 1.0);
      o = vec4(g, float(bi) / 255.0);
    }`;

  const FS_DRAW = `#version 300 es
    precision highp float;
    uniform sampler2D uCell;
    uniform sampler2D uAtlas;
    uniform vec2 uCellPx;
    uniform vec2 uCells;
    uniform float uHd;
    uniform vec3 uBg;
    out vec4 o;
    void main() {
      vec2 p = vec2(gl_FragCoord.x, uHd - gl_FragCoord.y);
      vec2 cell = floor(p / uCellPx);
      vec4 c = texelFetch(uCell, ivec2(cell.x, uCells.y - 1.0 - cell.y), 0);
      float gi = floor(c.a * 255.0 + 0.5);
      vec2 f = (p - cell * uCellPx) / uCellPx;
      vec2 tile = vec2(mod(gi, 16.0), floor(gi / 16.0));
      float a = min(1.0, texture(uAtlas, (tile + f) / vec2(16.0, 6.0)).a * 1.8);
      // A wash of the cell's colour between the strokes, as on the home
      // page's figures, so the case reads as solid colour on large screens
      // too. Empty cells (written as all zeros) stay the page's colour.
      if (max(c.r, max(c.g, c.b)) > 0.0) a = max(a, 0.42);
      o = vec4(mix(uBg, c.rgb, a), 1.0);
    }`;

  function compile(fs) {
    const pr = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr, sh);
    }
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    return pr;
  }

  function tex(filter) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  function glSetup() {
    if (location.search.includes("paint")) return; // debug: ?paint shows the painting
    if (!gl) {
      gl = canvas.getContext("webgl2", { antialias: false, alpha: false, premultipliedAlpha: false });
      if (!gl) return;
      progCell = compile(FS_CELL);
      progDraw = compile(FS_DRAW);
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      sceneTex = tex(gl.LINEAR);
      atlasTex = tex(gl.NEAREST);
      cellTex = tex(gl.NEAREST);
      cellFbo = gl.createFramebuffer();
    }
    const atlas = glyphAtlas(cwd, chd, 800);
    [shapeA, shapeB] = shapeVectors(atlas, cwd, chd);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cellFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, cellTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const bg = BG.map((v) => v / 255);

  function render(t) {
    paintFrameAt(t);
    if (!gl) {
      // No WebGL2: show the painting itself.
      const c2 = canvas.getContext("2d");
      c2.fillStyle = rgb(BG);
      c2.fillRect(0, 0, Wd, Hd);
      c2.imageSmoothingEnabled = false;
      c2.drawImage(paint, 0, 0, cols * cwd, rows * chd);
      return;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paint);
    gl.bindFramebuffer(gl.FRAMEBUFFER, cellFbo);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(progCell);
    gl.uniform1i(gl.getUniformLocation(progCell, "uScene"), 0);
    gl.uniform2f(gl.getUniformLocation(progCell, "uCells"), cols, rows);
    gl.uniform2f(gl.getUniformLocation(progCell, "uScenePx"), SW, SH);
    gl.uniform4fv(gl.getUniformLocation(progCell, "uA"), shapeA);
    gl.uniform4fv(gl.getUniformLocation(progCell, "uB"), shapeB);
    gl.uniform1f(gl.getUniformLocation(progCell, "uSeed"), Math.floor(t * 0.8) % 97);
    gl.uniform3fv(gl.getUniformLocation(progCell, "uBg"), bg);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, Wd, Hd);
    gl.useProgram(progDraw);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cellTex);
    gl.uniform1i(gl.getUniformLocation(progDraw, "uCell"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.uniform1i(gl.getUniformLocation(progDraw, "uAtlas"), 1);
    gl.uniform2f(gl.getUniformLocation(progDraw, "uCellPx"), cwd, chd);
    gl.uniform2f(gl.getUniformLocation(progDraw, "uCells"), cols, rows);
    gl.uniform1f(gl.getUniformLocation(progDraw, "uHd"), Hd);
    gl.uniform3fv(gl.getUniformLocation(progDraw, "uBg"), bg);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ------------------------------------------------------------ pointing
  function bayAt(e) {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / S, y = (e.clientY - r.top) / S;
    if (x < CASE.side || x > A - CASE.side) return -1;
    // A shelf owns its open space and the board beneath it.
    return bays.findIndex((b) => y >= b.y0 - 0.004 && y <= b.y1 + CASE.board);
  }

  function setHover(i) {
    if (i === hover) return;
    hover = i;
    canvas.style.cursor = i >= 0 ? "pointer" : "";
    if (opts.onHover) opts.onHover(i);
    if (running && reduceMotion) render(6);
  }

  canvas.addEventListener("mousemove", (e) => setHover(bayAt(e)));
  canvas.addEventListener("mouseleave", () => setHover(-1));
  canvas.addEventListener("click", (e) => {
    const i = bayAt(e);
    if (i >= 0 && opts.onPick) opts.onPick(i);
  });

  // ------------------------------------------------------------------ run
  let running = false, ready = false, raf = 0, last = -1e9;
  const t0 = performance.now();

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / 24) return;
    last = now;
    render((now - t0) / 1000 + 6);
  }

  function start() {
    if (running) return;
    running = true;
    ready = layout();
    if (!ready) return;
    if (reduceMotion) render(6);
    else raf = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!running) return;
      ready = layout();
      if (ready && reduceMotion) render(6);
      if (opts.onLayout) opts.onLayout();
    }, 120);
  });

  return {
    start,
    stop,
    setHover,
    bays: () => bays.map((b) => ({ top: b.y0 * S, bottom: (b.y1 + CASE.board) * S })),
  };
};
