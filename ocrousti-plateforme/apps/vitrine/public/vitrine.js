'use strict';

(() => {
  // Un bac passe à l'orange quand il reste moins de 20 % de son délai.
  const SEUIL_BIENTOT = 0.2;
  const RELANCE_MS = 60000; // l'alerte sonore se répète chaque minute tant qu'un bac est dépassé

  const el = {
    produits: document.getElementById('produits'),
    bacs: document.getElementById('bacs'),
    aucun: document.getElementById('aucun-bac'),
    nb: document.getElementById('nb-bacs'),
    btnRuptures: document.getElementById('btn-ruptures'),
    panneau: document.getElementById('panneau-ruptures'),
    listeRuptures: document.getElementById('liste-ruptures'),
  };

  let produits = [];
  let bacs = [];
  let derniereAlerte = 0;
  const dejaDepasses = new Set();

  document.addEventListener('pointerdown', App.debloquerSon, { once: true });

  /* ---------- Produits ---------- */

  function afficherProduits() {
    el.produits.innerHTML = produits
      .map(
        (p) => `
        <button type="button" class="plat produit ${p.epuise ? 'epuise-vitrine' : ''}" data-produit="${p.id}">
          <span class="plus" aria-hidden="true">+</span>
          <span class="nom-plat">${App.echapper(p.nom)}</span>
          ${p.epuise ? '<span class="mention-epuise">Épuisé</span>' : ''}
        </button>`
      )
      .join('');
    const nb = produits.filter((p) => p.epuise).length;
    el.btnRuptures.textContent = nb ? `Ruptures (${nb})` : 'Ruptures';
    el.listeRuptures.innerHTML = produits
      .map(
        (p) => `<button type="button" class="rupture ${p.epuise ? 'epuise' : ''}" data-rupture="${p.id}" aria-pressed="${p.epuise}">
                  <span>${App.echapper(p.nom)}</span>
                  <strong>${p.epuise ? 'ÉPUISÉ' : 'Disponible'}</strong>
                </button>`
      )
      .join('');
  }

  el.produits.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-produit]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const bac = await App.api('POST', '/api/vitrine/bacs', { produitId: b.dataset.produit, idClient: App.nouvelId() });
      App.toast(`Bac en vitrine : ${bac.nom} (${bac.delaiMin} min)`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    } finally {
      b.disabled = false;
    }
  });

  /* ---------- Bacs ---------- */

  function etatBac(bac) {
    const echeance = bac.misA + bac.delaiMin * 60000;
    const reste = echeance - App.maintenant();
    if (reste <= 0) return { classe: 'depasse', texte: `Dépassé de ${Math.ceil(-reste / 60000)} min`, part: 0, reste };
    const part = reste / (bac.delaiMin * 60000);
    const texte = reste >= 60000 ? `${Math.ceil(reste / 60000)} min` : `${Math.ceil(reste / 1000)} s`;
    return { classe: part <= SEUIL_BIENTOT ? 'bientot' : 'ok', texte, part, reste };
  }

  // Délai encore à la valeur d'exemple (pas encore réglé par le gérant).
  const exemple = (bac) => (produits.find((p) => p.id === bac.produitId) || {}).delaiExemple;

  const heure = (ts) => new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  function afficherBacs() {
    el.aucun.hidden = bacs.length > 0;
    el.nb.textContent = bacs.length ? `(${bacs.length})` : '';
    el.bacs.innerHTML = bacs
      .map((b) => {
        const e = etatBac(b);
        return `
          <li class="bac ${e.classe}" data-bac="${b.id}">
            <div class="bac-info">
              <strong>${App.echapper(b.nom)}</strong>
              <span>Mis à ${heure(b.misA)} · délai ${b.delaiMin} min${exemple(b) ? ' <span class="badge-exemple">exemple</span>' : ''}</span>
              <span class="barre-temps"><span style="width:${Math.round(e.part * 100)}%"></span></span>
            </div>
            <div class="bac-temps" aria-live="off">${e.texte}</div>
            <div class="bac-actions">
              <button type="button" class="vendu" data-action="vendu" data-id="${b.id}">Vendu</button>
              <button type="button" class="jete" data-action="jete" data-id="${b.id}">Jeté</button>
            </div>
          </li>`;
      })
      .join('');
  }

  // Mise à jour chaque seconde, sans reconstruire la liste (aucun appui perdu).
  setInterval(() => {
    let depasse = false;
    for (const li of el.bacs.querySelectorAll('.bac')) {
      const bac = bacs.find((b) => b.id === li.dataset.bac);
      if (!bac) continue;
      const e = etatBac(bac);
      li.classList.remove('ok', 'bientot', 'depasse');
      li.classList.add(e.classe);
      li.querySelector('.bac-temps').textContent = e.texte;
      li.querySelector('.barre-temps span').style.width = `${Math.round(e.part * 100)}%`;
      if (e.classe === 'depasse') {
        depasse = true;
        // Alerte immédiate au moment où un bac dépasse son délai.
        if (!dejaDepasses.has(bac.id)) {
          dejaDepasses.add(bac.id);
          derniereAlerte = 0;
        }
      }
    }
    if (depasse && Date.now() - derniereAlerte > RELANCE_MS) {
      derniereAlerte = Date.now();
      App.jouerSon('vitrine.bac-depasse');
    }
  }, 1000);

  el.bacs.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-action]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const bac = await App.api('POST', `/api/vitrine/bacs/${b.dataset.id}/${b.dataset.action}`);
      App.toast(b.dataset.action === 'vendu' ? `${bac.nom} : bac vendu` : `${bac.nom} : bac jeté`, b.dataset.action === 'vendu' ? 'succes' : 'info');
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
    }
  });

  /* ---------- Ruptures ---------- */

  el.btnRuptures.addEventListener('click', () => (el.panneau.hidden = false));
  document.getElementById('fermer-ruptures').addEventListener('click', () => (el.panneau.hidden = true));
  el.listeRuptures.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-rupture]');
    if (!b) return;
    const p = produits.find((x) => x.id === b.dataset.rupture);
    b.disabled = true;
    try {
      await App.api('POST', `/api/vitrine/produits/${p.id}/rupture`, { epuise: !p.epuise });
    } catch (e) {
      App.toast(e.message, 'erreur');
      b.disabled = false;
    }
  });

  App.connecter('/api/vitrine/events', (etat) => {
    produits = etat.produits;
    bacs = etat.bacs;
    for (const id of [...dejaDepasses]) if (!bacs.some((b) => b.id === id)) dejaDepasses.delete(id);
    afficherProduits();
    afficherBacs();
  }, document.getElementById('statut'));
})();
