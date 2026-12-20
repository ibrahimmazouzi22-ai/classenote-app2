const { db } = require('./db');

const round2 = (n) => Math.round(n * 100) / 100;

/** Moyenne pondérée selon les coefficients du module. Retourne {moyenne, complet}. */
function average(mod, notes) {
  const parts = [];
  if (mod.has_td) parts.push(['td', mod.coef_td]);
  if (mod.has_tp) parts.push(['tp', mod.coef_tp]);
  parts.push(['exam', mod.coef_exam]);
  let num = 0, den = 0, complet = true;
  for (const [k, coef] of parts) {
    if (!(coef > 0)) continue;
    if (notes[k] == null) { complet = false; continue; }
    num += notes[k] * coef; den += coef;
  }
  return { moyenne: den > 0 ? round2(num / den) : null, complet: complet && den > 0 };
}

function decision(moyenne, complet) {
  if (moyenne == null) return 'Aucune note';
  if (!complet) return 'Incomplet';
  return moyenne >= 10 ? 'Admis' : 'Ajourné';
}

function notesOf(moduleId) {
  const map = {};
  db.prepare('SELECT n.student_id, n.kind, n.value FROM notes n JOIN students s ON s.id = n.student_id WHERE s.module_id = ?')
    .all(moduleId).forEach((r) => { (map[r.student_id] ||= {})[r.kind] = r.value; });
  return map;
}

function computeBilan(moduleId) {
  const mod = db.prepare('SELECT * FROM modules WHERE id = ?').get(moduleId);
  const students = db.prepare('SELECT * FROM students WHERE module_id = ? ORDER BY grp, nom COLLATE NOCASE, prenom COLLATE NOCASE').all(moduleId);
  const seances = db.prepare('SELECT * FROM seances WHERE module_id = ? AND saved = 1 ORDER BY date, id').all(moduleId);
  const presenceMap = {}, justifMap = {};
  db.prepare(`SELECT p.seance_id, p.student_id, p.present FROM presences p JOIN seances x ON x.id = p.seance_id WHERE x.module_id = ?`)
    .all(moduleId).forEach((r) => { presenceMap[`${r.seance_id}:${r.student_id}`] = r.present; });
  const justifs = db.prepare(`SELECT j.* FROM justifs j JOIN seances x ON x.id = j.seance_id WHERE x.module_id = ?`).all(moduleId);
  justifs.forEach((j) => { justifMap[`${j.seance_id}:${j.student_id}`] = j; });
  const notes = notesOf(moduleId);
  const sById = Object.fromEntries(students.map((s) => [s.id, s]));

  const absences = [];
  for (const x of seances) for (const s of students) {
    if (presenceMap[`${x.id}:${s.id}`] === 0) {
      const j = justifMap[`${x.id}:${s.id}`];
      absences.push({ seance_id: x.id, student_id: s.id, date: x.date, type: x.type, grp: x.grp, matricule: s.matricule, nom: s.nom, prenom: s.prenom,
        justifie: !!j, justif_id: j ? j.id : null, motif: j ? j.motif : '', orig_name: j ? j.orig_name : '' });
    }
  }
  const rows = students.map((s) => {
    const mine = absences.filter((a) => a.student_id === s.id);
    const n = notes[s.id] || {};
    const { moyenne, complet } = average(mod, n);
    return { ...s, notes: n, abs_justifiees: mine.filter((a) => a.justifie).length, abs_non_justifiees: mine.filter((a) => !a.justifie).length,
      moyenne, decision: decision(moyenne, complet) };
  });
  absences.sort((a, b) => b.date.localeCompare(a.date) || a.nom.localeCompare(b.nom));
  return { module: mod, students: rows, seances, absences, presenceMap, justifMap };
}

module.exports = { computeBilan, average, decision, notesOf };
