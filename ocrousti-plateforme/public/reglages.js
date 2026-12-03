'use strict';

/* Réglages généraux : applications actives, sons des alertes, restaurant, code PIN. */
(() => {
  const el = {
    contenu: document.getElementById('contenu'),
    alertePin: document.getElementById('alerte-pin'),
    applications: document.getElementById('applications'),
    sons: document.getElementById('sons'),
    formRestaurant: document.getElementById('form-restaurant'),
    nom: document.getElementById('restaurant-nom'),
    ville: document.getElementById('restaurant-ville'),
    formPin: document.getElementById('form-pin'),
    pin1: document.getElementById('pin-1'),
    pin2: document.getElementById('pin-2'),
    version: document.getElementById('version'),
  };

  let plateforme = null;
  let restaurantRempli = false;

  const verrou = App.protegerParCode({ contenu: el.contenu });

  function afficher() {
    el.alertePin.hidden = !plateforme.pinParDefaut;
    el.version.textContent = `Plateforme O'Crousti, version ${plateforme.version}`;

    // Champs remplis une seule fois, pour ne pas écraser une saisie en cours.
    if (!restaurantRempli) {
      el.nom.value = plateforme.restaurant.nom;
      el.ville.value = plateforme.restaurant.ville;
      restaurantRempli = true;
    }

    el.applications.innerHTML = plateforme.applications
      .map(
        (a) => `
        <div class="option">
          <div class="texte">
            <h2 id="titre-app-${a.id}">${App.echapper(a.nom)}</h2>
            <p>${App.echapper(a.description)}</p>
            ${a.active && a.reglages
              ? `<p><a class="btn-lien" href="${App.echapper(a.reglages)}">Réglages de l'application</a></p>`
              : ''}
          </div>
          <button type="button" class="interrupteur" role="switch" aria-checked="${a.active}"
                  aria-labelledby="titre-app-${a.id}" data-app="${a.id}"></button>
        </div>`
      )
      .join('');
  }

  /* ---------- Sons des alertes ---------- */

  const optionsSons = Object.entries(App.SONS)
    .map(([id, s]) => `<option value="${id}">${App.echapper(s.nom)}</option>`)
    .join('');
  let sonsEnAttente = false; // un nouvel état est arrivé pendant qu'un réglage était en cours

  function afficherSons() {
    // Ne pas reconstruire la liste sous le doigt du gérant (menu ouvert, curseur en cours).
    const actif = document.activeElement;
    if (actif && el.sons.contains(actif) && /^(SELECT|INPUT)$/.test(actif.tagName)) {
      sonsEnAttente = true;
      return;
    }
    sonsEnAttente = false;
    const alertes = plateforme.alertes || [];
    if (!alertes.length) {
      el.sons.innerHTML = '<p class="note">Aucune application active ne joue de son.</p>';
      return;
    }
    el.sons.innerHTML = alertes
      .map((a) => {
        const r = a.reglage;
        const id = a.cle.replace(/\W/g, '-');
        return `
        <div class="option son-alerte ${r.actif ? '' : 'coupe'}" data-cle="${App.echapper(a.cle)}">
          <div class="texte">
            <h2 id="titre-son-${id}">${App.echapper(a.nom)}</h2>
            <p>${a.ecran ? `Écran ${App.echapper(a.ecran)} · ` : ''}${App.echapper(a.appNom)}${r.actif ? '' : ' · <strong>son coupé</strong>'}</p>
            <div class="reglage-son">
              <label>Son
                <select name="son">${optionsSons}</select>
              </label>
              <label>Volume <output>${r.volume} %</output>
                <input type="range" name="volume" min="0" max="100" step="5" value="${r.volume}">
              </label>
              <label>Répétitions
                <select name="repetitions">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">${n} fois</option>`).join('')}</select>
              </label>
              <button type="button" class="btn-ecouter" data-ecouter>Écouter</button>
            </div>
            ${a.modifie ? '<button type="button" class="bouton-lien" data-defaut>Revenir au réglage d\'origine</button>' : ''}
          </div>
          <button type="button" class="interrupteur" role="switch" aria-checked="${r.actif}"
                  aria-label="Son activé : ${App.echapper(a.nom)}" data-actif></button>
        </div>`;
      })
      .join('');
    for (const a of alertes) {
      const carte = el.sons.querySelector(`[data-cle="${CSS.escape(a.cle)}"]`);
      carte.querySelector('[name="son"]').value = a.reglage.son;
      carte.querySelector('[name="repetitions"]').value = String(a.reglage.repetitions);
    }
  }

  function lireCarte(carte) {
    return {
      cle: carte.dataset.cle,
      son: carte.querySelector('[name="son"]').value,
      volume: Number(carte.querySelector('[name="volume"]').value),
      repetitions: Number(carte.querySelector('[name="repetitions"]').value),
      actif: carte.querySelector('[data-actif]').getAttribute('aria-checked') === 'true',
    };
  }

  async function enregistrerSon(corps) {
    try {
      await App.api('POST', '/api/plateforme/sons', corps);
      App.toast('Son enregistré', 'succes');
    } catch (e) {
      verrou.erreur(e);
    }
  }

  el.sons.addEventListener('input', (ev) => {
    if (ev.target.name !== 'volume') return;
    ev.target.closest('label').querySelector('output').textContent = `${ev.target.value} %`;
  });

  el.sons.addEventListener('change', (ev) => {
    const carte = ev.target.closest('.son-alerte');
    if (!carte) return;
    ev.target.blur(); // l'état publié par le serveur peut ensuite redessiner la liste
    enregistrerSon(lireCarte(carte));
  });

  el.sons.addEventListener('focusout', () => {
    setTimeout(() => {
      if (sonsEnAttente) afficherSons();
    }, 0);
  });

  el.sons.addEventListener('click', (ev) => {
    const carte = ev.target.closest('.son-alerte');
    if (!carte) return;
    if (ev.target.closest('[data-ecouter]')) {
      App.debloquerSon();
      const r = lireCarte(carte);
      if (r.volume === 0) return App.toast('Volume à 0 % : rien à entendre.', 'info');
      App.jouerMotif(r.son, r.volume, r.repetitions);
      return;
    }
    if (ev.target.closest('[data-actif]')) {
      const r = lireCarte(carte);
      enregistrerSon({ ...r, actif: !r.actif });
      return;
    }
    if (ev.target.closest('[data-defaut]')) enregistrerSon({ cle: carte.dataset.cle, defaut: true });
  });

  el.applications.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-app]');
    if (!b) return;
    const app = plateforme.applications.find((a) => a.id === b.dataset.app);
    b.disabled = true;
    try {
      await App.api('POST', `/api/plateforme/applications/${app.id}`, { active: !app.active });
      App.toast(app.active ? `${app.nom} désactivée` : `${app.nom} activée`, 'succes');
    } catch (e) {
      verrou.erreur(e);
      b.disabled = false;
    }
  });

  el.formRestaurant.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      await App.api('POST', '/api/plateforme/restaurant', { nom: el.nom.value, ville: el.ville.value });
      App.toast('Restaurant enregistré', 'succes');
    } catch (e) {
      verrou.erreur(e);
    }
  });

  el.formPin.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (el.pin1.value !== el.pin2.value) return App.toast('Les deux codes sont différents.', 'erreur');
    try {
      await App.api('POST', '/api/plateforme/pin', { pin: el.pin1.value });
      el.pin1.value = el.pin2.value = '';
      App.toast('Code PIN changé', 'succes');
    } catch (e) {
      verrou.erreur(e);
    }
  });

  App.connecter('/api/plateforme/events', (etat) => {
    plateforme = etat;
    afficher();
    afficherSons();
  }, document.getElementById('statut'));
})();
