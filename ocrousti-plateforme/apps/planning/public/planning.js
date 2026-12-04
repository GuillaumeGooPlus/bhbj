'use strict';

/* Planning des corvées (code PIN) : une semaine par écran, un prénom par corvée et par jour. */
(() => {
  const $ = (id) => document.getElementById(id);
  const e = App.echapper;
  const verrou = App.protegerParCode({ contenu: $('contenu') });

  let donnees = { corvees: [], affectations: {}, equipe: [], aujourdhui: '' };
  let lundi = lundiDe(new Date());
  let aSupprimer = null;

  function lundiDe(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const jours = () => Array.from({ length: 7 }, (_, i) => {
    const d = new Date(lundi);
    d.setDate(d.getDate() + i);
    return d;
  });

  function afficher() {
    const js = jours();
    $('titre-semaine').textContent = `Semaine du ${js[0].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })} au ${js[6].toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`;
    const entete = js.map((d) => `<th scope="col" class="${iso(d) === donnees.aujourdhui ? 'aujourdhui' : ''}">
        ${e(d.toLocaleDateString('fr-FR', { weekday: 'short' }))}<br><span>${d.getDate()}/${d.getMonth() + 1}</span></th>`).join('');
    const lignes = donnees.corvees.map((c) => `
      <tr>
        <th scope="row">${e(c.nom)}</th>
        ${js.map((d) => {
          const date = iso(d);
          const nom = (donnees.affectations[date] || {})[c.id] || '';
          return `<td class="${date === donnees.aujourdhui ? 'aujourdhui' : ''}">
            <input type="text" maxlength="30" list="equipe" value="${e(nom)}" data-date="${date}" data-corvee="${c.id}"
                   aria-label="${e(c.nom)}, ${e(d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }))}" autocomplete="off">
          </td>`;
        }).join('')}
      </tr>`).join('');
    $('tableau').innerHTML = `<thead><tr><td></td>${entete}</tr></thead><tbody>${lignes}</tbody>`;
    $('equipe').innerHTML = donnees.equipe.map((n) => `<option value="${e(n)}">`).join('');
    afficherCorvees();
  }

  function afficherCorvees() {
    $('corvees').innerHTML = donnees.corvees.map((c) => `
      <li>
        <form class="ligne-produit" data-corvee="${c.id}" autocomplete="off">
          <input class="champ-nom" type="text" maxlength="30" value="${e(c.nom)}" required aria-label="Nom de la corvée">
          <button type="submit">Renommer</button>
          <button type="button" class="danger ${aSupprimer === c.id ? 'confirmer' : ''}" data-supprimer="${c.id}">${aSupprimer === c.id ? 'Confirmer ?' : 'Supprimer'}</button>
        </form>
      </li>`).join('');
  }

  // Enregistrement à la sortie du champ (ou Entrée) ; en cas de refus, la case reprend sa valeur.
  $('tableau').addEventListener('change', async (ev) => {
    const champ = ev.target.closest('input[data-date]');
    if (!champ) return;
    try {
      const r = await App.api('POST', '/api/planning/affectation', { date: champ.dataset.date, corveeId: champ.dataset.corvee, nom: champ.value });
      champ.value = r.nom;
      champ.classList.add('enregistre');
      setTimeout(() => champ.classList.remove('enregistre'), 1200);
    } catch (err) {
      champ.value = (donnees.affectations[champ.dataset.date] || {})[champ.dataset.corvee] || '';
      verrou.erreur(err);
    }
  });
  $('tableau').addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.matches('input')) ev.target.blur();
  });

  const changerSemaine = (n) => {
    lundi = new Date(lundi);
    lundi.setDate(lundi.getDate() + 7 * n);
    afficher();
  };
  $('semaine-prec').addEventListener('click', () => changerSemaine(-1));
  $('semaine-suiv').addEventListener('click', () => changerSemaine(1));
  $('semaine-actuelle').addEventListener('click', () => { lundi = lundiDe(new Date()); afficher(); });

  $('copier').addEventListener('click', async () => {
    try {
      const r = await App.api('POST', '/api/planning/copier-semaine', { lundi: iso(lundi) });
      App.toast(r.copiees ? `${r.copiees} case${r.copiees > 1 ? 's' : ''} recopiée${r.copiees > 1 ? 's' : ''}` : 'Rien à recopier', 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  $('form-corvee').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      const c = await App.api('POST', '/api/planning/corvees', { nom: $('nouvelle-corvee').value });
      ev.target.reset();
      App.toast(`« ${c.nom} » ajoutée`, 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  $('corvees').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = ev.target.closest('[data-corvee]');
    try {
      const c = await App.api('POST', `/api/planning/corvees/${f.dataset.corvee}/modifier`, { nom: f.querySelector('.champ-nom').value });
      App.toast(`Renommée en « ${c.nom} »`, 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  $('corvees').addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-supprimer]');
    if (!b) return;
    const id = b.dataset.supprimer;
    if (aSupprimer !== id) {
      aSupprimer = id;
      afficherCorvees();
      setTimeout(() => { aSupprimer = null; afficherCorvees(); }, 4000);
      return;
    }
    aSupprimer = null;
    try {
      const c = await App.api('POST', `/api/planning/corvees/${id}/supprimer`);
      App.toast(`« ${c.nom} » supprimée`, 'succes');
    } catch (err) {
      verrou.erreur(err);
    }
  });

  App.connecter('/api/planning/events', (etat) => {
    donnees = etat;
    // Pas de redessin pendant une saisie : la case en cours garderait son texte.
    const actif = document.activeElement;
    if (actif && actif.matches('#contenu input')) return;
    afficher();
  }, $('statut'));
})();
