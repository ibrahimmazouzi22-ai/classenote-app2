// Point d'entrée : photo de la fiche remplie -> proposition de présence pour chaque étudiant
const { assign } = require('./match');

async function scanSheet(buffer, students) {
  const wanted = (process.env.OCR_ENGINE || 'auto').toLowerCase();
  const warnings = [];
  let out = null;

  if ((wanted === 'auto' && process.env.ANTHROPIC_API_KEY) || wanted === 'claude') {
    try { out = await require('./vision').analyzeWithClaude(buffer, students); }
    catch (e) { warnings.push(`Lecture par vision indisponible (${e.message}). Lecture locale utilisée.`); }
  }
  if (!out) out = await require('./tesseract').analyzeWithTesseract(buffer);

  const { byStudent, unmatched } = assign(out.rows, students, out.engine === 'claude' ? 0.55 : 0.38);

  const results = students.map((st) => {
    const m = byStudent.get(st.id);
    if (!m) return { student_id: st.id, present: false, status: 'check', confidence: 0.2, matched_text: '', signed: false, reason: 'Non retrouvé sur la fiche' };
    const signed = m.row.signed;
    const sig = signed ? Math.min(1, 0.6 + (m.row.sigScore > 0.03 || m.row.sigScore === 1 ? 0.4 : 0.15)) : 0.8;
    const confidence = Math.round(Math.min(m.score, 1) * sig * 100) / 100;
    return {
      student_id: st.id, present: signed, signed,
      status: m.score >= (out.engine === 'claude' ? 0.7 : 0.5) && (signed || m.score >= 0.6) ? 'ok' : 'check', confidence,
      matched_text: m.text || m.row.text,
      reason: signed ? 'Signature détectée' : 'Ligne trouvée sans signature',
    };
  });

  const found = byStudent.size;
  if (found < Math.max(1, Math.floor(students.length * 0.4))) {
    warnings.push('Peu de noms reconnus : photo floue, trop inclinée ou fiche très différente de la liste. Vérifiez chaque ligne ou refaites la photo (à plat, bien éclairée, sans ombre).');
  }
  return { engine: out.engine, rows: out.rows.length, matched: found, results, unmatched: unmatched.map((r) => r.text).filter(Boolean), warnings, meta: out.meta || null };
}

module.exports = { scanSheet };
