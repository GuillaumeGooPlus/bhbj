# Mise en ligne sur Infomaniak et déploiement multi-boutiques

Ce guide met la plateforme en ligne sur le Serveur Cloud Infomaniak, sous forme de **site Node.js**
(solution recommandée par Infomaniak), puis prépare l'ajout de nouvelles boutiques.

Sources Infomaniak consultées le 3 décembre 2026 :
[Créer un site Node.js](https://faq.infomaniak.com/2537) ·
[Modifier la configuration d'un site Node.js](https://faq.infomaniak.com/2535).
Les libellés exacts du Manager peuvent varier : en cas de doute, se fier au Manager.

---

## Principe

- **Un seul site** pour toutes les boutiques, par exemple `https://app.votre-domaine.fr`.
- Chaque boutique a ses données séparées, son code PIN et son **code d'appairage**.
- Une tablette s'appaire **une fois** avec ce code : elle reste ensuite rattachée à sa boutique
  (cookie valable 400 jours, prolongé à chaque utilisation).
- L'administration (`/admin`) sert à créer les boutiques, voir leur état en direct, retirer un
  appareil perdu, remettre un code PIN à 1234 et télécharger une sauvegarde.
- Une mise à jour du code profite à toutes les boutiques en même temps.

Point de vigilance : **sans Internet en boutique, l'outil ne fonctionne plus.** Une box avec
secours 4G/5G automatique est fortement conseillée dans chaque boutique.

---

## Étape 1 : autoriser Infomaniak à lire le dépôt GitHub privé

Infomaniak accepte les dépôts privés avec une adresse contenant un identifiant et un mot de passe.
On utilise un **jeton GitHub en lecture seule**, limité à ce dépôt (jamais le mot de passe GitHub).

1. GitHub → photo de profil → **Settings** → **Developer settings** → **Personal access tokens**
   → **Fine-grained tokens** → **Generate new token**.
2. Nom : `infomaniak-ocrousti`. Expiration : 1 an (noter la date dans l'agenda pour le renouveler).
3. **Repository access** : *Only select repositories* → `ocrousti-plateforme`.
4. **Permissions** → *Repository permissions* → **Contents : Read-only**. Rien d'autre.
5. **Generate token**, puis copier le jeton (il ne s'affiche qu'une fois).
6. L'adresse du dépôt à donner à Infomaniak sera :

   ```
   https://GuillaumeGooPlus:LE_JETON@github.com/GuillaumeGooPlus/ocrousti-plateforme.git
   ```

Ne jamais envoyer ce jeton par e-mail ou messagerie. En cas de doute, le supprimer sur GitHub et en créer un autre.

## Étape 2 : créer le site Node.js

Dans le Manager Infomaniak :

1. **Hébergement** → cliquer sur le nom de l'hébergement du Serveur Cloud → bouton bleu **Ajouter**.
2. **Projet avec technologies avancées** → **Suivant** → **Node.js**.
3. Version de Node.js : la dernière version **LTS** proposée (22 ou plus récente).
4. Domaine : un **sous-domaine** d'un domaine déjà acquis, par exemple `app.votre-domaine.fr`.
5. Méthode **personnalisée** → import depuis **Git** → coller l'adresse de l'étape 1, branche `main`.
6. Réglages Node.js (onglet **Node.js** dans *Gérer les paramètres avancés*) :

   | Champ | Valeur |
   |---|---|
   | Dossier d'exécution | `./` |
   | Commande de construction | `git pull` |
   | Commande de lancement | `node server.js --en-ligne` |
   | Port d'écoute | celui proposé par le Manager (l'application lit la variable `PORT`) |

7. Activer le **certificat SSL** (Let's Encrypt) dans le tableau de bord du site, et l'option qui
   **force le HTTPS** si elle est proposée.
8. **Démarrer** (ou **Redémarrer**) l'application.

## Étape 3 : configurer l'administration

1. Dans le tableau de bord du site, ouvrir la **console d'exécution**. Elle affiche :

   ```
   Administration pas encore configurée. Ouvrez /admin et saisissez
   ce code d'initialisation : ABCD-EFGH
   ```

2. Ouvrir `https://app.votre-domaine.fr/admin`, saisir ce code, puis créer **votre compte
   administrateur** : identifiant (ex. : `guillaume`), nom, mot de passe de 10 caractères minimum
   (à garder dans un gestionnaire de mots de passe).
3. Le code d'initialisation ne sert qu'une fois. Un nouveau code apparaît à chaque redémarrage tant
   que l'administration n'est pas configurée.

## Rôles du réseau

| Rôle | Accès | Comment |
|---|---|---|
| **Administrateur** | Tout : boutiques, codes d'appairage, appareils, codes PIN, sauvegardes, comptes | Compte sur `/admin` |
| **Franchiseur** | Consulte l'état de **toutes** les boutiques (connexions, demandes, ruptures, alertes, consignes). Ne voit pas les codes d'appairage, ne peut rien modifier ni télécharger | Compte sur `/admin`, créé par l'administrateur |
| **Gérant** | Réglages de **sa** boutique : applications, sons des alertes, plats, délais, consignes, statistiques | Code PIN de la boutique |
| **Équipier** | Usage quotidien (caisse, cuisine, vitrine…) | Tablette appairée |

Créer un compte : `/admin` → **Comptes du réseau** → identifiant, nom, rôle, mot de passe → **Créer
le compte**, puis transmettre l'identifiant et le mot de passe de vive voix ou par un canal sûr.
Chacun peut ensuite changer son mot de passe (**Mon mot de passe**). Supprimer un compte le
déconnecte immédiatement.

Les restrictions du franchiseur sont appliquées par le serveur, pas seulement masquées à l'écran.

**Confidentialité entre boutiques** : une tablette ne voit que les données de la boutique à
laquelle elle est appairée, et le code PIN d'une boutique ne fonctionne dans aucune autre. Seuls
l'administrateur et le franchiseur ont la vue d'ensemble.

## Étape 4 : créer une boutique et appairer ses tablettes

1. `/admin` → **Nouvelle boutique** → nom (ex. : *O'Crousti Lyon 7*) et ville → **Créer**.
2. Le **code d'appairage** s'affiche sur la fiche de la boutique (ex. : `XTPQ-ETQS`).
3. Sur chaque tablette de la boutique, connectée au Wi-Fi :
   - ouvrir Chrome (ou Safari) sur `https://app.votre-domaine.fr` ;
   - la page **Appairer cet appareil** s'affiche : saisir le code et un nom (ex. : *Caisse*,
     *Cuisine*, *TV salle*) → **Valider** ;
   - l'accueil de la boutique s'affiche : choisir le poste (Caisse, Cuisine…) ;
   - menu ⋮ de Chrome → **Installer l'application** (selon la version : « Ajouter à l'écran
     d'accueil » → « Installer »). L'icône **O'Crousti** apparaît sur l'écran d'accueil : fermer
     Chrome et toujours lancer l'application depuis cette icône. Elle s'ouvre en plein écran, sans
     barre du navigateur, rouvre directement le dernier poste utilisé (caisse, cuisine, vitrine…)
     et affiche « Connexion perdue » avec nouvel essai automatique si le Wi-Fi coupe.
4. Dans **Réglages** de la boutique (code 1234), **changer le code PIN** et vérifier le nom affiché.
   Le gérant y règle aussi les **sons des alertes** : son, volume, répétitions ou son coupé, avec un
   bouton **Écouter**. Les tablettes appliquent le changement en moins d'une minute.
5. Une fois toutes les tablettes appairées, on peut cliquer sur **Nouveau code d'appairage** dans
   `/admin` : l'ancien code ne fonctionne plus, les tablettes déjà appairées ne sont pas touchées.

**Mise en service après les essais** : `/admin` (compte administrateur) → boutique → **Gérer** →
**Vider les données de test (mise en service)**, puis taper exactement le nom de la boutique.
Une sauvegarde complète est faite juste avant. Sont effacés : commandes cuisine et leur historique
(la numérotation repart à 1), bacs et historique de la vitrine, quantités en stock et commandes en
cours (remises à 0), dates de changement d'huile, affectations du planning, consigne du jour.
Sont conservés : carte et options, produits et délais de vitrine, articles et seuils de stock,
friteuses, corvées et équipe, sons, code PIN, appareils appairés. Ensuite, saisir le stock réel
avec **Corriger le stock** et remplir le planning.

Tablette perdue ou volée : `/admin` → boutique → **Gérer** → **Retirer** l'appareil (deux appuis).
Elle est déconnectée immédiatement et renvoyée vers la page d'appairage.

## Étape 5 : mettre à jour l'application

Quand une nouvelle version est poussée sur GitHub (branche `main`) :

1. Manager → site Node.js → lancer la **commande de construction** (`git pull`).
2. **Redémarrer** l'application.
3. Vérifier `https://app.votre-domaine.fr/api/sante` : la version affichée doit être la nouvelle.

Les tablettes se reconnectent seules en quelques secondes. Les données ne sont pas touchées : elles
sont dans le dossier `data/` du site, ignoré par Git.

**Ne jamais supprimer le site dans le Manager** : cela supprimerait aussi les données de toutes les boutiques.

## Étape 6 : sauvegardes

- **Automatique** : chaque nuit à 3 h 30 (heure de Paris), une archive de toutes les données est
  enregistrée dans le dossier `sauvegardes/` du site. Les 30 dernières sont conservées.
- **Copie hors du serveur** (indispensable) : chaque semaine, `/admin` → **Télécharger une
  sauvegarde**, puis ranger le fichier `.tar.gz` sur kDrive ou un autre stockage.
- Restauration : arrêter le site, remplacer le dossier `data/` par le contenu de l'archive
  (dossier `ocrousti-donnees/`), redémarrer.

## Surveillance

`https://app.votre-domaine.fr/api/sante` répond `{"ok":true,…}` quand le service fonctionne. On peut
le faire vérifier toutes les 5 minutes par un service de supervision (alerte par e-mail ou SMS).

## Sécurité : ce qui est en place

- HTTPS (certificat Infomaniak) ; cookies d'appareil `HttpOnly`, `Secure`, `SameSite=Lax`.
- Sans appairage, aucune page ni donnée n'est accessible ; chaque boutique ne voit que ses données.
- Codes d'appairage de 8 caractères ; 10 essais ratés par adresse IP bloquent 15 minutes.
- Comptes nominatifs, mots de passe hachés (scrypt) ; 5 essais ratés bloquent 10 minutes ;
  session de 12 heures.
- Le code PIN des Réglages (4 à 8 chiffres) protège contre les erreurs de manipulation en boutique,
  pas contre une attaque : la vraie barrière est l'appairage.

## Mise à jour vers la version 2.2

Procédure habituelle (étape 5) : relancer le **Build** (`git pull`) puis **Redémarrer**. Au premier
démarrage, chaque boutique reçoit automatiquement les nouveaux plats de la carte (Bricks, riz, pâtes,
allocos…) et les unités de commande ; les plats existants sont conservés. Les applications Stocks et
Planning des corvées sont actives par défaut (désactivables dans les Réglages généraux).

## Données et réglages des boutiques pendant une mise à jour

- Toutes les données (réglages, code PIN, plats, délais, sons, stocks, planning, historiques, comptes,
  appareils appairés) sont dans le dossier `data/` du site, que Git ignore : `git pull` ne le modifie
  ni ne le supprime jamais.
- Au premier démarrage d'une nouvelle version, une **sauvegarde complète est faite automatiquement
  avant** toute adaptation des données : `sauvegardes/ocrousti-avant-maj-<ancienne>-vers-<nouvelle>-<date>.tar.gz`
  (les 10 dernières sont conservées, en plus des 30 sauvegardes de nuit).
- Les adaptations faites par une mise à jour ne font qu'**ajouter** (nouveaux plats, nouveaux produits
  de vitrine, nouvelles applications) : rien d'existant n'est renommé, réglé à nouveau ni supprimé.
- À ne jamais faire : supprimer puis recréer le site, ou lancer `git clean` / `git reset --hard`
  dans la console. Avant une intervention inhabituelle, télécharger la sauvegarde depuis `/admin`.

## Après chaque mise à jour : vérifier le redémarrage

Les pages des tablettes sont relues sur le disque dès le `git pull`, mais le programme serveur ne
change qu'au **redémarrage**. Si le redémarrage n'a pas eu lieu, les nouveaux écrans parlent à
l'ancien serveur (exemple : la cuisine ne reçoit pas le complément d'une grille partagée).

1. Ouvrir `https://<domaine>/api/sante` : la `version` doit être celle annoncée.
2. Sinon, cliquer sur **Redémarrer** dans le Manager Infomaniak, puis vérifier de nouveau.
3. Les tablettes restées ouvertes affichent alors un bandeau rouge « Nouvelle version : toucher ici
   pour mettre à jour l'écran ». Le toucher ; en cuisine, toucher ensuite l'écran pour réactiver le son.

## Mise à jour depuis la version 2.0

L'ancien mot de passe administrateur unique est repris automatiquement : se connecter avec
l'identifiant **`admin`** et ce mot de passe, puis créer son compte nominatif et supprimer `admin`
si souhaité.

## Fuseau horaire

En mode en ligne, les journées (remise à zéro des numéros, consignes, prévisions) suivent l'heure de
Paris, identique à celle de la Suisse. Pour un autre fuseau, lancer avec la variable
`OCROUSTI_FUSEAU`, par exemple `OCROUSTI_FUSEAU=Indian/Reunion`.

## Mode local (inchangé)

`node server.js` sans `--en-ligne` garde le fonctionnement d'origine (PC dans le restaurant, sans
appairage) : c'est ce qu'utilisent `installer.sh` et le mode démonstration.
