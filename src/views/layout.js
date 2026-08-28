"use strict";

const config = require("../config");
const { get } = require("../db");

/**
 * Suffixe une URL d'asset local avec le jeton de version du process
 * (`config.assetVersion`) : le navigateur voit une URL différente à chaque
 * déploiement et ne sert jamais une version périmée depuis son cache.
 */
function v(assetPath) {
  return `${assetPath}?v=${config.assetVersion}`;
}

/** Échappement HTML — utilisé sur toute valeur dynamique injectée dans le DOM. */
function esc(value) {
  return String(value === undefined || value === null ? "" : value).replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]
  );
}

/**
 * Bouton "afficher / masquer" à poser dans un `.password-field` contenant un
 * unique `<input type="password">`. Bascule le type du champ en JS
 * (app.js / backoffice.js) — aucune donnée n'est envoyée au serveur.
 */
function passwordToggle() {
  return `<button type="button" class="password-toggle" data-toggle-password aria-label="Afficher le mot de passe" aria-pressed="false">
    <svg class="icon-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>
    <svg class="icon-eye-off" hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"></path><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"></path><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"></path><path d="m2 2 20 20"></path></svg>
  </button>`;
}

/** Attribut JSON sûr pour les scripts front (pas de </script> ni de guillemet). */
function jsonAttr(value) {
  return esc(JSON.stringify(value));
}

/** Bloc JSON-LD (Schema.org) — échappe `</` pour ne jamais fermer le <script> prématurément. */
function structuredData(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
}

/**
 * Barre de pagination back-office. `baseUrl` porte déjà les filtres actifs
 * (ex. `/equipe/commandes?statut=payee&q=…`) ; le numéro de page est ajouté
 * ou remplacé proprement, quel que soit ce qui précède.
 */
function pagination({ page, pageSize, total, baseUrl }) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 1) return "";

  const urlFor = (p) => {
    const url = new URL(baseUrl, "http://internal");
    url.searchParams.set("page", String(p));
    return esc(url.pathname + url.search);
  };

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return `
  <div class="pagination">
    <span class="pagination-info">${from}–${to} sur ${total}</span>
    <div class="pagination-links">
      ${page > 1 ? `<a class="mini-btn" href="${urlFor(page - 1)}">&larr; Précédent</a>` : `<span class="mini-btn" aria-disabled="true">&larr; Précédent</span>`}
      <span class="pagination-page">Page ${page} / ${pageCount}</span>
      ${page < pageCount ? `<a class="mini-btn" href="${urlFor(page + 1)}">Suivant &rarr;</a>` : `<span class="mini-btn" aria-disabled="true">Suivant &rarr;</span>`}
    </div>
  </div>`;
}

const ICONS = {
  search: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>',
  bag: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path><path d="M3 6h18"></path><path d="M16 10a4 4 0 0 1-8 0"></path></svg>',
  trash: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"></path></svg>',
  shield: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"></path><path d="m9 12 2 2 4-4"></path></svg>',
  microscope: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18h8"></path><path d="M3 22h18"></path><path d="M14 22a7 7 0 1 0 0-14h-1"></path><path d="M9 14h2"></path><path d="M9 12a2 2 0 0 1-2-2V6h6v4a2 2 0 0 1-2 2Z"></path><path d="M12 6V3a1 1 0 0 0-1-1H9a1 1 0 0 0-1 1v3"></path></svg>',
  package: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m16 16 2 2 4-4"></path><path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"></path><path d="m7.5 4.27 9 5.15"></path><polyline points="3.29 7 12 12 20.71 7"></polyline><line x1="12" x2="12" y1="22" y2="12"></line></svg>',
  repeat: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m2 9 3-3 3 3"></path><path d="M13 18H7a2 2 0 0 1-2-2V6"></path><path d="m22 15-3 3-3-3"></path><path d="M11 6h6a2 2 0 0 1 2 2v10"></path></svg>',
  sail: '<svg viewBox="0 0 120 100" class="brand-sail" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M20 90 C 50 65 95 15 110 5 C 95 40 90 70 80 85 C 60 90 40 92 20 90 Z"></path><path d="M85 85 C 95 65 112 30 115 20 C 105 50 105 75 95 88 C 92 88 88 87 85 85 Z"></path></svg>',
  menu: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="7" x2="20" y2="7"></line><line x1="4" y1="12" x2="20" y2="12"></line><line x1="4" y1="17" x2="20" y2="17"></line></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="5" x2="19" y2="19"></line><line x1="19" y1="5" x2="5" y2="19"></line></svg>'
};

function sessionLabel(user) {
  if (!user) return null;
  if (user.role === "direction") return { href: "/admin", label: "Direction" };
  if (user.role === "employe") return { href: "/equipe", label: "Espace équipe" };
  return { href: "/compte", label: user.company || `${user.first_name} ${user.last_name}`.trim() || "Mon compte" };
}

function header(ctx) {
  const session = sessionLabel(ctx.user);
  const count = ctx.cartCount || 0;
  const staffLink =
    ctx.user && (ctx.user.role === "employe" || ctx.user.role === "direction")
      ? `<a href="${ctx.user.role === "direction" ? "/admin" : "/equipe"}">Back-office</a>`
      : "";

  // Le menu principal disparaît sous 1120px (largeur héritée du design
  // d'origine) sans qu'aucun remplacement n'existe : sur téléphone, Catalogue,
  // Familles et Contact étaient tout simplement inaccessibles depuis l'en-tête.
  // Ce bouton + panneau comblent ce trou.
  const mobileLinks = [
    ['/catalogue', 'Catalogue'],
    ['/#familles', 'Familles'],
    ['/livraison', 'Commande &amp; livraison'],
    ['/contact', 'Contact'],
    ['/suivi-commande', 'Suivre ma commande']
  ];

  return `
  <header class="site-header">
    <div class="top-bar">
      <span>Charenton-le-Pont · France</span>
      <span>Livraison cabinet 48 h</span>
      <span>Dispositifs certifiés CE</span>
      ${session
        ? `<a href="${esc(session.href)}" class="session-link">${esc(session.label)}</a>`
        : '<a href="/connexion">Connexion</a>'}
    </div>
    <div class="header-inner">
      <button type="button" class="nav-toggle" data-nav-toggle aria-expanded="false" aria-controls="mobileNav" aria-label="Ouvrir le menu">
        ${ICONS.menu}
      </button>

      <a href="/" class="brand" aria-label="Dental Pacific — accueil">
        ${ICONS.sail}
        <span class="brand-wordmark">
          <span>Médical-</span>
          <strong>Dental Pacific</strong>
        </span>
      </a>

      <nav class="main-nav" aria-label="Navigation principale">
        <a href="/catalogue">Catalogue</a>
        <a href="/#familles">Familles</a>
        <a href="/livraison">Commande &amp; livraison</a>
        <a href="/contact">Contact</a>
        ${staffLink}
      </nav>

      <div class="header-actions">
        <a class="header-search" href="/catalogue#recherche" aria-label="Rechercher une référence">${ICONS.search}</a>
        <a class="cabinet-btn" href="${session ? esc(session.href) : "/connexion"}">${session ? esc(session.label) : "Connexion"}</a>
        <a class="cart-btn" href="/panier" aria-label="Voir mon panier" data-cart-link>
          ${ICONS.bag}
          <span id="cartCount">${count}</span>
        </a>
      </div>
    </div>
  </header>

  <div class="nav-overlay" data-nav-toggle></div>
  <nav id="mobileNav" class="mobile-nav-panel" aria-label="Navigation principale (mobile)" aria-hidden="true">
    <div class="mobile-nav-head">
      <span class="mobile-nav-title">Menu</span>
      <button type="button" class="mobile-nav-close" data-nav-toggle aria-label="Fermer le menu">${ICONS.close}</button>
    </div>
    <div class="mobile-nav-links">
      ${mobileLinks.map(([href, label]) => `<a href="${href}">${label}</a>`).join("")}
      ${staffLink ? `<a href="${ctx.user.role === "direction" ? "/admin" : "/equipe"}">Back-office</a>` : ""}
      <a href="${session ? esc(session.href) : "/connexion"}">${session ? esc(session.label) : "Connexion"}</a>
    </div>
  </nav>`;
}

function footer(ctx) {
  const year = new Date().getFullYear();
  return `
  <footer class="footer">
    <div class="footer-inner">
      <div>
        ${ICONS.sail}
        <strong style="font-family:var(--serif);font-size:26px;display:block;margin-top:12px">Dental Pacific</strong>
        <p style="max-width:34ch;color:var(--footer-blue);font-size:13px;line-height:1.7;margin-top:12px">
          Distributeur indépendant de matériel dentaire pour cabinets et laboratoires.
          ${esc(config.company.address)}, ${esc(config.company.postalCode)} ${esc(config.company.city)}.
        </p>
      </div>
      <div>
        <span class="aside-label">Gamme</span>
        <a href="/catalogue">Pinces d'orthodontie</a>
        <a href="/catalogue?famille=coupe">Coupe &amp; arcs</a>
        <a href="/catalogue?famille=ligature">Ligature &amp; pose</a>
        <a href="/catalogue?famille=distal">Distal-end &amp; sertissage</a>
      </div>
      <div>
        <span class="aside-label">Commande</span>
        <a href="/panier">Mon panier</a>
        <a href="/suivi-commande">Suivre ma commande</a>
        <a href="/livraison">Livraison &amp; retours</a>
        <a href="/compte">Espace cabinet</a>
        <a href="/contact">Nous écrire</a>
      </div>
      <div>
        <span class="aside-label">Informations</span>
        <a href="/mentions-legales">Mentions légales</a>
        <a href="/cgv">Conditions générales de vente</a>
        <a href="/confidentialite">Confidentialité &amp; RGPD</a>
        <a href="/cookies">Cookies</a>
        <a href="/conformite">Conformité dispositifs médicaux</a>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© ${year} ${esc(config.company.legalName)} — ${esc(config.company.rcs)}</span>
      <span>${esc(config.company.email)} · ${esc(config.company.phone)}</span>
    </div>
  </footer>`;
}

function cookieBanner() {
  return `
  <div class="cookie-banner" id="cookieBanner" hidden>
    <div>
      <strong>Cookies</strong>
      <p>Ce site dépose uniquement les cookies nécessaires à son fonctionnement (session, panier, sécurité).
      La mesure d'audience est désactivée par défaut et ne sera activée qu'avec votre accord.
      <a href="/cookies">En savoir plus</a></p>
    </div>
    <div class="cookie-actions">
      <button type="button" class="btn secondary" data-consent="refuse">Refuser la mesure d'audience</button>
      <button type="button" class="btn primary" data-consent="accept">Tout accepter</button>
    </div>
  </div>`;
}

/**
 * Gabarit de page. `ctx` porte l'utilisateur, le panier, les réglages ;
 * `options` le titre, la description et le corps.
 */
function layout(ctx, { title, description = "", body, bodyClass = "", scripts = [], canonical = "" }) {
  const fullTitle = title ? `${title} · Dental Pacific` : "Dental Pacific";
  const banner = ctx.settings?.banner_message
    ? `<div class="site-banner">${esc(ctx.settings.banner_message)}</div>`
    : "";

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description || "Pinces d'orthodontie professionnelles — catalogue, stock et commande en ligne pour cabinets et praticiens.")}">
<meta name="robots" content="index,follow">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ""}
<link rel="icon" href="${v("/assets/img/favicon.svg")}" type="image/svg+xml">
<link rel="icon" href="${v("/assets/img/favicon-32.png")}" sizes="32x32" type="image/png">
<link rel="icon" href="${v("/assets/img/favicon-16.png")}" sizes="16x16" type="image/png">
<link rel="apple-touch-icon" href="${v("/assets/img/apple-touch-icon.png")}">
<link rel="manifest" href="${v("/assets/manifest.json")}">
<meta name="theme-color" content="#0c1e42">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${v("/assets/css/fonts.css")}">
<link rel="stylesheet" href="${v("/assets/css/base.css")}">
<link rel="stylesheet" href="${v("/assets/css/app.css")}">
</head>
<body class="${esc(bodyClass)}" data-csrf="${esc(ctx.csrfToken || "")}">
${structuredData({
  "@context": "https://schema.org",
  "@type": "MedicalBusiness",
  name: config.company.name,
  legalName: config.company.legalName,
  email: config.company.email,
  telephone: config.company.phone,
  address: {
    "@type": "PostalAddress",
    streetAddress: config.company.address,
    postalCode: config.company.postalCode,
    addressLocality: config.company.city,
    addressCountry: "FR"
  }
})}
<noscript><div class="noscript-banner">Certaines fonctions (panier instantané, filtres) nécessitent JavaScript. La navigation et la commande restent possibles sans.</div></noscript>
${banner}
${header(ctx)}
${body}
${footer(ctx)}
${cookieBanner()}
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<div class="lightbox" id="lightbox" aria-hidden="true">
  <button type="button" class="lightbox-close" data-lightbox-close aria-label="Fermer l'aperçu">${ICONS.close}</button>
  <img id="lightboxImg" src="" alt="">
</div>
<script src="${v("/assets/js/app.js")}"></script>
${scripts.map((src) => `<script src="${esc(v(src))}"></script>`).join("\n")}
</body>
</html>`;
}

/**
 * Compte les éléments qui demandent une action, pour les pastilles du menu
 * latéral : sans elles, l'équipe doit ouvrir chaque page pour savoir s'il y a
 * du travail en attente.
 */
function backofficeBadges() {
  return {
    orders: get(
      "SELECT COUNT(*) AS n FROM orders WHERE status IN ('en_attente','payee','en_preparation')"
    ).n,
    messages: get("SELECT COUNT(*) AS n FROM threads WHERE status != 'resolu'").n,
    stock: get(
      "SELECT COUNT(*) AS n FROM variants WHERE status = 'actif' AND (stock - reserved) <= stock_alert"
    ).n,
    pendingUsers: get("SELECT COUNT(*) AS n FROM users WHERE role = 'client' AND status = 'en_attente'").n
  };
}

function navBadge(count) {
  if (!count) return "";
  return `<span class="bo-nav-badge">${count > 99 ? "99+" : count}</span>`;
}

/** Gabarit dépouillé pour le back-office (pas de navigation boutique). */
function backofficeLayout(ctx, { title, body, active = "", scripts = [] }) {
  const isAdmin = ctx.user?.role === "direction";
  const badges = backofficeBadges();
  const nav = [
    { href: "/equipe", label: "Tableau de bord", key: "dashboard" },
    { href: "/equipe/commandes", label: "Commandes", key: "orders", badge: badges.orders },
    { href: "/equipe/messages", label: "Messages", key: "messages", badge: badges.messages },
    { href: "/equipe/stock", label: "Stock", key: "stock", badge: badges.stock },
    { href: "/equipe/clients", label: "Clients", key: "clients" }
  ];
  const adminNav = [
    { href: "/admin", label: "Direction", key: "admin" },
    { href: "/admin/produits", label: "Produits", key: "products" },
    { href: "/admin/utilisateurs", label: "Utilisateurs", key: "users", badge: badges.pendingUsers },
    { href: "/admin/reglages", label: "Réglages", key: "settings" },
    { href: "/admin/journal", label: "Journal", key: "audit" }
  ];

  const link = (item) =>
    `<a href="${esc(item.href)}" class="bo-nav-link${active === item.key ? " active" : ""}">${esc(item.label)}${navBadge(item.badge)}</a>`;

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Back-office Dental Pacific</title>
<meta name="robots" content="noindex,nofollow">
<link rel="icon" href="${v("/assets/img/favicon.svg")}" type="image/svg+xml">
<link rel="icon" href="${v("/assets/img/favicon-32.png")}" sizes="32x32" type="image/png">
<link rel="icon" href="${v("/assets/img/favicon-16.png")}" sizes="16x16" type="image/png">
<link rel="apple-touch-icon" href="${v("/assets/img/apple-touch-icon.png")}">
<link rel="manifest" href="${v("/assets/manifest.json")}">
<meta name="theme-color" content="#0c1e42">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${v("/assets/css/fonts.css")}">
<link rel="stylesheet" href="${v("/assets/css/base.css")}">
<link rel="stylesheet" href="${v("/assets/css/app.css")}">
</head>
<body class="bo" data-csrf="${esc(ctx.csrfToken || "")}">
<div class="bo-shell">
  <aside class="bo-side">
    <a href="/" class="bo-brand">${ICONS.sail}<span>Dental Pacific</span></a>
    <p class="bo-role">${esc(isAdmin ? "Direction" : "Équipe")} · ${esc(ctx.user?.email || "")}</p>
    <nav class="bo-nav">
      <span class="bo-nav-title">Exploitation</span>
      ${nav.map(link).join("")}
      ${isAdmin ? `<span class="bo-nav-title">Direction</span>${adminNav.map(link).join("")}` : ""}
      <span class="bo-nav-title">Compte</span>
      <a class="bo-nav-link" href="/">Voir le site</a>
      <form method="post" action="/deconnexion" class="bo-logout">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken || "")}">
        <button type="submit" class="bo-nav-link as-button">Se déconnecter</button>
      </form>
    </nav>
  </aside>
  <main class="bo-main">
    ${body}
  </main>
</div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script src="${v("/assets/js/backoffice.js")}"></script>
${scripts.map((src) => `<script src="${esc(v(src))}"></script>`).join("\n")}
</body>
</html>`;
}

module.exports = {
  esc,
  jsonAttr,
  structuredData,
  pagination,
  layout,
  backofficeLayout,
  header,
  footer,
  ICONS,
  passwordToggle
};
