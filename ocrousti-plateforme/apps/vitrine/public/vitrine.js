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

  /* ---------- Mise en vitrine : produit, puis nombre de pièces ---------- */

  const QTE_MAX = 500;
  const RAPIDES_AJOUT = [5, 10, 12, 15, 20, 25, 30, 40];
  const CLE_DERNIERES = 'ocrousti-vitrine-quantites'; // dernière quantité par produit, sur cette tablette
  const ajout = {
    feuille: document.getElementById('feuille-ajout'),
    titre: document.getElementById('titre-ajout-bac'),
    rapides: document.getElementById('ajout-rapides'),
    qte: document.getElementById('ajout-qte'),
  };
  let produitEnCours = null;
  let envoiEnCours = false;

  const lireDernieres = () => {
    try {
      return JSON.parse(localStorage.getItem(CLE_DERNIERES) || '{}');
    } catch {
      return {};
    }
  };
  const entier = (v, min, max) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

  function ouvrirAjout(produit) {
    produitEnCours = produit;
    const derniere = lireDernieres()[produit.id];
    ajout.titre.textContent = produit.nom;
    ajout.qte.value = derniere || 10;
    const valeurs = derniere && !RAPIDES_AJOUT.includes(derniere) ? [derniere, ...RAPIDES_AJOUT.slice(0, -1)] : RAPIDES_AJOUT;
    ajout.rapides.innerHTML = valeurs
      .map((q) => `<button type="button" data-qte="${q}" aria-pressed="${q === derniere}">${q}</button>`)
      .join('');
    ajout.feuille.hidden = false;
  }

  async function mettreEnVitrine(quantite) {
    if (envoiEnCours || !produitEnCours) return;
    envoiEnCours = true;
    try {
      const bac = await App.api('POST', '/api/vitrine/bacs', { produitId: produitEnCours.id, quantite, idClient: App.nouvelId() });
      if (quantite) {
        const d = lireDernieres();
        d[produitEnCours.id] = quantite;
        try {
          localStorage.setItem(CLE_DERNIERES, JSON.stringify(d));
        } catch { /* stockage indisponible */ }
      }
      ajout.feuille.hidden = true;
      App.toast(`En vitrine : ${quantite ? `${quantite} ` : ''}${bac.nom} (${bac.delaiMin} min)`, 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    } finally {
      envoiEnCours = false;
    }
  }

  el.produits.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-produit]');
    const p = b && produits.find((x) => x.id === b.dataset.produit);
    if (p) ouvrirAjout(p);
  });
  ajout.rapides.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-qte]');
    if (b) mettreEnVitrine(Number(b.dataset.qte));
  });
  document.getElementById('ajout-moins').addEventListener('click', () => (ajout.qte.value = entier(ajout.qte.value - 1, 1, QTE_MAX)));
  document.getElementById('ajout-plus').addEventListener('click', () => (ajout.qte.value = entier(Number(ajout.qte.value) + 1, 1, QTE_MAX)));
  document.getElementById('ajout-valider').addEventListener('click', () => mettreEnVitrine(entier(ajout.qte.value, 1, QTE_MAX)));
  document.getElementById('ajout-sans-compter').addEventListener('click', () => mettreEnVitrine(null));
  document.getElementById('fermer-ajout').addEventListener('click', () => (ajout.feuille.hidden = true));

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
              <strong>${b.quantite ? `<span class="qte-bac">${b.quantite}</span> ` : ''}${App.echapper(b.nom)}</strong>
              <span>Mis à ${heure(b.misA)} · délai ${b.delaiMin} min${exemple(b) ? ' <span class="badge-exemple">exemple</span>' : ''}</span>
              <span class="barre-temps"><span style="width:${Math.round(e.part * 100)}%"></span></span>
            </div>
            <div class="bac-temps" aria-live="off">${e.texte}</div>
            <div class="bac-actions">
              ${b.quantite
                ? `<button type="button" class="vendu" data-action="vendu" data-id="${b.id}">Tout vendu</button>
                   <button type="button" class="jete" data-retirer="${b.id}">Vendu / jeté…</button>`
                : `<button type="button" class="vendu" data-action="vendu" data-id="${b.id}">Vendu</button>
                   <button type="button" class="jete" data-action="jete" data-id="${b.id}">Jeté</button>`}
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

  /* ---------- Retrait d'un bac compté : pièces jetées, le reste vendu ---------- */

  const retrait = {
    feuille: document.getElementById('feuille-retrait'),
    titre: document.getElementById('titre-retrait'),
    jetes: document.getElementById('retrait-jetes'),
    rapides: document.getElementById('retrait-rapides'),
    bilan: document.getElementById('retrait-bilan'),
    valider: document.getElementById('retrait-valider'),
  };
  let bacEnCours = null;

  function majBilan() {
    const total = bacEnCours.quantite;
    const j = entier(retrait.jetes.value, 0, total);
    retrait.bilan.innerHTML = `Vendus : <strong>${total - j}</strong> · Jetés : <strong>${j}</strong>`;
    for (const x of retrait.rapides.querySelectorAll('[data-jetes]')) x.setAttribute('aria-pressed', String(Number(x.dataset.jetes) === j));
  }

  function ouvrirRetrait(bac) {
    bacEnCours = bac;
    retrait.titre.textContent = `${bac.quantite} ${bac.nom}`;
    retrait.jetes.max = bac.quantite;
    retrait.jetes.value = 0;
    const choix = [...new Set([0, 1, 2, 3, 5, Math.floor(bac.quantite / 2), bac.quantite])].filter((q) => q <= bac.quantite);
    retrait.rapides.innerHTML = choix
      .map((q) => `<button type="button" data-jetes="${q}">${q === bac.quantite ? 'Tout jeté' : q}</button>`)
      .join('');
    majBilan();
    retrait.feuille.hidden = false;
  }

  retrait.rapides.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-jetes]');
    if (!b) return;
    retrait.jetes.value = b.dataset.jetes;
    majBilan();
  });
  retrait.jetes.addEventListener('input', majBilan);
  document.getElementById('retrait-moins').addEventListener('click', () => {
    retrait.jetes.value = entier(retrait.jetes.value - 1, 0, bacEnCours.quantite);
    majBilan();
  });
  document.getElementById('retrait-plus').addEventListener('click', () => {
    retrait.jetes.value = entier(Number(retrait.jetes.value) + 1, 0, bacEnCours.quantite);
    majBilan();
  });
  document.getElementById('fermer-retrait').addEventListener('click', () => (retrait.feuille.hidden = true));
  retrait.valider.addEventListener('click', async () => {
    if (!bacEnCours || retrait.valider.disabled) return;
    const jetes = entier(retrait.jetes.value, 0, bacEnCours.quantite);
    retrait.valider.disabled = true;
    try {
      const bac = await App.api('POST', `/api/vitrine/bacs/${bacEnCours.id}/terminer`, { jetes });
      retrait.feuille.hidden = true;
      App.toast(`${bac.nom} : ${bac.piecesVendues} vendus, ${bac.piecesJetees} jetés`, bac.piecesJetees ? 'info' : 'succes');
    } catch (e) {
      App.toast(e.message, 'erreur');
    } finally {
      retrait.valider.disabled = false;
    }
  });

  el.bacs.addEventListener('click', async (ev) => {
    const r = ev.target.closest('[data-retirer]');
    if (r) {
      const bac = bacs.find((x) => x.id === r.dataset.retirer);
      if (bac) ouvrirRetrait(bac);
      return;
    }
    const b = ev.target.closest('[data-action]');
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const bac = await App.api('POST', `/api/vitrine/bacs/${b.dataset.id}/${b.dataset.action}`);
      App.toast(b.dataset.action === 'vendu' ? `${bac.nom} : tout vendu` : `${bac.nom} : bac jeté`, b.dataset.action === 'vendu' ? 'succes' : 'info');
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
    if (bacEnCours && !retrait.feuille.hidden && !bacs.some((b) => b.id === bacEnCours.id)) retrait.feuille.hidden = true;
    afficherProduits();
    afficherBacs();
  }, document.getElementById('statut'));
})();
