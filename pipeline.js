// Pipeline : découpe en formes prédéfinies → transformation de chaque morceau → réassemblage.
// Pour changer le rendu, modifiez uniquement la fonction `layout` en bas de fichier.

export const MAX_SIDE = 4096; // limite mémoire (iOS plante au-delà de ~16 Mpx par canvas)

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// ---------- Chargement ----------

// Les navigateurs modernes appliquent l'orientation EXIF aux <img>, donc les photos
// de smartphone arrivent dans le bon sens.
export async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = makeCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Formes ----------
// Une forme = un chemin (Path2D, coordonnées de l'image) + sa boîte englobante entière.

export function rect(x0, y0, x1, y1) {
  [x0, y0, x1, y1] = [x0, y0, x1, y1].map(Math.round);
  const path = new Path2D();
  path.rect(x0, y0, x1 - x0, y1 - y0);
  return { path, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

export function circle(cx, cy, r) {
  const path = new Path2D();
  path.arc(cx, cy, r, 0, Math.PI * 2);
  const x = Math.floor(cx - r), y = Math.floor(cy - r);
  return { path, box: { x, y, w: Math.ceil(cx + r) - x, h: Math.ceil(cy + r) - y } };
}

// ---------- Transformations ----------
// Chaque transformation prend un canvas et renvoie un nouveau canvas de même taille.

function redraw(src, draw) {
  const c = makeCanvas(src.width, src.height);
  draw(c.getContext('2d'), src);
  return c;
}

function mapPixels(fn) {
  return (src) => redraw(src, (ctx) => {
    ctx.drawImage(src, 0, 0);
    const img = ctx.getImageData(0, 0, src.width, src.height);
    const a = img.data;
    for (let i = 0; i < a.length; i += 4) fn(a, i);
    ctx.putImageData(img, 0, 0);
  });
}

export const T = {
  flipH: (s) => redraw(s, (ctx) => { ctx.translate(s.width, 0); ctx.scale(-1, 1); ctx.drawImage(s, 0, 0); }),
  flipV: (s) => redraw(s, (ctx) => { ctx.translate(0, s.height); ctx.scale(1, -1); ctx.drawImage(s, 0, 0); }),
  rotate180: (s) => redraw(s, (ctx) => { ctx.translate(s.width, s.height); ctx.rotate(Math.PI); ctx.drawImage(s, 0, 0); }),

  // Effets pixel (plutôt que ctx.filter, mal supporté par Safari)
  grayscale: mapPixels((a, i) => {
    const y = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
    a[i] = a[i + 1] = a[i + 2] = y;
  }),
  invert: mapPixels((a, i) => { a[i] = 255 - a[i]; a[i + 1] = 255 - a[i + 1]; a[i + 2] = 255 - a[i + 2]; }),
  sepia: mapPixels((a, i) => {
    const r = a[i], g = a[i + 1], b = a[i + 2];
    a[i] = 0.393 * r + 0.769 * g + 0.189 * b;
    a[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b;
    a[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b;
  }),
  posterize: (levels = 4) => {
    const step = 255 / (levels - 1);
    return mapPixels((a, i) => {
      for (let k = 0; k < 3; k++) a[i + k] = Math.round(a[i + k] / step) * step;
    });
  },

  compose: (...fns) => (s) => fns.reduce((acc, f) => f(acc), s),
};

// ---------- Découpe / réassemblage ----------

function cut(src, shape) {
  const { x, y, w, h } = shape.box;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.translate(-x, -y);
  ctx.clip(shape.path);
  ctx.drawImage(src, 0, 0);
  return c;
}

export function process(src) {
  const out = makeCanvas(src.width, src.height);
  const ctx = out.getContext('2d');
  ctx.drawImage(src, 0, 0);

  for (const { shape, transform } of layout(src.width, src.height)) {
    // On découpe toujours depuis l'image d'origine, pas depuis le résultat intermédiaire.
    const piece = transform(cut(src, shape));
    ctx.save();
    ctx.clip(shape.path); // le morceau transformé reste dans sa forme
    ctx.drawImage(piece, shape.box.x, shape.box.y);
    ctx.restore();
  }
  return out;
}

// ---------- Formes et effets (à personnaliser) ----------
// Les morceaux sont dessinés dans l'ordre : les derniers passent au-dessus.

function layout(w, h) {
  const pieces = [];

  // 4 bandes verticales : une sur deux retournée, les autres en niveaux de gris
  const bands = 4;
  for (let i = 0; i < bands; i++) {
    pieces.push({
      shape: rect((i * w) / bands, 0, ((i + 1) * w) / bands, h),
      transform: i % 2 ? T.flipV : T.grayscale,
    });
  }

  // Un disque central tourné de 180° et en couleurs inversées
  pieces.push({
    shape: circle(w / 2, h / 2, Math.min(w, h) * 0.22),
    transform: T.compose(T.rotate180, T.invert),
  });

  return pieces;
}
