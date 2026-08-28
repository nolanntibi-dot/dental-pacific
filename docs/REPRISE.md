# Plan de reprise Dental Pacific

Suite de l'audit ([`AUDIT.md`](AUDIT.md)). Ce document dit où en est le projet,
ce qui reste, et répond à la question WordPress.

---

## Où en est le projet

**Phase 0 et phase 1 sont faites.** Le site tourne en local, complet sur le
périmètre orthodontie, avec base de données, stocks, commandes, facturation et
back-office. 44 tests de bout en bout passent.

| Phase | Contenu | État |
|---|---|---|
| **0 — Audit et récupération** | Analyse des archives, identification de la stack réelle, récupération de l'identité visuelle et des 22 pinces | **Fait** |
| **1 — Socle exploitable** | Serveur, base SQLite, authentification, RBAC, catalogue, stock, panier, commande, facture PDF, espaces client/équipe/direction, RGPD, pages légales, tests | **Fait** |
| **2 — Mise en production** | Paiement réel, e-mails, hébergement, nom de domaine, HTTPS, sauvegardes, mentions légales complétées | À faire — voir ci-dessous |
| **3 — Exploitation** | Validation des tarifs, saisie des stocks réels, formation de l'équipe, reprise du fichier clients | À faire |
| **4 — Extension** | Réouverture des autres gammes (1 221 références déjà disponibles), devis en ligne, remises par volume, export comptable | Optionnel |

## Phase 2 — mise en production

Rien ici n'est bloqué techniquement : ce sont des décisions et des comptes à ouvrir.

### 2.1 Paiement (1 à 2 jours une fois le compte ouvert)

Le tunnel fonctionne déjà de bout en bout ; seul l'encaissement est simulé.

- Ouvrir un compte **Stripe** (ou Mollie / PayPlug — l'interface `processPayment` est agnostique).
- Renseigner `PAYMENT_PROVIDER=stripe` et les clés dans `.env`.
- Compléter `processPayment` dans `src/lib/shop.js` : création de la session de paiement, redirection, webhook de confirmation.
- Le virement et le règlement à 30 jours fonctionnent déjà sans prestataire.

> Tant que le paiement est en mode simulation, l'interface l'affiche noir sur
> blanc dans le tunnel de commande. Rien n'est masqué au client.

### 2.2 E-mails transactionnels (une demi-journée)

Confirmation de commande, expédition, validation de compte, réinitialisation de
mot de passe : tous les messages sont déjà rédigés et déclenchés. Ils sont
écrits dans `data/mail/` faute de SMTP. Il reste à choisir un service
(Brevo, Postmark, OVH…) et à brancher le transport dans `src/lib/mailer.js`.

### 2.3 Hébergement (une demi-journée)

Un VPS modeste suffit : Node 22+, un reverse proxy (Caddy ou nginx) pour le
HTTPS, et un service systemd. Points obligatoires :

- `SESSION_SECRET` généré (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) — le serveur refuse de démarrer sans.
- `NODE_ENV=production` et `SECURE_COOKIES=true`.
- Sauvegarde quotidienne de `data/` (base, factures PDF).

### 2.4 Mentions légales et conformité

- Compléter SIRET, RCS, capital, directeur de la publication et hébergeur dans `src/config.js`.
- Faire relire les CGV par un conseil juridique.
- Mettre en place le volet dispositifs médicaux : enregistrement EUDAMED, procédure de matériovigilance, suivi de lot, conservation des notices fabricant.

### 2.5 Données réelles

- Valider les 22 tarifs depuis `/admin/produits` (ils sont marqués « provisoire » tant que ce n'est pas fait).
- Saisir les stocks réels depuis `/equipe/stock`.
- Créer les comptes de l'équipe depuis `/admin/utilisateurs`.
- Changer les quatre mots de passe de démonstration.

## Et WordPress ?

Le devis d'origine prévoyait WordPress + WooCommerce. Voici la situation, sans
détour.

**Ce qui a été constaté :** aucune ligne de WordPress n'avait été écrite. L'archive
`wordpress-7.1-fr_FR.zip` n'a jamais été décompressée, et le site en ligne est un
site statique sur Surge. Le devis WordPress n'a donc jamais commencé à être exécuté.

**Ce qui a été livré à la place :** une application Node.js + SQLite qui couvre le
périmètre orthodontie de bout en bout, tourne aujourd'hui, et dont chaque
fonction est vérifiée par des tests.

**WordPress Studio est maintenant installé sur la machine** (`C:\Users\nolan\Studio`,
aucun site créé pour l'instant). Studio fournit PHP et MySQL en local — ce qui
n'était pas le cas au moment de l'audit. Une piste WordPress redevient donc
praticable localement. Deux options :

### Option A — garder l'application Node (recommandée)

| Pour | Contre |
|---|---|
| Elle existe et fonctionne déjà, aujourd'hui | Code sur mesure : les évolutions passent par un développeur |
| Trois dépendances, zéro vulnérabilité, pas de plugins à maintenir ni à payer | Pas d'écosystème de plugins |
| Exactement le périmètre voulu, sans le poids d'un CMS généraliste | Pas d'édition de contenu par un non-technicien |
| Aucun coût de licence | |
| Hébergement léger (un petit VPS suffit) | |

La direction gère déjà produits, prix, stocks, utilisateurs et réglages depuis
`/admin` sans toucher au code : le besoin quotidien est couvert.

### Option B — basculer sur WordPress/WooCommerce

À privilégier si vous tenez à l'écosystème WordPress, à l'édition de contenu par
une personne non technique, ou à un prestataire WordPress pour la suite.

Ce qu'il faudrait, réalistement :

1. WooCommerce, puis un empilement de plugins : facturation PDF, tarifs et rôles B2B, conformité RGPD, sécurité, cache. Compter des licences annuelles.
2. Redévelopper le thème pour retrouver l'identité visuelle actuelle (le CSS existe, il faudrait le transposer en thème).
3. Recréer les écrans métier spécifiques : validation des comptes professionnels (RPPS/ADELI), champs de conformité dispositifs médicaux, journal d'audit — WooCommerce ne les fournit pas nativement.
4. Hébergement PHP/MySQL et maintenance des mises à jour (WordPress, WooCommerce et chaque plugin).

**Le catalogue est déjà prêt pour cette bascule.** La commande :

```bash
node scripts/export-woocommerce.js
```

produit `exports/produits-woocommerce.csv` (26 lignes : 22 produits, dont 2 à
variantes) et `exports/images/` (31 visuels). Le CSV s'importe directement via
*Produits → Importer* dans l'administration WooCommerce, avec prix, stocks,
seuils d'alerte, catégories, variantes et métadonnées de conformité (référence,
classe DM, marquage CE, fabricant, stérilisation).

Rien de ce qui a été fait n'est donc perdu si vous choisissez WordPress.

### Recommandation

Mettre l'application Node en ligne pour la phase 2 : elle est prête, elle coûte
peu à héberger, et elle permet de montrer et d'exploiter un site réel tout de
suite. La bascule WordPress reste possible à tout moment grâce à l'export — mais
la décider maintenant, alors qu'un site fonctionnel existe, reviendrait à
recommencer un chantier de plusieurs semaines pour un résultat fonctionnellement
équivalent.

## Ce qui reste hors périmètre

Ces éléments du cahier des charges d'origine n'ont pas été traités parce qu'ils
sortent du périmètre orthodontie demandé :

- Les 1 221 références des autres gammes (instrumentation, chirurgie, laboratoire, consommables, cabinet, optique). Les données existent dans les archives et le modèle les accepte sans modification : c'est une importation, pas un développement.
- Le catalogue PDF téléchargeable (le fichier n'a jamais été fourni).
- Le devis en ligne automatisé (le formulaire de contact et la messagerie couvrent le besoin actuel).
