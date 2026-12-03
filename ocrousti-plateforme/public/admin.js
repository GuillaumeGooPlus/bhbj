'use strict';

/* Administration du mode en ligne : boutiques, codes d'appairage, appareils, sauvegardes. */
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
    jeton = null;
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
          <p class="note-admin">Applications actives : ${e(b.applicationsActives.join(', ') || 'aucune')} · créée le ${e(dateCourte(b.creeeA))} · identifiant : ${e(b.id)}</p>
        </div>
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
    el.boutiques.innerHTML = bs.length ? bs.map(carte).join('') : '<p class="vide">Aucune boutique pour le moment : créez la première ci-dessous.</p>';
    $('version').textContent = `Plateforme O'Crousti ${donnees.version}`;
  }

  async function charger() {
    try {
      donnees = await appel('GET', '/api/admin/boutiques');
      afficher();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  }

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

  function ouvrirTableau() {
    el.init.hidden = true;
    el.connexion.hidden = true;
    el.tableau.hidden = false;
    el.sauvegarde.hidden = false;
    el.deconnexion.hidden = false;
    charger();
    clearInterval(minuteur);
    minuteur = setInterval(charger, 15000);
  }

  el.init.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if ($('init-mdp').value !== $('init-mdp2').value) return App.toast('Les deux mots de passe sont différents.', 'erreur');
    try {
      const r = await appel('POST', '/api/admin/initialiser', { code: $('init-code').value, motDePasse: $('init-mdp').value });
      memoriser(r.jeton);
      ouvrirTableau();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  el.connexion.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const r = await appel('POST', '/api/admin/connexion', { motDePasse: $('mdp').value });
      $('mdp').value = '';
      memoriser(r.jeton);
      ouvrirTableau();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  });

  async function demarrer() {
    el.tableau.hidden = true;
    el.sauvegarde.hidden = true;
    el.deconnexion.hidden = true;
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
      $('mdp').focus();
    } catch (err) {
      App.toast(err.message, 'erreur');
    }
  }

  demarrer();
})();
