# Audit de l'existant Dental Pacific

Audit réalisé le 28 août 2026 sur les trois archives fournies
(`Dental-Pacific-site-recupere.zip`, `Dental Pacific design improvements.zip`, `Links.zip`)
et sur le dossier `Dental Pacific_files`.

---

## 1. Ce qui a été analysé

| Source | Contenu réel |
|---|---|
| `Dental-Pacific-site-recupere.zip` | 110 fichiers : `site/index.html` (149 Ko) + `assets/styles.css` (63 Ko) + 107 images WebP |
| `Dental Pacific_files/` | Enregistrement navigateur de la même page : `script.js`, `products-data.js` (515 Ko), `chat.js`, `message-store.js`, `runtime-config.js`, `utils.js`, `lucide.min.js`, `styles.css` |
| `Dental Pacific design improvements.zip` | Une maquette Claude Design (`.dc.html`) « Pinces Orthodontie » + 31 photos de pinces + copies des fichiers ci-dessus |
| `Links.zip` | 31 photos sources des pinces (JPG/PNG, jusqu'à 933 Ko l'unité) |
| `wordpress-7.1-fr_FR.zip` | Archive WordPress vierge, **jamais décompressée ni installée** |

## 2. Stack réelle du site récupéré

**Site statique, sans serveur, sans base de données.**

- HTML écrit à la main, CSS unique de 63 Ko, JavaScript vanilla — aucun framework, aucun build.
- Déployé sur **Surge.sh** (`<!-- saved from url=https://dental-pacific.surge.sh/ -->`, canonique et CSP le confirment).
- Aucune trace de WordPress ni de WooCommerce : ni `wp-content`, ni `wp-json`, ni thème, ni base MySQL.
- Seul appel réseau sortant : `https://mantledb.sh/v2/dental-pacific-messages-2026/messages`, un stockage JSON tiers utilisé pour la messagerie (`runtime-config.js`).

### Différence source récupérée / build Surge

L'archive **n'est pas** le code source du projet : c'est un « Enregistrer la page sous »
depuis le navigateur. Conséquences constatées :

- Le fichier contient une feuille de style injectée par un bloqueur de publicité (≈ 33 Ko de sélecteurs parasites), qui n'appartient pas au projet.
- Tous les liens internes ont été réécrits en URL absolues `https://dental-pacific.surge.sh/…`.
- **Les autres pages sont absentes** : `account.html`, `admin.html` et `catalogue/<id>.html` sont référencés par le code mais n'existent nulle part dans les archives. Le CSS contient pourtant leurs styles (`.admin-*`, `.staff-*`, `.account-*`, `.invoice-*`, `.product-detail`) — elles existaient donc en ligne, elles n'ont simplement pas été récupérées.
- Les fichiers JS ont été sauvegardés avec l'extension `.téléchargé`.

**Il manque donc une partie du site d'origine.** Ce qui a été récupéré couvre la page d'accueil et la totalité de la feuille de style.

## 3. État fonctionnel réel — mesuré, pas supposé

Le cahier des charges décrit un e-commerce médical B2B à 13 900 € HT. Voici ce qui
était réellement implémenté dans ce qui a été récupéré :

| Exigence du cahier des charges | État constaté |
|---|---|
| Catalogue détaillé | **Partiel.** 1 221 références dans un fichier JS de 515 Ko, chargé intégralement à chaque visite. Affichage par tranches de 96. |
| Variantes / déclinaisons | **Absent.** Aucune notion de variante dans le modèle de données. |
| Gestion des stocks | **Absent.** Champ texte libre `"stock": "Disponible"` ou `"Sur devis"`. Aucun compteur, aucun décrément, aucune alerte. |
| Panier | **Factice.** Stocké dans `localStorage` du navigateur, perdu au changement d'appareil, modifiable par l'utilisateur via la console. |
| Tunnel de commande / checkout | **Absent.** Un formulaire qui, au mieux, ouvre `mailto:dental-pacific@neuf.fr`. |
| Paiements sécurisés | **Absent.** Aucun prestataire, aucune passerelle, aucun flux. |
| Facturation PDF | **Absent.** Le lien `catalogue.pdf` déclenche un message « Document non disponible pour le moment ». |
| Livraison / suivi | **Absent.** |
| Espace client | **Coquille.** La « session » est un objet JSON dans `localStorage` (`dp_account_session_v1`). N'importe qui peut se l'attribuer depuis la console du navigateur. Aucune authentification serveur. |
| Back-office | **Coquille.** Même mécanisme (`dp_admin_session_v1`). Le « catalogue modifiable » est écrit dans le `localStorage` du navigateur de l'administrateur : les modifications ne sortent jamais de sa machine. |
| RGPD / cookies | **Absent.** Aucun bandeau, aucune politique, aucun registre de consentement. |
| Sécurité | **Déclarative.** Une CSP est présente dans le HTML, ce qui est bien, mais il n'y a aucun serveur à protéger : pas d'authentification, pas de CSRF, pas de contrôle d'accès, pas de chiffrement de mots de passe (il n'y a pas de mots de passe). |
| Conformité dispositifs médicaux | **Absent.** Aucun champ classe DM, marquage CE, fabricant, UDI ni notice. |
| SEO / cache / performance | **Partiel.** Balises `title`/`description`/OG correctes. Mais 515 Ko de JavaScript de données bloquants, aucun `sitemap.xml`, aucune page produit indexable (elles n'existent pas). |
| Mentions légales, CGV | **Absent.** |

### Synthèse

Le site récupéré est **une vitrine statique très soignée visuellement**, pas un
e-commerce. Aucune donnée n'est persistée côté serveur, aucune commande ne peut
être encaissée, aucun stock n'existe. Les espaces « client » et « développeur »
donnent l'illusion d'un back-office sans aucun contrôle d'accès réel.

**Estimation : sur le périmètre fonctionnel du devis à 13 900 € HT, la partie
réellement livrée relève de la maquette navigable — l'identité visuelle et
l'ergonomie du catalogue, soit l'essentiel du travail de design.**

## 4. Orthodontie : ce qui existait

Point important pour le nouveau périmètre :

- Le jeu de 1 221 produits contient les catégories `instrumentation` (384), `chirurgie` (317), `laboratoire` (218), `consommables` (131), `cabinet` (86), `optique` (84), `sterilisation` (1). **Il ne contient aucun produit `orthodontie`** — bien qu'un bouton de filtre « Orthodontie » soit présent dans l'interface et ne renvoie donc jamais rien.
- Les 22 pinces d'orthodontie n'existent que dans la maquette `Dental Pacific - Pinces Orthodontie.dc.html` : références, désignations, familles et descriptifs y sont complets, avec les 31 visuels de `Links.zip`.

C'est cette maquette qui a servi de source pour le catalogue orthodontie du
nouveau site — désignations, familles et visuels repris à l'identique.

## 5. Lancement local de l'existant

L'`index.html` récupéré s'ouvre dans un navigateur et s'affiche correctement, à
trois réserves près :

1. Les liens de navigation pointent vers `https://dental-pacific.surge.sh/`, donc vers le site en ligne, pas vers la copie locale.
2. Les liens produits (`catalogue/<id>.html`) mènent à des pages qui n'existent pas → 404.
3. La messagerie tente de joindre `mantledb.sh` ; hors ligne, elle bascule en mode dégradé.

Aucun `package.json`, aucun script de build, aucune procédure d'installation :
il n'y avait rien à « lancer » au sens d'un projet, seulement des fichiers à ouvrir.

## 6. Environnement de la machine

- **Node.js 24.19** et **npm 11.17** disponibles.
- **PHP absent**, **MySQL/MariaDB absent** → une installation WordPress/WooCommerce classique n'était pas exécutable en l'état au moment de l'audit. (WordPress Studio a été installé depuis : voir `docs/REPRISE.md`, section « Et WordPress ? ».)
- `wordpress-7.1-fr_FR.zip` est resté une archive vierge, jamais déployée.

## 7. Ce qui a été conservé

- **L'identité visuelle intégrale** : `styles.css` d'origine est repris tel quel comme `public/assets/css/base.css` (variables `--navy #0c1e42`, `--gold #b8963e`, `--warm #f8f7f4`, Cormorant Garamond + Instrument Sans).
- **La structure d'en-tête** : bandeau supérieur, logo voile, navigation, recherche, bouton compte et **bouton panier avec compteur** — inchangés.
- **Les composants catalogue** : cartes produit, filtres, grille, panneau de commande.
- **Les 22 pinces** avec leurs désignations, familles, descriptifs et visuels.

## 8. Ce qui a été écarté

- Les 1 221 références hors orthodontie (hors périmètre demandé — conservées dans les archives d'origine, réimportables).
- `lucide.min.js` (358 Ko pour quelques icônes) : remplacé par des SVG inline.
- La dépendance à `mantledb.sh` : la messagerie est désormais servie par la base locale.
- Le faux système de sessions `localStorage` : remplacé par une authentification serveur réelle.
