'use strict';

(() => {
  const el = {
    jours: document.getElementById('jours'),
    methode: document.getElementById('methode'),
    sources: document.getElementById('sources'),
  };

  const dateTexte = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const depuisTexte = (t) => {
    const [a, m, j] = t.split('-').map(Number);
    return new Date(a, m - 1, j);
  };
  const jourCourt = (t) => depuisTexte(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const jourLong = (t) => depuisTexte(t).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const pluriel = (jour) => (jour.endsWith('s') ? jour : `${jour}s`);

  /* ---------- Choix du jour : aujourd'hui et les 6 jours suivants ---------- */

  const auj = new Date();
  const choix = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(auj.getFullYear(), auj.getMonth(), auj.getDate() + i);
    const libelle = i === 0 ? "Aujourd'hui" : i === 1 ? 'Demain' : d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
    choix.push({ date: dateTexte(d), libelle });
  }
  let dateChoisie = choix[1].date;

  el.jours.innerHTML = choix
    .map((c) => `<button type="button" data-date="${c.date}" aria-pressed="${c.date === dateChoisie}">${App.echapper(c.libelle)}</button>`)
    .join('');
  el.jours.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-date]');
    if (!b) return;
    dateChoisie = b.dataset.date;
    for (const x of el.jours.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
    charger();
  });

  /* ---------- Affichage ---------- */

  function histogramme(parHeure, unite) {
    const actives = parHeure.filter((h) => h.quantite > 0);
    if (!actives.length) return '';
    const plage = parHeure.slice(actives[0].heure, actives[actives.length - 1].heure + 1);
    const max = Math.max(...plage.map((h) => h.quantite));
    const pic = plage.find((h) => h.quantite === max);
    const nombre = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    return `
      <h4 class="sous-titre">Répartition dans la journée (${unite} par heure, en moyenne)</h4>
      <div class="histo" role="img" aria-label="Pic de ${pic.heure} h à ${pic.heure + 1} h : ${nombre(pic.quantite)} ${unite}">
        ${plage
          .map((h) => {
            const libelle = `${h.heure} h – ${h.heure + 1} h : ${nombre(h.quantite)} ${unite}`;
            return `<div class="colonne" tabindex="0" data-libelle="${libelle}" aria-label="${libelle}">
                <span class="etiquette-haut">${h === pic ? nombre(h.quantite) : ''}</span>
                <span class="zone-barre"><span class="barre-v" style="height:${(h.quantite / max) * 100}%"></span></span>
                <span class="etiquette-heure">${h.heure} h</span>
              </div>`;
          })
          .join('')}
      </div>
      <div class="infobulle" role="tooltip" hidden></div>`;
  }

  function carte(s, jourSemaine) {
    if (!s.active) {
      return `<section class="carte-stats"><h3>${App.echapper(s.titre)}</h3><p class="vide">Application désactivée dans les Réglages généraux.</p></section>`;
    }
    if (!s.references.length) {
      return `<section class="carte-stats"><h3>${App.echapper(s.titre)}</h3>
        <p class="vide">Pas encore d'historique pour un ${jourSemaine}. La prévision apparaîtra après quelques semaines d'utilisation.</p></section>`;
    }
    const avertissement = s.fiable
      ? ''
      : `<p class="alerte-pin">Un seul ${jourSemaine} d'historique pour l'instant : prévision indicative, à confirmer.</p>`;
    return `
      <section class="carte-stats">
        <h3>${App.echapper(s.titre)}</h3>
        ${avertissement}
        <div class="table-defilante">
          <table class="table-stats table-prevision">
            <thead><tr>
              <th scope="col">Produit</th>
              <th scope="col" class="num">À prévoir</th>
              <th scope="col">Les ${s.references.length} derniers ${pluriel(jourSemaine)}<br><span class="dates-reference">${s.references.map(jourCourt).join(', ')}</span></th>
              <th scope="col">Pic</th>
            </tr></thead>
            <tbody>
              ${s.lignes
                .map((l) => `
                  <tr>
                    <th scope="row">${App.echapper(l.nom)}</th>
                    <td class="num"><span class="prevision-valeur">${l.prevision}</span> ${s.unite}</td>
                    <td class="detail-valeurs">${l.valeurs.join(' · ')}</td>
                    <td class="pic">${l.pic} h – ${l.pic + 1} h</td>
                  </tr>`)
                .join('')}
            </tbody>
          </table>
        </div>
        ${histogramme(s.parHeure, s.unite)}
      </section>`;
  }

  async function charger() {
    try {
      const r = await App.api('GET', `/api/prevision/calcul?date=${dateChoisie}`);
      el.methode.innerHTML = `Pour <strong>${App.echapper(jourLong(r.date))}</strong> : moyenne des ${r.joursReference} derniers ${pluriel(r.jourSemaine)}, arrondie à l'unité supérieure.`;
      el.sources.innerHTML = r.sources.map((s) => carte(s, r.jourSemaine)).join('');
    } catch (e) {
      App.toast(e.message, 'erreur');
    }
  }

  /* ---------- Info-bulle des histogrammes (survol, toucher, clavier) ---------- */

  function montrer(colonne) {
    const carteEl = colonne.closest('.carte-stats');
    const bulle = carteEl.querySelector('.infobulle');
    const zone = carteEl.getBoundingClientRect();
    const r = colonne.getBoundingClientRect();
    bulle.textContent = colonne.dataset.libelle;
    bulle.hidden = false;
    const gauche = Math.min(Math.max(r.left - zone.left + r.width / 2 - bulle.offsetWidth / 2, 0), zone.width - bulle.offsetWidth);
    bulle.style.left = `${gauche}px`;
    bulle.style.top = `${colonne.offsetTop - 8}px`;
    for (const c of carteEl.querySelectorAll('.colonne')) c.classList.toggle('active', c === colonne);
  }

  for (const evt of ['pointerover', 'pointerdown', 'focusin']) {
    el.sources.addEventListener(evt, (ev) => {
      const c = ev.target.closest('.colonne');
      if (c) montrer(c);
    });
  }
  el.sources.addEventListener('pointerleave', () => {
    for (const b of el.sources.querySelectorAll('.infobulle')) b.hidden = true;
    for (const c of el.sources.querySelectorAll('.colonne.active')) c.classList.remove('active');
  });

  charger();
})();
