# Canapé TV (Samsung)

Lecteur IPTV pour TV Samsung (2017 et plus récentes) : **la même appli que sur la TV LG** (version 2.0), avec le
lecteur vidéo intégré de la TV Samsung pour un son correct (5.1 / Dolby).

Il lit les playlists **M3U** et les comptes **Xtream Codes**. Il ne contient aucune chaîne.

**Ce qu'on retrouve de la version LG** : nouvelle interface façon Netflix avec grande affiche, guide TV en grille,
« Tout voir », profils « Qui regarde ? » (dont profil enfant avec code), reprise par série, nouveaux épisodes,
« ✓ Vu », sous-titres trouvés sur internet, passer le générique (animés), carte « Épisode suivant », minuterie
de mise en veille, « Tu regardes toujours ? », En vedette / Top 10, recommandations, bandes-annonces,
« Demande à Canapé » (quand la synchronisation est réglée), bilan de l'année.

**Pas sur Samsung** : la prolongation du mode développeur (inutile chez Samsung) et l'écran d'accueil maison LG.

**Mises à jour automatiques** : l'appli installée regarde sur ce dépôt GitHub s'il y a une version plus récente
et se met à jour toute seule (au démarrage suivant ou au retour sur l'appli), sans réinstallation et sans
ressaisir la playlist. Si une nouvelle version ne démarre pas, elle revient d'elle-même à la version installée.

---

## Installer Canapé TV comme une vraie appli (recommandé)

L'appli apparaît alors dans la liste des applis de la TV, sans passer par TizenBrew.

1. Sur la TV : **Applications**, tape **1 2 3 4 5**, **Developer mode** sur **On**, et dans **Host PC IP**
   l'adresse IP de ton ordinateur. Redémarre la TV (bouton marche/arrêt maintenu jusqu'au logo Samsung).
2. Sur l'ordinateur, lance **TizenBrew Installer** et connecte-toi à la TV avec son adresse IP.
3. Choisis **Install from GitHub** et tape : `TonyXlive/Canape-TV-SAMSUNG`
4. Canapé TV s'installe et apparaît dans la liste des applis de la TV.
5. Remets ensuite **127.0.0.1** dans **Host PC IP** si tu utilises aussi TizenBrew.

La première fois, ajoute ta playlist : l'appli installée ne partage pas les réglages du module TizenBrew.

**Mises à jour** : à chaque nouvelle version, GitHub fabrique automatiquement le fichier de l'appli (onglet *Releases*).
Pour l'installer, refais les étapes 2 et 3. Si la TV refuse la mise à jour, désinstalle d'abord Canapé TV
(appui long sur l'appli → Supprimer), puis réinstalle : il faudra ressaisir ta playlist.

---

## Mettre à jour le module TizenBrew depuis la version 1.0

1. Sur la page GitHub de ton dépôt, clique sur **Add file → Upload files**.
2. Dézippe `canape-tv-samsung.zip`, ouvre le dossier `canape-tv` et glisse **tout son contenu** dans la page
   (`app`, `service`, `package.json`, `README.md`, `LICENSE`). GitHub remplace les anciens fichiers.
3. Clique sur **Commit changes**.
4. Sur la TV, rien à réinstaller : TizenBrew récupère la nouvelle version tout seul.
   Ça peut prendre jusqu'à 12 heures. Tes playlists, favoris et reprises sont conservés.

---

## Installation (une seule fois)

L'appli s'installe comme module de **TizenBrew**, ce qui évite les outils de développement Samsung.

### 1. Mettre le projet sur GitHub

1. Crée un compte gratuit sur github.com si tu n'en as pas.
2. Clique sur **New repository**, nomme-le `canape-tv`, laisse-le **Public**, puis **Create repository**.
3. Clique sur **uploading an existing file**.
4. Dézippe `canape-tv.zip` sur ton ordinateur, ouvre le dossier `canape-tv`, sélectionne **tout son contenu**
   (`app`, `service`, `package.json`, `README.md`, `LICENSE`) et glisse-le dans la page GitHub.
   Le fichier `package.json` doit être à la racine du dépôt, pas dans un sous-dossier.
5. Clique sur **Commit changes**.

### 2. Installer TizenBrew sur la TV

1. Sur la TV, ouvre **Applications**, tape **1 2 3 4 5** avec la télécommande.
2. Active **Developer mode** et saisis l'adresse IP de ton ordinateur. Redémarre la TV.
3. Sur l'ordinateur, télécharge **TizenBrew Installer** : github.com/reisxd/TizenBrewInstaller (page *Releases*).
4. Lance-le, connecte-toi à la TV avec son adresse IP (Paramètres → Général → Réseau → État du réseau),
   puis clique sur **Install TizenBrew**.
   Sur les TV de 2023 et plus récentes, il te demandera de te connecter à ton compte Samsung : c'est normal.

### 3. Ajouter Canapé TV dans TizenBrew

1. Ouvre **TizenBrew** sur la TV.
2. Appuie sur le bouton **VERT** pour ouvrir le gestionnaire de modules.
3. Choisis **Ajouter un Module GitHub** et tape : `ton-pseudo-github/canape-tv`
4. Canapé TV apparaît dans la liste : sélectionne-le.
5. Au premier lancement, ajoute ta playlist (adresse M3U ou identifiants Xtream).

Astuce : dans les réglages de TizenBrew, **AutoLaunch** peut ouvrir Canapé TV directement.

---

## Télécommande

| Touche | Dans les menus | Pendant une chaîne | Pendant un film ou un épisode |
|---|---|---|---|
| Flèches | Se déplacer | ▲ chaîne suivante, ▼ précédente, ◀ liste des chaînes | ◀▶ choisir un bouton de la barre, ▲ barre de lecture |
| OK | Ouvrir | Liste des chaînes | Valider le bouton choisi (Pause au départ) |
| CH ▲▼ | Défiler vite | CH ▲ chaîne suivante, CH ▼ précédente | CH ▲ épisode suivant, CH ▼ précédent |
| Chiffres | — | Aller à la chaîne n° | — |
| ROUGE | Ajouter / retirer de Ma liste | Ajouter / retirer de Ma liste | — |
| VERT | — | Audio et sous-titres | Audio et sous-titres |
| ◀◀ ▶▶ | — | — | Reculer / avancer d'une minute |
| RETOUR | Revenir en arrière ; depuis l'Accueil, propose de quitter | Quitter le lecteur | Quitter (la position est gardée) |

Si ta télécommande n'a pas de boutons de couleur (télécommande « Smart » fine), le bouton **« Ajouter à ma liste »**
des fiches remplace le bouton ROUGE, et le bouton « Audio et sous-titres » de la barre remplace le VERT.

## Ce que fait l'appli

- **Accueil** : reprendre la lecture, chaînes récentes, Ma liste, nouveautés, puis les catégories.
- **TV en direct** : une rangée par catégorie, programme en cours et suivant sur chaque chaîne.
- **Films / Séries** : affiches, résumé, saisons et épisodes avec leurs miniatures, reprise là où tu t'étais arrêté
  (même après avoir éteint la TV), épisode suivant enchaîné automatiquement, y compris d'une saison à l'autre.
  Les épisodes vus sont marqués « ✓ Vu », et la fiche propose « Épisode suivant » quand tu as fini un épisode.
- **Barre de commandes du lecteur** (films et épisodes), comme sur les applis de streaming : Épisode précédent,
  −10 s, Pause / Lecture, +10 s, Épisode suivant, Audio et sous-titres. ◀ ▶ pour choisir un bouton, OK pour valider,
  ▲ pour aller sur la barre de lecture (◀ ▶ avancent alors de 10 s). CH ▲ ▼ changent aussi d'épisode.
  Pendant le générique, une carte « Épisode suivant » apparaît : OK pour le lancer tout de suite, RETOUR pour continuer à regarder.
- **À reprendre** (en haut de l'onglet Séries) : les séries commencées et pas terminées, la plus récente d'abord.
- **Audio et sous-titres** : pendant un film, un épisode ou une chaîne, bouton VERT (ou le bouton
  « Audio et sous-titres » de la barre) pour choisir la langue et les sous-titres. Ton choix est retenu pour les vidéos suivantes.
- **Recherche** dans les chaînes, films et séries (sans se soucier des accents).
- **Plusieurs playlists**, avec des favoris séparés pour chacune.
- **Contrôle parental** : catégories adultes masquées par défaut, déblocage protégé par un code PIN.
- **Guide des programmes** : celui de la playlist, celui du serveur Xtream, ou une adresse XMLTV de ton choix
  (même compressée en .gz).
- Quand tu appuies sur le bouton **Accueil** de la TV, le direct est coupé et le film mis en pause ; tout reprend au retour.

## Si quelque chose ne marche pas

- **« Connexion impossible »** : vérifie l'adresse de la playlist. Dans **Réglages**, la ligne « Service de la TV »
  doit indiquer **Actif** ; sinon, quitte l'appli et relance-la depuis TizenBrew.
- **Une chaîne ne se lance pas** : dans Réglages → *Format des chaînes (Xtream)*, passe de HLS à MPEG-TS (ou l'inverse).
- **Un film ne se lance pas** : certains fichiers (.mkv, .avi) utilisent des formats que la TV ne sait pas lire.
- **Pas de choix de langue ou de sous-titres** : selon le modèle, la TV ne donne pas accès aux pistes de certaines
  vidéos ; le panneau l'indique alors (« Aucune autre langue »).
- **Une modification sur GitHub n'apparaît pas** : la TV peut mettre jusqu'à 12 heures à récupérer la nouvelle version.
