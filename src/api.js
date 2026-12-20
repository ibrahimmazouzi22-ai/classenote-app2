const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { db, DATA_DIR } = require('./db');
const { hashPassword, verifyPassword, createSession, destroySession, requireAuth } = require('./auth');
const { parseStudentFile, buildWorkbook } = require('./excel');
const { computeBilan, average, decision, notesOf } = require('./bilan');
const { scanSheet } = require('./ocr');

const UP = path.join(DATA_DIR, 'uploads');
const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });
const api = express.Router();
api.use(express.json({ limit: '1mb' }));

const wrap = (fn) => (req, res, next) => (async () => fn(req, res, next))().catch((e) => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.status ? e.message : (e.message || 'Erreur serveur.') });
});
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

// ---------- Propriété : un enseignant ne voit que ses données ----------
function ownModule(req, id) {
  const m = db.prepare('SELECT * FROM modules WHERE id = ? AND user_id = ?').get(Number(id), req.user.id);
  if (!m) throw bad('Module introuvable.', 404);
  return m;
}
function ownSeance(req, id) {
  const s = db.prepare(`SELECT x.* FROM seances x JOIN modules m ON m.id = x.module_id WHERE x.id = ? AND m.user_id = ?`).get(Number(id), req.user.id);
  if (!s) throw bad('Séance introuvable.', 404);
  return s;
}
function ownStudent(req, id) {
  const s = db.prepare(`SELECT s.* FROM students s JOIN modules m ON m.id = s.module_id WHERE s.id = ? AND m.user_id = ?`).get(Number(id), req.user.id);
  if (!s) throw bad('Étudiant introuvable.', 404);
  return s;
}
function saveUpload(file, prefix) {
  const ext = (path.extname(file.originalname || '') || '.bin').toLowerCase().replace(/[^.a-z0-9]/g, '');
  const name = `${prefix}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(UP, name), file.buffer);
  return name;
}
function sendUpload(res, name, downloadName) {
  const p = path.join(UP, path.basename(name || ''));
  if (!name || !fs.existsSync(p)) throw bad('Fichier introuvable.', 404);
  res.setHeader('Cache-Control', 'private, no-store');
  if (downloadName) res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(downloadName)}`);
  res.sendFile(p);
}

// ---------- 1. Comptes enseignants ----------
api.post('/register', wrap((req, res) => {
  const { nom, prenom, grade, email, password } = req.body;
  if (!str(nom) || !str(prenom) || !str(email)) throw bad('Nom, prénom et email sont obligatoires.');
  if (!/^\S+@\S+\.\S+$/.test(str(email))) throw bad('Email invalide.');
  if (String(password || '').length < 6) throw bad('Mot de passe : 6 caractères minimum.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(str(email))) throw bad('Cet email a déjà un compte.', 409);
  const { hash, salt } = hashPassword(password);
  const id = db.prepare('INSERT INTO users (nom, prenom, grade, email, pass_hash, salt) VALUES (?,?,?,?,?,?)')
    .run(str(nom), str(prenom), str(grade), str(email), hash, salt).lastInsertRowid;
  createSession(res, id);
  res.json(db.prepare('SELECT id, nom, prenom, grade, email FROM users WHERE id = ?').get(id));
}));
api.post('/login', wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(str(req.body.email));
  if (!u || !verifyPassword(String(req.body.password || ''), u.pass_hash, u.salt)) throw bad('Email ou mot de passe incorrect.', 401);
  createSession(res, u.id);
  res.json({ id: u.id, nom: u.nom, prenom: u.prenom, grade: u.grade, email: u.email });
}));
api.post('/logout', (req, res) => { destroySession(req, res); res.json({ ok: true }); });

api.use(requireAuth); // tout ce qui suit exige une session

api.get('/me', (req, res) => res.json(req.user));
api.put('/me', wrap((req, res) => {
  const { nom, prenom, grade, email, password, current_password } = req.body;
  if (!str(nom) || !str(prenom) || !/^\S+@\S+\.\S+$/.test(str(email))) throw bad('Nom, prénom et email valides requis.');
  const clash = db.prepare('SELECT id FROM users WHERE email = ? AND id <> ?').get(str(email), req.user.id);
  if (clash) throw bad('Cet email est déjà utilisé.', 409);
  db.prepare('UPDATE users SET nom=?, prenom=?, grade=?, email=? WHERE id=?').run(str(nom), str(prenom), str(grade), str(email), req.user.id);
  if (password) {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(current_password || ''), u.pass_hash, u.salt)) throw bad('Mot de passe actuel incorrect.', 401);
    if (String(password).length < 6) throw bad('Nouveau mot de passe : 6 caractères minimum.');
    const { hash, salt } = hashPassword(password);
    db.prepare('UPDATE users SET pass_hash=?, salt=? WHERE id=?').run(hash, salt, req.user.id);
  }
  res.json(db.prepare('SELECT id, nom, prenom, grade, email FROM users WHERE id = ?').get(req.user.id));
}));

// ---------- 2. Modules ----------
function moduleBody(b) {
  const m = { code: str(b.code, 30), intitule: str(b.intitule), niveau: str(b.niveau, 40), annee: str(b.annee, 20),
    has_cours: b.has_cours ? 1 : 0, has_td: b.has_td ? 1 : 0, has_tp: b.has_tp ? 1 : 0,
    coef_td: Number(b.coef_td) || 0, coef_tp: Number(b.coef_tp) || 0, coef_exam: Number(b.coef_exam) || 0 };
  if (!m.code || !m.intitule) throw bad('Code et intitulé obligatoires.');
  if (!m.has_cours && !m.has_td && !m.has_tp) throw bad('Cochez au moins Cours, TD ou TP.');
  if ([m.coef_td, m.coef_tp, m.coef_exam].some((c) => c < 0 || c > 20)) throw bad('Coefficients entre 0 et 20.');
  if (!m.has_td) m.coef_td = 0; if (!m.has_tp) m.coef_tp = 0;
  if (m.coef_td + m.coef_tp + m.coef_exam <= 0) throw bad('Au moins un coefficient doit être supérieur à 0.');
  return m;
}
api.get('/modules', (req, res) => res.json(db.prepare('SELECT * FROM modules WHERE user_id = ? ORDER BY annee DESC, code').all(req.user.id)));
api.post('/modules', wrap((req, res) => {
  const m = moduleBody(req.body);
  const id = db.prepare(`INSERT INTO modules (user_id, code, intitule, niveau, annee, has_cours, has_td, has_tp, coef_td, coef_tp, coef_exam)
    VALUES (@user_id, @code, @intitule, @niveau, @annee, @has_cours, @has_td, @has_tp, @coef_td, @coef_tp, @coef_exam)`).run({ ...m, user_id: req.user.id }).lastInsertRowid;
  res.json(db.prepare('SELECT * FROM modules WHERE id = ?').get(id));
}));
api.put('/modules/:id', wrap((req, res) => {
  ownModule(req, req.params.id);
  const m = moduleBody(req.body);
  db.prepare(`UPDATE modules SET code=@code, intitule=@intitule, niveau=@niveau, annee=@annee, has_cours=@has_cours, has_td=@has_td, has_tp=@has_tp,
    coef_td=@coef_td, coef_tp=@coef_tp, coef_exam=@coef_exam WHERE id=@id`).run({ ...m, id: Number(req.params.id) });
  res.json(db.prepare('SELECT * FROM modules WHERE id = ?').get(req.params.id));
}));
api.delete('/modules/:id', wrap((req, res) => {
  ownModule(req, req.params.id);
  const files = [...db.prepare(`SELECT file FROM justifs j JOIN seances x ON x.id=j.seance_id WHERE x.module_id=?`).all(req.params.id).map((r) => r.file),
    ...db.prepare('SELECT photo_file FROM seances WHERE module_id=? AND photo_file IS NOT NULL').all(req.params.id).map((r) => r.photo_file)];
  db.prepare('DELETE FROM modules WHERE id = ?').run(req.params.id);
  files.forEach((f) => fs.rmSync(path.join(UP, path.basename(f)), { force: true }));
  res.json({ ok: true });
}));

// ---------- 3. Étudiants ----------
function studentBody(b) {
  const s = { matricule: str(b.matricule, 40), nom: str(b.nom), prenom: str(b.prenom), grp: str(b.grp ?? b.groupe, 20), email: str(b.email) };
  if (!s.nom) throw bad('Le nom est obligatoire.');
  return s;
}
api.get('/modules/:id/students', wrap((req, res) => {
  ownModule(req, req.params.id);
  const q = `%${str(req.query.q).toLowerCase()}%`, grp = str(req.query.grp);
  res.json(db.prepare(`SELECT * FROM students WHERE module_id = ? AND (? = '' OR grp = ?)
    AND (lower(nom || ' ' || prenom || ' ' || matricule) LIKE ?) ORDER BY grp, nom COLLATE NOCASE, prenom COLLATE NOCASE`).all(req.params.id, grp, grp, q));
}));
api.post('/modules/:id/students', wrap((req, res) => {
  ownModule(req, req.params.id);
  const s = studentBody(req.body);
  const id = db.prepare('INSERT INTO students (module_id, matricule, nom, prenom, grp, email) VALUES (?,?,?,?,?,?)')
    .run(req.params.id, s.matricule, s.nom, s.prenom, s.grp, s.email).lastInsertRowid;
  res.json(db.prepare('SELECT * FROM students WHERE id = ?').get(id));
}));
api.put('/students/:id', wrap((req, res) => {
  ownStudent(req, req.params.id);
  const s = studentBody(req.body);
  db.prepare('UPDATE students SET matricule=?, nom=?, prenom=?, grp=?, email=? WHERE id=?').run(s.matricule, s.nom, s.prenom, s.grp, s.email, req.params.id);
  res.json(db.prepare('SELECT * FROM students WHERE id = ?').get(req.params.id));
}));
api.delete('/students/:id', wrap((req, res) => {
  ownStudent(req, req.params.id);
  const files = db.prepare('SELECT file FROM justifs WHERE student_id = ?').all(req.params.id).map((r) => r.file);
  db.prepare('DELETE FROM students WHERE id = ?').run(req.params.id);
  files.forEach((f) => fs.rmSync(path.join(UP, path.basename(f)), { force: true }));
  res.json({ ok: true });
}));
api.post('/modules/:id/students/import', memory.single('file'), wrap(async (req, res) => {
  ownModule(req, req.params.id);
  if (!req.file) throw bad('Choisissez un fichier Excel (.xlsx) ou CSV.');
  let list;
  try { list = await parseStudentFile(req.file); } catch (e) { throw bad(e.message); }
  if (!list.length) throw bad('Aucun étudiant trouvé dans le fichier.');
  const find = db.prepare('SELECT id FROM students WHERE module_id = ? AND matricule <> \'\' AND matricule = ?');
  const ins = db.prepare('INSERT INTO students (module_id, matricule, nom, prenom, grp, email) VALUES (?,?,?,?,?,?)');
  const upd = db.prepare('UPDATE students SET nom=?, prenom=?, grp=?, email=? WHERE id=?');
  let added = 0, updated = 0;
  db.transaction(() => {
    for (const raw of list) {
      const s = studentBody(raw);
      const ex = s.matricule && find.get(req.params.id, s.matricule);
      if (ex) { upd.run(s.nom, s.prenom, s.grp, s.email, ex.id); updated++; }
      else { ins.run(req.params.id, s.matricule, s.nom, s.prenom, s.grp, s.email); added++; }
    }
  })();
  res.json({ added, updated });
}));

// ---------- 4. Appel : séances, photo de la fiche, présences ----------
api.get('/modules/:id/seances', wrap((req, res) => {
  ownModule(req, req.params.id);
  res.json(db.prepare(`SELECT x.*, (SELECT COUNT(*) FROM presences p WHERE p.seance_id = x.id AND p.present = 1) AS presents,
    (SELECT COUNT(*) FROM presences p WHERE p.seance_id = x.id AND p.present = 0) AS absents
    FROM seances x WHERE module_id = ? ORDER BY date DESC, id DESC`).all(req.params.id));
}));
api.post('/modules/:id/seances', wrap((req, res) => {
  const mod = ownModule(req, req.params.id);
  const type = str(req.body.type);
  const allowed = [mod.has_cours && 'Cours', mod.has_td && 'TD', mod.has_tp && 'TP'].filter(Boolean);
  if (!allowed.includes(type)) throw bad(`Type de séance invalide pour ce module (${allowed.join(', ')}).`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(req.body.date))) throw bad('Date invalide.');
  const id = db.prepare('INSERT INTO seances (module_id, date, type, grp, intitule) VALUES (?,?,?,?,?)')
    .run(mod.id, str(req.body.date), type, str(req.body.grp, 20), str(req.body.intitule)).lastInsertRowid;
  res.json(db.prepare('SELECT * FROM seances WHERE id = ?').get(id));
}));
function seanceDetail(seance) {
  const students = db.prepare(`SELECT s.*, p.present FROM students s LEFT JOIN presences p ON p.seance_id = ? AND p.student_id = s.id
    WHERE s.module_id = ? AND (? = '' OR s.grp = ?) ORDER BY s.grp, s.nom COLLATE NOCASE, s.prenom COLLATE NOCASE`)
    .all(seance.id, seance.module_id, seance.grp, seance.grp);
  const justifs = db.prepare('SELECT id, student_id, motif, orig_name FROM justifs WHERE seance_id = ?').all(seance.id);
  const mod = db.prepare('SELECT code, intitule, niveau, annee FROM modules WHERE id = ?').get(seance.module_id);
  return { seance: { ...seance, has_photo: !!seance.photo_file }, module: mod, students, justifs };
}
api.get('/seances/:id', wrap((req, res) => res.json(seanceDetail(ownSeance(req, req.params.id)))));
api.delete('/seances/:id', wrap((req, res) => {
  const s = ownSeance(req, req.params.id);
  const files = [s.photo_file, ...db.prepare('SELECT file FROM justifs WHERE seance_id = ?').all(s.id).map((r) => r.file)].filter(Boolean);
  db.prepare('DELETE FROM seances WHERE id = ?').run(s.id);
  files.forEach((f) => fs.rmSync(path.join(UP, path.basename(f)), { force: true }));
  res.json({ ok: true });
}));
api.put('/seances/:id/presences', wrap((req, res) => {
  const s = ownSeance(req, req.params.id);
  const list = Array.isArray(req.body.presences) ? req.body.presences : [];
  const ok = new Set(db.prepare('SELECT id FROM students WHERE module_id = ?').all(s.module_id).map((r) => r.id));
  const up = db.prepare('INSERT INTO presences (seance_id, student_id, present) VALUES (?,?,?) ON CONFLICT(seance_id, student_id) DO UPDATE SET present = excluded.present');
  db.transaction(() => {
    for (const p of list) if (ok.has(Number(p.student_id))) up.run(s.id, Number(p.student_id), p.present ? 1 : 0);
    db.prepare('UPDATE seances SET saved = 1 WHERE id = ?').run(s.id);
    // une absence redevenue présence n'a plus besoin de justificatif
    db.prepare('DELETE FROM justifs WHERE seance_id = ? AND student_id IN (SELECT student_id FROM presences WHERE seance_id = ? AND present = 1)').run(s.id, s.id);
  })();
  res.json(seanceDetail(db.prepare('SELECT * FROM seances WHERE id = ?').get(s.id)));
}));
api.post('/seances/:id/scan', memory.single('photo'), wrap(async (req, res) => {
  const s = ownSeance(req, req.params.id);
  if (!req.file || !/^image\//.test(req.file.mimetype)) throw bad('Joignez la photo de la fiche (image JPG ou PNG).');
  const students = db.prepare(`SELECT id, matricule, nom, prenom, grp FROM students WHERE module_id = ? AND (? = '' OR grp = ?)`).all(s.module_id, s.grp, s.grp);
  if (!students.length) throw bad("Aucun étudiant dans cette séance : importez d'abord la liste.");
  // la photo est conservée avec la séance
  if (s.photo_file) fs.rmSync(path.join(UP, path.basename(s.photo_file)), { force: true });
  const photo = saveUpload(req.file, `fiche-${s.id}`);
  db.prepare('UPDATE seances SET photo_file = ? WHERE id = ?').run(photo, s.id);
  const out = await scanSheet(req.file.buffer, students);
  res.json(out);
}));
api.get('/seances/:id/photo', wrap((req, res) => { const s = ownSeance(req, req.params.id); sendUpload(res, s.photo_file); }));

// ---------- 5. Justificatifs (visibles uniquement par l'enseignant concerné) ----------
api.post('/seances/:id/justifs', memory.single('file'), wrap((req, res) => {
  const s = ownSeance(req, req.params.id);
  const student = ownStudent(req, req.body.student_id);
  const motif = str(req.body.motif, 500);
  if (!motif) throw bad('Indiquez le motif.');
  if (!req.file || !/^(image\/|application\/pdf)/.test(req.file.mimetype)) throw bad('Joignez une photo ou un PDF.');
  const p = db.prepare('SELECT present FROM presences WHERE seance_id = ? AND student_id = ?').get(s.id, student.id);
  if (!p || p.present !== 0) throw bad("Cet étudiant n'est pas marqué absent à cette séance (enregistrez l'appel d'abord).");
  const old = db.prepare('SELECT file FROM justifs WHERE seance_id = ? AND student_id = ?').get(s.id, student.id);
  const file = saveUpload(req.file, `justif-${s.id}-${student.id}`);
  db.prepare(`INSERT INTO justifs (seance_id, student_id, motif, file, orig_name) VALUES (?,?,?,?,?)
    ON CONFLICT(seance_id, student_id) DO UPDATE SET motif=excluded.motif, file=excluded.file, orig_name=excluded.orig_name, created_at=datetime('now')`)
    .run(s.id, student.id, motif, file, req.file.originalname || '');
  if (old) fs.rmSync(path.join(UP, path.basename(old.file)), { force: true });
  res.json({ ok: true });
}));
api.get('/justifs/:id/file', wrap((req, res) => {
  const j = db.prepare(`SELECT j.* FROM justifs j JOIN seances x ON x.id=j.seance_id JOIN modules m ON m.id=x.module_id WHERE j.id = ? AND m.user_id = ?`).get(Number(req.params.id), req.user.id);
  if (!j) throw bad('Justificatif introuvable.', 404);
  sendUpload(res, j.file, j.orig_name || undefined);
}));
api.delete('/justifs/:id', wrap((req, res) => {
  const j = db.prepare(`SELECT j.* FROM justifs j JOIN seances x ON x.id=j.seance_id JOIN modules m ON m.id=x.module_id WHERE j.id = ? AND m.user_id = ?`).get(Number(req.params.id), req.user.id);
  if (!j) throw bad('Justificatif introuvable.', 404);
  db.prepare('DELETE FROM justifs WHERE id = ?').run(j.id);
  fs.rmSync(path.join(UP, path.basename(j.file)), { force: true });
  res.json({ ok: true });
}));
api.get('/modules/:id/absences', wrap((req, res) => { ownModule(req, req.params.id); res.json(computeBilan(Number(req.params.id)).absences); }));

// ---------- 6. Notes ----------
api.get('/modules/:id/notes', wrap((req, res) => {
  const mod = ownModule(req, req.params.id);
  const grp = str(req.query.grp);
  const notes = notesOf(mod.id);
  const students = db.prepare(`SELECT * FROM students WHERE module_id = ? AND (? = '' OR grp = ?) ORDER BY grp, nom COLLATE NOCASE, prenom COLLATE NOCASE`).all(mod.id, grp, grp)
    .map((s) => { const n = notes[s.id] || {}; const a = average(mod, n); return { ...s, notes: n, moyenne: a.moyenne, decision: decision(a.moyenne, a.complet) }; });
  res.json({ module: mod, students });
}));
api.put('/modules/:id/notes', wrap((req, res) => {
  const mod = ownModule(req, req.params.id);
  const st = ownStudent(req, req.body.student_id);
  if (st.module_id !== mod.id) throw bad('Étudiant hors module.');
  const kind = str(req.body.kind);
  if (!['td', 'tp', 'exam'].includes(kind) || (kind === 'td' && !mod.has_td) || (kind === 'tp' && !mod.has_tp)) throw bad('Type de note non prévu pour ce module.');
  const raw = req.body.value;
  if (raw === null || raw === '' || raw === undefined) db.prepare('DELETE FROM notes WHERE student_id = ? AND kind = ?').run(st.id, kind);
  else {
    const v = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 20) throw bad('La note doit être comprise entre 0 et 20.');
    db.prepare('INSERT INTO notes (student_id, kind, value) VALUES (?,?,?) ON CONFLICT(student_id, kind) DO UPDATE SET value = excluded.value').run(st.id, kind, Math.round(v * 100) / 100);
  }
  const n = notesOf(mod.id)[st.id] || {};
  const a = average(mod, n);
  res.json({ notes: n, moyenne: a.moyenne, decision: decision(a.moyenne, a.complet) });
}));

// ---------- 7. Bilan + Excel ----------
api.get('/modules/:id/bilan', wrap((req, res) => {
  ownModule(req, req.params.id);
  const b = computeBilan(Number(req.params.id));
  res.json({ module: b.module, students: b.students, seances: b.seances.length, absences: b.absences.length });
}));
api.get('/modules/:id/export.xlsx', wrap(async (req, res) => {
  const mod = ownModule(req, req.params.id);
  const wb = await buildWorkbook(req.user, mod);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="ClassNote-${mod.code.replace(/[^\w-]/g, '_')}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));

api.use((req, res) => res.status(404).json({ error: 'Route inconnue.' }));
module.exports = api;
