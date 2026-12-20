// Lecture par modèle de vision (Claude) : le plus fiable pour l'écriture manuscrite et les signatures.
// Actif seulement si ANTHROPIC_API_KEY est défini.
const sharp = require('sharp');

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';

async function analyzeWithClaude(buffer, students) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY manquante');

  const jpeg = await sharp(buffer).rotate().resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 }).toBuffer();

  const ref = students.slice(0, 400).map((s) => `${s.matricule || '-'} | ${s.nom} ${s.prenom} | ${s.grp || '-'}`).join('\n');
  const prompt =
`Tu lis la photo d'une fiche de présence manuscrite d'un cours universitaire (en français / Algérie).
Chaque ligne contient : un numéro, un nom et prénom (ou un matricule), parfois un groupe (G1, G2…) et une case de signature à droite.
Les écritures varient d'une ligne à l'autre (stylos de couleurs différentes, cursive, majuscules). Une signature peut être barrée, griffonnée ou en forme de paraphe : c'est quand même une signature.

Liste officielle des étudiants (matricule | nom prénom | groupe) pour t'aider à lire correctement les noms :
${ref}

Réponds UNIQUEMENT avec du JSON valide, sans texte autour, de la forme :
{"rows":[{"n":1,"text":"NOM Prénom tel que lu","matricule":"" ,"group":"G2","signed":true}]}
- "signed" = true seulement si la zone de signature de cette ligne contient de l'encre (signature, paraphe, trait). false si elle est vide.
- Ne saute aucune ligne, même illisible (mets alors ton meilleur essai dans "text").`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 4000,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
        { type: 'text', text: prompt },
      ] }],
    }),
  });
  if (!res.ok) throw new Error(`API Claude ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const text = (data.content || []).map((c) => c.text || '').join('');
  const json = JSON.parse(text.replace(/```json|```/g, '').trim());
  const rows = (json.rows || []).map((r) => ({
    text: [r.matricule, r.text, r.group].filter(Boolean).join(' '),
    signed: !!r.signed,
    sigScore: r.signed ? 1 : 0,
    n: r.n,
  }));
  return { engine: 'claude', rows };
}

module.exports = { analyzeWithClaude };
