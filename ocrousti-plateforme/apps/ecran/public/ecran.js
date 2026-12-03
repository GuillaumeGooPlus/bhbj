'use strict';

/*
 * Écran TV : réunit les ruptures de Demandes cuisine et des Minuteurs de vitrine.
 * Chaque source est suivie séparément : si une application est désactivée, ses ruptures
 * disparaissent de l'écran et la page réessaie régulièrement, sans jamais afficher d'erreur aux clients.
 */
(() => {
  const SOURCES = {
    cuisine: { url: '/api/cuisine/events', extraire: (etat) => etat.plats },
    vitrine: { url: '/api/vitrine/events', extraire: (etat) => etat.produits },
  };
  const NOUVEL_ESSAI_MS = 30000;

  const el = {
    toutDispo: document.getElementById('tout-dispo'),
    ruptures: document.getElementById('ruptures'),
    liste: document.getElementById('liste'),
    nom: document.getElementById('nom-restaurant'),
  };

  const epuises = {}; // source → noms épuisés

  function afficher() {
    // Même produit signalé à deux endroits : affiché une seule fois.
    const noms = [...new Set(Object.values(epuises).flat())].sort((a, b) => a.localeCompare(b, 'fr'));
    el.ruptures.hidden = noms.length === 0;
    el.toutDispo.hidden = noms.length > 0;
    el.liste.classList.toggle('nombreuses', noms.length > 6);
    el.liste.innerHTML = noms.map((n) => `<li>${App.echapper(n)}</li>`).join('');
  }

  function suivre(nom, { url, extraire }) {
    let source = null;
    let dernierSignal = Date.now();
    function ouvrir() {
      if (source) source.close();
      source = new EventSource(url);
      source.addEventListener('etat', (ev) => {
        dernierSignal = Date.now();
        epuises[nom] = (extraire(JSON.parse(ev.data)) || []).filter((p) => p.epuise).map((p) => p.nom);
        afficher();
      });
      source.addEventListener('ping', () => (dernierSignal = Date.now()));
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) {
          App.verifierAppareil();
          delete epuises[nom];
          afficher();
          setTimeout(ouvrir, NOUVEL_ESSAI_MS);
        }
      };
    }
    // Connexion silencieusement perdue (Wi-Fi) : on la rouvre.
    setInterval(() => {
      if (Date.now() - dernierSignal > 45000) {
        dernierSignal = Date.now();
        ouvrir();
      }
    }, 10000);
    ouvrir();
  }

  for (const [nom, def] of Object.entries(SOURCES)) suivre(nom, def);

  // Nom du restaurant sous le logo, quand tout est disponible.
  const plateforme = new EventSource('/api/plateforme/events');
  plateforme.addEventListener('etat', (ev) => {
    const { nom, ville } = JSON.parse(ev.data).restaurant;
    el.nom.textContent = ville ? `${nom} · ${ville}` : nom;
  });

  afficher();
})();
