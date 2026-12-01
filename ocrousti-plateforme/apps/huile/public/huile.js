'use strict';

(() => {
  const JOUR_MS = 24 * 60 * 60 * 1000;
  const el = { friteuses: document.getElementById('friteuses'), historique: document.getElementById('historique') };

  let friteuses = [];
  let aConfirmer = null;
  let minuteurConfirmation;

  const dateHeure = (ts) =>
    new Date(ts).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  // Jours calendaires écoulés depuis le changement (changée hier = 1 jour).
  function joursDepuis(ts) {
    const debut = new Date(ts);
    const auj = new Date(App.maintenant());
    const a = new Date(debut.getFullYear(), debut.getMonth(), debut.getDate());
    const b = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate());
    return Math.round((b - a) / JOUR_MS);
  }

  function statutFriteuse(f) {
    if (!f.dernierChangement) return { classe: 'inconnu', texte: 'Aucun changement enregistré' };
    const jours = joursDepuis(f.dernierChangement);
    const reste = f.seuilJours - jours;
    if (reste <= 0) return { classe: 'a-changer', texte: 'À changer', jours };
    if (reste === 1) return { classe: 'bientot', texte: 'À changer demain', jours };
    return { classe: 'ok', texte: `Encore ${reste} jours`, jours };
  }

  function afficher() {
    el.friteuses.innerHTML = friteuses
      .map((f) => {
        const s = statutFriteuse(f);
        const depuis = f.dernierChangement
          ? `Changée ${dateHeure(f.dernierChangement)}${s.jours === 0 ? " (aujourd'hui)" : ` (il y a ${s.jours} jour${s.jours > 1 ? 's' : ''})`}`
          : "Touchez « Huile changée » lors du prochain changement.";
        const confirmer = aConfirmer === f.id;
        return `
          <section class="friteuse ${s.classe}" aria-label="${App.echapper(f.nom)}">
            <div class="friteuse-info">
              <h2>${App.echapper(f.nom)}</h2>
              <p class="friteuse-statut">${s.texte}</p>
              <p class="friteuse-depuis">${App.echapper(depuis)}</p>
              <p class="friteuse-seuil">À changer tous les ${f.seuilJours} jours${f.seuilExemple ? ' <span class="badge-exemple">exemple, à régler</span>' : ''}</p>
            </div>
            <button type="button" class="btn-huile ${confirmer ? 'confirmer' : ''}" data-friteuse="${f.id}">
              ${confirmer ? 'Confirmer ?' : 'Huile changée'}
            </button>
          </section>`;
      })
      .join('');
  }

  function afficherHistorique(historique) {
    el.historique.innerHTML = historique.length
      ? historique.map((h) => `<li><strong>${App.echapper(h.nom)}</strong> · ${App.echapper(dateHeure(h.changeA))}</li>`).join('')
      : '<li class="vide">Aucun changement enregistré pour l\'instant.</li>';
  }

  // Deux appuis pour éviter un enregistrement accidentel : « Huile changée » puis « Confirmer ? ».
  el.friteuses.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-friteuse]');
    if (!b || b.disabled) return;
    const id = b.dataset.friteuse;
    clearTimeout(minuteurConfirmation);
    if (aConfirmer !== id) {
      aConfirmer = id;
      afficher();
      minuteurConfirmation = setTimeout(() => {
        aConfirmer = null;
        afficher();
      }, 4000);
      return;
    }
    aConfirmer = null;
    b.disabled = true;
    try {
      const f = await App.api('POST', `/api/huile/friteuses/${id}/changement`);
      App.toast(`${f.nom} : changement d'huile enregistré`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
      afficher();
    }
  });

  // Le statut change à minuit : on réaffiche régulièrement.
  setInterval(() => {
    if (!aConfirmer) afficher();
  }, 60000);

  App.connecter('/api/huile/events', (etat) => {
    friteuses = etat.friteuses;
    afficher();
    afficherHistorique(etat.historique);
  }, document.getElementById('statut'));
})();
