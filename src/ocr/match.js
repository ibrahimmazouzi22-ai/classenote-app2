// Rapprochement flou entre le texte lu sur la fiche (écriture manuscrite, donc bruitée)
// et la liste officielle des étudiants. C'est ce qui rend la lecture robuste :
// on ne cherche pas à "lire" n'importe quoi, on cherche quel étudiant connu ressemble le plus à chaque ligne.

function norm(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function lev(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
const sim = (a, b) => (a || b ? 1 - lev(a, b) / Math.max(a.length, b.length) : 0);

// Confusions fréquentes de l'OCR sur de l'écriture manuscrite : on les rend "voisines"
const CONFUSION = { '0': 'o', '1': 'l', '5': 's', '8': 'b', '6': 'g', '2': 'z' };
function fold(s) {
  return s.replace(/[0-9]/g, (d) => CONFUSION[d] || d);
}

function studentTokens(st) {
  return norm(`${st.nom} ${st.prenom}`).split(' ').filter((t) => t.length >= 2);
}

/** Score 0..1 d'une ligne lue par rapport à un étudiant. */
function scoreRow(rowText, st) {
  const raw = String(rowText || '');
  // 1) matricule : correspondance exacte, très fiable
  const mat = String(st.matricule || '').replace(/\D/g, '');
  if (mat.length >= 4 && raw.replace(/\D/g, '').includes(mat)) return 1;

  const rowNorm = norm(fold(norm(raw)));
  const rowTokens = rowNorm.split(' ').filter((t) => t.length >= 2);
  if (!rowTokens.length) return 0;
  const toks = studentTokens(st);
  if (!toks.length) return 0;

  // 2) couverture pondérée des mots de l'étudiant par les mots de la ligne
  let num = 0, den = 0;
  for (const t of toks) {
    let best = 0;
    for (const r of rowTokens) best = Math.max(best, sim(t, r), r.includes(t) && t.length > 3 ? 0.95 : 0);
    // petit mot (ex. "el") : peu fiable, poids réduit
    const w = Math.min(t.length, 8);
    num += w * (best >= 0.5 ? best : best * 0.4);
    den += w;
  }
  const coverage = num / den;

  // 3) ressemblance de la chaîne entière, dans les deux ordres (NOM Prénom / Prénom NOM)
  const a = norm(`${st.nom} ${st.prenom}`).replace(/ /g, '');
  const b = norm(`${st.prenom} ${st.nom}`).replace(/ /g, '');
  const r = rowNorm.replace(/ /g, '');
  const full = Math.max(sim(a, r), sim(b, r));
  return Math.max(coverage, full * 0.95);
}

/**
 * Affectation gloutonne : chaque ligne de la fiche est attribuée à au plus un étudiant,
 * en commençant par les meilleurs scores.
 * rows: [{text, signed, sigScore?}]  students: [{id, nom, prenom, matricule}]
 */
function assign(rows, students, threshold = 0.5) {
  const pairs = [];
  rows.forEach((row, ri) => students.forEach((st) => {
    // plusieurs lectures possibles de la même ligne : on garde la plus ressemblante
    let s = 0, bestText = row.text;
    for (const t of (row.texts && row.texts.length ? row.texts : [row.text])) {
      const v = scoreRow(t, st);
      if (v > s) { s = v; bestText = t; }
    }
    if (s >= threshold) pairs.push({ ri, sid: st.id, s, bestText });
  }));
  pairs.sort((x, y) => y.s - x.s);
  const rowTaken = new Set(), stTaken = new Set(), byStudent = new Map();
  for (const p of pairs) {
    if (rowTaken.has(p.ri) || stTaken.has(p.sid)) continue;
    rowTaken.add(p.ri); stTaken.add(p.sid);
    byStudent.set(p.sid, { row: rows[p.ri], rowIndex: p.ri, score: p.s, text: p.bestText });
  }
  const unmatched = rows.filter((_, i) => !rowTaken.has(i));
  return { byStudent, unmatched };
}

module.exports = { norm, lev, sim, scoreRow, assign };
