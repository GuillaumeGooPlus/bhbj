'use strict';

(() => {
  // Délais au-delà desquels une demande passe à l'orange puis au rouge.
  const MINUTES_ORANGE = 5;
  const MINUTES_ROUGE = 10;
  const SECONDES_RETABLIR = 8; // durée d'affichage du bandeau « Annuler » après un FAIT

  const el = {
    liste: document.getElementById('liste'),
    vide: document.getElementById('vide'),
    compteur: document.getElementById('compteur'),
    statut: document.getElementById('statut'),
    demarrer: document.getElementById('demarrer'),
    bandeau: document.getElementById('bandeau-retablir'),
    bandeauTexte: document.getElementById('bandeau-texte'),
    retablir: document.getElementById('btn-retablir'),
  };

  let options = {};
  let plats = [];

  // Nom affiché en cuisine (ex. : en plusieurs langues) ; à défaut, le nom normal du plat.
  const nomCuisine = (platId, nomParDefaut) => {
    const plat = plats.find((p) => p.id === platId);
    return (plat && plat.nomCuisine) || nomParDefaut;
  };
  // « GRILLE », « PAQUETS », « UNITÉS » à côté de la quantité ; rien pour les portions et les pièces.
  const motMesure = (d) => {
    const mot = Unites.texteQuantite(d.qte, d.mesure).replace(/^\S+\s?/, '');
    return mot ? `<span class="mesure">${mot}</span>` : '';
  };
  // Grille partagée : « + ½ Ailes » pour finir la grille.
  /*
   * Visuels détourés des plats (apps/cuisine/public/visuels/<id du plat>.webp), repris de la carte
   * O'Crousti. Un plat ajouté plus tard sans visuel s'affiche simplement sans image.
   */
  const VISUELS = new Set(['poulet-entier', 'cuisses', 'pilons', 'ailes', 'blanc-de-poulet', 'tenders', 'saucisses',
    'donuts-poulet-cheese', 'nems', 'bricks', 'riz-oriental', 'riz-crousti', 'pates-cremo', 'potatoes', 'patates-sautees', 'allocos',
    'frites', 'riz-tasty-thai', 'riz-tasty-curry', 'frites-de-patate-douce']);
  // Plats créés ou renommés par le gérant : on reconnaît le visuel à des mots du nom affiché,
  // avant l'identifiant (un plat renommé garde son ancien identifiant).
  const ALIAS_VISUELS = [
    [/douce|sweet|batata/, 'frites-de-patate-douce'],
    [/thai/, 'riz-tasty-thai'],
    [/curry/, 'riz-tasty-curry'],
    [/sautee/, 'patates-sautees'],
  ];
  const motsDe = (texte) => String(texte || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const parAlias = (texte) => (ALIAS_VISUELS.find(([motif]) => motif.test(texte)) || [])[1] || null;
  function fichierVisuel(platId, nom) {
    const parNom = parAlias(motsDe(nom));
    if (parNom) return parNom;
    if (!platId) return null;
    const id = String(platId).replace(/-\d+$/, '');
    return VISUELS.has(id) ? id : parAlias(id);
  }
  const urlVisuel = (platId, nom) => {
    const fichier = fichierVisuel(platId, nom);
    return fichier ? `/apps/cuisine/visuels/${fichier}.webp` : null;
  };
  function visuel(d) {
    const principal = urlVisuel(d.platId, d.nom);
    const second = d.complement ? urlVisuel(d.complement.platId, d.complement.nom) : null;
    if (!principal && !second) return '<div class="visuel vide" aria-hidden="true"></div>';
    return `<div class="visuel${second ? ' double' : ''}" aria-hidden="true">
      ${principal ? `<img src="${principal}" alt="" loading="lazy" decoding="async">` : ''}
      ${second ? `<img class="visuel-complement" src="${second}" alt="" loading="lazy" decoding="async">` : ''}
    </div>`;
  }

  const suffixeComplement = (d) => (d.complement ? ` + ½ ${nomCuisine(d.complement.platId, d.complement.nom)}` : '');
  let derniereFaite = null;
  let minuteurBandeau;

  let demandes = [];
  let connues = null; // id → { urgent, qte }, pour repérer les changements
  let aMettreEnValeur = new Set(); // demandes dont la quantité vient d'augmenter
  const vues = new Set(); // toutes les demandes déjà affichées (une demande rétablie ne resonne pas)

  /* ---------- Son ---------- */

  // Les navigateurs bloquent le son tant que l'écran n'a pas été touché : d'où le bouton « Démarrer ».
  el.demarrer.addEventListener('click', () => {
    App.debloquerSon();
    el.demarrer.hidden = true;
    App.jouerSon('cuisine.nouvelle', { forcer: true });
  });

  // Sons choisis par le gérant (Réglages généraux → Sons des alertes).
  const alerteNouvelle = () => App.jouerSon('cuisine.nouvelle');
  const alerteUrgente = () => App.jouerSon('cuisine.urgente');
  const alerteRelance = () => App.jouerSon('cuisine.relance');

  function flash() {
    document.body.classList.remove('flash');
    void document.body.offsetWidth; // relance l'animation
    document.body.classList.add('flash');
  }

  document.body.addEventListener('animationend', () => document.body.classList.remove('flash'));

  /* ---------- Affichage ---------- */

  function classeAge(creeeA) {
    const minutes = (App.maintenant() - creeeA) / 60000;
    if (minutes >= MINUTES_ROUGE) return 'age-2';
    if (minutes >= MINUTES_ORANGE) return 'age-1';
    return '';
  }

  function afficher() {
    el.vide.hidden = demandes.length > 0;
    el.compteur.textContent = demandes.length ? `${demandes.length} en attente` : '';
    el.liste.innerHTML = demandes
      .map(
        (d) => `
        <li class="carte ${d.urgent ? 'urgent' : ''} ${classeAge(d.creeeA)} ${aMettreEnValeur.has(d.id) ? 'augmentee' : ''}" data-id="${d.id}" data-depuis="${d.creeeA}">
          <div class="info">
            <span class="num">n°${d.numero}</span>
            ${d.urgent ? '<span class="badge-urgent">URGENT</span>' : ''}
            <span class="temps">${App.duree(App.maintenant() - d.creeeA)}</span>
          </div>
          ${visuel(d)}
          ${d.complement ? '<div class="quoi-bloc">' : ''}
          <p class="quoi"><span class="q">${Unites.nombre(d.qte)}</span>${motMesure(d)}${App.echapper(nomCuisine(d.platId, d.nom))}</p>
          ${d.complement ? `<p class="quoi complement"><span class="plus-grille">+</span><span class="q">½</span><span class="mesure">grille</span>${App.echapper(nomCuisine(d.complement.platId, d.complement.nom))}</p></div>` : ''}
          <div class="actions-carte">
          ${options.vu && !d.vuA ? `<button type="button" class="btn-vu" data-vu="${d.id}" aria-label="Vu : ${Unites.texteQuantite(d.qte, d.mesure)} ${App.echapper(d.nom)}">VU</button>` : ''}
          ${options.vu && d.vuA ? '<span class="vu-ok" aria-label="Vu">Vu ✓</span>' : ''}
          <button type="button" class="btn-fait" data-fait="${d.id}" aria-label="Terminé : ${Unites.texteQuantite(d.qte, d.mesure)} ${App.echapper(d.nom)}${App.echapper(suffixeComplement(d))}">FAIT</button>
          </div>
        </li>`
      )
      .join('');
  }

  // Relance sonore (option) : une fois par minute tant qu'une demande dépasse le délai.
  let derniereRelance = 0;
  function verifierRelance() {
    if (!options.relance || Date.now() - derniereRelance < 60000) return;
    const limite = (options.delaiRelance || 10) * 60000;
    if (demandes.some((d) => App.maintenant() - d.creeeA >= limite)) {
      derniereRelance = Date.now();
      alerteRelance();
      flash();
    }
  }

  // Mise à jour des chronomètres sans reconstruire la liste (aucun appui perdu).
  setInterval(() => {
    verifierRelance();
    for (const carte of el.liste.querySelectorAll('.carte')) {
      const depuis = Number(carte.dataset.depuis);
      carte.querySelector('.temps').textContent = App.duree(App.maintenant() - depuis);
      carte.classList.remove('age-1', 'age-2');
      const age = classeAge(depuis);
      if (age) carte.classList.add(age);
    }
  }, 1000);

  el.liste.addEventListener('click', async (ev) => {
    const vu = ev.target.closest('[data-vu]');
    if (vu && !vu.disabled) {
      vu.disabled = true;
      vu.textContent = '…';
      try {
        await App.api('POST', `/api/cuisine/demandes/${vu.dataset.vu}/vu`);
      } catch (e) {
        App.toast(e.message, 'erreur');
        vu.disabled = false;
        vu.textContent = 'VU';
      }
      return;
    }
    const b = ev.target.closest('[data-fait]');
    if (!b || b.disabled) return;
    b.disabled = true;
    b.textContent = '…';
    try {
      const faite = await App.api('POST', `/api/cuisine/demandes/${b.dataset.fait}/fait`);
      if (options.retablir) montrerBandeau(faite);
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
      b.textContent = 'FAIT';
    }
  });

  /* ---------- Rétablir un FAIT appuyé par erreur ---------- */

  function cacherBandeau() {
    el.bandeau.hidden = true;
    derniereFaite = null;
  }

  function montrerBandeau(d) {
    derniereFaite = d;
    el.bandeauTexte.textContent = `Validé : ${Unites.texteQuantite(d.qte, d.mesure)} ${nomCuisine(d.platId, d.nom)}${suffixeComplement(d)}`;
    el.retablir.disabled = false;
    el.bandeau.hidden = false;
    clearTimeout(minuteurBandeau);
    minuteurBandeau = setTimeout(cacherBandeau, SECONDES_RETABLIR * 1000);
  }

  el.retablir.addEventListener('click', async () => {
    if (!derniereFaite) return;
    el.retablir.disabled = true;
    try {
      await App.api('POST', `/api/cuisine/demandes/${derniereFaite.id}/retablir`);
      App.toast('Demande remise dans la liste', 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
    clearTimeout(minuteurBandeau);
    cacherBandeau();
  });

  /* ---------- Ruptures (option) ---------- */

  const btnRuptures = document.getElementById('btn-ruptures');
  const panneauRuptures = document.getElementById('panneau-ruptures');
  const listeRuptures = document.getElementById('liste-ruptures');

  function afficherRuptures() {
    btnRuptures.hidden = !options.ruptures;
    if (!options.ruptures) panneauRuptures.hidden = true;
    const nb = plats.filter((p) => p.epuise).length;
    btnRuptures.textContent = nb ? `Ruptures (${nb})` : 'Ruptures';
    btnRuptures.classList.toggle('actif', nb > 0);
    listeRuptures.innerHTML = plats
      .map(
        (p) => `<button type="button" class="rupture ${p.epuise ? 'epuise' : ''}" data-rupture="${p.id}" aria-pressed="${p.epuise}">
                  <span>${App.echapper(p.nomCuisine || p.nom)}</span>
                  <strong>${p.epuise ? 'ÉPUISÉ' : 'Disponible'}</strong>
                </button>`
      )
      .join('');
  }

  btnRuptures.addEventListener('click', () => (panneauRuptures.hidden = false));
  document.getElementById('fermer-ruptures').addEventListener('click', () => (panneauRuptures.hidden = true));

  listeRuptures.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-rupture]');
    if (!b) return;
    const plat = plats.find((p) => p.id === b.dataset.rupture);
    b.disabled = true;
    try {
      await App.api('POST', `/api/cuisine/plats/${plat.id}/rupture`, { epuise: !plat.epuise });
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
    }
  });

  /* ---------- Temps réel ---------- */

  App.connecter('/api/cuisine/events', (etat) => {
    demandes = etat.demandes;
    options = etat.options || {};
    plats = etat.plats;
    afficherRuptures();
    if (!options.retablir) cacherBandeau();

    if (connues) {
      const nouvelles = demandes.filter((d) => !vues.has(d.id));
      const devenuesUrgentes = demandes.filter((d) => d.urgent && connues.has(d.id) && !connues.get(d.id).urgent);
      const augmentees = demandes.filter((d) => connues.has(d.id) && d.qte > connues.get(d.id).qte);
      aMettreEnValeur = new Set(augmentees.map((d) => d.id));
      if (nouvelles.some((d) => d.urgent) || devenuesUrgentes.length) {
        alerteUrgente();
        flash();
      } else if (nouvelles.length || augmentees.length) {
        alerteNouvelle();
        flash();
      }
    }
    connues = new Map(demandes.map((d) => [d.id, { urgent: d.urgent, qte: d.qte }]));
    for (const d of demandes) vues.add(d.id);

    afficher();
  }, el.statut, {
    annulation: (d) => {
      App.toast(`ANNULÉ : ${Unites.texteQuantite(d.qte, d.mesure)} ${nomCuisine(d.platId, d.nom)}${suffixeComplement(d)} (n°${d.numero})`, 'erreur');
      App.jouerSon('cuisine.annulation');
    },
  }, { garderEnArrierePlan: true });
})();
