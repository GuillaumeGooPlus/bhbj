# Plateforme O'Crousti

Serveur local qui héberge les applications du restaurant, sur les tablettes de l'équipe.

- Aucune dépendance : seul **Node.js 18 ou plus** est nécessaire.
- Fonctionne **sans Internet**, sur le réseau local (box + Wi-Fi).
- Les tablettes n'ont rien à installer : un navigateur suffit.
- Plusieurs applications sur un seul serveur, avec un **portail d'accueil**, un **code PIN commun** et des **réglages par application**.

Application disponible : **Demandes cuisine** (la caisse demande des plats à la cuisine, qui les valide une fois prêts).

## Organisation

```
ocrousti-plateforme/
├── server.js        noyau : serveur, portail, code PIN, temps réel, chargement des applications
├── noyau/           briques communes (HTTP, stockage, temps réel, sécurité)
├── apps/
│   ├── cuisine/     application « Demandes cuisine »
│   └── _modele/     modèle à copier pour créer une application (voir son README)
├── public/          portail, Réglages généraux, styles, logo, fonctions communes (commun.js)
├── data/            données du restaurant (créé à l'exécution, jamais écrasé par une mise à jour)
│   ├── plateforme.json   nom du restaurant, applications actives, code PIN (haché)
│   └── cuisine/          données de l'application Demandes cuisine
├── installer.sh     installation et mise à jour sur le PC serveur
└── docs/            guide d'installation et fiche équipe (PDF)
```

## Adresses

| Adresse | Écran |
|---|---|
| `/` | Portail d'accueil : une rubrique par application active |
| `/reglages` | Réglages généraux (code PIN) : applications actives, nom du restaurant, code PIN |
| `/caisse`, `/cuisine` | Demandes cuisine |
| `/reglages/cuisine` | Réglages de Demandes cuisine : plats, options, statistiques |

## Demandes cuisine : fonctionnalités

**Caisse** (`/caisse`)
- Gros boutons de plats. Toucher un plat le sélectionne, le toucher à nouveau ajoute 1.
- Quantité avec − / + ou les boutons rapides 1, 2, 3, 5, 10.
- Bouton **URGENT** : la demande passe en tête de liste en cuisine.
- Liste des demandes en attente, avec la possibilité de passer une demande déjà envoyée en urgent (ou de retirer l'urgence).
- **Organiser les plats** : la caisse range ses boutons dans l'ordre qu'elle préfère (ordre enregistré sur le serveur).
- Aucun doublon si le wifi coupe pendant l'envoi : il suffit de toucher à nouveau « Envoyer ».

**Cuisine** (`/cuisine`)
- Liste d'attente : les demandes urgentes en haut, puis les autres de la plus ancienne à la plus récente.
- Chronomètre sur chaque demande : orange après 5 minutes, rouge après 10 minutes (réglable en haut de `apps/cuisine/public/cuisine.js`).
- Son et flash de l'écran à chaque nouvelle demande, alerte différente pour une demande urgente.
- Gros bouton **FAIT** pour valider.

**Réglages** (`/reglages/cuisine`), protégés par le **code PIN** de la plateforme (par défaut `1234`, à changer à l'installation dans les Réglages généraux). Après 5 codes faux, la saisie est bloquée 30 secondes. C'est une protection contre les erreurs de manipulation, pas une sécurité forte.

Gestion des plats (ajouter, renommer, supprimer) et options que le client active ou désactive lui-même :
- **Annulation des demandes** (désactivée par défaut) : la caisse peut annuler une demande en attente, en deux appuis (« Annuler » puis « Confirmer ? »). La cuisine reçoit une alerte « ANNULÉ ».
- **Rétablir un FAIT appuyé par erreur** (désactivé par défaut) : après chaque FAIT, la cuisine voit un bouton « ANNULER » pendant 8 secondes, qui remet la demande dans la liste à sa place.
- **Prévenir la caisse quand c'est prêt** (désactivé par défaut) : au FAIT, la caisse affiche « En route : 5 Frites » avec un petit son.
- **Relance sonore des demandes en retard** (désactivée par défaut) : si une demande attend plus que le délai choisi (5, 10 ou 15 minutes), la cuisine sonne à nouveau chaque minute jusqu'au FAIT.
- **Signaler les plats en rupture** (désactivé par défaut) : la cuisine a un bouton « Ruptures » pour marquer un plat épuisé, qui est alors grisé et bloqué sur la caisse. Les ruptures s'effacent chaque jour.
- **Regrouper les demandes identiques** (désactivé par défaut) : si le même plat attend déjà en cuisine, la nouvelle quantité s'y ajoute (3 Frites + 5 Frites = 8 Frites), à la place de la plus ancienne. La cuisine est alertée et la quantité clignote.

**Statistiques** (onglet des réglages de l'application, protégé par le code PIN)
- Période : aujourd'hui, hier, 7 jours ou 30 jours.
- Portions et demandes, temps moyen de préparation (de l'envoi au FAIT), demandes urgentes et annulées.
- Portions par plat et par heure, pour anticiper la production avant les rushs.
- Export CSV (séparateur point-virgule, s'ouvre directement dans Excel).
- L'historique est enregistré dans `data/cuisine/historique.jsonl` (environ 20 Ko par jour de service, estimation).

## Modifier la liste des plats

Depuis les réglages de l'application (`/reglages/cuisine`), section « Plats » : ajouter, renommer ou supprimer un plat. Les changements apparaissent immédiatement sur la caisse et en cuisine. L'ordre des boutons se règle sur la caisse avec « Organiser les plats ».

Le fichier `apps/cuisine/plats-par-defaut.json` ne sert qu'à remplir la liste au **tout premier démarrage**. Ensuite, la liste est enregistrée dans `data/cuisine/etat.json`.

## Installation sur le PC serveur (Ubuntu, Linux Mint ou Debian)

Le guide complet de la journée d'installation (BIOS, box, tablettes, tests) est dans `docs/Guide-installation-OCrousti.pdf`. La fiche à afficher pour l'équipe est dans `docs/Fiche-equipe-OCrousti.pdf`.

Le PC doit être branché en Ethernet sur la box et connecté à Internet. Depuis le dossier `ocrousti-plateforme` :

```bash
sudo bash installer.sh
```

Le script :
- installe Node.js si besoin (version 18 ou plus) ;
- copie la plateforme dans `/opt/ocrousti` (et reprend les données d'une première version installée dans `/opt/commande-cuisine`, le cas échéant) ;
- crée un compte système dédié `ocrousti`, sans droits administrateur ;
- crée le service `ocrousti`, qui démarre avec le PC et redémarre seul en cas de problème ;
- utilise le **port 80**, pour des adresses courtes comme `http://192.168.1.50/caisse`, ou bascule sur le port 3000 si le port 80 est déjà pris ;
- ouvre le pare-feu s'il est actif ;
- programme une sauvegarde chaque nuit à 3 h 30 dans `/var/backups/ocrousti` (30 jours conservés) ;
- désactive la mise en veille du PC ;
- vérifie que le serveur répond, puis affiche les adresses à utiliser.

**Mise à jour :** extraire la nouvelle version et relancer `sudo bash installer.sh`. Les données sont conservées.

Après l'installation :
1. Réserver l'adresse IP du PC dans la box.
2. Changer le code PIN dans les Réglages généraux et indiquer le nom et la ville du restaurant.
3. Activer dans le BIOS le redémarrage automatique après une coupure de courant.

### Commandes utiles

| Besoin | Commande |
|---|---|
| État du service | `sudo systemctl status ocrousti` |
| Redémarrer | `sudo systemctl restart ocrousti` |
| Voir les erreurs | `journalctl -u ocrousti -n 50` |
| Adresse IP du PC | `hostname -I` |
| Code PIN oublié (remis à 1234) | `sudo ocrousti-reinitialiser-pin` |
| Sauvegarde immédiate | `sudo ocrousti-sauvegarde` |

### Lancer sans installer (test sur un ordinateur)

```bash
node server.js
```

Puis ouvrir `http://localhost:3000`.

## Ajouter une application

Copier `apps/_modele/` et suivre `apps/_modele/README.md`. La plateforme charge automatiquement chaque dossier de `apps/` (sauf ceux qui commencent par `_`). Une nouvelle application arrive **désactivée** si son `app.js` le précise (`actifParDefaut: false`), et le gérant l'active dans les Réglages généraux.

## Déployer dans un autre restaurant

Le code est identique partout ; seules les données (`data/`) sont propres à chaque restaurant.

1. Installer un PC serveur comme pour le premier restaurant (`docs/Guide-installation-OCrousti.pdf`).
2. Lancer `sudo bash installer.sh` avec la même version de la plateforme.
3. Dans les Réglages généraux : nom et ville du restaurant, code PIN, applications actives.
4. Dans les réglages de chaque application : plats, options.

Pour mettre à jour un restaurant : copier la nouvelle version sur le PC et relancer `sudo bash installer.sh`. Le numéro de version s'affiche en bas du portail et des Réglages généraux.

**Pas encore en place** (décidé pour après le pilote) : accès à distance aux PC des restaurants, mise à jour de plusieurs restaurants en une seule commande, tableau de bord central.

## Tablettes

1. Se connecter au Wi-Fi principal (pas au Wi-Fi invité).
2. Ouvrir Chrome sur `http://ADRESSE-DU-PC/caisse` ou `/cuisine`.
3. Menu de Chrome → « Ajouter à l'écran d'accueil ».
4. En cuisine : toucher « Toucher pour démarrer » à chaque ouverture, pour activer le son.
5. Options développeur Android → « Rester activé » pour que l'écran ne se mette pas en veille pendant la charge.

## Données

- `data/etat.json` : demandes en attente, plats, options, code PIN (haché). Écriture sécurisée en cas de coupure.
- `data/historique.jsonl` : historique des demandes, pour les statistiques.

Les numéros de demande et les ruptures repartent à zéro chaque jour. Sauvegarder le dossier `data/` suffit pour tout conserver.
