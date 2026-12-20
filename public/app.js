/* ClassNote - interface (JavaScript natif, sans dépendance) */
'use strict';

// ---------- Utilitaires ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

const ICON = {
  logo: '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="#fff" stroke="none"/><path d="M7 9h6M7 13h5" stroke="#9aa7d4"/><path d="m13.5 14.5 2 2.2 4-6.2" stroke="#1e7a56" stroke-width="2.6"/></svg>',
  appel: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
  etu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .6 3.2 2.3 3.5 5.2"/></svg>',
  abs: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  notes: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  bilan: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18"/></svg>',
  menu: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
};

const S = { user: null, modules: [], moduleId: Number(localStorage.getItem('cn_module')) || null, students: null, pending: null };
const curModule = () => S.modules.find((m) => m.id === S.moduleId) || null;

async function api(method, url, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['content-type'] = 'application/json'; opts.body = JSON.stringify(body); }
  let res;
  try { res = await fetch('/api' + url, opts); }
  catch { setOffline(true); throw new Error('Pas de connexion internet.'); }
  setOffline(false);
  let data = null;
  try { data = await res.json(); } catch { /* corps vide */ }
  if (res.status === 401 && !url.startsWith('/login') && !url.startsWith('/register')) { S.user = null; location.hash = '#/login'; throw new Error('Session expirée. Reconnectez-vous.'); }
  if (!res.ok) throw new Error((data && data.error) || `Erreur ${res.status}`);
  return data;
}
function setOffline(off) { $('#offline-banner').hidden = !off; }
window.addEventListener('offline', () => setOffline(true));
window.addEventListener('online', () => setOffline(false));

function toast(msg, isErr) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : ''); t.textContent = msg;
  $('#toasts').append(t); setTimeout(() => t.remove(), isErr ? 5500 : 2800);
}
function modal(html, onMount) {
  const d = $('#modal');
  d.innerHTML = `<div class="dlg">${html}</div>`;
  d.showModal();
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); }, { once: true });
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  if (onMount) onMount(d);
  return d;
}
const closeModal = () => { const d = $('#modal'); if (d.open) d.close(); };
const busy = (btn, on, label) => { if (!btn) return; if (on) { btn.dataset.l = btn.innerHTML; btn.innerHTML = `<span class="spin"></span> ${label || ''}`; btn.disabled = true; } else { btn.innerHTML = btn.dataset.l; btn.disabled = false; } };

// ---------- Routage ----------
const ROUTES = {
  login: viewAuth, appel: viewAppel, seance: viewSeance, etudiants: viewEtudiants, absences: viewAbsences,
  notes: viewNotes, bilan: viewBilan, modules: () => viewModules(false), profil: viewProfil,
};
async function route() {
  const [name, arg] = (location.hash.replace(/^#\//, '') || 'appel').split('/');
  if (!S.user) {
    try { S.user = await api('GET', '/me'); } catch { S.user = null; }
  }
  if (!S.user) { if (name !== 'login') { location.hash = '#/login'; return; } return viewAuth(); }
  if (name === 'login') { location.hash = '#/appel'; return; }
  if (!S.modules.length || !S.loaded) await loadModules();
  const view = ROUTES[name] || viewAppel;
  const needsModule = !['modules', 'profil'].includes(name);
  if (needsModule && !curModule()) return viewModules(true);
  shell(name === 'seance' ? 'appel' : name, '<main id="view"><p class="boot">Chargement…</p></main>');
  try { await view($('#view'), arg); } catch (e) { $('#view').innerHTML = `<div class="card empty"><strong>Impossible d'afficher cette page</strong>${esc(e.message)}</div>`; }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

async function loadModules() {
  S.modules = await api('GET', '/modules'); S.loaded = true;
  if (!curModule() && S.modules.length) S.moduleId = S.modules[0].id;
  localStorage.setItem('cn_module', S.moduleId || '');
}
function shell(active, inner) {
  const nav = [['appel', 'Appel', ICON.appel], ['etudiants', 'Étudiants', ICON.etu], ['absences', 'Absences', ICON.abs], ['notes', 'Notes', ICON.notes], ['bilan', 'Bilan', ICON.bilan]];
  $('#app').innerHTML = `
  <header class="top">
    <a class="brand" href="#/appel">${ICON.logo} ClassNote</a>
    <select class="module-pick" id="module-pick" aria-label="Module de travail">
      ${S.modules.map((m) => `<option value="${m.id}" ${m.id === S.moduleId ? 'selected' : ''}>${esc(m.code)} · ${esc(m.intitule)}</option>`).join('')}
      <option value="new">+ Gérer les modules…</option>
    </select>
    <button class="icon-btn" id="menu-btn" aria-label="Menu du compte">${ICON.menu}</button>
  </header>
  <nav class="nav" aria-label="Navigation">${nav.map(([k, l, i]) => `<a href="#/${k}" ${active === k ? 'aria-current="page"' : ''}>${i}<span>${l}</span></a>`).join('')}</nav>
  ${inner}`;
  $('#module-pick').onchange = (e) => {
    if (e.target.value === 'new') { location.hash = '#/modules'; return; }
    S.moduleId = Number(e.target.value); localStorage.setItem('cn_module', S.moduleId); S.students = null;
    location.hash.startsWith('#/seance') ? (location.hash = '#/appel') : route();
  };
  $('#menu-btn').onclick = () => modal(`
    <div class="dlg-head"><h2>${esc(S.user.prenom)} ${esc(S.user.nom)}</h2><button class="btn small" data-close>Fermer</button></div>
    <p class="muted">${esc(S.user.grade)} · ${esc(S.user.email)}</p>
    <a class="btn" href="#/modules" data-close>Mes modules</a>
    <a class="btn" href="#/profil" data-close>Mon profil</a>
    <button class="btn danger" id="logout">Se déconnecter</button>`, (d) => {
    $('#logout', d).onclick = async () => { await api('POST', '/logout'); S.user = null; S.modules = []; S.loaded = false; closeModal(); location.hash = '#/login'; };
    d.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeModal));
  });
}
async function students(grp = '') {
  const list = await api('GET', `/modules/${S.moduleId}/students` + (grp ? `?grp=${encodeURIComponent(grp)}` : ''));
  return list;
}
const groupsOf = (list) => [...new Set(list.map((s) => s.grp).filter(Boolean))].sort();

// ---------- 1. Connexion / compte ----------
function viewAuth() {
  let mode = 'login';
  const draw = () => {
    $('#app').innerHTML = `
    <div class="auth"><div class="card auth-card">
      <div class="logo">${ICON.logo.replace('width="30" height="30"', 'width="38" height="38"')}</div>
      <h1>ClassNote</h1><p class="muted">Présences, justificatifs et notes de vos modules.</p>
      <div class="tabs" role="tablist">
        <button role="tab" aria-selected="${mode === 'login'}" data-m="login">Se connecter</button>
        <button role="tab" aria-selected="${mode === 'register'}" data-m="register">Créer un compte</button>
      </div>
      <form class="form" id="af" novalidate>
        ${mode === 'register' ? `<div class="cols"><label class="f">Nom<input name="nom" autocomplete="family-name" required></label>
          <label class="f">Prénom<input name="prenom" autocomplete="given-name" required></label></div>
          <label class="f">Grade<input name="grade" placeholder="Ex. Maître de conférences B"></label>` : ''}
        <label class="f">Email<input name="email" type="email" autocomplete="email" required></label>
        <label class="f">Mot de passe<input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" minlength="6" required></label>
        <div class="err" id="aerr" role="alert"></div>
        <button class="btn primary" type="submit">${mode === 'login' ? 'Se connecter' : 'Créer mon compte'}</button>
      </form>
    </div></div>`;
    document.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { mode = b.dataset.m; draw(); }));
    $('#af').onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      try { S.user = await api('POST', mode === 'login' ? '/login' : '/register', body); S.loaded = false; location.hash = '#/appel'; route(); }
      catch (err) { $('#aerr').textContent = err.message; }
    };
  };
  draw();
}
async function viewProfil(el) {
  const u = S.user;
  el.innerHTML = `<div class="page-head"><h1>Mon profil</h1></div>
  <form class="card form" id="pf" style="max-width:520px">
    <div class="cols"><label class="f">Nom<input name="nom" value="${esc(u.nom)}" required></label><label class="f">Prénom<input name="prenom" value="${esc(u.prenom)}" required></label></div>
    <label class="f">Grade<input name="grade" value="${esc(u.grade)}"></label>
    <label class="f">Email<input name="email" type="email" value="${esc(u.email)}" required></label>
    <h3>Changer de mot de passe <span class="muted">(facultatif)</span></h3>
    <label class="f">Mot de passe actuel<input name="current_password" type="password" autocomplete="current-password"></label>
    <label class="f">Nouveau mot de passe<input name="password" type="password" autocomplete="new-password" minlength="6"></label>
    <p class="muted">Votre nom figure sur les fiches de présence et les fichiers Excel.</p>
    <div class="err" id="perr" role="alert"></div>
    <button class="btn primary">Enregistrer</button></form>`;
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try { S.user = await api('PUT', '/me', Object.fromEntries(new FormData(e.target))); toast('Profil enregistré'); e.target.password.value = ''; e.target.current_password.value = ''; }
    catch (err) { $('#perr').textContent = err.message; }
  };
}

// ---------- 2. Modules ----------
function viewModules(first) {
  const el = first ? $('#app') : $('#view');
  const draw = () => {
    const html = `${first ? `<header class="top"><a class="brand" href="#/appel">${ICON.logo} ClassNote</a><button class="icon-btn" id="lo" aria-label="Se déconnecter">⎋</button></header><main>` : ''}
    <div class="page-head"><h1>Mes modules</h1><button class="btn primary" id="new-mod">Ajouter un module</button></div>
    ${S.modules.length ? `<div class="stack">${S.modules.map((m) => `
      <article class="card row" style="justify-content:space-between">
        <div><b>${esc(m.code)} · ${esc(m.intitule)}</b><div class="muted">${esc(m.niveau)} · ${esc(m.annee)}</div>
          <div class="row" style="margin-top:6px">${m.has_cours ? '<span class="badge">Cours</span>' : ''}${m.has_td ? `<span class="badge">TD coef ${m.coef_td}</span>` : ''}${m.has_tp ? `<span class="badge">TP coef ${m.coef_tp}</span>` : ''}<span class="badge">Examen coef ${m.coef_exam}</span></div></div>
        <div class="row">${m.id === S.moduleId ? '<span class="badge green">Module actif</span>' : `<button class="btn small" data-use="${m.id}">Travailler sur ce module</button>`}
          <button class="btn small" data-edit="${m.id}">Modifier</button><button class="btn small danger" data-del="${m.id}">Supprimer</button></div>
      </article>`).join('')}</div>`
      : `<div class="card empty"><strong>Aucun module pour l'instant</strong>Créez votre premier module : code, intitulé, niveau, année et types de séances.</div>`}${first ? '</main>' : ''}`;
    el.innerHTML = html;
    if (first) $('#lo').onclick = async () => { await api('POST', '/logout'); S.user = null; location.hash = '#/login'; route(); };
    $('#new-mod').onclick = () => moduleForm();
    el.querySelectorAll('[data-use]').forEach((b) => (b.onclick = () => { S.moduleId = Number(b.dataset.use); localStorage.setItem('cn_module', S.moduleId); S.students = null; location.hash = '#/appel'; route(); }));
    el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => moduleForm(S.modules.find((m) => m.id === Number(b.dataset.edit)))));
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
      const m = S.modules.find((x) => x.id === Number(b.dataset.del));
      if (!confirm(`Supprimer le module ${m.code} avec ses étudiants, séances, justificatifs et notes ? Cette action est définitive.`)) return;
      try { await api('DELETE', `/modules/${m.id}`); await loadModules(); toast('Module supprimé'); first ? route() : draw(); } catch (e) { toast(e.message, true); }
    }));
  };
  function moduleForm(m) {
    const v = m || { code: '', intitule: '', niveau: '', annee: `${new Date().getFullYear()}/${new Date().getFullYear() + 1}`, has_cours: 1, has_td: 0, has_tp: 0, coef_td: 1, coef_tp: 1, coef_exam: 2 };
    modal(`<div class="dlg-head"><h2>${m ? 'Modifier le module' : 'Nouveau module'}</h2><button class="btn small" data-close>Fermer</button></div>
    <form class="form" id="mf">
      <div class="cols"><label class="f">Code<input name="code" value="${esc(v.code)}" required placeholder="PHP"></label><label class="f">Niveau<input name="niveau" value="${esc(v.niveau)}" placeholder="L3"></label></div>
      <label class="f">Intitulé<input name="intitule" value="${esc(v.intitule)}" required></label>
      <label class="f">Année universitaire<input name="annee" value="${esc(v.annee)}" placeholder="2026/2027"></label>
      <fieldset class="card"><legend><b>Ce module comporte</b></legend>
        <div class="row" style="gap:18px">
          <label class="check"><input type="checkbox" name="has_cours" ${v.has_cours ? 'checked' : ''}> Cours</label>
          <label class="check"><input type="checkbox" name="has_td" ${v.has_td ? 'checked' : ''}> TD</label>
          <label class="check"><input type="checkbox" name="has_tp" ${v.has_tp ? 'checked' : ''}> TP</label></div></fieldset>
      <fieldset class="card"><legend><b>Coefficients de la moyenne</b></legend>
        <div class="cols"><label class="f">TD<input name="coef_td" type="number" min="0" max="20" step="0.5" value="${v.coef_td}"></label>
        <label class="f">TP<input name="coef_tp" type="number" min="0" max="20" step="0.5" value="${v.coef_tp}"></label>
        <label class="f">Examen<input name="coef_exam" type="number" min="0" max="20" step="0.5" value="${v.coef_exam}"></label></div></fieldset>
      <div class="err" id="merr" role="alert"></div><button class="btn primary">Enregistrer</button></form>`, (d) => {
      $('#mf', d).onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target, body = { code: f.code.value, intitule: f.intitule.value, niveau: f.niveau.value, annee: f.annee.value,
          has_cours: f.has_cours.checked, has_td: f.has_td.checked, has_tp: f.has_tp.checked, coef_td: f.coef_td.value, coef_tp: f.coef_tp.value, coef_exam: f.coef_exam.value };
        try {
          const saved = m ? await api('PUT', `/modules/${m.id}`, body) : await api('POST', '/modules', body);
          await loadModules(); if (!m) { S.moduleId = saved.id; localStorage.setItem('cn_module', saved.id); }
          closeModal(); toast('Module enregistré'); first || !m ? route() : draw();
        } catch (err) { $('#merr', d).textContent = err.message; }
      };
    });
  }
  draw();
}

// ---------- 3. Étudiants ----------
async function viewEtudiants(el) {
  const mod = curModule();
  let list = await students();
  let q = '', grp = '';
  const draw = () => {
    const shown = list.filter((s) => (!grp || s.grp === grp) && `${s.nom} ${s.prenom} ${s.matricule}`.toLowerCase().includes(q.toLowerCase()));
    $('#st-body').innerHTML = shown.length ? shown.map((s) => `<tr><td>${esc(s.matricule)}</td><td><b>${esc(s.nom)}</b></td><td>${esc(s.prenom)}</td><td>${esc(s.grp)}</td><td>${esc(s.email)}</td>
      <td class="row" style="flex-wrap:nowrap"><button class="btn small" data-e="${s.id}">Modifier</button><button class="btn small danger" data-d="${s.id}">Supprimer</button></td></tr>`).join('')
      : `<tr><td colspan="6"><div class="empty"><strong>${list.length ? 'Aucun résultat' : 'Aucun étudiant'}</strong>${list.length ? 'Essayez un autre nom ou groupe.' : 'Importez un fichier Excel/CSV ou ajoutez un étudiant.'}</div></td></tr>`;
    $('#st-count').textContent = `${shown.length} étudiant${shown.length > 1 ? 's' : ''}`;
    $('#st-body').querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => form(list.find((s) => s.id === Number(b.dataset.e)))));
    $('#st-body').querySelectorAll('[data-d]').forEach((b) => (b.onclick = async () => {
      const s = list.find((x) => x.id === Number(b.dataset.d));
      if (!confirm(`Supprimer ${s.nom} ${s.prenom} (présences, justificatifs et notes compris) ?`)) return;
      try { await api('DELETE', `/students/${s.id}`); list = await students(); draw(); toast('Étudiant supprimé'); } catch (e) { toast(e.message, true); }
    }));
  };
  function form(s) {
    const v = s || { matricule: '', nom: '', prenom: '', grp: '', email: '' };
    modal(`<div class="dlg-head"><h2>${s ? 'Modifier' : 'Ajouter'} un étudiant</h2><button class="btn small" data-close>Fermer</button></div>
    <form class="form" id="sf"><label class="f">Matricule<input name="matricule" value="${esc(v.matricule)}"></label>
      <div class="cols"><label class="f">Nom<input name="nom" value="${esc(v.nom)}" required></label><label class="f">Prénom<input name="prenom" value="${esc(v.prenom)}"></label></div>
      <div class="cols"><label class="f">Groupe<input name="grp" value="${esc(v.grp)}" placeholder="G1"></label><label class="f">Email<input name="email" type="email" value="${esc(v.email)}"></label></div>
      <div class="err" id="serr" role="alert"></div><button class="btn primary">Enregistrer</button></form>`, (d) => {
      $('#sf', d).onsubmit = async (e) => {
        e.preventDefault();
        const body = Object.fromEntries(new FormData(e.target));
        try { s ? await api('PUT', `/students/${s.id}`, body) : await api('POST', `/modules/${mod.id}/students`, body); list = await students(); closeModal(); fill(); draw(); toast('Étudiant enregistré'); }
        catch (err) { $('#serr', d).textContent = err.message; }
      };
    });
  }
  const fill = () => { $('#grp-f').innerHTML = '<option value="">Tous les groupes</option>' + groupsOf(list).map((g) => `<option ${g === grp ? 'selected' : ''}>${esc(g)}</option>`).join(''); };
  el.innerHTML = `<div class="page-head"><h1>Étudiants</h1>
    <label class="btn"><input type="file" id="imp" accept=".xlsx,.csv,.txt" hidden>Importer Excel / CSV</label><button class="btn primary" id="add-st">Ajouter</button></div>
    <p class="muted" style="margin:-6px 0 12px">Colonnes attendues : matricule, nom, prénom, groupe, email. Un nouvel import met à jour les étudiants existants (même matricule).</p>
    <div class="row" style="margin-bottom:12px"><input class="field" id="q" type="search" placeholder="Rechercher un nom ou un matricule" style="flex:1;min-width:200px" aria-label="Rechercher">
      <select class="field" id="grp-f" style="width:auto" aria-label="Filtrer par groupe"></select><span class="muted" id="st-count"></span></div>
    <div class="table-wrap"><table><thead><tr><th>Matricule</th><th>Nom</th><th>Prénom</th><th>Groupe</th><th>Email</th><th></th></tr></thead><tbody id="st-body"></tbody></table></div>`;
  fill(); draw();
  $('#q').oninput = (e) => { q = e.target.value; draw(); };
  $('#grp-f').onchange = (e) => { grp = e.target.value; draw(); };
  $('#add-st').onclick = () => form();
  $('#imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api('POST', `/modules/${mod.id}/students/import`, fd); toast(`${r.added} ajouté(s), ${r.updated} mis à jour`); list = await students(); fill(); draw(); }
    catch (err) { toast(err.message, true); }
    e.target.value = '';
  };
}

// ---------- 4. Appel ----------
async function viewAppel(el) {
  const mod = curModule();
  const [seances, list] = await Promise.all([api('GET', `/modules/${mod.id}/seances`), students()]);
  const types = [mod.has_cours && 'Cours', mod.has_td && 'TD', mod.has_tp && 'TP'].filter(Boolean);
  el.innerHTML = `<div class="page-head"><h1>Appel</h1><button class="btn primary" id="new-s">Nouvelle séance</button></div>
  ${!list.length ? `<div class="notice" style="margin-bottom:12px">Aucun étudiant dans ce module. <a href="#/etudiants">Importez la liste</a> avant de faire l'appel.</div>` : ''}
  ${seances.length ? `<div class="stack">${seances.map((s) => { const [y, m, d] = s.date.split('-'); return `
    <a class="card seance" href="#/seance/${s.id}"><div class="date"><b>${d}</b><span>${MONTHS[Number(m) - 1]} ${y}</span></div>
    <div class="meta"><b>${esc(s.intitule || s.type)}</b><span class="muted">${s.type}${s.grp ? ' · ' + esc(s.grp) : ' · tous les groupes'}</span></div>
    ${s.saved ? `<span class="badge green">${s.presents} présents</span><span class="badge red">${s.absents} absents</span>` : '<span class="badge amber">Appel à faire</span>'}</a>`; }).join('')}</div>`
    : `<div class="card empty"><strong>Aucune séance</strong>Créez une séance, imprimez la fiche, puis photographiez-la une fois signée.</div>`}`;
  $('#new-s').onclick = () => modal(`<div class="dlg-head"><h2>Nouvelle séance</h2><button class="btn small" data-close>Fermer</button></div>
    <form class="form" id="nf"><div class="cols"><label class="f">Date<input type="date" name="date" value="${today()}" required></label>
      <label class="f">Type<select name="type">${types.map((t) => `<option>${t}</option>`).join('')}</select></label></div>
      <label class="f">Groupe<select name="grp"><option value="">Tous les groupes</option>${groupsOf(list).map((g) => `<option>${esc(g)}</option>`).join('')}</select></label>
      <label class="f">Intitulé<input name="intitule" placeholder="Ex. TD 3 : sessions PHP"></label>
      <div class="err" id="nerr" role="alert"></div><button class="btn primary">Créer la séance</button></form>`, (d) => {
    $('#nf', d).onsubmit = async (e) => {
      e.preventDefault();
      try { const s = await api('POST', `/modules/${mod.id}/seances`, Object.fromEntries(new FormData(e.target))); closeModal(); location.hash = `#/seance/${s.id}`; }
      catch (err) { $('#nerr', d).textContent = err.message; }
    };
  });
}

async function viewSeance(el, id) {
  const data = await api('GET', `/seances/${id}`);
  const { seance, module: mod } = data;
  let rows = data.students.map((s) => ({ ...s, present: s.present === null ? null : !!s.present, status: null, reason: '', matched: '' }));
  let justifs = data.justifs;
  let dirty = false, scanInfo = null, hasPhoto = seance.has_photo;
  const justOf = (sid) => justifs.find((j) => j.student_id === sid);
  const count = () => ({ p: rows.filter((r) => r.present === true).length, a: rows.filter((r) => r.present === false).length, n: rows.filter((r) => r.present === null).length, c: rows.filter((r) => r.status === 'check').length });

  const draw = () => {
    const c = count();
    el.innerHTML = `
    <div class="page-head"><a class="btn small" href="#/appel">← Séances</a><h1>${esc(seance.intitule || seance.type)}</h1></div>
    <p class="muted" style="margin:-6px 0 12px">${seance.type} · ${fmtDate(seance.date)} · ${seance.grp ? 'Groupe ' + esc(seance.grp) : 'Tous les groupes'} · ${rows.length} étudiants</p>
    <div class="card stack">
      <div class="row">
        <button class="btn" id="print">Imprimer la fiche vierge</button>
        <label class="btn primary" id="scan-lbl"><input type="file" id="scan" accept="image/*" hidden>Joindre la photo de la fiche remplie</label>
        <button class="btn danger small" id="del-s" style="margin-left:auto">Supprimer</button>
      </div>
      <p class="muted">L'application lit la photo (noms, matricules, signatures) et coche les présents. Vous corrigez ensuite avant d'enregistrer. Photographiez la fiche à plat, bien éclairée, sans ombre.</p>
      ${scanInfo ? scanInfo : ''}
    </div>
    <div class="scan-grid ${hasPhoto ? 'with-photo' : ''}" style="margin-top:12px">
      ${hasPhoto ? `<div class="photo card"><b>Photo de la fiche</b><p class="muted">Conservée avec la séance.</p><a href="/api/seances/${seance.id}/photo" target="_blank" rel="noopener"><img alt="Fiche de présence remplie à la main" src="/api/seances/${seance.id}/photo?${Date.now() % 100000}"></a></div>` : ''}
      <div>
        <div class="row" style="margin-bottom:8px"><span class="badge green">${c.p} présents</span><span class="badge red">${c.a} absents</span>${c.n ? `<span class="badge">${c.n} non pointés</span>` : ''}${c.c ? `<span class="badge amber">${c.c} à vérifier</span>` : ''}
          <button class="btn small" id="all-p" style="margin-left:auto">Tous présents</button></div>
        <div class="pointage card" style="padding:0;overflow:hidden">${rows.map((r, i) => {
          const j = justOf(r.id);
          return `<div class="pt ${r.status === 'check' ? 'check' : ''}"><div class="who"><b>${esc(r.nom)} ${esc(r.prenom)}</b><small>${esc(r.matricule)}${r.grp ? ' · ' + esc(r.grp) : ''}</small>
            ${r.status === 'check' ? `<div class="why">À vérifier : ${esc(r.reason)}${r.matched ? ` (lu : « ${esc(r.matched)} »)` : ''}</div>` : ''}
            ${r.present === false && !dirty && seance.saved ? `<div style="margin-top:4px">${j ? `<span class="badge amber">Justifiée : ${esc(j.motif)}</span> <a class="btn small" href="/api/justifs/${j.id}/file" target="_blank" rel="noopener">Voir</a> <button class="btn small danger" data-jdel="${j.id}">Retirer</button>` : `<button class="btn small" data-j="${r.id}">Ajouter un justificatif</button>`}</div>` : ''}</div>
            <div class="toggle" role="group" aria-label="Présence de ${esc(r.nom)} ${esc(r.prenom)}"><button class="p" data-i="${i}" data-v="1" aria-pressed="${r.present === true}">Présent</button><button class="a" data-i="${i}" data-v="0" aria-pressed="${r.present === false}">Absent</button></div></div>`;
        }).join('') || '<div class="empty"><strong>Aucun étudiant</strong>Importez la liste dans l\'onglet Étudiants.</div>'}</div>
      </div>
    </div>
    <div class="sticky-bar"><span>${dirty || !seance.saved ? 'Modifications non enregistrées' : 'Appel enregistré'}</span><button class="btn primary" id="save" ${rows.length ? '' : 'disabled'}>Enregistrer l'appel</button></div>`;

    el.querySelectorAll('.toggle button').forEach((b) => (b.onclick = () => { const r = rows[b.dataset.i]; r.present = b.dataset.v === '1'; r.status = null; dirty = true; draw(); }));
    $('#all-p').onclick = () => { rows.forEach((r) => { r.present = true; r.status = null; }); dirty = true; draw(); };
    $('#print').onclick = () => printSheet(seance, mod, rows);
    $('#del-s').onclick = async () => { if (!confirm('Supprimer cette séance (présences, photo et justificatifs compris) ?')) return; await api('DELETE', `/seances/${seance.id}`); location.hash = '#/appel'; };
    $('#save').onclick = async (e) => {
      if (rows.some((r) => r.present === null) && !confirm(`${count().n} étudiant(s) ne sont pas pointés : ils seront enregistrés absents. Continuer ?`)) return;
      busy(e.currentTarget, true, 'Enregistrement');
      try {
        const out = await api('PUT', `/seances/${seance.id}/presences`, { presences: rows.map((r) => ({ student_id: r.id, present: r.present === true })) });
        rows.forEach((r) => { if (r.present === null) r.present = false; });
        seance.saved = 1; dirty = false; justifs = out.justifs; toast('Appel enregistré'); draw();
      } catch (err) { toast(err.message, true); busy($('#save'), false); }
    };
    $('#scan').onchange = onScan;
    el.querySelectorAll('[data-j]').forEach((b) => (b.onclick = () => justifForm(Number(b.dataset.j))));
    el.querySelectorAll('[data-jdel]').forEach((b) => (b.onclick = async () => { if (!confirm('Retirer ce justificatif ? L\'absence redeviendra non justifiée.')) return; await api('DELETE', `/justifs/${b.dataset.jdel}`); justifs = justifs.filter((j) => j.id !== Number(b.dataset.jdel)); draw(); }));
  };

  async function onScan(e) {
    const file = e.target.files[0]; if (!file) return;
    $('#scan-lbl').innerHTML = '<span class="spin"></span> Lecture de la fiche… (jusqu\'à 1 minute)';
    const fd = new FormData(); fd.append('photo', file);
    try {
      const out = await api('POST', `/seances/${seance.id}/scan`, fd);
      const byId = Object.fromEntries(out.results.map((r) => [r.student_id, r]));
      rows.forEach((r) => { const x = byId[r.id]; if (x) { r.present = x.present; r.status = x.status; r.reason = x.reason; r.matched = x.matched_text; } });
      dirty = true; hasPhoto = true;
      const chk = out.results.filter((r) => r.status === 'check').length;
      scanInfo = `<div class="notice"><b>Lecture terminée (${out.engine === 'claude' ? 'reconnaissance avancée' : 'lecture locale'}) :</b> ${out.matched} nom(s) reconnu(s) sur ${rows.length} étudiants, ${out.rows} lignes détectées.
        ${chk ? `<b>${chk} ligne(s) à vérifier</b> (surlignées en jaune).` : 'Aucune ligne douteuse.'}
        ${out.warnings.map((w) => `<br>${esc(w)}`).join('')}
        ${out.unmatched.length ? `<br><span class="muted">Lignes illisibles ou inconnues : ${out.unmatched.slice(0, 6).map((t) => '« ' + esc(t) + ' »').join(', ')}</span>` : ''}
        <br>Vérifiez puis cliquez sur « Enregistrer l'appel ».</div>`;
      draw();
    } catch (err) { toast(err.message, true); draw(); }
  }

  function justifForm(studentId) {
    const r = rows.find((x) => x.id === studentId);
    modal(`<div class="dlg-head"><h2>Justificatif d'absence</h2><button class="btn small" data-close>Fermer</button></div>
    <p><b>${esc(r.nom)} ${esc(r.prenom)}</b> · ${fmtDate(seance.date)}</p>
    <form class="form" id="jf"><label class="f">Motif<input name="motif" required maxlength="500" placeholder="Ex. Certificat médical du 08/12"></label>
      <label class="f">Photo ou PDF du justificatif<input type="file" name="file" accept="image/*,application/pdf" required></label>
      <p class="muted">Visible uniquement par vous. L'absence devient justifiée.</p>
      <div class="err" id="jerr" role="alert"></div><button class="btn primary">Joindre</button></form>`, (d) => {
      $('#jf', d).onsubmit = async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target); fd.append('student_id', studentId);
        try { await api('POST', `/seances/${seance.id}/justifs`, fd); const fresh = await api('GET', `/seances/${seance.id}`); justifs = fresh.justifs; closeModal(); toast('Absence justifiée'); draw(); }
        catch (err) { $('#jerr', d).textContent = err.message; }
      };
    });
  }
  draw();
}

function printSheet(seance, mod, rows) {
  const u = S.user;
  $('#print-sheet').innerHTML = `<h1>Fiche de présence</h1>
    <div class="meta"><div><b>Module :</b> ${esc(mod.code)} · ${esc(mod.intitule)}</div><div><b>Enseignant :</b> ${esc(u.grade)} ${esc(u.prenom)} ${esc(u.nom)}</div>
    <div><b>Date :</b> ${fmtDate(seance.date)}</div><div><b>Type :</b> ${seance.type}</div>
    <div><b>Groupe :</b> ${seance.grp ? esc(seance.grp) : 'Tous'}</div><div><b>Niveau / année :</b> ${esc(mod.niveau)} · ${esc(mod.annee)}</div></div>
    <table><thead><tr><th style="width:6%">N°</th><th style="width:15%">Matricule</th><th>Nom</th><th>Prénom</th><th style="width:8%">Groupe</th><th style="width:24%">Signature</th></tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.matricule)}</td><td>${esc(r.nom)}</td><td>${esc(r.prenom)}</td><td>${esc(r.grp)}</td><td></td></tr>`).join('')}</tbody></table>
    <p class="foot">Merci de signer lisiblement sur votre ligne. Après la séance, photographiez cette fiche à plat dans ClassNote.</p>`;
  window.print();
}

// ---------- 5. Absences & justificatifs ----------
async function viewAbsences(el) {
  const mod = curModule();
  const list = await api('GET', `/modules/${mod.id}/absences`);
  let filter = 'all';
  const draw = () => {
    const shown = list.filter((a) => filter === 'all' || (filter === 'j' ? a.justifie : !a.justifie));
    el.innerHTML = `<div class="page-head"><h1>Absences</h1></div>
    <div class="row" style="margin-bottom:12px">${[['all', 'Toutes'], ['n', 'Non justifiées'], ['j', 'Justifiées']].map(([k, l]) => `<button class="btn small ${filter === k ? 'primary' : ''}" data-f="${k}">${l}</button>`).join('')}
      <span class="muted">${shown.length} absence${shown.length > 1 ? 's' : ''}</span></div>
    ${shown.length ? `<div class="table-wrap"><table><thead><tr><th>Date</th><th>Séance</th><th>Étudiant</th><th>Statut</th><th>Motif</th><th></th></tr></thead><tbody>${shown.map((a) => `<tr>
      <td>${fmtDate(a.date)}</td><td>${a.type}${a.grp ? ' · ' + esc(a.grp) : ''}</td><td><b>${esc(a.nom)}</b> ${esc(a.prenom)}<div class="muted">${esc(a.matricule)}</div></td>
      <td>${a.justifie ? '<span class="badge green">Justifiée</span>' : '<span class="badge red">Non justifiée</span>'}</td><td>${esc(a.motif)}</td>
      <td class="row" style="flex-wrap:nowrap">${a.justifie ? `<a class="btn small" href="/api/justifs/${a.justif_id}/file" target="_blank" rel="noopener">Voir</a><button class="btn small danger" data-jd="${a.justif_id}">Retirer</button>` : `<button class="btn small" data-ja="${a.seance_id}:${a.student_id}">Justifier</button>`}</td></tr>`).join('')}</tbody></table></div>`
      : `<div class="card empty"><strong>Aucune absence</strong>Les absences apparaissent après l'enregistrement d'un appel.</div>`}`;
    el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f; draw(); }));
    el.querySelectorAll('[data-jd]').forEach((b) => (b.onclick = async () => { if (!confirm('Retirer ce justificatif ?')) return; await api('DELETE', `/justifs/${b.dataset.jd}`); route(); }));
    el.querySelectorAll('[data-ja]').forEach((b) => (b.onclick = () => {
      const [sid, stid] = b.dataset.ja.split(':'); const a = list.find((x) => x.seance_id === Number(sid) && x.student_id === Number(stid));
      modal(`<div class="dlg-head"><h2>Justificatif d'absence</h2><button class="btn small" data-close>Fermer</button></div><p><b>${esc(a.nom)} ${esc(a.prenom)}</b> · ${fmtDate(a.date)} · ${a.type}</p>
      <form class="form" id="jf"><label class="f">Motif<input name="motif" required maxlength="500"></label><label class="f">Photo ou PDF<input type="file" name="file" accept="image/*,application/pdf" required></label>
      <p class="muted">Visible uniquement par vous.</p><div class="err" id="jerr" role="alert"></div><button class="btn primary">Joindre</button></form>`, (d) => {
        $('#jf', d).onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(e.target); fd.append('student_id', stid);
          try { await api('POST', `/seances/${sid}/justifs`, fd); closeModal(); toast('Absence justifiée'); route(); } catch (err) { $('#jerr', d).textContent = err.message; } };
      });
    }));
  };
  draw();
}

// ---------- 6. Notes ----------
async function viewNotes(el) {
  const mod = curModule();
  let grp = '';
  const kinds = [mod.has_td && ['td', 'TD', mod.coef_td], mod.has_tp && ['tp', 'TP', mod.coef_tp], ['exam', 'Examen', mod.coef_exam]].filter(Boolean);
  const avg = (n) => { let num = 0, den = 0; kinds.forEach(([k, , c]) => { if (c > 0 && n[k] != null) { num += n[k] * c; den += c; } }); return den ? Math.round((num / den) * 100) / 100 : null; };
  const fmt = (v) => (v == null ? '—' : String(v).replace('.', ','));
  async function draw() {
    const data = await api('GET', `/modules/${mod.id}/notes` + (grp ? `?grp=${encodeURIComponent(grp)}` : ''));
    const all = S.students || (S.students = await students());
    el.innerHTML = `<div class="page-head"><h1>Notes</h1>
      <select class="field" id="g" style="width:auto" aria-label="Groupe"><option value="">Tous les groupes</option>${groupsOf(all).map((g) => `<option ${g === grp ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div>
    <p class="muted" style="margin:-6px 0 12px">Saisie par groupe. Notes de 0 à 20 (virgule acceptée). Moyenne = ${kinds.filter(([, , c]) => c > 0).map(([, l, c]) => `${l}×${c}`).join(' + ')}, divisée par la somme des coefficients.</p>
    ${data.students.length ? `<div class="table-wrap"><table class="notes-table"><thead><tr><th>Étudiant</th>${kinds.map(([, l, c]) => `<th class="num">${l}<br><span class="muted">coef ${c}</span></th>`).join('')}<th class="num">Moyenne</th></tr></thead><tbody>${data.students.map((s) => `<tr data-s="${s.id}">
      <td><b>${esc(s.nom)}</b> ${esc(s.prenom)}<div class="muted">${esc(s.grp)}${s.grp && s.matricule ? ' · ' : ''}${esc(s.matricule)}</div></td>
      ${kinds.map(([k]) => `<td class="num"><input class="field grade" inputmode="decimal" autocomplete="off" data-k="${k}" aria-label="Note ${k} de ${esc(s.nom)} ${esc(s.prenom)}" value="${s.notes[k] != null ? String(s.notes[k]).replace('.', ',') : ''}"></td>`).join('')}
      <td class="num"><b class="avg">${fmt(s.moyenne)}</b><div class="dec">${decBadge(s.decision)}</div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="card empty"><strong>Aucun étudiant</strong>Importez la liste dans l\'onglet Étudiants.</div>'}`;
    $('#g').onchange = (e) => { grp = e.target.value; draw(); };
    el.querySelectorAll('input.grade').forEach((inp) => {
      const tr = inp.closest('tr'), notes = () => { const n = {}; tr.querySelectorAll('input.grade').forEach((i) => { const v = parseFloat(i.value.replace(',', '.')); if (i.value.trim() !== '' && Number.isFinite(v) && v >= 0 && v <= 20) n[i.dataset.k] = v; }); return n; };
      const check = () => { const v = inp.value.trim().replace(',', '.'); const bad = v !== '' && !(Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 20); inp.classList.toggle('bad', bad); return !bad; };
      inp.oninput = () => { check(); tr.querySelector('.avg').textContent = fmt(avg(notes())); }; // moyenne en direct pendant la saisie
      inp.onchange = async () => {
        if (!check()) { toast('La note doit être comprise entre 0 et 20.', true); inp.focus(); return; }
        try {
          const r = await api('PUT', `/modules/${mod.id}/notes`, { student_id: Number(tr.dataset.s), kind: inp.dataset.k, value: inp.value.trim() === '' ? null : inp.value });
          tr.querySelector('.avg').textContent = fmt(r.moyenne); tr.querySelector('.dec').innerHTML = decBadge(r.decision);
        } catch (err) { toast(err.message, true); inp.classList.add('bad'); }
      };
    });
  }
  await draw();
}
const decBadge = (d) => `<span class="badge ${d === 'Admis' ? 'green' : d === 'Ajourné' ? 'red' : d === 'Incomplet' ? 'amber' : ''}">${esc(d)}</span>`;

// ---------- 7. Bilan + Excel ----------
async function viewBilan(el) {
  const mod = curModule();
  const b = await api('GET', `/modules/${mod.id}/bilan`);
  const fmt = (v) => (v == null ? '—' : String(v).replace('.', ','));
  el.innerHTML = `<div class="page-head"><h1>Bilan</h1><a class="btn primary" href="/api/modules/${mod.id}/export.xlsx" download>Télécharger le fichier Excel</a></div>
  <p class="muted" style="margin:-6px 0 12px">${b.seances} séance(s) enregistrée(s) · ${b.absences} absence(s). Le fichier Excel contient le bilan, la fiche de présence récapitulative de toutes les séances et la liste des absences avec leurs justificatifs.</p>
  ${b.students.length ? `<div class="table-wrap"><table><thead><tr><th>Étudiant</th><th>Groupe</th><th class="num">Abs. justifiées</th><th class="num">Abs. non justifiées</th>
    ${mod.has_td ? '<th class="num">TD</th>' : ''}${mod.has_tp ? '<th class="num">TP</th>' : ''}<th class="num">Examen</th><th class="num">Moyenne</th><th>Décision</th></tr></thead><tbody>
    ${b.students.map((s) => `<tr><td><b>${esc(s.nom)}</b> ${esc(s.prenom)}<div class="muted">${esc(s.matricule)}</div></td><td>${esc(s.grp)}</td>
      <td class="num">${s.abs_justifiees}</td><td class="num">${s.abs_non_justifiees ? `<b style="color:var(--red)">${s.abs_non_justifiees}</b>` : 0}</td>
      ${mod.has_td ? `<td class="num">${fmt(s.notes.td)}</td>` : ''}${mod.has_tp ? `<td class="num">${fmt(s.notes.tp)}</td>` : ''}<td class="num">${fmt(s.notes.exam)}</td>
      <td class="num"><b>${fmt(s.moyenne)}</b></td><td>${decBadge(s.decision)}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="card empty"><strong>Aucun étudiant</strong>Importez la liste dans l\'onglet Étudiants.</div>'}`;
}

// ---------- Démarrage ----------
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
route();
