# Créer une nouvelle application

Chaque application est un dossier de `apps/`. La plateforme la charge automatiquement au démarrage : il n'y a rien à modifier dans le noyau.

## Étapes

1. Copier ce dossier `apps/_modele/` vers `apps/<id>/`, par exemple `apps/temperatures/`.
   L'id ne contient que des minuscules, des chiffres et des tirets.
2. Dans `app.js` : changer `id` (identique au nom du dossier), `nom`, `description`, `entrees` et `pages`.
3. Dans les fichiers de `public/` : remplacer `/api/modele/` et `/apps/modele/` par le nouvel id.
4. Écrire la logique dans `demarrer(ctx)` et les écrans dans `public/`.
5. Redémarrer : `sudo systemctl restart ocrousti` (ou relancer `node server.js` en test).
6. Dans les **Réglages généraux**, activer l'application. Elle apparaît alors sur le portail d'accueil.

Les dossiers dont le nom commence par `_` (comme celui-ci) sont ignorés par la plateforme.

## Ce que fournit la plateforme

| Besoin | Comment |
|---|---|
| Enregistrer des données | `ctx.stockage.ecrireJson('etat.json', objet)` → fichier `data/<id>/etat.json`, écriture sécurisée en cas de coupure |
| Relire des données | `ctx.stockage.lireJson('etat.json', valeurParDefaut)` |
| Historique (statistiques) | `ctx.stockage.ajouterLigne('historique.jsonl', objet)` et `ctx.stockage.lireLignes('historique.jsonl')` |
| Temps réel vers les tablettes | `ctx.publierEtat()` envoie le résultat de `etat()` ; côté page : `App.connecter('/api/<id>/events', fonction, élémentStatut)` |
| Événement ponctuel (alerte) | `ctx.signaler('nom', données)` ; côté page : 4e paramètre de `App.connecter` |
| Message d'erreur sur la tablette | `throw new ctx.ErreurClient('Message', codeHttp)` |
| Réserver une action au gérant | `protege: true` sur la route ; côté page : `App.protegerParCode({ contenu })` |
| Appeler l'API depuis une page | `App.api('POST', '/api/<id>/...', corps)` |
| Lire les données d'une autre application | `ctx.lireDonneesDe('vitrine').lireLignes('historique.jsonl')` (lecture seule) |
| Savoir si une autre application est active | `ctx.applicationActive('cuisine')` |
| Position sur le portail | propriété `ordre` dans `app.js` (plus petit = en premier) |
| Styles, logo, couleurs | `/style.css`, `/logo.png`, `/logo-192.png` |
| Alerte sonore réglable par le gérant | déclarer `alertes: [{ id: 'retard', nom: 'Relevé en retard', ecran: 'Cuisine', son: 'carillon' }]` dans `app.js` ; côté page : `<body data-sons="oui">` puis `App.jouerSon('<id>.retard')`. Sons disponibles : voir `SONS` dans `public/commun.js` |
| Tâche dans le bandeau « À faire » (caisse et cuisine) | `demarrer` renvoie aussi `taches: () => [{ id, niveau: 'alerte' ou 'info', texte, lien, son }]` ; `son` est l'id d'une alerte déclarée, jouée une fois par tablette et par `id` |
| Rappel du bas des écrans caisse et cuisine | `rappels: () => [{ libelle, valeur, manquant }]` (ex. planning du jour) |
| Raccourci vers une application | `<a data-raccourci="<id>" hidden>` : affiché seulement si l'application est active (page avec `commun.js`) |
| Son, notifications | `App.debloquerSon()` (au premier appui), `App.toast(message, 'succes' / 'erreur')` |

## Routes

Chaque route déclarée dans `routes` répond sous `/api/<id>/...`. Un segment `:nom` est un paramètre :

```js
{ methode: 'POST', chemin: '/releves/:id/valider', protege: false,
  gestion: ({ params, corps, url, req, res }) => { /* ... */ return resultat; } }
```

`gestion` renvoie un objet, envoyé en JSON (code 200, ou `statut` si précisé). Pour un fichier (CSV, etc.), répondre directement avec `res`.

Fournies automatiquement : `GET /api/<id>/events` (temps réel) et `GET /api/<id>/etat`.

## Exemple complet

L'application `apps/cuisine/` (Demandes cuisine) montre tout cela en situation réelle : temps réel, options, statistiques, export CSV et réglages protégés.
