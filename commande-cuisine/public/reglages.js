'use strict';

(() => {
  // Textes affichés pour chaque option (les clés correspondent à OPTIONS dans server.js).
  const DESCRIPTIONS = {
    annulation: {
      titre: 'Annulation des demandes',
      texte: 'La caisse peut annuler une demande en attente (deux appuis : « Annuler » puis « Confirmer ? »). La cuisine est prévenue par une alerte.',
    },
    retablir: {
      titre: 'Rétablir un FAIT appuyé par erreur',
      texte: 'Après chaque FAIT, la cuisine voit un bouton « ANNULER » pendant 8 secondes pour remettre la demande dans la liste, à sa place.',
    },
    alerteCaisse: {
      titre: 'Prévenir la caisse quand c\'est prêt',
      texte: 'Quand la cuisine appuie sur FAIT, la caisse affiche « En route : 5 Frites » avec un petit son.',
    },
    relance: {
      titre: 'Relance sonore des demandes en retard',
      texte: 'Si une demande attend depuis plus longtemps que le délai choisi, la cuisine sonne à nouveau chaque minute jusqu\'au FAIT.',
      choix: { cle: 'delaiRelance', libelle: 'Délai', valeurs: [5, 10, 15], unite: 'min' },
    },
    ruptures: {
      titre: 'Signaler les plats en rupture',
      texte: 'La cuisine dispose d\'un bouton « Ruptures » pour marquer un plat épuisé. Il est alors grisé sur la caisse. Les ruptures s\'effacent chaque jour.',
    },
  };

  const conteneur = document.getElementById('options');
  let options = {};

  /* ---------- Plats ---------- */

  const listePlats = document.getElementById('plats');
  const formAjout = document.getElementById('form-ajout');
  const champAjout = document.getElementById('nouveau-plat');
  let plats = [];
  let enEdition = null; // id du plat en cours de renommage
  let aSupprimer = null; // id du plat dont la suppression attend confirmation
  let minuteurSuppression;

  function afficherPlats() {
    listePlats.innerHTML = plats
      .map((p) => {
        if (p.id === enEdition) {
          return `<li class="plat-edition">
              <form data-renommer="${p.id}" autocomplete="off">
                <label class="sr-only" for="renommer-${p.id}">Nouveau nom</label>
                <input id="renommer-${p.id}" type="text" maxlength="40" value="${App.echapper(p.nom)}" required>
                <button type="submit">Enregistrer</button>
                <button type="button" class="secondaire" data-action="annuler-edition">Annuler</button>
              </form>
            </li>`;
        }
        const confirmer = aSupprimer === p.id;
        return `<li>
            <span class="nom">${App.echapper(p.nom)}</span>
            <button type="button" class="secondaire" data-action="renommer" data-id="${p.id}">Renommer</button>
            <button type="button" class="danger ${confirmer ? 'confirmer' : ''}" data-action="supprimer" data-id="${p.id}">
              ${confirmer ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </li>`;
      })
      .join('');
    const champ = listePlats.querySelector('input');
    if (champ && document.activeElement !== champ) {
      champ.focus();
      champ.select();
    }
  }

  formAjout.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const plat = await App.api('POST', '/api/plats', { nom: champAjout.value });
      champAjout.value = '';
      App.toast(`« ${plat.nom} » ajouté`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
  });

  listePlats.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-action]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.action === 'renommer') {
      enEdition = id;
      aSupprimer = null;
      afficherPlats();
    } else if (b.dataset.action === 'annuler-edition') {
      enEdition = null;
      afficherPlats();
    } else if (b.dataset.action === 'supprimer') {
      clearTimeout(minuteurSuppression);
      if (aSupprimer !== id) {
        aSupprimer = id;
        afficherPlats();
        minuteurSuppression = setTimeout(() => {
          aSupprimer = null;
          afficherPlats();
        }, 4000);
        return;
      }
      aSupprimer = null;
      b.disabled = true;
      try {
        const plat = await App.api('POST', `/api/plats/${id}/supprimer`);
        App.toast(`« ${plat.nom} » supprimé`, 'succes');
      } catch (e) {
        App.toast(e.message, 'erreur');
        afficherPlats();
      }
    }
  });

  listePlats.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target.closest('[data-renommer]');
    try {
      const plat = await App.api('POST', `/api/plats/${form.dataset.renommer}/renommer`, {
        nom: form.querySelector('input').value,
      });
      enEdition = null;
      App.toast(`Renommé en « ${plat.nom} »`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
  });

  /* ---------- Options ---------- */

  function afficher() {
    conteneur.innerHTML = Object.keys(DESCRIPTIONS)
      .filter((cle) => cle in options)
      .map((cle) => {
        const d = DESCRIPTIONS[cle];
        const choix = d.choix && options[cle] && d.choix.cle in options
          ? `<div class="choix-valeur" role="group" aria-label="${App.echapper(d.choix.libelle)}">
               <span>${App.echapper(d.choix.libelle)} :</span>
               ${d.choix.valeurs
                 .map((v) => `<button type="button" data-cle="${d.choix.cle}" data-valeur="${v}"
                               aria-pressed="${options[d.choix.cle] === v}">${v} ${d.choix.unite}</button>`)
                 .join('')}
             </div>`
          : '';
        return `
          <div class="option">
            <div class="texte">
              <h2 id="titre-${cle}">${App.echapper(d.titre)}</h2>
              <p>${App.echapper(d.texte)}</p>
              ${choix}
            </div>
            <button type="button" class="interrupteur" role="switch" aria-checked="${options[cle]}"
                    aria-labelledby="titre-${cle}" data-cle="${cle}"></button>
          </div>`;
      })
      .join('');
  }

  conteneur.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cle]');
    if (!b) return;
    b.disabled = true;
    try {
      const valeur = 'valeur' in b.dataset ? Number(b.dataset.valeur) : !options[b.dataset.cle];
      await App.api('POST', '/api/options', { cle: b.dataset.cle, valeur });
      App.toast('Réglage enregistré', 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
    }
  });

  App.connecter((etat) => {
    options = etat.options || {};
    plats = etat.plats;
    if (enEdition && !plats.some((p) => p.id === enEdition)) enEdition = null;
    // Pendant un renommage, on ne reconstruit pas la liste (le texte saisi serait perdu).
    if (!enEdition) afficherPlats();
    afficher();
  }, document.getElementById('statut'));
})();
