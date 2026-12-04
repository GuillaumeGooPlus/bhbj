'use strict';

/* Stocks : entrées, sorties, corrections, et suivi « à commander » → « commandé » → reçu. */
(() => {
  const $ = (id) => document.getElementById(id);
  const el = {
    articles: $('articles'),
    historique: $('historique'),
    feuille: $('feuille-mouvement'),
    titre: $('titre-mouvement'),
    aide: $('aide-mouvement'),
    qte: $('mvt-qte'),
    rapides: $('mvt-rapides'),
    par: $('mvt-par'),
    valider: $('mvt-valider'),
    inventaire: $('mvt-inventaire'),
  };
  const e = App.echapper;
  const CLE_PRENOM = 'ocrousti-prenom';

  let articles = [];
  let saisie = null; // { article, sens }
  let envoi = false;

  const dateHeure = (ts) => new Date(ts).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const prenom = () => { try { return localStorage.getItem(CLE_PRENOM) || ''; } catch { return ''; } };

  function afficher() {
    el.articles.innerHTML = articles
      .map((a) => {
        const etat = {
          ok: a.seuil > 0 ? `Alerte à ${a.seuil} ${e(a.unite)}` : '<span class="badge-exemple">seuil à régler</span>',
          'a-commander': '<strong>À commander</strong>',
          commande: `Commandé le ${e(dateHeure(a.commande?.a || 0))}${a.commande?.par ? ` par ${e(a.commande.par)}` : ''}`,
        }[a.statut];
        const actionCommande = a.statut === 'a-commander'
          ? `<button type="button" class="btn-commande" data-commande="${a.id}">Commande passée</button>`
          : a.statut === 'commande'
            ? `<button type="button" class="petit" data-annuler-commande="${a.id}">Annuler la commande</button>`
            : '';
        return `
          <section class="article-stock ${a.statut}" aria-label="${e(a.nom)}">
            <div class="article-info">
              <h2>${e(a.nom)}</h2>
              <p class="article-qte"><strong>${a.quantite}</strong> ${e(a.unite)}</p>
              <p class="article-etat">${etat}</p>
              ${actionCommande}
            </div>
            <div class="article-actions">
              <button type="button" class="btn-entree" data-mouvement="entree" data-id="${a.id}">Entrée</button>
              <button type="button" class="btn-sortie" data-mouvement="sortie" data-id="${a.id}" ${a.quantite ? '' : 'disabled'}>Sortie</button>
            </div>
          </section>`;
      })
      .join('') || '<p class="note">Aucun article suivi. Le gérant les ajoute dans Réglages → Stocks.</p>';
  }

  function afficherHistorique(liste) {
    const sens = { entree: 'Entrée', sortie: 'Sortie', inventaire: 'Correction' };
    el.historique.innerHTML = liste.length
      ? liste.map((h) => `<li><strong>${sens[h.sens]} ${h.sens === 'inventaire' ? `à ${h.apres}` : h.qte} · ${e(h.nom)}</strong>
          · ${e(dateHeure(h.a))}${h.par ? ` · ${e(h.par)}` : ''} <span class="note">(${h.avant} → ${h.apres})</span></li>`).join('')
      : '<li class="vide">Aucun mouvement pour l\'instant.</li>';
  }

  /* ---------- Feuille de saisie ---------- */

  function ouvrir(article, sens) {
    saisie = { article, sens };
    const titres = { entree: 'Entrée', sortie: 'Sortie', inventaire: 'Corriger le stock' };
    el.titre.textContent = `${titres[sens]} : ${article.nom}`;
    el.aide.textContent = sens === 'inventaire'
      ? `Saisissez la quantité réellement comptée (actuellement ${article.quantite} ${article.unite}).`
      : `En stock : ${article.quantite} ${article.unite}. Combien de ${article.unite} ?`;
    el.qte.value = sens === 'inventaire' ? article.quantite : 1;
    el.rapides.innerHTML = (sens === 'inventaire' ? [] : [1, 2, 5, 10, 20])
      .map((q) => `<button type="button" data-qte="${q}">${q}</button>`).join('');
    el.rapides.hidden = sens === 'inventaire';
    el.inventaire.hidden = sens === 'inventaire';
    el.par.value = prenom();
    majValider();
    el.feuille.hidden = false;
  }

  const fermer = () => {
    el.feuille.hidden = true;
    saisie = null;
  };

  function majValider() {
    if (!saisie) return;
    const q = Number(el.qte.value);
    const mots = { entree: 'Ajouter', sortie: 'Retirer', inventaire: 'Enregistrer' };
    el.valider.textContent = `${mots[saisie.sens]} ${Number.isInteger(q) ? q : ''} ${saisie.article.unite}`;
    el.valider.disabled = envoi || !Number.isInteger(q) || q < (saisie.sens === 'inventaire' ? 0 : 1);
    for (const b of el.rapides.querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.qte) === q));
  }

  el.qte.addEventListener('input', majValider);
  $('mvt-moins').addEventListener('click', () => { el.qte.value = Math.max(0, (Number(el.qte.value) || 0) - 1); majValider(); });
  $('mvt-plus').addEventListener('click', () => { el.qte.value = (Number(el.qte.value) || 0) + 1; majValider(); });
  el.rapides.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-qte]');
    if (!b) return;
    el.qte.value = b.dataset.qte;
    majValider();
  });
  $('fermer-mouvement').addEventListener('click', fermer);
  el.inventaire.addEventListener('click', () => ouvrir(saisie.article, 'inventaire'));

  el.valider.addEventListener('click', async () => {
    if (!saisie || envoi) return;
    envoi = true;
    majValider();
    const par = el.par.value.trim();
    try { localStorage.setItem(CLE_PRENOM, par); } catch { /* sans gravité */ }
    try {
      const a = await App.api('POST', `/api/stocks/articles/${saisie.article.id}/mouvement`, { sens: saisie.sens, qte: Number(el.qte.value), par });
      fermer();
      App.toast(a.statut === 'a-commander' ? `${a.nom} : ${a.quantite} ${a.unite}. Seuil atteint, à commander !` : `${a.nom} : ${a.quantite} ${a.unite}`, a.statut === 'a-commander' ? 'erreur' : 'succes');
    } catch (err) {
      App.toast(err.message, 'erreur');
    } finally {
      envoi = false;
      majValider();
    }
  });

  /* ---------- Liste ---------- */

  el.articles.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.mouvement) {
      const a = articles.find((x) => x.id === b.dataset.id);
      if (a) ouvrir(a, b.dataset.mouvement);
      return;
    }
    const id = b.dataset.commande || b.dataset.annulerCommande;
    if (!id) return;
    b.disabled = true;
    try {
      const a = await App.api('POST', `/api/stocks/articles/${id}/commande`, b.dataset.commande ? { par: prenom() } : { annuler: true });
      App.toast(a.statut === 'commande' ? `${a.nom} : commande enregistrée. Faites une Entrée à la livraison.` : `${a.nom} : commande annulée`, 'succes');
    } catch (err) {
      App.toast(err.message, 'erreur');
      b.disabled = false;
    }
  });

  App.connecter('/api/stocks/events', (etat) => {
    articles = etat.articles;
    afficher();
    afficherHistorique(etat.historique);
    if (saisie) saisie.article = articles.find((a) => a.id === saisie.article.id) || saisie.article;
  }, document.getElementById('statut'));
})();
