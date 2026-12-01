'use strict';

/* Réglages généraux : applications actives, restaurant, code PIN. */
(() => {
  const el = {
    contenu: document.getElementById('contenu'),
    alertePin: document.getElementById('alerte-pin'),
    applications: document.getElementById('applications'),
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
  }, document.getElementById('statut'));
})();
