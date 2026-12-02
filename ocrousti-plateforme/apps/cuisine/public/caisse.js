'use strict';

(() => {
  const el = {
    grille: document.getElementById('grille'),
    choix: document.getElementById('choix'),
    qte: document.getElementById('qte'),
    moins: document.getElementById('btn-moins'),
    plus: document.getElementById('btn-plus'),
    qteRapide: document.getElementById('qte-rapide'),
    urgent: document.getElementById('btn-urgent'),
    envoyer: document.getElementById('btn-envoyer'),
    attente: document.getElementById('attente'),
    attenteVide: document.getElementById('attente-vide'),
    nbAttente: document.getElementById('nb-attente'),
    organiser: document.getElementById('btn-organiser'),
    aideOrganiser: document.getElementById('aide-organiser'),
    statut: document.getElementById('statut'),
  };

  const QTE_MAX = 99;

  let plats = [];
  let demandes = [];
  let options = {};
  let aConfirmer = null; // id de la demande dont l'annulation attend confirmation
  let minuteurConfirmation;
  let modeOrganiser = false;
  let envoiEnCours = false;

  // Demande en préparation : un plat, une quantité, urgent ou non.
  // L'idClient reste le même tant que l'envoi n'a pas réussi : pas de doublon si on réessaie.
  const nouvelleDemande = () => ({ idClient: App.nouvelId(), platId: null, qte: 1, urgent: false });
  let demande = nouvelleDemande();

  // Nom en plusieurs langues (« Frites - بطاطس مقلية - ফ্রাই ») : une langue par ligne sur les boutons,
  // chacune avec son propre sens d'écriture (l'arabe s'écrit de droite à gauche).
  const lignesNom = (nom) =>
    nom
      .split(' - ')
      .map((partie) => `<span class="ligne-nom" dir="auto">${App.echapper(partie)}</span>`)
      .join('');

  const platChoisi = () => plats.find((p) => p.id === demande.platId);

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
                  <span class="nom-plat">${lignesNom(p.nom)}</span>${epuise ? '<span class="mention-epuise">Épuisé</span>' : ''}${fleches}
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
    // Toucher à nouveau le même plat ajoute 1 ; un autre plat repart à 1.
    if (demande.platId === platId) demande.qte = Math.min(QTE_MAX, demande.qte + 1);
    else {
      demande.platId = platId;
      demande.qte = 1;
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
    el.choix.textContent = plat ? plat.nom : 'Touchez un plat';
    el.choix.classList.toggle('vide', !plat);
    el.qte.textContent = demande.qte;
    el.moins.disabled = !plat || demande.qte <= 1;
    el.plus.disabled = !plat || demande.qte >= QTE_MAX;
    for (const b of el.qteRapide.querySelectorAll('button')) {
      b.disabled = !plat;
      b.setAttribute('aria-pressed', String(plat && Number(b.dataset.qte) === demande.qte));
    }
    el.urgent.setAttribute('aria-pressed', String(demande.urgent));
    el.envoyer.classList.toggle('urgent', demande.urgent);
    el.envoyer.disabled = !plat || envoiEnCours;
    el.envoyer.textContent = plat
      ? `Envoyer ${demande.qte} ${plat.nom}${demande.urgent ? ' · URGENT' : ''}`
      : 'Envoyer en cuisine';
  }

  el.moins.addEventListener('click', () => {
    demande.qte = Math.max(1, demande.qte - 1);
    afficherDemande();
  });

  el.plus.addEventListener('click', () => {
    demande.qte = Math.min(QTE_MAX, demande.qte + 1);
    afficherDemande();
  });

  el.qteRapide.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-qte]');
    if (!b) return;
    demande.qte = Number(b.dataset.qte);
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
        urgent: demande.urgent,
      });
      App.toast(
        creee.regroupee
          ? `Ajouté : ${creee.ajout} ${creee.nom} (total en attente : ${creee.qte})`
          : `Envoyé : ${creee.qte} ${creee.nom}${creee.urgent ? ' (URGENT)' : ''}`,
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
              <strong>${d.qte} ${App.echapper(d.nom)}</strong>
              <span>n°${d.numero} · <span data-depuis="${d.creeeA}">${App.duree(App.maintenant() - d.creeeA)}</span></span>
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
      App.toast(`Annulé : ${d.qte} ${d.nom}`, 'succes');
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
      App.toast(`En route : ${d.qte} ${d.nom}`, 'succes');
      App.bip([1047, 1319]);
    },
    retablie: (d) => {
      if (!options.alerteCaisse) return;
      App.toast(`Remis en attente : ${d.qte} ${d.nom}`, 'info');
    },
  });

  afficherDemande();
})();
