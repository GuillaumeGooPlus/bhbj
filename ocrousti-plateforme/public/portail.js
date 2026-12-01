'use strict';

/* Portail d'accueil : une rubrique par application active, avec ses boutons d'accès. */
(() => {
  const el = {
    applications: document.getElementById('applications'),
    restaurant: document.getElementById('restaurant'),
    version: document.getElementById('version'),
  };

  function afficher(plateforme) {
    const { nom, ville } = plateforme.restaurant;
    el.restaurant.textContent = ville ? `${nom} · ${ville}` : nom;
    el.version.textContent = `version ${plateforme.version}`;

    const actives = plateforme.applications.filter((a) => a.active && a.entrees.length);
    // Avec une seule application, son nom en titre serait superflu.
    const plusieurs = actives.length > 1;
    el.applications.classList.toggle('compact', plusieurs);
    const boutons = (a) =>
      a.entrees
        .map((e, i) => `<a href="${App.echapper(e.chemin)}" class="${i === 0 ? '' : 'secondaire'}">${App.echapper(e.libelle)}</a>`)
        .join('');

    if (!actives.length) {
      el.applications.innerHTML = '<p class="vide-portail">Aucune application active. Activez-en une dans les Réglages.</p>';
      return;
    }
    // La première application (la plus utilisée) garde ses grands boutons ; les autres en cartes.
    const [principale, ...autres] = actives;
    el.applications.innerHTML = `
      <section class="rubrique-app" aria-label="${App.echapper(principale.nom)}">
        ${plusieurs ? `<h2>${App.echapper(principale.nom)}</h2>` : ''}
        <nav class="accueil-choix">${boutons(principale)}</nav>
      </section>
      ${autres.length
        ? `<div class="cartes-apps">
             ${autres
               .map((a) => `
                 <section class="carte-app" aria-label="${App.echapper(a.nom)}">
                   <h2>${App.echapper(a.nom)}</h2>
                   <nav class="accueil-choix">${boutons(a)}</nav>
                 </section>`)
               .join('')}
           </div>`
        : ''}`;
  }

  App.connecter('/api/plateforme/events', afficher, document.getElementById('statut'));
})();
