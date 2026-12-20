// Lecture locale (sans clé API) : découpage de la photo en lignes, OCR de chaque ligne (Tesseract),
// et détection des signatures par la quantité d'encre dans la colonne de droite.
const sharp = require('sharp');
const path = require('path');
const { DATA_DIR } = require('../db');

const WIDTH = 1600;
const SIG_X = parseFloat(process.env.SIG_X || '0.60'); // début de la colonne "signature" (fraction de la largeur)
const NAME_X0 = 0.085, NAME_X1 = SIG_X;

let workerPromise = null;
async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = require('tesseract.js');
      const w = await createWorker(process.env.OCR_LANG || 'eng', 1, {
        langPath: process.env.TESSDATA_URL || 'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main',
        cachePath: path.join(DATA_DIR, 'tessdata'),
        gzip: false,
      });
      await w.setParameters({
        tessedit_pageseg_mode: '7', user_defined_dpi: '300',
        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 '-",
      });
      return w;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

/** Masque d'encre : pixel nettement plus sombre que son voisinage (ignore ombres, bois, dégradés d'éclairage). */
async function inkMask(grayBuf, w, h) {
  const blur = await sharp(grayBuf, { raw: { width: w, height: h, channels: 1 } }).blur(14).toColourspace('b-w').raw().toBuffer();
  const mask = Buffer.alloc(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = (grayBuf[i] < blur[i] * 0.86 && blur[i] - grayBuf[i] > 9) ? 1 : 0;
  return mask;
}

async function toGray(buffer, angle = 0) {
  let img = sharp(buffer).rotate(); // orientation EXIF
  if (angle) img = img.rotate(angle, { background: '#ffffff' });
  const { data, info } = await img.resize({ width: WIDTH }).grayscale().normalise().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

/** Redressement : cherche l'angle (±5°) qui rend les lignes d'écriture le plus "horizontales". */
async function bestAngle(buffer) {
  const small = await sharp(buffer).rotate().resize({ width: 500 }).grayscale().normalise().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = small.info;
  const m = await inkMask(small.data, w, h);
  const maskPng = await sharp(Buffer.from(m.map((v) => v * 255)), { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
  let best = { angle: 0, score: -1 };
  for (let a = -2.5; a <= 2.5; a += 0.5) {
    const r = await sharp(maskPng).rotate(a, { background: '#000000' }).raw().toBuffer({ resolveWithObject: true });
    const { width: rw, height: rh } = r.info;
    const x0 = Math.floor(rw * 0.05), x1 = Math.floor(rw * SIG_X * 0.85);
    const rows = [];
    for (let y = 0; y < rh; y++) {
      let s = 0;
      for (let x = x0; x < x1; x++) s += r.data[y * rw + x] > 127 ? 1 : 0;
      rows.push(s);
    }
    const mean = rows.reduce((p, c) => p + c, 0) / rows.length;
    const score = rows.reduce((p, c) => p + (c - mean) ** 2, 0) / rows.length;
    const adj = score * (1 - 0.03 * Math.abs(a)); // à qualité égale, on préfère ne pas tourner
    if (adj > best.score) best = { angle: a, score: adj };
  }
  return best.angle;
}

/**
 * Détecte les lignes de la fiche par "vallées" du profil d'encre (zone des noms),
 * puis redécoupe les bandes anormalement hautes (deux lignes collées) selon la hauteur médiane.
 */
function findBands(mask, w, h, frac = parseFloat(process.env.BAND_THR || '0.2')) {
  const x0 = Math.floor(w * NAME_X0), x1 = Math.floor(w * (NAME_X1 - 0.03));
  const proj = new Float32Array(h);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = x0; x < x1; x++) s += mask[y * w + x]; proj[y] = s; }
  const R = 4;
  const sm = Float32Array.from(proj, (_, y) => { let s = 0, n = 0; for (let k = -R; k <= R; k++) { const v = proj[y + k]; if (v !== undefined) { s += v; n++; } } return s / n; });
  const sorted = Array.from(sm).sort((a, b) => a - b);
  const ref = sorted[Math.floor(sorted.length * 0.97)] || 1; // niveau d'encre "fort"
  const thr = ref * frac;
  let raw = [], start = -1;
  for (let y = 0; y < h; y++) {
    if (sm[y] > thr && start < 0) start = y;
    if ((sm[y] <= thr || y === h - 1) && start >= 0) { if (y - start >= 12) raw.push([start, y]); start = -1; }
  }
  if (!raw.length) return { bands: [], pitch: 50 };
  const hs = raw.map((b) => b[1] - b[0]).sort((a, b) => a - b);
  const med = hs[Math.floor(hs.length * 0.5)];
  const bands = [];
  for (const [a, b] of raw) {
    const n = Math.max(1, Math.round((b - a) / (med * 1.25)));
    const step = (b - a) / n;
    for (let k = 0; k < n; k++) bands.push([Math.round(a + k * step), Math.round(a + (k + 1) * step)]);
  }
  const pitch = bands.length > 1 ? (bands[bands.length - 1][0] - bands[0][0]) / (bands.length - 1) : med;
  return { bands, pitch };
}

async function readLine(grayBuf, maskBuf, w, h, y0, y1) {
  const pad = 6;
  const top = Math.max(0, y0 - pad), hh = Math.min(h, y1 + pad) - top;
  const left = Math.floor(w * NAME_X0), ww = Math.floor(w * NAME_X1) - left;
  // encre -> noir sur blanc propre (supprime fond, ombres, plis)
  const inv = Buffer.alloc(ww * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < ww; x++) inv[y * ww + x] = maskBuf[(top + y) * w + left + x] ? 0 : 255;
  const frame = (img) => img.resize({ height: 80, fit: 'contain', background: '#ffffff' })
    .extend({ top: 24, bottom: 24, left: 30, right: 30, background: '#ffffff' }).png().toBuffer();
  const base = () => sharp(inv, { raw: { width: ww, height: hh, channels: 1 } });
  // plusieurs rendus du même trait : on garde tous les textes lus, le rapprochement choisira le meilleur
  const variants = [
    await frame(base().blur(1.1).threshold(200)),
    await frame(base().blur(0.6).threshold(170)),
    await frame(base().blur(1.8).threshold(215)),
  ];
  const worker = await getWorker();
  const texts = [];
  for (const v of variants) {
    const { data } = await worker.recognize(v);
    const t = (data.text || '').replace(/\s+/g, ' ').trim();
    if (t) texts.push(t);
  }
  return { texts, text: texts[0] || '' };
}

async function analyzeWithTesseract(buffer) {
  const angle = process.env.DESKEW != null ? parseFloat(process.env.DESKEW) : await bestAngle(buffer);
  const { data: gray, w, h } = await toGray(buffer, angle);
  const mask = await inkMask(gray, w, h);
  const { bands, pitch } = findBands(mask, w, h);

  // hauteur typique d'une ligne -> zone de signature = bande élargie à la ligne entière
  const sx0 = Math.floor(w * SIG_X), sx1 = Math.floor(w * 0.97);
  const rows = [];
  for (const [y0, y1] of bands) {
    const cy = (y0 + y1) / 2;
    const ya = Math.max(0, Math.floor(cy - pitch * 0.5)), yb = Math.min(h, Math.ceil(cy + pitch * 0.5));
    let ink = 0;
    for (let y = ya; y < yb; y++) for (let x = sx0; x < sx1; x++) ink += mask[y * w + x];
    const density = ink / ((yb - ya) * (sx1 - sx0));
    const { text, texts } = await readLine(gray, mask, w, h, y0, y1);
    rows.push({ text, texts, y: Math.round(cy), sigScore: density, signed: density > 0.012 });
  }
  return { engine: 'tesseract', rows, meta: { angle, bands: bands.length, pitch, width: w, height: h } };
}

async function closeWorker() { if (workerPromise) { const w = await workerPromise; await w.terminate(); workerPromise = null; } }

module.exports = { analyzeWithTesseract, closeWorker };
