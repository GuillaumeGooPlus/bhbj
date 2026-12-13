# Plateforme O'Crousti

Serveur qui héberge les applications du restaurant, sur les tablettes de l'équipe. Deux modes :

- **En ligne** (`node server.js --en-ligne`) : un seul serveur sur Internet pour toutes les boutiques, tablettes appairées par code, administration centrale sur `/admin`, sauvegarde chaque nuit. Mise en ligne : [docs/mise-en-ligne-infomaniak.md](docs/mise-en-ligne-infomaniak.md).
- **Local** (`node server.js`) : un PC dans le restaurant, fonctionne **sans Internet** sur le réseau local (box + Wi-Fi).

Dans les deux cas :

- Aucune dépendance : seul **Node.js 18 ou plus** est nécessaire.
- Les tablettes n'ont rien à installer : un navigateur suffit.
- Plusieurs applications sur un seul serveur, avec un **portail d'accueil**, un **code PIN commun** et des **réglages par application**.
- **Sons des alertes réglables par le gérant** (Réglages généraux, code PIN) : pour chaque alerte (nouvelle demande, urgente, relance, annulation, plat prêt, bac dépassé), choix parmi 12 sons intégrés, volume, nombre de répétitions, ou son coupé, avec bouton « Écouter ». Chaque boutique a ses propres réglages.
- **Rôles du réseau** (mode en ligne) : administrateur (tout), franchiseur (consultation de toutes les boutiques, sans aucune action), gérant (code PIN de sa boutique), équipier (tablettes appairées). Chaque boutique ne voit que ses propres données.

Applications disponibles (chacune s'active ou se désactive dans les Réglages généraux) :

| Application | Adresse | En bref |
|---|---|---|
| **Demandes cuisine** | `/caisse`, `/cuisine` | La caisse demande des plats à la cuisine, qui les valide une fois prêts. |
| **Minuteurs de vitrine** | `/vitrine` | Un minuteur par bac en vitrine (nombre de pièces facultatif), alerte à la fin du délai de maintien, au retrait : pièces vendues et jetées (15 tenders = 9 vendus + 6 jetés), ruptures, bilan des pertes. Raccourci « Vitrine » en haut de la caisse. Les produits de la vitrine reprennent les plats de la carte (bouton « Ajouter les plats de la carte manquants » dans ses réglages après l'ajout d'un plat). |
| **Prévision de production** | `/prevision` | Combien préparer pour un jour donné : moyenne des 4 derniers mêmes jours, produit par produit et heure par heure. |
| **Écran TV des ruptures** | `/ecran` | Page plein écran pour la TV de la salle : « Aujourd'hui, il n'y a plus de… ». Logo quand tout est disponible. |
| **Suivi de l'huile** | `/huile` | Dernier changement d'huile de chaque friteuse, alerte quand il est temps de la changer, historique. |
| **Consignes du jour** | `/consignes` | Message du gérant affiché en bandeau jaune sur toutes les tablettes de l'équipe (pas sur l'écran TV). |

**Valeurs d'exemple.** Les délais de maintien en vitrine (60 min) et de changement d'huile (7 jours) livrés par défaut sont des **exemples de démonstration, pas des normes**. Ils sont signalés « exemple » à l'écran tant que le gérant ne les a pas réglés selon son plan de maîtrise sanitaire et ses procédures.

## Organisation

```
ocrousti-plateforme/
├── server.js        point d'entrée : mode local ou en ligne (--en-ligne)
├── noyau/           briques communes : boutique (config, PIN, applications), HTTP, stockage,
│                    temps réel, sécurité, mode en ligne (appairage, admin, sauvegardes), archive
├── apps/
│   ├── cuisine/     Demandes cuisine
│   ├── vitrine/     Minuteurs de vitrine
│   ├── prevision/   Prévision de production
│   ├── ecran/       Écran TV des ruptures
│   ├── stocks/      Stocks (sacs, couverts, sachets… entrées, sorties, alerte de seuil)
│   ├── huile/       Suivi de l'huile
│   ├── consignes/   Consignes du jour
│   ├── planning/    Planning des corvées (poubelles, plastiques…)
│   └── _modele/     modèle à copier pour créer une application (voir son README)
├── public/          portail, Réglages généraux, styles, logo, fonctions communes (commun.js)
├── data/            données (créé à l'exécution, jamais écrasé par une mise à jour)
│   ├── plateforme.json   mode local : nom du restaurant, applications actives, code PIN (haché)
│   ├── <application>/    mode local : données de chaque application (cuisine/, vitrine/, huile/…)
│   ├── boutiques.json    mode en ligne : liste des boutiques et codes d'appairage
│   ├── appareils.json    mode en ligne : appareils appairés (empreintes des jetons)
│   ├── comptes.json      mode en ligne : comptes administrateur et franchiseur (mots de passe hachés)
│   └── boutiques/<id>/   mode en ligne : mêmes fichiers que le mode local, par boutique
├── sauvegardes/     mode en ligne : archive quotidienne des données (30 conservées)
├── installer.sh     installation et mise à jour sur le PC serveur
└── docs/            guide d'installation et fiche équipe (PDF)
```

## Adresses

| Adresse | Écran |
|---|---|
| `/` | Portail d'accueil : une rubrique par application active |
| `/reglages` | Réglages généraux (code PIN) : applications actives, sons des alertes, nom du restaurant, code PIN |
| `/caisse`, `/cuisine` | Demandes cuisine |
| `/reglages/cuisine` | Réglages de Demandes cuisine : plats, options, statistiques |
| `/vitrine`, `/reglages/vitrine` | Minuteurs de vitrine et leurs réglages (produits, délais, pertes) |
| `/prevision` | Prévision de production |
| `/ecran` | Écran TV des ruptures |
| `/huile`, `/reglages/huile` | Suivi de l'huile et ses réglages (friteuses, délais) |
| `/consignes` | Consignes du jour (code PIN) |

## Mode démonstration

Pour présenter la plateforme avec des **données fictives** (5 semaines d'historique, demandes en cours, bacs en vitrine, ruptures, friteuses, consigne), sur n'importe quel ordinateur équipé de Node.js 18 ou plus (Windows, Mac ou Linux), depuis le dossier `ocrousti-plateforme` :

```bash
node demo/demarrer-demo.js
```

- Port **8080** par défaut (`node demo/demarrer-demo.js 9000` pour un autre port). Les adresses à ouvrir sur les tablettes s'affichent au lancement.
- Les données sont créées dans un dossier temporaire séparé et **recréées à chaque lancement**. Les vraies données du restaurant ne sont jamais touchées, même si la démonstration tourne sur le PC serveur en même temps que la vraie plateforme.
- Le portail affiche « O'Crousti Poulet · Démonstration ». Code PIN : `1234`.
- Arrêter avec `Ctrl + C`.

## Écran TV des ruptures : installation

La TV affiche la page `http://ADRESSE-DU-PC/ecran`. Deux possibilités :

1. **TV branchée au PC serveur** (câble DisplayPort vers HDMI). Sur le PC, lancer Chromium ou Chrome en plein écran sur cette page, par exemple : `chromium --kiosk http://localhost/ecran` (ou `google-chrome --kiosk …`). Pour le démarrage automatique, ajouter cette commande aux « Applications au démarrage » d'Ubuntu.
2. **TV connectée** : ouvrir l'adresse dans le navigateur de la TV. À tester sur place : certains navigateurs de TV sont très limités.

La page n'affiche jamais d'erreur aux clients : si le serveur ou une application ne répond plus, elle réessaie seule.

## Demandes cuisine : fonctionnalités

**Caisse** (`/caisse`)
- Gros boutons de plats. Toucher un plat le sélectionne, le toucher à nouveau ajoute une unité.
- Chaque plat a une **unité de commande** (réglable dans les réglages de l'application) :
  - portions (riz, frites…) : 1, 2, 3, 5, 10 ;
  - paquets (donuts, saucisses) : 1, 2, 3 paquets ;
  - grilles (cuisses, ailes, pilons) : ½, 1, 1½, 2… grilles ;
  - pièces par 3 (nems) : 3, 6, 9, 12… ;
  - unités ou grilles au choix (poulets entiers).
- **Grille partagée** : une quantité en « et demi » (½, 1½, 2½… grilles) peut être complétée par ½ grille d'un autre plat en grilles (« 1½ grille Cuisses + ½ Ailes »). La cuisine reçoit une seule carte, validée par un seul FAIT ; les statistiques comptent ½ grille pour chaque plat du complément.
- Quantité avec − / + ou les boutons rapides.
- Bouton **Stocks** en haut : raccourci vers la gestion des stocks (réception et sortie des articles).
- Bandeau **À faire** en haut (stock à commander, huile à changer, bac de vitrine dépassé) et **planning des corvées du jour** en bas.
- Bouton **URGENT** : la demande passe en tête de liste en cuisine.
- Liste des demandes en attente : chaque ligne indique **Pas encore vu** (orange) ou **Vu en cuisine ✓** (vert), avec la possibilité de passer une demande déjà envoyée en urgent (ou de retirer l'urgence).
- **Organiser les plats** : la caisse range ses boutons dans l'ordre qu'elle préfère (ordre enregistré sur le serveur).
- Aucun doublon si le wifi coupe pendant l'envoi : il suffit de toucher à nouveau « Envoyer ».

**Cuisine** (`/cuisine`)
- Liste d'attente : les demandes urgentes en haut, puis les autres de la plus ancienne à la plus récente.
- Chronomètre sur chaque demande : orange après 5 minutes, rouge après 10 minutes (réglable en haut de `apps/cuisine/public/cuisine.js`).
- Son et flash de l'écran à chaque nouvelle demande, alerte différente pour une demande urgente.
- Bouton **VU** (bleu) : la cuisine confirme à la caisse qu'elle a pris la demande en compte. Une quantité ajoutée par regroupement ou une demande passée en urgent redemande un VU. Option active par défaut, désactivable dans les réglages de l'application.
- **Visuel détouré** de chaque plat dans la ligne (fichiers `apps/cuisine/public/visuels/<id du plat>.webp`, repris de la carte O'Crousti ou des photos de la boutique). Pour une grille partagée, le visuel du complément s'ajoute en petit. Un plat créé plus tard est reconnu par des mots de son nom (« patate douce », « thaï », « curry », « sautées ») ; sinon, déposer un `.webp` détouré (fond transparent, carré) au nom de l'identifiant du plat et l'ajouter à la liste `VISUELS` de `cuisine.js`.
- Gros bouton **FAIT** pour valider.
- Bouton **Huile** en haut : raccourci vers le suivi de l'huile. Même bandeau **À faire** et même planning du jour que la caisse.
- Son par défaut d'une nouvelle demande : **Poulet (caquètement)**, modifiable dans Réglages généraux → Sons des alertes.

## Stocks (`/stocks`)

- Une carte par article (par défaut : sacs plastiques, couverts, sacs Uber, sachets), avec la quantité en stock.
- **Entrée** à la réception d'une livraison, **Sortie** à la mise en service d'un paquet ; prénom facultatif, mémorisé sur la tablette. « Corriger le stock » pour un inventaire.
- Le gérant règle le **seuil d'alerte** de chaque article et ajoute ses propres articles dans `/reglages/stocks` (code PIN). Seuil 0 = pas d'alerte.
- Sous le seuil : l'article passe en rouge et « À commander » apparaît dans le bandeau **À faire** de la caisse et de la cuisine, avec un son (une fois par tablette).
- La personne qui passe la commande touche **Commande passée** : le bandeau affiche « Commandé : … (date, prénom) » jusqu'à l'**Entrée** de la livraison, qui efface l'alerte.

## Planning des corvées (`/reglages/planning`, code PIN)

- Tableau de la semaine : une ligne par corvée (Poubelles et Plastiques par défaut, d'autres peuvent être ajoutées), un prénom par jour.
- Une même personne ne peut pas avoir deux corvées le même jour. « Recopier la semaine précédente » remplit les cases vides.
- Le planning du jour s'affiche en bas des écrans caisse et cuisine (« à désigner » si personne n'est inscrit).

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

Depuis les réglages de l'application (`/reglages/cuisine`), section « Plats » : ajouter, renommer ou supprimer un plat. Chaque plat peut avoir un **nom affiché en cuisine** (facultatif), par exemple en plusieurs langues : « Frites - بطاطس مقلية - ফ্রাই ». Il ne s'affiche que sur l'écran de la cuisine ; la caisse, les statistiques et l'écran TV utilisent le nom normal. Les changements apparaissent immédiatement sur la caisse et en cuisine. L'ordre des boutons se règle sur la caisse avec « Organiser les plats ».

Le fichier `apps/cuisine/plats-par-defaut.json` ne sert qu'à remplir la liste au **tout premier démarrage**. Ensuite, la liste est enregistrée dans `data/cuisine/etat.json`. Exception : quand la carte par défaut s'enrichit (constante `VERSION_CARTE` de `apps/cuisine/app.js`), les plats manquants sont ajoutés une seule fois aux boutiques existantes, sauf s'ils y existent déjà sous un nom proche (champ `reconnu`). C'est ainsi que « Frites patate douce » arrive en 2.5.2 (traductions arabe et bengali à faire valider par l'équipe).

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

**En ligne (recommandé)** : `/admin` → *Nouvelle boutique*, puis appairer les tablettes avec le code affiché. Voir [docs/mise-en-ligne-infomaniak.md](docs/mise-en-ligne-infomaniak.md).

**En local** : le code est identique partout ; seules les données (`data/`) sont propres à chaque restaurant.

1. Installer un PC serveur comme pour le premier restaurant (`docs/Guide-installation-OCrousti.pdf`).
2. Lancer `sudo bash installer.sh` avec la même version de la plateforme.
3. Dans les Réglages généraux : nom et ville du restaurant, code PIN, applications actives.
4. Dans les réglages de chaque application : plats, options.

Pour mettre à jour un restaurant : copier la nouvelle version sur le PC et relancer `sudo bash installer.sh`. Le numéro de version s'affiche en bas du portail et des Réglages généraux.

En mode en ligne, une mise à jour (`git pull` puis redémarrage dans le Manager Infomaniak) s'applique à toutes les boutiques, et `/admin` sert de tableau de bord central.

## Tablettes

1. Se connecter au Wi-Fi principal (pas au Wi-Fi invité).
2. Ouvrir Chrome sur `http://ADRESSE-DU-PC/caisse` ou `/cuisine`.
3. Menu ⋮ de Chrome → « Installer l'application » : l'icône O'Crousti apparaît sur l'écran d'accueil. Lancée depuis l'icône, l'application est en plein écran sans barre du navigateur et rouvre le dernier poste utilisé (bouton Accueil pour en changer). Si le Wi-Fi coupe, elle affiche « Connexion perdue » et réessaie seule toutes les 5 secondes.
4. En cuisine : toucher « Toucher pour démarrer » à chaque ouverture, pour activer le son.
5. Options développeur Android → « Rester activé » pour que l'écran ne se mette pas en veille pendant la charge.

### Plein écran

- Bouton en haut à droite de chaque page (en bas de l'accueil) : la page occupe tout l'écran, sans barre du navigateur. Le navigateur quitte le plein écran à chaque changement de page : il revient au premier appui sur la page suivante. Échap ou le geste « retour » le quitte.
- Sur la caisse et la cuisine, les raccourcis du haut (Vitrine, Stocks, Huile) et les liens du bandeau « À faire » s'ouvrent dans un **panneau par-dessus l'écran** : la page ne change pas, donc le plein écran reste (indispensable sur les tablettes Android). Le bandeau jaune « ← Retour » ou le bouton Caisse / Cuisine du panneau le referme. L'écran de dessous continue de recevoir les demandes et de sonner.
- Sur iPad et iPhone, le bouton n'apparaît pas toujours : Safari → Partager → « Sur l'écran d'accueil », puis ouvrir l'application depuis l'icône.
- Sur les PC : touche F11.

## Données

- `data/etat.json` : demandes en attente, plats, options, code PIN (haché). Écriture sécurisée en cas de coupure.
- `data/historique.jsonl` : historique des demandes, pour les statistiques.

Les numéros de demande et les ruptures repartent à zéro chaque jour. Sauvegarder le dossier `data/` suffit pour tout conserver.

Mise en service d'une boutique en ligne après les essais : `/admin` → boutique → **Gérer** →
**Vider les données de test** (administrateur uniquement, nom de la boutique à retaper, sauvegarde
automatique avant). L'activité est effacée, les réglages sont conservés : voir
`docs/mise-en-ligne-infomaniak.md`, étape 4.
