# Dental Pacific — e-commerce B2B orthodontie

Site marchand professionnel pour la gamme **pinces d'orthodontie** : catalogue,
stocks réels, panier serveur, tunnel de commande, facturation PDF, espace
cabinet, espace équipe et espace direction.

Reprise du projet à partir du site statique récupéré — l'identité visuelle
d'origine est conservée intégralement. Voir [`docs/AUDIT.md`](docs/AUDIT.md) pour
l'état de l'existant et [`docs/REPRISE.md`](docs/REPRISE.md) pour la suite.

---

## Démarrage

```bash
npm install
```

```bash
npm run seed
```

```bash
npm start
```

Le site est alors sur **http://localhost:3000**.

Pour repartir d'une base propre avec les données de démonstration :

```bash
npm run reset
```

Pour vérifier que tout fonctionne (53 tests de bout en bout, sans mock) :

```bash
npm run check
```

## Comptes de démonstration

| Rôle | Identifiant | Mot de passe | Accès |
|---|---|---|---|
| Direction (le patron) | `direction@dental-pacific.fr` | `DirectionDP!2026` | `/admin` — tout |
| Employé | `equipe@dental-pacific.fr` | `EquipeDP!2026` | `/equipe` — commandes, messages, stock, clients |
| Client validé | `cabinet@example.fr` | `CabinetDP!2026` | `/compte` — remise 5 %, règlement à 30 j |
| Client en attente | `nouveau-cabinet@example.fr` | `ProspectDP!2026` | `/compte` — compte à valider par l'équipe |

> Ces quatre comptes n'existent qu'en local et sur les environnements de test
> (`--demo`) : en production (`NODE_ENV=production`), seul le compte
> direction est amorcé, avec un mot de passe **généré automatiquement**
> (`BOOTSTRAP_ADMIN_PASSWORD`, à récupérer dans les variables d'environnement
> de l'hébergeur) — les trois autres ne sont jamais créés. Il reste
> nécessaire de renseigner `SESSION_SECRET` dans `.env` : le serveur refuse de
> démarrer en production sans secret de session.

## Ce que fait chaque espace

### Site public

- Accueil, catalogue filtrable par famille, recherche plein texte.
- Fiche produit : visuel, schéma technique, variantes, **stock réel**, matériau, stérilisation, classe DM, marquage CE, fabricant, UDI, TVA.
- Panier serveur (persistant, rattaché au compte à la connexion, fusion du panier anonyme).
- Tunnel de commande : coordonnées professionnelles, adresses livraison/facturation, choix du règlement, acceptation des CGV.
- Facture PDF générée automatiquement.
- **Suivi de commande sans compte** (`/suivi-commande`) : un client qui a commandé en invité retrouve sa commande et sa facture à tout moment avec sa référence et son e-mail — indispensable, sinon ces informations lui seraient inaccessibles au-delà de 24 h.
- Pages légales : mentions, CGV, confidentialité RGPD, cookies, conformité dispositifs médicaux, livraison.
- `robots.txt` et `sitemap.xml` générés.

### Espace cabinet — `/compte`

Tableau de bord, historique des commandes avec suivi colis, factures PDF
téléchargeables, messagerie avec l'équipe, profil et adresses, changement de mot
de passe, **export RGPD de ses données** et demande de suppression, réassort en
un clic depuis une commande passée.

### Espace équipe — `/equipe`

Tableau de bord du jour (commandes à traiter, messages ouverts, alertes stock, CA
du mois), gestion des commandes (statut, paiement, note interne), **saisie du
transporteur et du numéro de suivi avec notification client**, génération de
facture, boîte de réception avec réponses rapides, **gestion du stock** (réception,
inventaire, casse, retour — chaque mouvement est tracé), liste des clients et
validation des comptes professionnels.

### Espace direction — `/admin`

Tout ce que voit l'équipe, plus :

- **Produits** : création, modification, archivage, upload photo et schéma, famille, TVA, conformité DM, publication.
- **Variantes et stock** : prix HT, quantité, seuil d'alerte, ajout/archivage de déclinaisons.
- **Utilisateurs** : rôles, statut, remise commerciale par cabinet, conditions de règlement, réinitialisation de mot de passe, révocation des sessions.
- **Réglages** : frais de port, franco de port, préfixes de numérotation, affichage public des prix, validation automatique des comptes, mode maintenance, bandeau d'information.
- **Statistiques** : CA total et sur 12 mois, panier moyen, meilleures ventes, valeur du stock, impayés.
- **Journal d'audit** : trace horodatée et nominative de chaque action sensible.
- **Demandes RGPD** reçues et leur traitement.

## Architecture

```
src/
  server.js              montage Express, en-têtes de sécurité, 404, erreurs
  config.js              configuration + chargement .env
  db/
    schema.sql           19 tables (comptes, catalogue, stock, commandes, RGPD, audit)
    index.js             accès SQLite (node:sqlite), transactions, réglages
    seed.js              familles, 22 pinces, comptes et données de démonstration
  lib/
    auth.js              scrypt, sessions serveur révocables, CSRF, verrouillage
    security.js          CSP et en-têtes, limitation de débit
    validate.js          validation d'entrée (e-mail, SIRET/Luhn, RPPS, prix…)
    money.js             calculs en centimes entiers, TVA, remises
    shop.js              catalogue, panier, stock, commandes, paiement
    invoices.js          numérotation et émission des factures
    pdf.js               rendu PDF (pdfkit) avec mentions légales
    mailer.js            e-mails (fichiers dans data/mail/ sans SMTP)
    audit.js             journal d'audit
  middleware/
    context.js           session, panier, jeton CSRF, réglages
    guards.js            CSRF, authentification, RBAC
  routes/                public, auth, checkout, account, staff, admin
  views/                 gabarits HTML (layout, public, account, staff, admin, legal)
public/assets/           css (base d'origine + app), js, images produits
data/                    base SQLite, factures PDF, e-mails — non versionné
```

**Choix technique :** Node.js + Express + SQLite via le module natif
`node:sqlite`. Quatre dépendances de production (`express`, `pdfkit`, `multer`,
`compression`), `npm audit` à zéro vulnérabilité. Le site fonctionne hors
ligne, sur un poste comme sur un serveur.

**Assets et cache.** CSS, JS et images passent par un jeton de version
(`config.assetVersion`, régénéré à chaque démarrage) suffixé en `?v=…` sur
leurs URL, et les réponses sont compressées (`compression`) : cache long côté
navigateur sans jamais servir une version périmée après un déploiement.

**Intégration continue.** `.github/workflows/test.yml` exécute les deux
suites de tests sur chaque `push`/`pull request` vers `main` — une régression
casse la CI avant d'atteindre la production.

## Sécurité

- Mots de passe : **scrypt** (N=16384) avec sel aléatoire — jamais en clair, jamais réversibles.
- Politique : 10 caractères minimum, trois familles de caractères.
- Sessions **serveur** (table `sessions`), cookie signé HMAC, `HttpOnly`, `SameSite=Lax`, `Secure` en production, expiration 12 h, révocables individuellement ou en masse.
- **CSRF** double soumission sur tous les formulaires, y compris les envois de fichiers.
- **RBAC** : `client` / `employe` / `direction`, la direction hérite des droits employé. Un employé ne peut pas ouvrir `/admin` (vérifié par les tests).
- Verrouillage du compte 15 minutes après 8 échecs de connexion ; réponse à délai constant pour ne pas révéler l'existence d'un compte.
- Limitation de débit : global, connexion, inscription, réinitialisation, commande.
- **CSP stricte** sans script inline, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS en production.
- Toutes les requêtes SQL sont **paramétrées** ; toute valeur dynamique en sortie est **échappée**.
- Uploads : type MIME contrôlé, 4 Mo maximum, nom de fichier régénéré, servis sans interprétation.
- Redirections après connexion limitées aux chemins internes (pas de redirection ouverte).
- La page de confirmation d'une commande sans compte exige un laissez-passer signé ; le seul autre accès (`/suivi-commande`) demande référence **et** e-mail exacts, limité en débit, avec un message d'erreur identique dans les deux cas d'échec pour ne rien laisser deviner.
- Le journal d'audit ne contient aucun secret (vérifié par les tests).

## Conformité

- **RGPD** : bandeau cookies avec refus par défaut de la mesure d'audience, registre des consentements en base, politique de confidentialité détaillée (finalités, bases légales, durées), export des données au format JSON, demande de suppression tracée, rappel de la conservation légale des factures (10 ans).
- **Dispositifs médicaux** : classe DM, marquage CE, fabricant, UDI, stérilisation et notice par produit ; page dédiée rappelant les obligations du distributeur et la matériovigilance.
- **Facturation** : numérotation séquentielle par année sans trou ni doublon (basée sur le dernier numéro attribué, pas un comptage), mentions légales obligatoires (pénalités de retard, indemnité de 40 €, TVA intracommunautaire, capital social). Toute commande annulée ou remboursée après émission de sa facture déclenche automatiquement un **avoir** — série `AV-AAAA-NNNNN` distincte, montant négatif, référence explicite à la facture qu'il annule — sans jamais modifier ni supprimer la facture d'origine, pièce comptable immuable. Les deux documents restent téléchargeables séparément (`/compte/factures`, `/equipe/commandes/:référence`).

## Points à traiter avant mise en ligne

Ces éléments demandent une décision ou une information de votre part — ils sont
signalés explicitement dans l'interface plutôt que masqués :

1. **Paiement réel.** Le mode `simulation` enregistre et facture la commande sans aucun flux bancaire. Le branchement Stripe est prévu dans `src/lib/shop.js` (`processPayment`) et `.env` (`PAYMENT_PROVIDER=stripe`) ; il demande un compte Stripe et ses clés.
2. **Prix.** Les 22 tarifs sont **provisoires** (marqués `price_source = 'provisoire'` en base et affichés comme tels). À valider par la direction depuis `/admin/produits`.
3. **Stocks.** Les quantités en base sont celles de la démo, pas l'inventaire réel. À saisir depuis `/equipe/stock`.
4. **Envoi d'e-mails.** Sans SMTP configuré, les messages sont écrits dans `data/mail/`. Renseigner `SMTP_*` dans `.env` et brancher un transport dans `src/lib/mailer.js`.
5. **Mentions légales.** SIRET, RCS, TVA, capital social (50 000 €) et directeur de la publication (le président en exercice) sont renseignés dans `src/config.js` — identité vérifiée via l'annuaire des entreprises, recoupée sur plusieurs sources indépendantes. Les CGV restent une base de travail à faire relire par un conseil juridique.
6. **Conformité DM.** Enregistrement EUDAMED, procédure de matériovigilance, suivi de lot et notices fabricant restent à mettre en place — ce sont des démarches réglementaires, pas des lignes de code.
7. **Facturation électronique (réforme 2026-2027).** Les factures PDF actuelles restent pleinement valables aujourd'hui. À anticiper : obligation de pouvoir *recevoir* des factures électroniques pour toutes les entreprises au 1ᵉʳ septembre 2026, puis d'en *émettre* au format structuré via une plateforme agréée pour les petites entreprises au 1ᵉʳ septembre 2027.
8. **Disque non persistant.** Sur l'hébergement gratuit actuel, `data/dental-pacific.db` est réinitialisé à chaque déploiement. Un bouton **Télécharger une sauvegarde (.db)** existe dans `/admin/reglages` — à utiliser avant toute mise à jour du code. Passer à un plan avec disque persistant (ou une base hébergée) supprime définitivement ce risque **et devient nécessaire dès la première vraie commande**, pour ne jamais perdre de données client.
9. **Nom de domaine et niveau de service.** Le site est sur le sous-domaine gratuit `*.onrender.com`, qui se met en veille après inactivité (jusqu'à 50 s de délai sur la première requête). Un nom de domaine propre et un plan payant sont à prévoir pour de vrais clients.
10. **Supervision.** Aucune alerte n'est en place si le site tombe ou qu'un paiement échoue silencieusement — à brancher (ex. UptimeRobot, Sentry) une fois un plan payant et/ou un SMTP en place.
11. **Comptes réels.** Les comptes de démonstration (`equipe@dental-pacific.fr`, `cabinet@example.fr`, `nouveau-cabinet@example.fr`) ne sont plus créés automatiquement en production (`NODE_ENV=production`, sans `--demo`) — seul le compte direction (mot de passe généré, voir `.env`) est amorcé. Les vrais comptes de l'équipe sont à créer depuis `/admin/utilisateurs` ; les vrais clients s'inscrivent eux-mêmes ou sont importés.

## Scripts

| Commande | Effet |
|---|---|
| `npm start` | Démarre le serveur |
| `npm run dev` | Démarre avec rechargement automatique |
| `npm run seed` | Amorce la base sans écraser l'existant |
| `npm run reset` | Vide et réamorce avec les données de démonstration |
| `npm run check` | 53 tests fonctionnels de bout en bout |
| `npm run check:render` | Contrôle du rendu des 39 écrans, tous rôles confondus |
| `npm run check:all` | Les deux suites à la suite |
| `npm run optimize:images` | Redimensionne et réencode les visuels produits en WebP |
| `npm run export:woocommerce` | Exporte le catalogue au format d'import WooCommerce |

## Performance

Les visuels d'origine du catalogue papier pesaient jusqu'à 933 Ko l'unité, soit
5,4 Mo pour la page catalogue. `npm run optimize:images` les redimensionne à
1 000 px et les réencode en WebP : **5 414 Ko → 430 Ko, soit 92 % de moins**, pour
une page catalogue complète (22 références) à 38 Ko de HTML + 429 Ko d'images.
Les fichiers d'origine sont conservés dans `public/assets/pinces/_source/`.

Les images déposées depuis `/admin` ne passent pas par ce traitement : relancez
le script après un ajout massif de références.
