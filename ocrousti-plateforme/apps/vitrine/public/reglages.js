'use strict';

(() => {
  const el = {
    contenu: document.getElementById('contenu'),
    alerteExemple: document.getElementById('alerte-exemple'),
    produits: document.getElementById('produits'),
    formAjout: document.getElementById('form-ajout'),
    nom: document.getElementById('nouveau-nom'),
    delai: document.getElementById('nouveau-delai'),
    periodes: document.getElementById('periodes'),
    tuiles: document.getElementById('tuiles'),
    parProduit: document.getElementById('par-produit'),
  };

  let produits = [];
  let aSupprimer = null;
  let minuteurSuppression;
  let jours = 7;
  let enSaisie = false; // pas de rafraîchissement pendant qu'on tape un délai

  let verrou = null;
  const erreur = (e) => verrou.erreur(e);

  /* ---------- Produits ---------- */

  function afficherProduits() {
    el.alerteExemple.hidden = !produits.some((p) => p.delaiExemple);
    el.produits.innerHTML = produits
      .map(
        (p) => `
        <li>
          <form class="ligne-produit" data-produit="${p.id}" autocomplete="off">
            <label class="sr-only" for="nom-${p.id}">Nom</label>
            <input id="nom-${p.id}" class="champ-nom" type="text" maxlength="40" value="${App.echapper(p.nom)}" required>
            <label class="champ-delai-libelle">
              <input class="champ-delai" type="number" min="5" max="600" step="1" value="${p.delaiMin}" required aria-label="Délai en minutes pour ${App.echapper(p.nom)}">
              min ${p.delaiExemple ? '<span class="badge-exemple">exemple</span>' : ''}
            </label>
            <button type="submit">Enregistrer</button>
            <button type="button" class="danger ${aSupprimer === p.id ? 'confirmer' : ''}" data-supprimer="${p.id}">
              ${aSupprimer === p.id ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </form>
        </li>`
      )
      .join('');
  }

  el.produits.addEventListener('focusin', () => (enSaisie = true));
  el.produits.addEventListener('focusout', () => (enSaisie = false));

  el.produits.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target.closest('[data-produit]');
    try {
      const p = await App.api('POST', `/api/vitrine/produits/${form.dataset.produit}/modifier`, {
        nom: form.querySelector('.champ-nom').value,
        delaiMin: Number(form.querySelector('.champ-delai').value),
      });
      enSaisie = false;
      if (document.activeElement) document.activeElement.blur();
      // La mise à jour en temps réel a pu arriver pendant la saisie : on réaffiche la liste à jour.
      const i = produits.findIndex((x) => x.id === p.id);
      if (i >= 0) produits[i] = { ...produits[i], ...p };
      afficherProduits();
      App.toast(`${p.nom} : ${p.delaiMin} min enregistré`, 'succes');
    } catch (e) {
      erreur(e);
    }
  });

  el.produits.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-supprimer]');
    if (!b) return;
    const id = b.dataset.supprimer;
    clearTimeout(minuteurSuppression);
    if (aSupprimer !== id) {
      aSupprimer = id;
      afficherProduits();
      minuteurSuppression = setTimeout(() => {
        aSupprimer = null;
        afficherProduits();
      }, 4000);
      return;
    }
    aSupprimer = null;
    try {
      const p = await App.api('POST', `/api/vitrine/produits/${id}/supprimer`);
      App.toast(`« ${p.nom} » supprimé`, 'succes');
    } catch (e) {
      erreur(e);
      afficherProduits();
    }
  });

  // Plats ajoutés à la carte (Demandes cuisine) depuis : ajout en un appui, délai d'exemple à régler.
  document.getElementById('btn-completer').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const { ajoutes } = await App.api('POST', '/api/vitrine/produits/completer');
      App.toast(ajoutes.length ? `Ajouté : ${ajoutes.join(', ')}` : 'La vitrine a déjà tous les plats de la carte.', 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    } finally {
      b.disabled = false;
    }
  });

  el.formAjout.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const p = await App.api('POST', '/api/vitrine/produits', { nom: el.nom.value, delaiMin: Number(el.delai.value) });
      el.nom.value = el.delai.value = '';
      App.toast(`« ${p.nom} » ajouté`, 'succes');
    } catch (e) {
      erreur(e);
    }
  });

  /* ---------- Pertes ---------- */

  const dateLocale = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  async function chargerStats() {
    if (el.contenu.hidden) return;
    const auj = new Date();
    const debut = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - Math.max(0, jours - 1));
    try {
      const st = await App.api('GET', `/api/vitrine/stats?du=${dateLocale(debut)}&au=${dateLocale(auj)}`);
      const t = st.totaux;
      const pct = (n, d) => (d ? `${Math.round((n / d) * 100)} %` : '–');
      el.tuiles.innerHTML = [
        ['Bacs mis en vitrine', t.bacs, ''],
        ['Pièces jetées', t.piecesJetees, t.pieces ? `${pct(t.piecesJetees, t.pieces)} des ${t.pieces} pièces comptées` : 'aucun bac compté'],
        ['Bacs jetés en entier', t.jetes, t.bacs ? `${pct(t.jetes, t.bacs)} des bacs` : ''],
        ['Délai dépassé', t.depasses, t.bacs ? `${pct(t.depasses, t.bacs)} des bacs` : ''],
      ]
        .map(([titre, valeur, detail]) => `
          <div class="tuile"><span class="tuile-titre">${titre}</span><span class="tuile-valeur">${valeur}</span><span class="tuile-detail">${detail}</span></div>`)
        .join('');
      el.parProduit.innerHTML = st.parProduit.length
        ? st.parProduit
            .map((p) => `
              <tr><th scope="row">${App.echapper(p.nom)}</th><td class="num">${p.bacs}</td><td class="num">${p.pieces || '–'}</td>
              <td class="num">${p.pieces ? p.piecesVendues : '–'}</td><td class="num">${p.pieces ? p.piecesJetees : '–'}</td>
              <td class="num">${pct(p.piecesJetees, p.pieces)}</td><td class="num">${p.depasses}</td></tr>`)
            .join('')
        : '<tr><td colspan="6" class="vide">Aucun bac sur cette période.</td></tr>';
    } catch (e) {
      erreur(e);
    }
  }

  el.periodes.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-periode]');
    if (!b) return;
    jours = Number(b.dataset.periode);
    for (const x of el.periodes.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    chargerStats();
  });

  verrou = App.protegerParCode({ contenu: el.contenu, surDeverrouillage: () => chargerStats() });

  App.connecter('/api/vitrine/events', (etat) => {
    produits = etat.produits;
    if (!enSaisie) afficherProduits();
  }, document.getElementById('statut'));
})();
