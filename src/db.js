// Base de données SQLite (fichier unique) + schéma
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const db = new Database(process.env.DB_FILE || path.join(DATA_DIR, 'classenote.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL, prenom TEXT NOT NULL, grade TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS modules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL, intitule TEXT NOT NULL, niveau TEXT NOT NULL DEFAULT '',
  annee TEXT NOT NULL DEFAULT '',
  has_cours INTEGER NOT NULL DEFAULT 1, has_td INTEGER NOT NULL DEFAULT 0, has_tp INTEGER NOT NULL DEFAULT 0,
  coef_td REAL NOT NULL DEFAULT 0, coef_tp REAL NOT NULL DEFAULT 0, coef_exam REAL NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  matricule TEXT NOT NULL DEFAULT '', nom TEXT NOT NULL, prenom TEXT NOT NULL DEFAULT '',
  grp TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_students_module ON students(module_id);
CREATE TABLE IF NOT EXISTS seances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
  date TEXT NOT NULL, type TEXT NOT NULL, grp TEXT NOT NULL DEFAULT '', intitule TEXT NOT NULL DEFAULT '',
  photo_file TEXT, saved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS presences (
  seance_id INTEGER NOT NULL REFERENCES seances(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  present INTEGER NOT NULL,
  PRIMARY KEY (seance_id, student_id)
);
CREATE TABLE IF NOT EXISTS justifs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  seance_id INTEGER NOT NULL REFERENCES seances(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  motif TEXT NOT NULL, file TEXT NOT NULL, orig_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (seance_id, student_id)
);
CREATE TABLE IF NOT EXISTS notes (
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('td','tp','exam')),
  value REAL NOT NULL CHECK (value >= 0 AND value <= 20),
  PRIMARY KEY (student_id, kind)
);
`);

module.exports = { db, DATA_DIR };
