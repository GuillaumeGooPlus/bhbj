'use strict';

/* Fonctions partagées par toutes les pages de la plateforme (portail, réglages, applications). */
const App = (() => {
  let decalage = 0; // différence entre l'horloge du serveur et celle de la tablette
  let jeton = null; // session des Réglages (code PIN)

  const definirJeton = (j) => (jeton = j);

  const maintenant = () => Date.now() + decalage;

  // crypto.randomUUID n'existe pas en http sur le réseau local : identifiant maison.
  const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  function echapper(texte) {
    return String(texte).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  function duree(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  /*
   * Mode en ligne : une tablette doit être appairée à sa boutique. Si le serveur ne la reconnaît
   * plus (appareil retiré par l'administrateur, cookie effacé), on l'envoie vers /appairage.
   */
  let derniereVerification = 0;
  function allerAppairage() {
    if (location.pathname !== '/appairage') location.href = '/appairage';
  }
  async function verifierAppareil() {
    if (Date.now() - derniereVerification < 10000) return;
    derniereVerification = Date.now();
    try {
      const res = await fetch('/api/appareil', { cache: 'no-store' });
      if (res.status === 401) allerAppairage();
    } catch { /* serveur injoignable : la reconnexion automatique s'en charge */ }
  }

  async function api(methode, url, corps) {
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, {
        method: methode,
        headers: {
          ...(corps ? { 'Content-Type': 'application/json' } : {}),
          ...(jeton ? { 'X-Jeton': jeton } : {}),
        },
        body: corps ? JSON.stringify(corps) : undefined,
        cache: 'no-store',
        signal: ctrl.signal,
      });
      const donnees = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && donnees.appairage) allerAppairage();
        const err = new Error(donnees.erreur || `Erreur ${res.status}`);
        err.statut = res.status;
        throw err;
      }
      return donnees;
    } catch (e) {
      if (e.name === 'AbortError' || e instanceof TypeError) throw new Error('Pas de connexion au serveur. Réessayez.');
      throw e;
    } finally {
      clearTimeout(minuteur);
    }
  }

  // Téléchargement d'un fichier protégé par le code PIN (export CSV).
  async function telecharger(url, nomFichier) {
    const res = await fetch(url, { headers: jeton ? { 'X-Jeton': jeton } : {}, cache: 'no-store' });
    if (!res.ok) {
      const donnees = await res.json().catch(() => ({}));
      const err = new Error(donnees.erreur || `Erreur ${res.status}`);
      err.statut = res.status;
      throw err;
    }
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(await res.blob());
    lien.download = nomFichier;
    document.body.appendChild(lien);
    lien.click();
    setTimeout(() => {
      URL.revokeObjectURL(lien.href);
      lien.remove();
    }, 1000);
  }

  /* Connexion temps réel, avec reconnexion automatique et surveillance. */
  // url : canal de l'application (ex. : /api/cuisine/events).
  // autresEvenements : { nomEvenement: fonction(donnees) } pour les signaux ponctuels.
  /*
   * Connexion temps réel d'une page. Un onglet masqué (arrière-plan, autre onglet affiché)
   * ferme sa connexion et la rouvre en revenant au premier plan : le navigateur limite à 6
   * les connexions simultanées vers le serveur, et des onglets oubliés bloquaient tout le reste.
   * options.garderEnArrierePlan : la cuisine reste connectée pour continuer à sonner.
   */
  function connecter(url, surEtat, elStatut, autresEvenements = {}, options = {}) {
    let source = null;
    let dernierSignal = 0;
    let enPause = false;

    function statut(ok) {
      elStatut.classList.toggle('ok', ok);
      elStatut.textContent = ok ? 'Connecté' : 'Connexion perdue…';
    }

    function ouvrir() {
      if (source) source.close();
      source = new EventSource(url);
      source.addEventListener('etat', (ev) => {
        dernierSignal = Date.now();
        const etat = JSON.parse(ev.data);
        if (etat.heureServeur) decalage = etat.heureServeur - Date.now();
        statut(true);
        surEtat(etat);
      });
      for (const [nom, fn] of Object.entries(autresEvenements)) {
        source.addEventListener(nom, (ev) => fn(JSON.parse(ev.data)));
      }
      source.addEventListener('ping', () => {
        dernierSignal = Date.now();
        statut(true);
      });
      source.onerror = () => {
        statut(false);
        if (source.readyState === EventSource.CLOSED) {
          verifierAppareil();
          setTimeout(ouvrir, 3000);
        }
      };
    }

    // Si plus aucun signal depuis 40 s (wifi tombé sans erreur visible), on rouvre la connexion.
    setInterval(() => {
      if (enPause) return;
      if (dernierSignal && Date.now() - dernierSignal > 40000) {
        statut(false);
        dernierSignal = Date.now();
        ouvrir();
      }
    }, 5000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        if (options.garderEnArrierePlan || !source) return;
        enPause = true;
        source.close();
        source = null;
        return;
      }
      // Retour au premier plan : reconnexion immédiate, avec l'état complet à jour.
      if (enPause) {
        enPause = false;
        ouvrir();
      } else if (Date.now() - dernierSignal > 20000) {
        ouvrir();
      }
    });

    statut(false);
    ouvrir();
  }

  /* Son : les navigateurs ne l'autorisent qu'après un premier appui sur l'écran. */
  let audio = null;

  function debloquerSon() {
    if (audio) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audio = new Ctx();
      audio.resume();
    } catch { /* pas de son disponible : les alertes visuelles restent actives */ }
  }

  /*
   * Sons intégrés. Chaque note : [fréquence(s) en Hz, durée en secondes] ; plusieurs fréquences
   * jouées ensemble forment un accord. Même liste d'identifiants que noyau/sons.js.
   */
  const SONS = {
    'double-bip': { nom: 'Double bip', type: 'square', notes: [[880, 0.18], [1175, 0.18]] },
    alarme: { nom: 'Alarme rapide', type: 'square', notes: [[1320, 0.14], [1320, 0.14], [1320, 0.14], [1320, 0.14]] },
    sirene: { nom: 'Sirène', type: 'square', notes: [[988, 0.2], [784, 0.2], [988, 0.2], [784, 0.2]] },
    descendant: { nom: 'Deux notes descendantes', type: 'square', notes: [[440, 0.3], [330, 0.3]] },
    validation: { nom: 'Validation', type: 'square', notes: [[1047, 0.18], [1319, 0.18]] },
    carillon: { nom: 'Carillon (ding-dong)', type: 'sine', notes: [[1319, 0.45], [1047, 0.7]], pause: 0.02 },
    cloche: { nom: 'Cloche', type: 'sine', notes: [[[1568, 2093], 1.2]] },
    gong: { nom: 'Gong grave', type: 'sine', notes: [[[196, 392, 588], 1.6]] },
    klaxon: { nom: 'Klaxon', type: 'sawtooth', notes: [[[440, 554], 0.35], [[440, 554], 0.35]], pause: 0.1 },
    arpege: { nom: 'Arpège montant', type: 'triangle', notes: [[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.25]] },
    notification: { nom: 'Notification douce', type: 'sine', notes: [[1175, 0.12], [1568, 0.2]] },
    'tic-tac': { nom: 'Tic-tac', type: 'square', notes: [[2093, 0.05], [2093, 0.05], [2093, 0.05]], pause: 0.12 },
    // Son enregistré (fichier dans public/sons/), chargé une seule fois puis gardé en mémoire.
    poulet: { nom: 'Poulet (caquètement)', fichier: '/sons/poulet.mp3', duree: 2.1 },
  };
  const tampons = {};

  function chargerFichier(son) {
    if (!tampons[son.fichier]) {
      tampons[son.fichier] = fetch(son.fichier)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((donnees) => new Promise((ok, ko) => audio.decodeAudioData(donnees, ok, ko)))
        .catch((e) => {
          delete tampons[son.fichier]; // nouvel essai au prochain son
          throw e;
        });
    }
    return tampons[son.fichier];
  }

  // Joue un fichier son « repetitions » fois de suite ; en cas d'échec, double bip de secours.
  function jouerFichier(son, volume, repetitions) {
    chargerFichier(son)
      .then((tampon) => {
        let t = audio.currentTime + 0.02;
        for (let r = 0; r < repetitions; r++) {
          const source = audio.createBufferSource();
          const gain = audio.createGain();
          source.buffer = tampon;
          gain.gain.value = Math.min(1, volume / 100);
          source.connect(gain).connect(audio.destination);
          source.start(t);
          t += tampon.duration + 0.25;
        }
      })
      .catch(() => jouerMotif('double-bip', volume, repetitions));
    return (son.duree + 0.25) * repetitions;
  }
  // Les ondes carrées et en dents de scie sonnent plus fort que les ondes douces à volume égal.
  const PUISSANCE = { square: 0.6, sawtooth: 0.5, sine: 1, triangle: 1 };

  // Joue un son ; renvoie sa durée en secondes.
  function jouerMotif(id, volume = 80, repetitions = 1) {
    const son = SONS[id] || SONS['double-bip'];
    if (!audio || volume <= 0) return 0;
    if (audio.state === 'suspended') audio.resume();
    if (son.fichier) return jouerFichier(son, volume, repetitions);
    const pause = son.pause ?? 0.08;
    const debut = audio.currentTime + 0.02;
    let t = debut;
    for (let r = 0; r < repetitions; r++) {
      for (const [frequences, dureeNote] of son.notes) {
        const accord = Array.isArray(frequences) ? frequences : [frequences];
        const crete = Math.max(0.0002, (PUISSANCE[son.type] * volume) / 100 / accord.length);
        for (const f of accord) {
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.type = son.type;
          osc.frequency.value = f;
          gain.gain.setValueAtTime(0.0001, t);
          gain.gain.exponentialRampToValueAtTime(crete, t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + dureeNote);
          osc.connect(gain).connect(audio.destination);
          osc.start(t);
          osc.stop(t + dureeNote + 0.02);
        }
        t += dureeNote + pause;
      }
      t += 0.35; // silence entre deux répétitions
    }
    return t - debut;
  }

  // Ancienne fonction, gardée pour les applications qui l'utilisent encore.
  function bip(frequences, dureeNote = 0.18) {
    if (!audio) return;
    let t = audio.currentTime;
    for (const f of frequences) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'square';
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dureeNote);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + dureeNote + 0.02);
      t += dureeNote + 0.08;
    }
  }

  /*
   * Réglages des sons de la boutique (choisis par le gérant), relus toutes les 30 secondes :
   * une modification dans les Réglages arrive sur toutes les tablettes en moins d'une minute.
   */
  let reglagesSons = {};
  async function chargerSons() {
    try {
      const res = await fetch('/api/plateforme/sons', { cache: 'no-store' });
      if (res.ok) reglagesSons = await res.json();
    } catch { /* hors ligne : on garde les derniers réglages connus */ }
  }

  /**
   * Joue l'alerte « <application>.<alerte> » selon le réglage du gérant.
   * options.forcer : joue même si l'alerte est coupée (bouton de test « Démarrer »).
   */
  function jouerSon(cle, options = {}) {
    const r = reglagesSons[cle] || { son: 'double-bip', volume: 80, repetitions: 1, actif: true };
    if (!r.actif && !options.forcer) return;
    jouerMotif(r.son, r.actif ? r.volume : 80, r.repetitions);
  }

  /* Pavé du code PIN, commun à tous les écrans de réglages. */
  const CLE_JETON = 'ocrousti-jeton';

  // contenu : élément affiché une fois le code saisi.
  // surDeverrouillage(infos) : appelé avec { pinParDefaut } après un code correct.
  function protegerParCode({ contenu, surDeverrouillage = () => {} }) {
    const verrou = document.createElement('div');
    verrou.className = 'overlay verrou';
    verrou.innerHTML = `
      <section class="pave" aria-labelledby="titre-pin">
        <h2 id="titre-pin">Code PIN</h2>
        <p class="points" aria-live="polite" aria-label="Chiffres saisis">&nbsp;</p>
        <button type="button" class="btn-voir-pin" aria-pressed="false">Afficher le code</button>
        <div class="touches">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => `<button type="button" data-chiffre="${c}">${c}</button>`).join('')}
          <button type="button" data-touche="effacer" aria-label="Effacer">⌫</button>
          <button type="button" data-chiffre="0">0</button>
          <button type="button" data-touche="valider" class="valider">OK</button>
        </div>
        <a href="/" class="lien-reglages">Retour à l'accueil</a>
      </section>`;
    document.body.appendChild(verrou);
    const points = verrou.querySelector('.points');
    let saisie = '';

    let voirCode = false;
    const afficherPoints = () => (points.textContent = saisie ? (voirCode ? saisie : '●'.repeat(saisie.length)) : '\u00a0');
    const boutonVoir = verrou.querySelector('.btn-voir-pin');
    boutonVoir.addEventListener('click', () => {
      voirCode = !voirCode;
      boutonVoir.setAttribute('aria-pressed', String(voirCode));
      boutonVoir.textContent = voirCode ? 'Masquer le code' : 'Afficher le code';
      afficherPoints();
    });

    function verrouiller() {
      definirJeton(null);
      try { sessionStorage.removeItem(CLE_JETON); } catch { /* sans gravité */ }
      saisie = '';
      afficherPoints();
      contenu.hidden = true;
      verrou.hidden = false;
    }

    function deverrouiller(j, infos = {}) {
      definirJeton(j);
      try { sessionStorage.setItem(CLE_JETON, j); } catch { /* sans gravité */ }
      verrou.hidden = true;
      contenu.hidden = false;
      surDeverrouillage(infos);
    }

    async function valider() {
      if (saisie.length < 4) return;
      try {
        const r = await api('POST', '/api/connexion', { pin: saisie });
        deverrouiller(r.jeton, { pinParDefaut: r.pinParDefaut });
      } catch (e) {
        toast(e.message, 'erreur');
      }
      saisie = '';
      afficherPoints();
    }

    verrou.querySelector('.touches').addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.chiffre && saisie.length < 8) saisie += b.dataset.chiffre;
      else if (b.dataset.touche === 'effacer') saisie = saisie.slice(0, -1);
      else if (b.dataset.touche === 'valider') return valider();
      afficherPoints();
    });

    // Clavier physique (utile sur le PC serveur).
    document.addEventListener('keydown', (ev) => {
      if (verrou.hidden) return;
      if (/^\d$/.test(ev.key) && saisie.length < 8) saisie += ev.key;
      else if (ev.key === 'Backspace') saisie = saisie.slice(0, -1);
      else if (ev.key === 'Enter') return valider();
      else return;
      afficherPoints();
    });

    const btnVerrouiller = document.getElementById('btn-verrouiller');
    if (btnVerrouiller) btnVerrouiller.addEventListener('click', verrouiller);

    // Session déjà ouverte dans cet onglet (ex. : passage des Réglages généraux à ceux d'une application).
    let jetonExistant = null;
    try { jetonExistant = sessionStorage.getItem(CLE_JETON); } catch { /* code demandé */ }
    if (jetonExistant) deverrouiller(jetonExistant);
    else verrouiller();

    return {
      verrouiller,
      // Affiche l'erreur ; si la session a expiré (ou si le serveur a redémarré), redemande le code.
      erreur(e) {
        toast(e.message, 'erreur');
        if (e.statut === 401) verrouiller();
      },
    };
  }

  /* Consignes du jour : bandeau affiché sous l'en-tête de chaque page (si l'application Consignes est active). */
  function bandeauConsignes() {
    const entete = document.querySelector('.topbar');
    if (!entete || document.body.dataset.consignes === 'non') return;
    const bandeau = document.createElement('div');
    bandeau.className = 'bandeau-consigne';
    bandeau.setAttribute('role', 'status');
    bandeau.hidden = true;
    entete.after(bandeau);

    /*
     * Interrogation toutes les 10 s plutôt qu'une connexion permanente : le navigateur limite
     * à 6 les connexions simultanées vers le serveur, et chaque onglet en garde déjà une
     * pour son application. Avec deux connexions par onglet, trois onglets ouverts sur le
     * même appareil suffisaient à bloquer toutes les requêtes (« Pas de connexion au serveur »).
     */
    async function rafraichir() {
      let attente = 10000;
      try {
        const res = await fetch('/api/consignes/etat', { cache: 'no-store' });
        if (res.status === 401) verifierAppareil();
        if (!res.ok) throw new Error(String(res.status));
        const { message } = await res.json();
        bandeau.hidden = !message;
        bandeau.innerHTML = message ? `<strong>Consigne :</strong> ${echapper(message)}` : '';
      } catch {
        // Application absente ou désactivée, ou serveur injoignable : nouvel essai dans une minute.
        bandeau.hidden = true;
        attente = 60000;
      }
      setTimeout(rafraichir, attente);
    }
    rafraichir();
  }

  /*
   * Bandeaux des écrans caisse et cuisine, lus toutes les 15 secondes :
   *   - en haut, <body data-taches="oui"> : « À faire » (stock à commander, huile à changer, bac dépassé…),
   *     chaque nouvelle alerte sonne une fois sur la tablette ;
   *   - en bas, <body data-planning="oui"> : qui sort les poubelles, les plastiques… aujourd'hui ;
   *   - raccourcis <a data-raccourci="<application>" hidden> affichés si l'application est activée.
   */
  const CLE_ALERTES_VUES = 'ocrousti-alertes-vues';
  function bandeauxPlateforme() {
    const corps = document.body.dataset;
    const raccourcis = document.querySelectorAll('[data-raccourci]');
    const avecTaches = corps.taches === 'oui';
    const avecPlanning = corps.planning === 'oui';
    if (!avecTaches && !avecPlanning && !raccourcis.length) return;

    let haut = null;
    if (avecTaches) {
      haut = document.createElement('nav');
      haut.className = 'bandeau-taches';
      haut.setAttribute('aria-label', 'À faire');
      haut.hidden = true;
      const consigne = document.querySelector('.bandeau-consigne');
      (consigne || document.querySelector('.topbar') || document.body.firstElementChild).after(haut);
    }
    let bas = null;
    if (avecPlanning) {
      bas = document.createElement('footer');
      bas.className = 'bandeau-planning';
      bas.hidden = true;
      document.body.append(bas);
    }

    const lireVues = () => {
      try {
        return new Set(JSON.parse(localStorage.getItem(CLE_ALERTES_VUES) || '[]'));
      } catch {
        return new Set();
      }
    };

    function afficherTaches(taches) {
      haut.hidden = !taches.length;
      haut.innerHTML = taches.length
        ? `<strong>À faire</strong>${taches
            .map((t) => `<a class="tache ${t.niveau === 'alerte' ? 'alerte' : 'info'}" href="${echapper(t.lien || '#')}">${echapper(t.texte)}</a>`)
            .join('')}`
        : '';
      // Une alerte sonne une seule fois par tablette, même après un rechargement de la page.
      const vues = lireVues();
      const nouvelles = taches.filter((t) => t.niveau === 'alerte' && !vues.has(t.id));
      // Réglages relus juste avant : le son choisi par le gérant, même au premier chargement.
      if (nouvelles.length && nouvelles[0].son) chargerSons().then(() => jouerSon(nouvelles[0].son));
      const ids = taches.map((t) => t.id);
      try {
        localStorage.setItem(CLE_ALERTES_VUES, JSON.stringify(ids));
      } catch { /* stockage indisponible : l'alerte pourra sonner de nouveau */ }
    }

    function afficherPlanning(rappels) {
      bas.hidden = !rappels.length;
      bas.innerHTML = rappels
        .map((r) => `<span class="rappel${r.manquant ? ' manquant' : ''}"><span>${echapper(r.libelle)}</span> <strong>${echapper(r.valeur || 'à désigner')}</strong></span>`)
        .join('');
    }

    let versionChargee = null;
    function afficherMiseAJour() {
      if (document.querySelector('.btn-mise-a-jour')) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-mise-a-jour';
      b.textContent = 'Nouvelle version : toucher ici pour mettre à jour l’écran';
      b.addEventListener('click', () => location.reload());
      document.body.prepend(b);
    }
    async function rafraichir() {
      let attente = 15000;
      try {
        const res = await fetch('/api/plateforme/bandeau', { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const { taches, rappels, actives, version } = await res.json();
        // Serveur mis à jour pendant que la page était ouverte : bouton pour la recharger.
        // Pas de rechargement automatique : une demande en cours de saisie serait perdue.
        if (version && versionChargee && version !== versionChargee) afficherMiseAJour();
        versionChargee = versionChargee || version;
        for (const a of raccourcis) a.hidden = !actives.includes(a.dataset.raccourci);
        if (haut) afficherTaches(taches);
        if (bas) afficherPlanning(rappels);
      } catch {
        attente = 60000; // serveur injoignable : les derniers bandeaux restent affichés
      }
      setTimeout(rafraichir, attente);
    }
    rafraichir();
  }

  /*
   * Bouton « Plein écran » dans la barre du haut (ou le pied de l'accueil).
   * Le navigateur quitte le plein écran à chaque changement de page : le choix est mémorisé
   * et le plein écran revient au premier appui sur la page suivante (un appui est obligatoire).
   */
  const CLE_PLEIN_ECRAN = 'ocrousti-plein-ecran';
  function boutonPleinEcran() {
    const racine = document.documentElement;
    const demander = racine.requestFullscreen || racine.webkitRequestFullscreen;
    const quitter = document.exitFullscreen || document.webkitExitFullscreen;
    if (!demander || !quitter) return; // iPhone : utiliser « Sur l'écran d'accueil »
    if (window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) return;
    const place = document.querySelector('.topbar') || document.querySelector('.pied-accueil');
    if (!place) return;

    const memoriser = (oui) => {
      try {
        if (oui) sessionStorage.setItem(CLE_PLEIN_ECRAN, '1');
        else sessionStorage.removeItem(CLE_PLEIN_ECRAN);
      } catch { /* stockage indisponible : pas de mémorisation */ }
    };
    const memorise = () => {
      try { return sessionStorage.getItem(CLE_PLEIN_ECRAN) === '1'; } catch { return false; }
    };
    const actif = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    const entrer = () => Promise.resolve(demander.call(racine)).catch(() => {});

    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'btn-plein-ecran';
    bouton.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const majBouton = () => {
      const oui = actif();
      bouton.setAttribute('aria-pressed', String(oui));
      bouton.setAttribute('aria-label', oui ? 'Quitter le plein écran' : 'Plein écran');
      bouton.title = bouton.getAttribute('aria-label');
    };
    bouton.addEventListener('click', () => {
      if (actif()) {
        memoriser(false);
        Promise.resolve(quitter.call(document)).catch(() => {});
      } else {
        memoriser(true);
        entrer();
      }
    });
    /*
     * Sortie par la touche Échap ou le geste « retour » : le choix est oublié.
     * Mais en changeant de page (bouton Vitrine, Stocks…), le navigateur quitte aussi le plein
     * écran : là, le choix doit être gardé. On attend donc un instant : si la page est en train
     * d'être quittée, le minuteur ne se déclenche jamais.
     */
    let depart = false;
    const partir = () => { depart = true; };
    window.addEventListener('pagehide', partir);
    window.addEventListener('beforeunload', partir);
    document.addEventListener('click', (ev) => {
      const lien = ev.target.closest && ev.target.closest('a[href]');
      if (lien && !lien.target && !ev.defaultPrevented) partir();
    }, true);
    window.addEventListener('pageshow', () => { depart = false; });
    const changement = () => {
      majBouton();
      if (actif()) return;
      setTimeout(() => {
        if (!depart && !actif() && document.visibilityState === 'visible') memoriser(false);
      }, 800);
    };
    document.addEventListener('fullscreenchange', changement);
    document.addEventListener('webkitfullscreenchange', changement);
    majBouton();
    place.append(bouton);

    // Plein écran choisi sur une page précédente : il revient au premier appui.
    if (memorise()) {
      const reprendre = (ev) => {
        if (ev.target.closest && ev.target.closest('.btn-plein-ecran')) return;
        if (!actif()) entrer();
      };
      document.addEventListener('pointerup', reprendre, { once: true, capture: true });
    }
  }

  /*
   * Chaque champ mot de passe (ou code) reçoit un bouton « Afficher » pour vérifier la saisie.
   * Les champs ajoutés plus tard dans la page (liste des comptes…) sont traités aussi.
   */
  function equiperMotDePasse(champ) {
    if (champ.dataset.voir) return;
    champ.dataset.voir = 'oui';
    const enveloppe = document.createElement('span');
    enveloppe.className = 'champ-mdp';
    champ.before(enveloppe);
    enveloppe.append(champ);
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'btn-voir-mdp';
    bouton.textContent = 'Afficher';
    bouton.setAttribute('aria-pressed', 'false');
    bouton.setAttribute('aria-label', 'Afficher le mot de passe');
    bouton.addEventListener('click', () => {
      const visible = champ.type === 'password';
      champ.type = visible ? 'text' : 'password';
      bouton.textContent = visible ? 'Masquer' : 'Afficher';
      bouton.setAttribute('aria-pressed', String(visible));
      bouton.setAttribute('aria-label', visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      champ.focus();
    });
    enveloppe.append(bouton);
  }
  function boutonsMotDePasse() {
    const traiter = (racine) => {
      if (racine.matches && racine.matches('input[type="password"]')) equiperMotDePasse(racine);
      if (racine.querySelectorAll) racine.querySelectorAll('input[type="password"]').forEach(equiperMotDePasse);
    };
    traiter(document.body);
    // Après l'envoi d'un formulaire, les mots de passe redeviennent masqués.
    document.addEventListener('submit', (ev) => {
      ev.target.querySelectorAll('.btn-voir-mdp[aria-pressed="true"]').forEach((b) => b.click());
    }, true);
    new MutationObserver((changements) => {
      for (const c of changements) for (const n of c.addedNodes) if (n.nodeType === 1) traiter(n);
    }).observe(document.body, { childList: true, subtree: true });
  }


  /*
   * Panneau superposé : sur la caisse ou la cuisine, les raccourcis (Vitrine, Stocks, Huile…)
   * et les liens du bandeau « À faire » s'ouvrent par-dessus la page au lieu de la remplacer.
   * Sur tablette Android, changer de page fait quitter le plein écran : avec le panneau, la page
   * ne change pas et le plein écran reste. La page de dessous continue de tourner (alertes, sons).
   * Dans le panneau, un lien vers la page de dessous (ex. : « Caisse ») ferme simplement le panneau.
   */
  const dansPanneau = window.self !== window.top;
  function cheminDe(href) {
    try {
      const u = new URL(href, location.href);
      return u.origin === location.origin ? u.pathname : null;
    } catch { return null; }
  }
  function panneauSuperpose() {
    const corps = document.body.dataset;
    if (dansPanneau || (corps.taches !== 'oui' && !document.querySelector('[data-raccourci]'))) return;
    const ici = location.pathname;
    let fond = null;

    function fermer() {
      if (!fond) return;
      fond.remove();
      fond = null;
      document.body.classList.remove('panneau-ouvert');
    }
    function ouvrir(chemin) {
      if (!fond) {
        fond = document.createElement('div');
        fond.className = 'panneau-superpose';
        const retour = document.createElement('button');
        retour.type = 'button';
        retour.className = 'btn-retour-panneau';
        const titre = (document.querySelector('.topbar h1') || {}).textContent || 'l’écran';
        retour.textContent = `← Retour : ${titre.trim()}`;
        retour.addEventListener('click', fermer);
        const cadre = document.createElement('iframe');
        cadre.title = 'Page ouverte';
        fond.append(retour, cadre);
        document.body.append(fond);
        document.body.classList.add('panneau-ouvert');
      }
      fond.querySelector('iframe').src = chemin;
    }
    // Liens de la page elle-même (raccourcis en haut, bandeau « À faire »).
    document.addEventListener('click', (ev) => {
      const lien = ev.target.closest && ev.target.closest('a[data-raccourci], .bandeau-taches a.tache');
      if (!lien || ev.defaultPrevented) return;
      const chemin = cheminDe(lien.getAttribute('href'));
      if (!chemin || chemin === '/' || chemin === ici) return;
      ev.preventDefault();
      ev.stopPropagation();
      ouvrir(chemin);
    }, true);
    // Liens touchés dans le panneau.
    window.addEventListener('message', (ev) => {
      if (ev.origin !== location.origin || !ev.data || typeof ev.data.panneau !== 'string') return;
      const chemin = ev.data.panneau;
      if (chemin === ici || chemin === 'fermer') fermer();
      else if (chemin === '/') location.href = '/';
      else ouvrir(chemin);
    });
  }
  // Page affichée dans le panneau : ses liens sont confiés à la page de dessous.
  function liensDansPanneau() {
    if (!dansPanneau) return;
    document.documentElement.classList.add('dans-panneau');
    document.addEventListener('click', (ev) => {
      const lien = ev.target.closest && ev.target.closest('a[href]');
      if (!lien || ev.defaultPrevented || lien.target || lien.hasAttribute('download')) return;
      const chemin = cheminDe(lien.getAttribute('href'));
      if (!chemin) return;
      ev.preventDefault();
      window.parent.postMessage({ panneau: chemin }, location.origin);
    }, true);
  }


  /*
   * Application installée (Chrome → « Installer l'application ») :
   *   - le service worker affiche « Connexion perdue » au lieu de la page d'erreur du navigateur ;
   *   - chaque tablette rouvre directement son poste (caisse, cuisine, vitrine…) au lancement
   *     depuis l'icône. Le bouton « Accueil » reste utilisable pour changer de poste.
   */
  const CLE_DERNIER_POSTE = 'ocrousti-dernier-poste';
  const POSTES = ['page-caisse', 'page-cuisine', 'page-vitrine', 'page-ecran', 'page-stocks'];
  function applicationInstallee() {
    if ('serviceWorker' in navigator && window.isSecureContext && !dansPanneau) {
      navigator.serviceWorker.register('/sw.js').catch(() => { /* sans service worker, tout fonctionne quand même */ });
    }
    if (dansPanneau) return;
    try {
      if (POSTES.some((c) => document.body.classList.contains(c))) {
        localStorage.setItem(CLE_DERNIER_POSTE, location.pathname);
      } else if (location.pathname === '/' && new URLSearchParams(location.search).get('source') === 'app') {
        const poste = localStorage.getItem(CLE_DERNIER_POSTE);
        if (poste && /^\/[a-z0-9-]+$/.test(poste)) location.replace(poste);
      }
    } catch { /* stockage indisponible : l'accueil s'affiche */ }
  }

  function initialiserPage() {
    applicationInstallee();
    boutonsMotDePasse();
    bandeauConsignes();
    bandeauxPlateforme();
    if (!dansPanneau) boutonPleinEcran();
    panneauSuperpose();
    liensDansPanneau();
    // Pages qui jouent des alertes : <body data-sons="oui">.
    if (document.body.dataset.sons === 'oui') {
      chargerSons();
      setInterval(() => {
        if (!document.hidden) chargerSons();
      }, 30000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) chargerSons();
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialiserPage);
  else initialiserPage();

  let minuteurToast;
  function toast(message, type = 'info') {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.className = `toast visible ${type}`;
    clearTimeout(minuteurToast);
    minuteurToast = setTimeout(() => (el.className = 'toast'), type === 'erreur' ? 5000 : 2500);
  }

  return {
    maintenant, nouvelId, echapper, duree, api, connecter, toast, debloquerSon, bip, telecharger, protegerParCode, verifierAppareil,
    SONS, jouerSon, jouerMotif, chargerSons,
  };
})();
