const ExcelJS = require('exceljs');
const { db } = require('./db');
const { computeBilan } = require('./bilan');

// ---------- Import de la liste d'étudiants (Excel ou CSV) ----------
const ALIASES = {
  matricule: ['matricule', 'mat', 'numero', 'num', 'n', 'id', 'identifiant'],
  nom: ['nom', 'name', 'lastname', 'nomdefamille'],
  prenom: ['prenom', 'prenoms', 'firstname', 'givenname'],
  grp: ['groupe', 'group', 'grp', 'gr'],
  email: ['email', 'mail', 'courriel', 'emailacademique'],
};
const key = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') { if (v.text) return String(v.text).trim(); if (v.result != null) return String(v.result).trim(); if (v.richText) return v.richText.map((r) => r.text).join('').trim(); if (v.hyperlink) return String(v.hyperlink).replace('mailto:', ''); }
  return String(v).trim();
};

async function parseStudentFile(file) {
  const wb = new ExcelJS.Workbook();
  const name = (file.originalname || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    let text = file.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const delim = (first.match(/;/g) || []).length >= (first.match(/,/g) || []).length ? ';' : ',';
    const { Readable } = require('stream');
    await wb.csv.read(Readable.from([text]), { parserOptions: { delimiter: delim } });
  } else {
    await wb.xlsx.load(file.buffer);
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('Fichier vide.');
  let headerRow = null, map = {};
  ws.eachRow((row, n) => {
    if (headerRow) return;
    const m = {};
    row.eachCell((cell, c) => {
      const k = key(cellText(cell.value));
      for (const f of Object.keys(ALIASES)) if (ALIASES[f].includes(k) && !(f in m)) m[f] = c;
    });
    if (m.nom && (m.prenom || m.matricule)) { headerRow = n; map = m; }
  });
  if (!headerRow) throw new Error("En-têtes introuvables. Colonnes attendues : matricule, nom, prénom, groupe, email.");
  const out = [];
  ws.eachRow((row, n) => {
    if (n <= headerRow) return;
    const g = (f) => (map[f] ? cellText(row.getCell(map[f]).value) : '');
    const st = { matricule: g('matricule'), nom: g('nom'), prenom: g('prenom'), grp: g('grp'), email: g('email') };
    if (st.nom || st.prenom) out.push(st);
  });
  return out;
}

// ---------- Export final ----------
const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A8A' } } };
function styleHeader(row) { row.eachCell((c) => Object.assign(c, HEAD)); row.alignment = { vertical: 'middle', wrapText: true }; }

async function buildWorkbook(user, mod) {
  const bilan = computeBilan(mod.id);
  const wb = new ExcelJS.Workbook();
  wb.creator = `${user.prenom} ${user.nom}`; wb.created = new Date();
  const title = `${mod.code} - ${mod.intitule} (${mod.niveau}, ${mod.annee}) - Enseignant : ${user.prenom} ${user.nom}`;

  // 1) Bilan
  const ws1 = wb.addWorksheet('Bilan');
  ws1.addRow([title]).font = { bold: true, size: 13 };
  ws1.addRow([`Coefficients : ${mod.has_td ? `TD ${mod.coef_td} · ` : ''}${mod.has_tp ? `TP ${mod.coef_tp} · ` : ''}Examen ${mod.coef_exam}`]);
  ws1.addRow([]);
  const cols = ['Matricule', 'Nom', 'Prénom', 'Groupe', 'Absences justifiées', 'Absences non justifiées'];
  if (mod.has_td) cols.push('Note TD'); if (mod.has_tp) cols.push('Note TP'); cols.push('Note examen', 'Moyenne /20', 'Décision');
  styleHeader(ws1.addRow(cols));
  for (const s of bilan.students) {
    const r = [s.matricule, s.nom, s.prenom, s.grp, s.abs_justifiees, s.abs_non_justifiees];
    if (mod.has_td) r.push(s.notes.td ?? ''); if (mod.has_tp) r.push(s.notes.tp ?? ''); r.push(s.notes.exam ?? '', s.moyenne ?? '', s.decision);
    ws1.addRow(r);
  }
  ws1.columns.forEach((c, i) => { c.width = [14, 20, 20, 9, 14, 14, 10, 10, 10, 12, 14][i] || 12; });

  // 2) Fiche de présence récapitulative (toutes les séances)
  const ws2 = wb.addWorksheet('Présences');
  ws2.addRow([title]).font = { bold: true, size: 13 };
  ws2.addRow([]);
  const seances = bilan.seances;
  styleHeader(ws2.addRow(['Matricule', 'Nom', 'Prénom', 'Groupe', ...seances.map((x) => `${x.date} ${x.type}${x.grp ? ' ' + x.grp : ''}`), 'Total présences', 'Total absences']));
  for (const s of bilan.students) {
    let pres = 0, abs = 0;
    const cells = seances.map((x) => {
      const p = bilan.presenceMap[`${x.id}:${s.id}`];
      if (p === undefined) return '';
      if (p === 1) { pres++; return 'P'; }
      abs++; return bilan.justifMap[`${x.id}:${s.id}`] ? 'AJ' : 'A';
    });
    const row = ws2.addRow([s.matricule, s.nom, s.prenom, s.grp, ...cells, pres, abs]);
    row.eachCell((c, n) => {
      if (n > 4 && n <= 4 + seances.length) {
        c.alignment = { horizontal: 'center' };
        if (c.value === 'A') c.font = { color: { argb: 'FFC23B3B' }, bold: true };
        if (c.value === 'AJ') c.font = { color: { argb: 'FFB7791F' }, bold: true };
      }
    });
  }
  ws2.addRow([]);
  ws2.addRow(['P = présent · A = absent non justifié · AJ = absent justifié']).font = { italic: true };
  ws2.getColumn(1).width = 14; ws2.getColumn(2).width = 20; ws2.getColumn(3).width = 20; ws2.getColumn(4).width = 9;
  ws2.views = [{ state: 'frozen', xSplit: 4, ySplit: 3 }];

  // 3) Absences et justificatifs
  const ws3 = wb.addWorksheet('Absences');
  ws3.addRow([title]).font = { bold: true, size: 13 };
  ws3.addRow([]);
  styleHeader(ws3.addRow(['Date', 'Type', 'Groupe', 'Matricule', 'Nom', 'Prénom', 'Statut', 'Motif', 'Justificatif (fichier)']));
  for (const a of bilan.absences) ws3.addRow([a.date, a.type, a.grp, a.matricule, a.nom, a.prenom, a.justifie ? 'Justifiée' : 'Non justifiée', a.motif || '', a.orig_name || '']);
  [12, 8, 9, 14, 20, 20, 15, 40, 28].forEach((w, i) => { ws3.getColumn(i + 1).width = w; });

  return wb;
}

module.exports = { parseStudentFile, buildWorkbook };
