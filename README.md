# ClassNote

Application web **installable** (téléphone et PC) pour l'enseignant : présences, justificatifs d'absence et notes de ses modules.

- **Client** : HTML/CSS/JS natif (responsive, dynamique côté client), PWA (manifest, service worker, page hors connexion, icônes).
- **Serveur** : Node.js + Express.
- **Base de données** : SQLite (fichier unique, aucune installation).
- **Fichiers** : photos de fiches, justificatifs (image/PDF), import/export Excel (`exceljs`).
- **Lecture des fiches manuscrites** : deux moteurs (voir plus bas).

## Lancer en local

```bash
npm install
npm start          # http://localhost:3000
npm test           # 30 vérifications de bout en bout (comptes, import, lecture de la fiche, justificatifs, notes, Excel)
```
Node 18 ou plus. Les données sont dans `data/` (base + fichiers envoyés).

## Correspondance avec le sujet

| Exigence | Où |
|---|---|
| 1. Comptes enseignants (nom, prénom, grade, email, mot de passe, connexion, déconnexion, profil) ; chaque enseignant ne voit que ses données ; nom sur les fiches et Excel | `src/auth.js`, `src/api.js` (contrôle de propriété à chaque route), écran *Profil* |
| 2. Modules (code, intitulé, niveau, année), Cours/TD/TP, coefficients ; module choisi depuis toutes les pages | écran *Modules*, sélecteur en haut de chaque page |
| 3. Liste des étudiants : import Excel/CSV, afficher, rechercher, filtrer par groupe, ajouter/modifier/supprimer | écran *Étudiants*, `src/excel.js` |
| 4. Appel : séance (date, type, groupe, intitulé), fiche vierge imprimable avec en-tête, **photo de la fiche remplie lue automatiquement**, correction avant enregistrement, photo conservée | écran *Appel*, `src/ocr/` |
| 5. Justificatifs : photo/PDF + motif -> absence justifiée ; visibles par l'enseignant concerné seulement | écrans *Appel* et *Absences*, `/api/justifs/:id/file` protégé |
| 6. Notes par groupe (TD, TP, examen), moyenne en direct, note hors 0-20 refusée (client **et** serveur) | écran *Notes* |
| 7. Bilan par étudiant + fichier Excel (bilan, fiche de présence récapitulative, absences avec justificatifs) | écran *Bilan*, `GET /api/modules/:id/export.xlsx` |
| 8. Installable avec icône, page adaptée hors connexion | `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html` |

## Lecture de la photo de la fiche (écritures et signatures variées)

Le principe : on ne cherche pas à « lire n'importe quel texte », on cherche **quel étudiant connu correspond à chaque ligne** de la fiche.

1. **Redressement** de la photo (inclinaison) et **masque d'encre** : seul le trait de stylo est gardé (ignore ombres, table en bois, plis, stylos de couleurs différentes).
2. **Découpage en lignes** par le profil d'encre.
3. **Nom** : chaque ligne est lue (3 rendus du trait) puis **rapprochée de la liste des étudiants** par correspondance floue (fautes de lecture, ordre NOM Prénom ou Prénom NOM, matricule). Chaque étudiant est attribué à une seule ligne.
4. **Signature** : quantité d'encre dans la colonne de droite de la ligne. Une signature barrée, griffonnée ou en paraphe compte comme signature.
5. **Présent** = nom retrouvé **et** signature. Les lignes douteuses sont **surlignées en jaune** pour que l'enseignant corrige avant d'enregistrer.

Deux moteurs, choisis automatiquement :

- **Reconnaissance avancée (recommandée)** : définir `ANTHROPIC_API_KEY` (voir `.env.example`). Un modèle de vision lit la photo (écriture manuscrite, stylos de couleurs, signatures) et le même rapprochement avec la liste est appliqué. Si l'appel échoue, l'application bascule sur la lecture locale. *Ce moteur n'a pas pu être testé ici (pas de clé) : à essayer avec votre clé.*
- **Lecture locale** (par défaut, sans clé, gratuite) : Tesseract. Testée sur la fiche d'exemple (`sample/fiche-presence-exemple.jpg`) : environ 15 noms sur 24 retrouvés, signatures effacées correctement vues comme absences. L'écriture cursive reste difficile : **relisez toujours** avant d'enregistrer. Au premier lancement, les données de langue (~4 Mo) sont téléchargées depuis GitHub (internet requis une fois).

Conseils de photo : fiche à plat, bien éclairée, sans ombre, signatures dans la colonne de droite, une ligne par étudiant.

## Mettre en ligne

**Render / Railway / Fly.io (Docker)** : le `Dockerfile` est fourni. Il faut un **disque persistant** monté sur `/data` (sinon la base est perdue à chaque redémarrage). `render.yaml` décrit la configuration pour Render.
Variables : `ANTHROPIC_API_KEY` (facultatif), `PORT`.

**Serveur personnel (VPS)** : `npm ci --omit=dev && NODE_ENV=production node server.js`, derrière un proxy HTTPS (Caddy ou nginx). L'installation sur téléphone et le service worker exigent **HTTPS** (sauf `localhost`).

## Installer sur téléphone / PC

Ouvrir l'adresse en ligne dans Chrome ou Edge, puis *Installer l'application*. Sur iPhone : Safari, Partager, *Sur l'écran d'accueil*.

## Sécurité

Mots de passe hachés (scrypt + sel), sessions par cookie `HttpOnly`, requêtes SQL paramétrées, chaque ressource vérifiée par propriétaire, justificatifs servis seulement au propriétaire (jamais mis en cache).

## Structure

```
server.js            point d'entrée
src/db.js            schéma SQLite
src/auth.js          comptes, sessions
src/api.js           routes API
src/bilan.js         moyennes, décisions, absences
src/excel.js         import de la liste, export final
src/ocr/             lecture des fiches (match.js, tesseract.js, vision.js, index.js)
public/              interface PWA
sample/              liste d'étudiants et photos de fiche d'exemple
test/run-tests.js    tests de bout en bout
```
