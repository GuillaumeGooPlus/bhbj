'use strict';

(() => {
  const el = {
    grille: document.getElementById('grille'),
    choix: document.getElementById('choix'),
    qte: document.getElementById('qte'),
    moins: document.getElementById('btn-moins'),
    plus: document.getElementById('btn-plus'),
    qteRapide: document.getElementById('qte-rapide'),
    mesures: document.getElementById('mesures'),
    uniteQte: document.getElementById('unite-qte'),
    complement: document.getElementById('complement'),
    urgent: document.getElementById('btn-urgent'),
    envoyer: document.getElementById('btn-envoyer'),
    attente: document.getElementById('attente'),
    attenteVide: document.getElementById('attente-vide'),
    nbAttente: document.getElementById('nb-attente'),
    organiser: document.getElementById('btn-organiser'),
    aideOrganiser: document.getElementById('aide-organiser'),
    statut: document.getElementById('statut'),
  };

  const { MESURES, mesuresDuPlat, texteQuantite, nombre } = Unites;
  const LIBELLES_MESURE = { unite: 'Unités', grille: 'Grilles' };
  // Quantité de départ : 1 grille, 3 nems, 1 paquet…
  const qteDepart = (mesure) => Math.max(MESURES[mesure].min, mesure === 'piece' ? 3 : 1);

  let plats = [];
  let demandes = [];
  let options = {};
  let aConfirmer = null; // id de la demande dont l'annulation attend confirmation
  let minuteurConfirmation;
  let modeOrganiser = false;
  let envoiEnCours = false;

  // Demande en préparation : un plat, une quantité, urgent ou non.
  // L'idClient reste le même tant que l'envoi n'a pas réussi : pas de doublon si on réessaie.
  // complement : plat qui finit la grille entamée (½ grille), ou null.
  const nouvelleDemande = () => ({ idClient: App.nouvelId(), platId: null, qte: 1, mesure: 'portion', complement: null, urgent: false });
  let demande = nouvelleDemande();

  const platChoisi = () => plats.find((p) => p.id === demande.platId);

  // Grille entamée : ½, 1½, 2½…
  const grilleEntamee = () => demande.mesure === 'grille' && Math.abs((demande.qte % 1) - 0.5) < 1e-9;
  const nomPlat = (id) => (plats.find((p) => p.id === id) || {}).nom || '';
  const texteComplement = (c) => (c ? ` + ½ ${c.nom || nomPlat(c.platId || c)}` : '');

  /* ---------- Boutons des plats ---------- */

  function afficherGrille() {
    el.grille.classList.toggle('organiser', modeOrganiser);
    el.grille.innerHTML = plats
      .map((p, i) => {
        const choisi = !modeOrganiser && p.id === demande.platId;
        const epuise = !modeOrganiser && p.epuise;
        const fleches = modeOrganiser
          ? `<span class="fleches">
               <button type="button" data-deplacer="-1" data-index="${i}" aria-label="Avancer ${App.echapper(p.nom)}" ${i === 0 ? 'disabled' : ''}>◀</button>
               <button type="button" data-deplacer="1" data-index="${i}" aria-label="Reculer ${App.echapper(p.nom)}" ${i === plats.length - 1 ? 'disabled' : ''}>▶</button>
             </span>`
          : '';
        return `<div class="plat ${choisi ? 'choisi' : ''} ${epuise ? 'epuise' : ''}" data-plat="${p.id}"
                     ${modeOrganiser ? '' : `role="button" tabindex="${epuise ? -1 : 0}" aria-pressed="${choisi}" aria-disabled="${epuise}"`}>
                  <span class="nom-plat">${App.echapper(p.nom)}</span>${epuise ? '<span class="mention-epuise">Épuisé</span>' : ''}${fleches}
                </div>`;
      })
      .join('');
  }

  async function deplacer(i, sens) {
    const j = i + sens;
    if (j < 0 || j >= plats.length) return;
    [plats[i], plats[j]] = [plats[j], plats[i]];
    afficherGrille();
    try {
      await App.api('POST', '/api/cuisine/plats/ordre', { ids: plats.map((p) => p.id) });
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
  }

  function choisir(platId) {
    const plat = plats.find((p) => p.id === platId);
    if (!plat || plat.epuise) return App.toast(`${plat ? plat.nom : 'Ce plat'} est épuisé`, 'erreur');
    // Toucher à nouveau le même plat ajoute une unité (½ grille, 3 nems…) ; un autre plat repart au départ.
    if (demande.platId === platId) {
      const m = MESURES[demande.mesure];
      demande.qte = Math.min(m.max, demande.qte + m.pas);
    } else {
      demande.platId = platId;
      demande.mesure = mesuresDuPlat(plat)[0];
      demande.qte = qteDepart(demande.mesure);
    }
    afficherGrille();
    afficherDemande();
  }

  el.grille.addEventListener('click', (ev) => {
    const fleche = ev.target.closest('[data-deplacer]');
    if (fleche) return deplacer(Number(fleche.dataset.index), Number(fleche.dataset.deplacer));
    if (modeOrganiser) return;
    const bouton = ev.target.closest('[data-plat]');
    if (bouton) choisir(bouton.dataset.plat);
  });

  el.grille.addEventListener('keydown', (ev) => {
    if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.dataset.plat && !modeOrganiser) {
      ev.preventDefault();
      choisir(ev.target.dataset.plat);
    }
  });

  el.organiser.addEventListener('click', () => {
    modeOrganiser = !modeOrganiser;
    el.organiser.setAttribute('aria-pressed', String(modeOrganiser));
    el.organiser.textContent = modeOrganiser ? 'Terminé' : 'Organiser les plats';
    el.aideOrganiser.hidden = !modeOrganiser;
    afficherGrille();
  });

  /* ---------- Demande ---------- */

  function afficherDemande() {
    const plat = platChoisi();
    const m = MESURES[demande.mesure] || MESURES.portion;
    el.choix.textContent = plat ? plat.nom : 'Touchez un plat';
    el.choix.classList.toggle('vide', !plat);

    // Poulet entier : choix entre unités et grilles.
    const mesures = plat ? mesuresDuPlat(plat) : [];
    el.mesures.hidden = mesures.length < 2;
    el.mesures.innerHTML = mesures.length < 2 ? '' : mesures
      .map((x) => `<button type="button" data-mesure="${x}" aria-pressed="${x === demande.mesure}">${LIBELLES_MESURE[x] || x}</button>`)
      .join('');

    el.qte.textContent = nombre(demande.qte);
    const mot = texteQuantite(demande.qte, demande.mesure).replace(/^\S+\s?/, '');
    el.uniteQte.textContent = plat ? (mot || (demande.mesure === 'piece' ? 'pièces (par 3)' : 'portion' + (demande.qte >= 2 ? 's' : ''))) : '';
    el.moins.disabled = !plat || demande.qte - m.pas < m.min - 1e-9;
    el.plus.disabled = !plat || demande.qte + m.pas > m.max + 1e-9;
    el.qteRapide.innerHTML = m.rapides
      .map((q) => `<button type="button" data-qte="${q}" aria-pressed="${Boolean(plat) && q === demande.qte}" ${plat ? '' : 'disabled'}>${nombre(q)}</button>`)
      .join('');
    // Compléter la grille entamée avec ½ grille d'un autre plat.
    if (!grilleEntamee()) demande.complement = null;
    const candidats = grilleEntamee()
      ? plats.filter((p) => p.id !== demande.platId && !p.epuise && mesuresDuPlat(p).includes('grille'))
      : [];
    if (demande.complement && !candidats.some((p) => p.id === demande.complement)) demande.complement = null;
    el.complement.hidden = candidats.length === 0;
    el.complement.innerHTML = candidats.length
      ? `<span class="titre-complement">Compléter la grille avec ½ grille de :</span>
         ${candidats.map((p) => `<button type="button" data-complement="${p.id}" aria-pressed="${p.id === demande.complement}">${App.echapper(p.nom)}</button>`).join('')}`
      : '';

    el.urgent.setAttribute('aria-pressed', String(demande.urgent));
    el.envoyer.classList.toggle('urgent', demande.urgent);
    el.envoyer.disabled = !plat || envoiEnCours;
    el.envoyer.textContent = plat
      ? `Envoyer ${texteQuantite(demande.qte, demande.mesure)} ${plat.nom}${demande.complement ? texteComplement(demande.complement) : ''}${demande.urgent ? ' · URGENT' : ''}`
      : 'Envoyer en cuisine';
  }

  el.moins.addEventListener('click', () => {
    const m = MESURES[demande.mesure];
    demande.qte = Math.max(m.min, demande.qte - m.pas);
    afficherDemande();
  });

  el.plus.addEventListener('click', () => {
    const m = MESURES[demande.mesure];
    demande.qte = Math.min(m.max, demande.qte + m.pas);
    afficherDemande();
  });

  el.mesures.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-mesure]');
    if (!b || b.dataset.mesure === demande.mesure) return;
    demande.mesure = b.dataset.mesure;
    demande.qte = qteDepart(demande.mesure);
    afficherDemande();
  });

  el.qteRapide.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-qte]');
    if (!b) return;
    demande.qte = Number(b.dataset.qte);
    afficherDemande();
  });

  el.complement.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-complement]');
    if (!b) return;
    // Un second appui sur le même plat retire le complément.
    demande.complement = demande.complement === b.dataset.complement ? null : b.dataset.complement;
    afficherDemande();
  });

  el.urgent.addEventListener('click', () => {
    demande.urgent = !demande.urgent;
    afficherDemande();
  });

  el.envoyer.addEventListener('click', async () => {
    if (envoiEnCours || !platChoisi()) return;
    envoiEnCours = true;
    afficherDemande();
    try {
      const creee = await App.api('POST', '/api/cuisine/demandes', {
        idClient: demande.idClient,
        platId: demande.platId,
        qte: demande.qte,
        mesure: demande.mesure,
        complement: demande.complement,
        urgent: demande.urgent,
      });
      // Ancien serveur encore en marche (pas redémarré après la mise à jour) : il ignore le complément.
      if (demande.complement && !creee.complement) {
        App.toast("Complément NON transmis : le serveur n'est pas à jour. Redémarrez l'application sur l'hébergement, puis renvoyez le complément.", 'erreur');
        demande = nouvelleDemande();
        return;
      }
      App.toast(
        creee.regroupee
          ? `Ajouté : ${texteQuantite(creee.ajout, creee.mesure)} ${creee.nom} (total en attente : ${texteQuantite(creee.qte, creee.mesure)})`
          : `Envoyé : ${texteQuantite(creee.qte, creee.mesure)} ${creee.nom}${texteComplement(creee.complement)}${creee.urgent ? ' (URGENT)' : ''}`,
        'succes'
      );
      demande = nouvelleDemande();
    } catch (e) {
      App.toast(e.message, 'erreur');
    } finally {
      envoiEnCours = false;
      afficherGrille();
      afficherDemande();
    }
  });

  /* ---------- Demandes en attente en cuisine ---------- */

  function afficherAttente() {
    el.attenteVide.hidden = demandes.length > 0;
    el.nbAttente.textContent = demandes.length ? `(${demandes.length})` : '';
    el.attente.innerHTML = demandes
      .map(
        (d) => `
          <li class="${d.urgent ? 'urgent' : ''}">
            <span class="resume">
              <strong>${texteQuantite(d.qte, d.mesure)} ${App.echapper(d.nom)}${App.echapper(texteComplement(d.complement))}</strong>
              <span>n°${d.numero} · <span data-depuis="${d.creeeA}">${App.duree(App.maintenant() - d.creeeA)}</span>${options.vu ? (d.vuA ? ' · <b class="etat-vu vu">Vu en cuisine ✓</b>' : ' · <b class="etat-vu">Pas encore vu</b>') : ''}</span>
            </span>
            <button type="button" data-urgent="${d.id}" aria-pressed="${d.urgent}">
              ${d.urgent ? 'Urgent ✓' : 'Urgent'}
            </button>
            ${options.annulation ? `<button type="button" class="annuler ${aConfirmer === d.id ? 'confirmer' : ''}" data-annuler="${d.id}">
              ${aConfirmer === d.id ? 'Confirmer ?' : 'Annuler'}
            </button>` : ''}
          </li>`
      )
      .join('');
  }

  el.attente.addEventListener('click', async (ev) => {
    const annuler = ev.target.closest('[data-annuler]');
    if (annuler) return demanderAnnulation(annuler);
    const b = ev.target.closest('[data-urgent]');
    if (!b) return;
    const d = demandes.find((x) => x.id === b.dataset.urgent);
    if (!d) return;
    b.disabled = true;
    try {
      await App.api('POST', `/api/cuisine/demandes/${d.id}/urgent`, { urgent: !d.urgent });
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
    }
  });

  // Annulation en deux appuis : « Annuler » puis « Confirmer ? » dans les 4 secondes.
  async function demanderAnnulation(bouton) {
    const id = bouton.dataset.annuler;
    clearTimeout(minuteurConfirmation);
    if (aConfirmer !== id) {
      aConfirmer = id;
      afficherAttente();
      minuteurConfirmation = setTimeout(() => {
        aConfirmer = null;
        afficherAttente();
      }, 4000);
      return;
    }
    aConfirmer = null;
    bouton.disabled = true;
    try {
      const d = await App.api('POST', `/api/cuisine/demandes/${id}/annuler`);
      App.toast(`Annulé : ${texteQuantite(d.qte, d.mesure)} ${d.nom}${texteComplement(d.complement)}`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
      afficherAttente();
    }
  }

  setInterval(() => {
    for (const s of el.attente.querySelectorAll('[data-depuis]')) {
      s.textContent = App.duree(App.maintenant() - Number(s.dataset.depuis));
    }
  }, 1000);

  // Le son se débloque au premier appui sur l'écran de caisse.
  document.addEventListener('pointerdown', App.debloquerSon, { once: true });

  /* ---------- Temps réel ---------- */

  App.connecter('/api/cuisine/events', (etat) => {
    plats = etat.plats;
    demandes = etat.demandes;
    options = etat.options || {};
    if (demande.platId && !platChoisi()) demande.platId = null; // plat retiré de la carte
    if (platChoisi() && platChoisi().epuise) {
      App.toast(`${platChoisi().nom} vient d'être signalé épuisé`, 'erreur');
      demande.platId = null;
      demande.qte = 1;
    }
    afficherGrille();
    afficherDemande();
    afficherAttente();
  }, el.statut, {
    faite: (d) => {
      if (!options.alerteCaisse) return;
      App.toast(`En route : ${texteQuantite(d.qte, d.mesure)} ${d.nom}`, 'succes');
      App.jouerSon('cuisine.faite');
    },
    retablie: (d) => {
      if (!options.alerteCaisse) return;
      App.toast(`Remis en attente : ${texteQuantite(d.qte, d.mesure)} ${d.nom}`, 'info');
    },
  });

  afficherDemande();
})();
