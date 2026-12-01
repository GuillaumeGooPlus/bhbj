'use strict';

(() => {
  const el = {
    contenu: document.getElementById('contenu'),
    alerteExemple: document.getElementById('alerte-exemple'),
    liste: document.getElementById('friteuses'),
    formAjout: document.getElementById('form-ajout'),
    nom: document.getElementById('nouveau-nom'),
    seuil: document.getElementById('nouveau-seuil'),
  };

  let friteuses = [];
  let aSupprimer = null;
  let minuteurSuppression;
  let enSaisie = false;
  let verrou = null;
  const erreur = (e) => verrou.erreur(e);

  function afficher() {
    el.alerteExemple.hidden = !friteuses.some((f) => f.seuilExemple);
    el.liste.innerHTML = friteuses
      .map(
        (f) => `
        <li>
          <form class="ligne-produit" data-friteuse="${f.id}" autocomplete="off">
            <label class="sr-only" for="nom-${f.id}">Nom</label>
            <input id="nom-${f.id}" class="champ-nom" type="text" maxlength="30" value="${App.echapper(f.nom)}" required>
            <label class="champ-delai-libelle">tous les
              <input class="champ-delai" type="number" min="1" max="60" step="1" value="${f.seuilJours}" required aria-label="Nombre de jours pour ${App.echapper(f.nom)}">
              jours ${f.seuilExemple ? '<span class="badge-exemple">exemple</span>' : ''}
            </label>
            <button type="submit">Enregistrer</button>
            <button type="button" class="danger ${aSupprimer === f.id ? 'confirmer' : ''}" data-supprimer="${f.id}">
              ${aSupprimer === f.id ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </form>
        </li>`
      )
      .join('');
  }

  el.liste.addEventListener('focusin', () => (enSaisie = true));
  el.liste.addEventListener('focusout', () => (enSaisie = false));

  el.liste.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target.closest('[data-friteuse]');
    try {
      const f = await App.api('POST', `/api/huile/friteuses/${form.dataset.friteuse}/modifier`, {
        nom: form.querySelector('.champ-nom').value,
        seuilJours: Number(form.querySelector('.champ-delai').value),
      });
      enSaisie = false;
      if (document.activeElement) document.activeElement.blur();
      const i = friteuses.findIndex((x) => x.id === f.id);
      if (i >= 0) friteuses[i] = f;
      afficher();
      App.toast(`${f.nom} : tous les ${f.seuilJours} jours`, 'succes');
    } catch (e) {
      erreur(e);
    }
  });

  el.liste.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-supprimer]');
    if (!b) return;
    const id = b.dataset.supprimer;
    clearTimeout(minuteurSuppression);
    if (aSupprimer !== id) {
      aSupprimer = id;
      afficher();
      minuteurSuppression = setTimeout(() => {
        aSupprimer = null;
        afficher();
      }, 4000);
      return;
    }
    aSupprimer = null;
    try {
      const f = await App.api('POST', `/api/huile/friteuses/${id}/supprimer`);
      App.toast(`« ${f.nom} » supprimée`, 'succes');
    } catch (e) {
      erreur(e);
      afficher();
    }
  });

  el.formAjout.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const f = await App.api('POST', '/api/huile/friteuses', { nom: el.nom.value, seuilJours: Number(el.seuil.value) });
      el.nom.value = el.seuil.value = '';
      App.toast(`« ${f.nom} » ajoutée`, 'succes');
    } catch (e) {
      erreur(e);
    }
  });

  verrou = App.protegerParCode({ contenu: el.contenu });

  App.connecter('/api/huile/events', (etat) => {
    friteuses = etat.friteuses;
    if (!enSaisie) afficher();
  }, document.getElementById('statut'));
})();
