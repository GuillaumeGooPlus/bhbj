'use strict';

/*
 * Administration du mode en ligne : boutiques, codes d'appairage, appareils, sauvegardes, comptes.
 * Le franchiseur consulte seulement : le serveur refuse de toute façon ses modifications.
 */
(() => {
  const CLE = 'ocrousti-admin';
  const $ = (id) => document.getElementById(id);
  const el = {
    init: $('form-initialisation'),
    connexion: $('form-connexion'),
    tableau: $('tableau'),
    boutiques: $('boutiques'),
    resume: $('resume'),
    sauvegarde: $('btn-sauvegarde'),
    deconnexion: $('btn-deconnexion'),
  };
  const e = App.echapper;

  let jeton = null;
  try { jeton = sessionStorage.getItem(CLE); } catch { /* sans gravité */ }
  let moi = null; // { identifiant, nom, role }
  const estAdmin = () => moi && moi.role === 'administrateur';
  const NOMS_ROLES = { administrateur: 'administrateur', franchiseur: 'franchiseur' };
  let minuteur = null;
  let donnees = null;
  const ouvertes = new Set(); // boutiques dont le détail est déplié
  const aConfirmer = new Map(); // action → expiration du second appui

  async function appel(methode, url, corps) {
    const res = await fetch(url, {
      method: methode,
      headers: { ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(jeton ? { 'X-Admin': jeton } : {}) },
      body: corps ? JSON.stringify(corps) : undefined,
      cache: 'no-store',
    });
    const r = await res.json().catch(() => ({}));
    if (res.status === 401 && jeton && !url.endsWith('/connexion') && !url.endsWith('/mot-de-passe')) {
      seDeconnecter();
      throw new Error('Session expirée : reconnectez-vous.');
    }
    if (!res.ok) throw new Error(r.erreur || `Erreur ${res.status}`);
    return r;
  }

  function memoriser(j) {
    jeton = j;
    try { sessionStorage.setItem(CLE, j); } catch { /* sans gravité */ }
  }

  function seDeconnecter() {
    if (jeton) fetch('/api/admin/deconnexion', { method: 'POST', headers: { 'X-Admin': jeton } }).catch(() => {});
    jeton = null;
    moi = null;
    try { sessionStorage.removeItem(CLE); } catch { /* sans gravité */ }
    clearInterval(minuteur);
    demarrer();
  }

  /* ---------- Affichage ---------- */

  const depuis = (t) => {
    if (!t) return 'jamais';
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 90) return "à l'instant";
    if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
    if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
    return `il y a ${Math.round(s / 86400)} j`;
  };
  const dateCourte = (t) => new Date(t).toLocaleDateString('fr-FR');

  function pastille(texte, type = '') {
    return `<span class="pastille ${type}">${e(texte)}</span>`;
  }

  function carte(b) {
    const ouverte = ouvertes.has(b.id);
    const etat = [];
    etat.push(b.connexions > 0 ? pastille(`${b.connexions} connexion${b.connexions > 1 ? 's' : ''} active${b.connexions > 1 ? 's' : ''}`, 'ok') : pastille('Aucun écran connecté', 'neutre'));
    if (b.enAttente !== null) etat.push(pastille(`${b.enAttente} demande${b.enAttente > 1 ? 's' : ''} en attente${b.urgentes ? ` (${b.urgentes} urgente${b.urgentes > 1 ? 's' : ''})` : ''}`, b.urgentes ? 'alerte' : ''));
    if (b.ruptures.length) etat.push(pastille(`Ruptures : ${b.ruptures.join(', ')}`, 'alerte'));
    if (b.bacsDepasses) etat.push(pastille(`${b.bacsDepasses} bac${b.bacsDepasses > 1 ? 's' : ''} dépassé${b.bacsDepasses > 1 ? 's' : ''}`, 'alerte'));
    if (b.huileAChanger.length) etat.push(pastille(`Huile à changer : ${b.huileAChanger.join(', ')}`, 'alerte'));
    if (b.pinParDefaut) etat.push(pastille('Code PIN encore par défaut (1234)', 'alerte'));

    if (!estAdmin()) return carteConsultation(b, etat);

    const appareils = b.appareils.length
      ? b.appareils.map((a) => `
          <li>
            <span><strong>${e(a.nom)}</strong> · vu ${e(depuis(a.vuA))} · appairé le ${e(dateCourte(a.creeA))}</span>
            <button type="button" class="petit danger" data-action="retirer-appareil" data-boutique="${b.id}" data-appareil="${a.id}">Retirer</button>
          </li>`).join('')
      : '<li class="vide">Aucun appareil appairé.</li>';

    return `
      <article class="boutique-admin" data-id="${b.id}">
        <header>
          <div>
            <h3>${e(b.nom)}${b.ville ? ` <span class="ville">· ${e(b.ville)}</span>` : ''}</h3>
            <p class="code-appairage">Code d'appairage : <strong>${e(b.code)}</strong></p>
          </div>
          <button type="button" class="btn-secondaire" data-action="detail" data-boutique="${b.id}" aria-expanded="${ouverte}">${ouverte ? 'Masquer' : 'Gérer'}</button>
        </header>
        <div class="etat-boutique">${etat.join('')}</div>
        ${b.consigne ? `<p class="consigne-admin"><strong>Consigne :</strong> ${e(b.consigne)}</p>` : ''}
        <div class="detail-boutique" ${ouverte ? '' : 'hidden'}>
          <h4>Appareils (${b.appareils.length})</h4>
          <ul class="appareils">${appareils}</ul>
          <form class="champs-pin form-modifier" data-boutique="${b.id}" autocomplete="off">
            <label>Nom <input class="champ-texte" name="nom" maxlength="50" value="${e(b.nom)}" required></label>
            <label>Ville <input class="champ-texte" name="ville" maxlength="50" value="${e(b.ville || '')}"></label>
            <button type="submit">Enregistrer</button>
          </form>
          <div class="actions-boutique">
            <button type="button" class="petit" data-action="nouveau-code" data-boutique="${b.id}">Nouveau code d'appairage</button>
            <button type="button" class="petit" data-action="reinitialiser-pin" data-boutique="${b.id}">Remettre le code PIN à 1234</button>
          </div>
          <div class="actions-boutique reserve-admin" ${estAdmin() ? '' : 'hidden'}>
            <button type="button" class="petit danger" data-action="vider-activite" data-boutique="${b.id}" data-nom="${e(b.nom)}">Vider les données de test (mise en service)</button>
          </div>
          <p class="note-admin">Applications actives : ${e(b.applicationsActives.join(', ') || 'aucune')} · créée le ${e(dateCourte(b.creeeA))} · identifiant : ${e(b.id)}</p>
        </div>
      </article>`;
  }

  // Vue du franchiseur : état de la boutique, sans code d'appairage ni action.
  function carteConsultation(b, etat) {
    return `
      <article class="boutique-admin" data-id="${b.id}">
        <header>
          <div>
            <h3>${e(b.nom)}${b.ville ? ` <span class="ville">· ${e(b.ville)}</span>` : ''}</h3>
            <p class="code-appairage">${b.nbAppareils} appareil${b.nbAppareils > 1 ? 's' : ''} appairé${b.nbAppareils > 1 ? 's' : ''}</p>
          </div>
        </header>
        <div class="etat-boutique">${etat.join('')}</div>
        ${b.consigne ? `<p class="consigne-admin"><strong>Consigne :</strong> ${e(b.consigne)}</p>` : ''}
        <p class="note-admin">Applications actives : ${e(b.applicationsActives.join(', ') || 'aucune')}</p>
      </article>`;
  }

  function afficher() {
    if (!donnees) return;
    const bs = donnees.boutiques;
    const actives = bs.filter((b) => b.connexions > 0).length;
    const attente = bs.reduce((n, b) => n + (b.enAttente || 0), 0);
    const alertes = bs.filter((b) => b.ruptures.length || b.bacsDepasses || b.huileAChanger.length).length;
    el.resume.innerHTML = `
      <div><strong>${bs.length}</strong><span>boutique${bs.length > 1 ? 's' : ''}</span></div>
      <div><strong>${actives}</strong><span>avec un écran connecté</span></div>
      <div><strong>${attente}</strong><span>demande${attente > 1 ? 's' : ''} en attente</span></div>
      <div><strong>${alertes}</strong><span>avec une alerte</span></div>`;
    el.boutiques.innerHTML = bs.length
      ? bs.map(carte).join('')
      : `<p class="vide">Aucune boutique pour le moment${estAdmin() ? ' : créez la première ci-dessous' : ''}.</p>`;
    $('version').textContent = `Plateforme O'Crousti ${donnees.version}`;
  }

  async function charger() {
    try {
      donnees = await appel('GET', '/api/admin/boutiques');
      afficher();
      if (estAdmin()) chargerComptes();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  }

  /* ---------- Comptes (administrateur) ---------- */

  let comptesAffiches = '';
  async function chargerComptes() {
    // Pas de rafraîchissement pendant la saisie d'un nouveau mot de passe.
    const actif = document.activeElement;
    if (actif && actif.tagName === 'INPUT' && $('comptes').contains(actif)) return;
    try {
      const r = await appel('GET', '/api/admin/comptes');
      const html = r.comptes
        .map((c) => `
          <li>
            <span><strong>${e(c.nom)}</strong> · ${e(c.identifiant)} · ${e(NOMS_ROLES[c.role] || c.role)}${c.id === r.moi ? ' · <em>vous</em>' : ''}</span>
            ${c.id === r.moi ? '' : `
            <span class="actions-compte">
              <button type="button" class="petit" data-compte="${c.id}" data-action-compte="mot-de-passe">Nouveau mot de passe</button>
              <button type="button" class="petit danger" data-compte="${c.id}" data-action-compte="supprimer">Supprimer</button>
            </span>`}
          </li>`)
        .join('');
      if (html !== comptesAffiches) {
        comptesAffiches = html;
        $('comptes').innerHTML = html;
      }
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  }

  $('comptes').addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-action-compte]');
    if (!b) return;
    const { compte, actionCompte } = b.dataset;
    if (actionCompte === 'mot-de-passe') {
      const li = b.closest('li');
      if (li.querySelector('form')) return;
      const form = document.createElement('form');
      form.className = 'champs-pin';
      form.innerHTML = `
        <label>Nouveau mot de passe <input class="champ-texte" name="mdp" type="password" minlength="10" autocomplete="new-password" required></label>
        <button type="submit">Enregistrer</button>`;
      form.addEventListener('submit', async (evt) => {
        evt.preventDefault();
        try {
          await appel('POST', `/api/admin/comptes/${compte}/mot-de-passe`, { motDePasse: form.mdp.value });
          App.toast('Mot de passe changé. Communiquez-le à la personne concernée.', 'succes');
          form.remove();
        } catch (err) {
          App.toast(err.message, 'erreur');
        }
      });
      li.append(form);
      form.mdp.focus();
      return;
    }
    if (!confirmer(`compte:${compte}`, b, 'Confirmer la suppression')) return;
    try {
      await appel('POST', `/api/admin/comptes/${compte}/supprimer`, {});
      App.toast('Compte supprimé.', 'succes');
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
    comptesAffiches = '';
    chargerComptes();
  });

  $('form-compte').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const c = await appel('POST', '/api/admin/comptes', {
        identifiant: $('compte-identifiant').value,
        nom: $('compte-nom').value,
        role: $('compte-role').value,
        motDePasse: $('compte-mdp').value,
      });
      ev.target.reset();
      App.toast(`Compte « ${c.identifiant} » créé.`, 'succes');
      comptesAffiches = '';
      chargerComptes();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  /* ---------- Actions ---------- */

  function confirmer(cle, bouton, texte) {
    const exp = aConfirmer.get(cle);
    if (exp && exp > Date.now()) {
      aConfirmer.delete(cle);
      return true;
    }
    aConfirmer.set(cle, Date.now() + 4000);
    bouton.textContent = texte;
    bouton.classList.add('confirmer');
    return false;
  }

  el.boutiques.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-action]');
    if (!b) return;
    const { action, boutique, appareil } = b.dataset;
    if (action === 'detail') {
      if (ouvertes.has(boutique)) ouvertes.delete(boutique);
      else ouvertes.add(boutique);
      return afficher();
    }
    if (action === 'vider-activite') {
      const saisie = window.prompt(`Effacer toute l'activité de « ${b.dataset.nom} » (commandes, vitrine, mouvements de stock, huile, planning, consigne) ?\nLes réglages, la carte, les appareils et le PIN sont conservés. Une sauvegarde est faite avant.\n\nPour confirmer, tapez exactement le nom de la boutique :`);
      if (saisie === null) return;
      try {
        const r = await appel('POST', `/api/admin/boutiques/${boutique}/vider-activite`, { confirmation: saisie });
        App.toast(`Données de test effacées (${(r.videes || []).join(', ') || 'rien à vider'}). Pensez à recompter le stock.`, 'succes');
      } catch (err) {
        App.toast(err.message, 'erreur');
      }
      return charger();
    }
    const libelles = {
      'retirer-appareil': 'Confirmer le retrait',
      'nouveau-code': "Confirmer : l'ancien code ne marchera plus",
      'reinitialiser-pin': 'Confirmer la remise à 1234',
    };
    if (!confirmer(`${action}:${boutique}:${appareil || ''}`, b, libelles[action])) return;
    try {
      await appel('POST', `/api/admin/boutiques/${boutique}/${action}${appareil ? `/${appareil}` : ''}`, {});
      App.toast('Modification enregistrée.', 'succes');
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
    charger();
  });

  el.boutiques.addEventListener('submit', async (ev) => {
    const form = ev.target.closest('.form-modifier');
    if (!form) return;
    ev.preventDefault();
    try {
      await appel('POST', `/api/admin/boutiques/${form.dataset.boutique}/modifier`, { nom: form.nom.value, ville: form.ville.value });
      App.toast('Boutique modifiée.', 'succes');
      charger();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  $('form-boutique').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const b = await appel('POST', '/api/admin/boutiques', { nom: $('boutique-nom').value, ville: $('boutique-ville').value });
      ev.target.reset();
      ouvertes.add(b.id);
      App.toast(`Boutique créée. Code d'appairage : ${b.code}`, 'succes');
      charger();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  $('form-mdp').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await appel('POST', '/api/admin/mot-de-passe', { actuel: $('mdp-actuel').value, nouveau: $('mdp-nouveau').value });
      memoriser(r.jeton);
      moi = r.compte;
      ev.target.reset();
      App.toast('Mot de passe changé.', 'succes');
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  el.sauvegarde.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/admin/sauvegarde', { headers: { 'X-Admin': jeton }, cache: 'no-store' });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).erreur || `Erreur ${res.status}`);
      const nom = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'ocrousti-donnees.tar.gz';
      const lien = document.createElement('a');
      lien.href = URL.createObjectURL(await res.blob());
      lien.download = nom;
      document.body.appendChild(lien);
      lien.click();
      setTimeout(() => {
        URL.revokeObjectURL(lien.href);
        lien.remove();
      }, 1000);
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  el.deconnexion.addEventListener('click', seDeconnecter);

  /* ---------- Connexion ---------- */

  async function ouvrirTableau() {
    if (!moi) {
      try {
        moi = await appel('GET', '/api/admin/moi');
      } catch {
        return; // session expirée : appel() a déjà renvoyé vers la connexion
      }
    }
    el.init.hidden = true;
    el.connexion.hidden = true;
    el.tableau.hidden = false;
    el.sauvegarde.hidden = !estAdmin();
    el.deconnexion.hidden = false;
    $('compte').textContent = `${moi.nom} · ${NOMS_ROLES[moi.role] || moi.role}`;
    for (const bloc of document.querySelectorAll('.reserve-admin')) bloc.hidden = !estAdmin();
    charger();
    clearInterval(minuteur);
    minuteur = setInterval(charger, 15000);
  }

  el.init.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('init-mdp').value !== $('init-mdp2').value) return App.toast('Les deux mots de passe sont différents.', 'erreur');
    try {
      const r = await appel('POST', '/api/admin/initialiser', {
        code: $('init-code').value,
        identifiant: $('init-identifiant').value,
        nom: $('init-nom').value,
        motDePasse: $('init-mdp').value,
      });
      memoriser(r.jeton);
      moi = r.compte;
      ouvrirTableau();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  el.connexion.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await appel('POST', '/api/admin/connexion', { identifiant: $('identifiant').value, motDePasse: $('mdp').value });
      $('mdp').value = '';
      memoriser(r.jeton);
      moi = r.compte;
      ouvrirTableau();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  async function demarrer() {
    el.tableau.hidden = true;
    el.sauvegarde.hidden = true;
    el.deconnexion.hidden = true;
    $('compte').textContent = '';
    try {
      const statut = await appel('GET', '/api/admin/statut');
      if (!statut.configure) {
        el.connexion.hidden = true;
        el.init.hidden = false;
        return;
      }
      if (jeton) return ouvrirTableau();
      el.init.hidden = true;
      el.connexion.hidden = false;
      $('identifiant').focus();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  }

  demarrer();
})();
