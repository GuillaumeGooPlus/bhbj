'use strict';

/* Réglages des stocks (code PIN) : articles suivis, unité et seuil d'alerte. */
(() => {
  const $ = (id) => document.getElementById(id);
  const e = App.echapper;
  const el = { contenu: $('contenu'), liste: $('articles'), form: $('form-ajout') };

  let articles = [];
  let aSupprimer = null;
  let minuteur;
  let enSaisie = false;
  const verrou = App.protegerParCode({ contenu: el.contenu });

  function afficher() {
    el.liste.innerHTML = articles
      .map((a) => `
        <li>
          <form class="ligne-produit" data-article="${a.id}" autocomplete="off">
            <label class="sr-only" for="nom-${a.id}">Nom</label>
            <input id="nom-${a.id}" class="champ-nom" type="text" maxlength="40" value="${e(a.nom)}" required>
            <label class="champ-delai-libelle">en
              <input class="champ-unite" name="unite" type="text" maxlength="20" value="${e(a.unite)}" aria-label="Unité pour ${e(a.nom)}">
            </label>
            <label class="champ-delai-libelle">alerte à
              <input class="champ-delai" name="seuil" type="number" min="0" step="1" value="${a.seuil}" required aria-label="Seuil d'alerte pour ${e(a.nom)}">
              ${a.seuil ? '' : '<span class="badge-exemple">à régler</span>'}
            </label>
            <span class="note">stock : ${a.quantite}</span>
            <button type="submit">Enregistrer</button>
            <button type="button" class="danger ${aSupprimer === a.id ? 'confirmer' : ''}" data-supprimer="${a.id}">
              ${aSupprimer === a.id ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </form>
        </li>`)
      .join('');
  }

  el.liste.addEventListener('focusin', () => (enSaisie = true));
  el.liste.addEventListener('focusout', () => (enSaisie = false));

  el.liste.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target.closest('[data-article]');
    try {
      const a = await App.api('POST', `/api/stocks/articles/${f.dataset.article}/modifier`, {
        nom: f.querySelector('.champ-nom').value,
        unite: f.unite.value,
        seuil: Number(f.seuil.value),
      });
      enSaisie = false;
      if (document.activeElement) document.activeElement.blur();
      App.toast(`${a.nom} : alerte à ${a.seuil} ${a.unite}`, 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  el.liste.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-supprimer]');
    if (!b) return;
    const id = b.dataset.supprimer;
    clearTimeout(minuteur);
    if (aSupprimer !== id) {
      aSupprimer = id;
      afficher();
      minuteur = setTimeout(() => { aSupprimer = null; afficher(); }, 4000);
      return;
    }
    aSupprimer = null;
    try {
      const a = await App.api('POST', `/api/stocks/articles/${id}/supprimer`);
      App.toast(`« ${a.nom} » n'est plus suivi`, 'succes');
    } catch (err) {
      verrou.erreur(err);
      afficher();
    }
  });

  el.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const a = await App.api('POST', '/api/stocks/articles', {
        nom: $('nouveau-nom').value,
        unite: $('nouvelle-unite').value,
        seuil: Number($('nouveau-seuil').value || 0),
      });
      el.form.reset();
      App.toast(`« ${a.nom} » ajouté`, 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  App.connecter('/api/stocks/events', (etat) => {
    articles = etat.articles;
    if (!enSaisie) afficher();
  }, $('statut'));
})();
