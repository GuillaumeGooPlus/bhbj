'use strict';

(() => {
  // Textes affichés pour chaque option (les clés correspondent à OPTIONS dans server.js).
  const DESCRIPTIONS = {
    annulation: {
      titre: 'Annulation des demandes',
      texte: 'La caisse peut annuler une demande en attente (deux appuis : « Annuler » puis « Confirmer ? »). La cuisine est prévenue par une alerte.',
    },
    retablir: {
      titre: 'Rétablir un FAIT appuyé par erreur',
      texte: 'Après chaque FAIT, la cuisine voit un bouton « ANNULER » pendant 8 secondes pour remettre la demande dans la liste, à sa place.',
    },
    alerteCaisse: {
      titre: 'Prévenir la caisse quand c\'est prêt',
      texte: 'Quand la cuisine appuie sur FAIT, la caisse affiche « En route : 5 Frites » avec un petit son.',
    },
    relance: {
      titre: 'Relance sonore des demandes en retard',
      texte: 'Si une demande attend depuis plus longtemps que le délai choisi, la cuisine sonne à nouveau chaque minute jusqu\'au FAIT.',
      choix: { cle: 'delaiRelance', libelle: 'Délai', valeurs: [5, 10, 15], unite: 'min' },
    },
    ruptures: {
      titre: 'Signaler les plats en rupture',
      texte: 'La cuisine dispose d\'un bouton « Ruptures » pour marquer un plat épuisé. Il est alors grisé sur la caisse. Les ruptures s\'effacent chaque jour.',
    },
    regroupement: {
      titre: 'Regrouper les demandes identiques',
      texte: 'Si le même plat attend déjà en cuisine, la nouvelle quantité s\'y ajoute (ex. : 3 Frites + 5 Frites = 8 Frites), à la place de la plus ancienne. La cuisine est alertée du changement.',
    },
  };

  const conteneur = document.getElementById('options');
  let options = {};

  /* ---------- Plats ---------- */

  const listePlats = document.getElementById('plats');
  const formAjout = document.getElementById('form-ajout');
  const champAjout = document.getElementById('nouveau-plat');
  let plats = [];
  let enEdition = null; // id du plat en cours de renommage
  let aSupprimer = null; // id du plat dont la suppression attend confirmation
  let minuteurSuppression;

  function afficherPlats() {
    listePlats.innerHTML = plats
      .map((p) => {
        if (p.id === enEdition) {
          return `<li class="plat-edition">
              <form data-renommer="${p.id}" autocomplete="off">
                <label class="sr-only" for="renommer-${p.id}">Nouveau nom</label>
                <input id="renommer-${p.id}" type="text" maxlength="40" value="${App.echapper(p.nom)}" required>
                <button type="submit">Enregistrer</button>
                <button type="button" class="secondaire" data-action="annuler-edition">Annuler</button>
              </form>
            </li>`;
        }
        const confirmer = aSupprimer === p.id;
        return `<li>
            <span class="nom">${App.echapper(p.nom)}</span>
            <button type="button" class="secondaire" data-action="renommer" data-id="${p.id}">Renommer</button>
            <button type="button" class="danger ${confirmer ? 'confirmer' : ''}" data-action="supprimer" data-id="${p.id}">
              ${confirmer ? 'Confirmer ?' : 'Supprimer'}
            </button>
          </li>`;
      })
      .join('');
    const champ = listePlats.querySelector('input');
    if (champ && document.activeElement !== champ) {
      champ.focus();
      champ.select();
    }
  }

  formAjout.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const plat = await App.api('POST', '/api/plats', { nom: champAjout.value });
      champAjout.value = '';
      App.toast(`« ${plat.nom} » ajouté`, 'succes');
    } catch (e) {
      erreurReglage(e);
    }
  });

  listePlats.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-action]');
    if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.action === 'renommer') {
      enEdition = id;
      aSupprimer = null;
      afficherPlats();
    } else if (b.dataset.action === 'annuler-edition') {
      enEdition = null;
      afficherPlats();
    } else if (b.dataset.action === 'supprimer') {
      clearTimeout(minuteurSuppression);
      if (aSupprimer !== id) {
        aSupprimer = id;
        afficherPlats();
        minuteurSuppression = setTimeout(() => {
          aSupprimer = null;
          afficherPlats();
        }, 4000);
        return;
      }
      aSupprimer = null;
      b.disabled = true;
      try {
        const plat = await App.api('POST', `/api/plats/${id}/supprimer`);
        App.toast(`« ${plat.nom} » supprimé`, 'succes');
      } catch (e) {
        erreurReglage(e);
        afficherPlats();
      }
    }
  });

  listePlats.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const form = ev.target.closest('[data-renommer]');
    try {
      const plat = await App.api('POST', `/api/plats/${form.dataset.renommer}/renommer`, {
        nom: form.querySelector('input').value,
      });
      enEdition = null;
      App.toast(`Renommé en « ${plat.nom} »`, 'succes');
    } catch (e) {
      erreurReglage(e);
    }
  });

  /* ---------- Options ---------- */

  function afficher() {
    conteneur.innerHTML = Object.keys(DESCRIPTIONS)
      .filter((cle) => cle in options)
      .map((cle) => {
        const d = DESCRIPTIONS[cle];
        const choix = d.choix && options[cle] && d.choix.cle in options
          ? `<div class="choix-valeur" role="group" aria-label="${App.echapper(d.choix.libelle)}">
               <span>${App.echapper(d.choix.libelle)} :</span>
               ${d.choix.valeurs
                 .map((v) => `<button type="button" data-cle="${d.choix.cle}" data-valeur="${v}"
                               aria-pressed="${options[d.choix.cle] === v}">${v} ${d.choix.unite}</button>`)
                 .join('')}
             </div>`
          : '';
        return `
          <div class="option">
            <div class="texte">
              <h2 id="titre-${cle}">${App.echapper(d.titre)}</h2>
              <p>${App.echapper(d.texte)}</p>
              ${choix}
            </div>
            <button type="button" class="interrupteur" role="switch" aria-checked="${options[cle]}"
                    aria-labelledby="titre-${cle}" data-cle="${cle}"></button>
          </div>`;
      })
      .join('');
  }

  conteneur.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-cle]');
    if (!b) return;
    b.disabled = true;
    try {
      const valeur = 'valeur' in b.dataset ? Number(b.dataset.valeur) : !options[b.dataset.cle];
      await App.api('POST', '/api/options', { cle: b.dataset.cle, valeur });
      App.toast('Réglage enregistré', 'succes');
    } catch (e) {
      erreurReglage(e);
      b.disabled = false;
    }
  });

  /* ---------- Code PIN ---------- */

  const CLE_JETON = 'reglages-jeton';
  const verrou = document.getElementById('verrou');
  const contenu = document.getElementById('contenu');
  const points = document.getElementById('points');
  const alertePin = document.getElementById('alerte-pin');
  let saisie = '';

  function afficherPoints() {
    points.textContent = saisie ? '●'.repeat(saisie.length) : '\u00a0';
  }

  function verrouiller() {
    App.definirJeton(null);
    try { sessionStorage.removeItem(CLE_JETON); } catch { /* sans gravité */ }
    saisie = '';
    afficherPoints();
    contenu.hidden = true;
    verrou.hidden = false;
  }

  function deverrouiller(jeton, pinParDefaut) {
    App.definirJeton(jeton);
    try { sessionStorage.setItem(CLE_JETON, jeton); } catch { /* sans gravité */ }
    if (typeof pinParDefaut === 'boolean') alertePin.hidden = !pinParDefaut;
    verrou.hidden = true;
    contenu.hidden = false;
  }

  async function valider() {
    if (saisie.length < 4) return;
    try {
      const r = await App.api('POST', '/api/connexion', { pin: saisie });
      deverrouiller(r.jeton, r.pinParDefaut);
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
    saisie = '';
    afficherPoints();
  }

  document.getElementById('touches').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.chiffre && saisie.length < 8) saisie += b.dataset.chiffre;
    else if (b.dataset.touche === 'effacer') saisie = saisie.slice(0, -1);
    else if (b.dataset.touche === 'valider') return valider();
    afficherPoints();
  });

  // Clavier physique (utile sur le mini-PC).
  document.addEventListener('keydown', (ev) => {
    if (verrou.hidden) return;
    if (/^\d$/.test(ev.key) && saisie.length < 8) saisie += ev.key;
    else if (ev.key === 'Backspace') saisie = saisie.slice(0, -1);
    else if (ev.key === 'Enter') return valider();
    else return;
    afficherPoints();
  });

  document.getElementById('btn-verrouiller').addEventListener('click', verrouiller);

  document.getElementById('form-pin').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const p1 = document.getElementById('pin-1');
    const p2 = document.getElementById('pin-2');
    if (p1.value !== p2.value) return App.toast('Les deux codes sont différents.', 'erreur');
    try {
      await App.api('POST', '/api/pin', { pin: p1.value });
      p1.value = p2.value = '';
      alertePin.hidden = true;
      App.toast('Code PIN changé', 'succes');
    } catch (e) {
      erreurReglage(e);
    }
  });

  // Session expirée (ou serveur redémarré) : on redemande le code.
  function erreurReglage(e) {
    App.toast(e.message, 'erreur');
    if (e.statut === 401) verrouiller();
  }

  /* ---------- Onglets ---------- */

  const onglets = {
    reglages: { tab: document.getElementById('tab-reglages'), panneau: document.getElementById('onglet-reglages') },
    stats: { tab: document.getElementById('tab-stats'), panneau: document.getElementById('onglet-stats') },
  };

  function ouvrirOnglet(nom) {
    for (const [cle, o] of Object.entries(onglets)) {
      o.tab.setAttribute('aria-selected', String(cle === nom));
      o.panneau.hidden = cle !== nom;
    }
    if (nom === 'stats') chargerStats();
  }

  onglets.reglages.tab.addEventListener('click', () => ouvrirOnglet('reglages'));
  onglets.stats.tab.addEventListener('click', () => ouvrirOnglet('stats'));

  /* ---------- Statistiques ---------- */

  const elStats = {
    periodes: document.getElementById('periodes'),
    tuiles: document.getElementById('tuiles'),
    parPlat: document.getElementById('par-plat'),
    parHeure: document.getElementById('par-heure'),
    parHeureTable: document.getElementById('par-heure-table'),
    infobulle: document.getElementById('infobulle'),
    export: document.getElementById('btn-export'),
  };
  let joursPeriode = 0; // 0 = aujourd'hui, 1 = hier, 7 et 30 = derniers jours

  function dateLocale(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function periode() {
    const auj = new Date();
    if (joursPeriode === 0) return { du: dateLocale(auj), au: dateLocale(auj) };
    if (joursPeriode === 1) {
      const hier = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - 1);
      return { du: dateLocale(hier), au: dateLocale(hier) };
    }
    const debut = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() - (joursPeriode - 1));
    return { du: dateLocale(debut), au: dateLocale(auj) };
  }

  function dureeLisible(ms) {
    if (ms === null || ms === undefined) return '–';
    const s = Math.round(ms / 1000);
    const m = Math.floor(s / 60);
    return m ? `${m} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
  }

  const nombre = (n) => n.toLocaleString('fr-FR');

  function afficherStats(st) {
    const t = st.totaux;
    elStats.tuiles.innerHTML = [
      ['Portions demandées', nombre(t.portions), `${nombre(t.demandes)} demande${t.demandes > 1 ? 's' : ''}`],
      ['Temps moyen de préparation', dureeLisible(t.tempsMoyenMs), 'de la demande au FAIT'],
      ['Demandes urgentes', nombre(t.urgentes), t.demandes ? `${Math.round((t.urgentes / t.demandes) * 100)} % des demandes` : ''],
      ['Demandes annulées', nombre(t.annulees), ''],
    ]
      .map(([titre, valeur, detail]) => `
        <div class="tuile">
          <span class="tuile-titre">${titre}</span>
          <span class="tuile-valeur">${valeur}</span>
          <span class="tuile-detail">${detail}</span>
        </div>`)
      .join('');

    const maxPlat = Math.max(1, ...st.parPlat.map((p) => p.portions));
    elStats.parPlat.innerHTML = st.parPlat.length
      ? st.parPlat
          .map((p) => `
          <tr>
            <th scope="row">${App.echapper(p.nom)}</th>
            <td>
              <span class="barre-ligne">
                <span class="piste"><span class="barre" style="width:${(p.portions / maxPlat) * 100}%"></span></span>
                <span class="valeur">${nombre(p.portions)}</span>
              </span>
            </td>
            <td class="num">${nombre(p.demandes)}</td>
            <td class="num">${dureeLisible(p.tempsMoyenMs)}</td>
          </tr>`)
          .join('')
      : '<tr><td colspan="4" class="vide">Aucune demande sur cette période.</td></tr>';

    // Histogramme par heure : seulement la plage horaire où il y a eu des demandes.
    const actives = st.parHeure.filter((h) => h.portions > 0);
    elStats.infobulle.hidden = true;
    if (!actives.length) {
      elStats.parHeure.innerHTML = '<p class="vide">Aucune demande sur cette période.</p>';
      elStats.parHeure.removeAttribute('aria-label');
      elStats.parHeureTable.innerHTML = '';
      return;
    }
    const plage = st.parHeure.slice(actives[0].heure, actives[actives.length - 1].heure + 1);
    const maxHeure = Math.max(...plage.map((h) => h.portions));
    const pic = plage.find((h) => h.portions === maxHeure);
    elStats.parHeure.setAttribute('aria-label', `Portions par heure, pic à ${pic.heure} h avec ${pic.portions} portions`);
    elStats.parHeure.innerHTML = plage
      .map((h) => {
        const libelle = `${h.heure} h – ${h.heure + 1} h : ${nombre(h.portions)} portion${h.portions > 1 ? 's' : ''}`;
        return `
          <div class="colonne" tabindex="0" data-libelle="${libelle}" aria-label="${libelle}">
            <span class="etiquette-haut">${h === pic ? nombre(h.portions) : ''}</span>
            <span class="zone-barre"><span class="barre-v" style="height:${(h.portions / maxHeure) * 100}%"></span></span>
            <span class="etiquette-heure">${h.heure} h</span>
          </div>`;
      })
      .join('');
    elStats.parHeureTable.innerHTML = plage
      .map((h) => `<tr><th scope="row">${h.heure} h – ${h.heure + 1} h</th><td class="num">${nombre(h.portions)}</td></tr>`)
      .join('');
  }

  // Info-bulle au survol, au toucher et au clavier.
  function montrerInfobulle(colonne) {
    const conteneur = elStats.parHeure.closest('.carte-stats').getBoundingClientRect();
    const r = colonne.getBoundingClientRect();
    elStats.infobulle.textContent = colonne.dataset.libelle;
    elStats.infobulle.hidden = false;
    const largeur = elStats.infobulle.offsetWidth;
    const gauche = Math.min(Math.max(r.left - conteneur.left + r.width / 2 - largeur / 2, 0), conteneur.width - largeur);
    elStats.infobulle.style.left = `${gauche}px`;
    elStats.infobulle.style.top = `${colonne.offsetTop - 8}px`;
    for (const c of elStats.parHeure.querySelectorAll('.colonne')) c.classList.toggle('active', c === colonne);
  }

  function cacherInfobulle() {
    elStats.infobulle.hidden = true;
    for (const c of elStats.parHeure.querySelectorAll('.colonne.active')) c.classList.remove('active');
  }

  elStats.parHeure.addEventListener('pointerover', (ev) => {
    const c = ev.target.closest('.colonne');
    if (c) montrerInfobulle(c);
  });
  elStats.parHeure.addEventListener('pointerdown', (ev) => {
    const c = ev.target.closest('.colonne');
    if (c) montrerInfobulle(c);
  });
  elStats.parHeure.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') cacherInfobulle();
  });
  elStats.parHeure.addEventListener('focusin', (ev) => {
    const c = ev.target.closest('.colonne');
    if (c) montrerInfobulle(c);
  });
  elStats.parHeure.addEventListener('focusout', cacherInfobulle);

  let chargementEnCours = false;
  async function chargerStats() {
    if (chargementEnCours || onglets.stats.panneau.hidden || contenu.hidden) return;
    chargementEnCours = true;
    const { du, au } = periode();
    try {
      afficherStats(await App.api('GET', `/api/stats?du=${du}&au=${au}`));
    } catch (e) {
      erreurReglage(e);
    } finally {
      chargementEnCours = false;
    }
  }

  elStats.periodes.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-periode]');
    if (!b) return;
    joursPeriode = Number(b.dataset.periode);
    for (const x of elStats.periodes.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    chargerStats();
  });

  elStats.export.addEventListener('click', async () => {
    const { du, au } = periode();
    try {
      await App.telecharger(`/api/stats/export?du=${du}&au=${au}`, `demandes-${du}-au-${au}.csv`);
    } catch (e) {
      erreurReglage(e);
    }
  });

  setInterval(chargerStats, 60000); // actualisation pendant le service

  try {
    const jeton = sessionStorage.getItem(CLE_JETON);
    if (jeton) deverrouiller(jeton);
  } catch { /* stockage indisponible : code demandé */ }

  App.connecter((etat) => {
    options = etat.options || {};
    plats = etat.plats;
    if (enEdition && !plats.some((p) => p.id === enEdition)) enEdition = null;
    // Pendant un renommage, on ne reconstruit pas la liste (le texte saisi serait perdu).
    if (!enEdition) afficherPlats();
    afficher();
  }, document.getElementById('statut'));
})();
