"use strict";

const { esc, layout, ICONS, structuredData } = require("./layout");
const { euros } = require("../lib/money");
const payments = require("../lib/payments");

function priceCell(ctx, cents) {
  const publicPrices = ctx.settings.public_prices === "1";
  if (!publicPrices && !ctx.user) {
    return '<span class="product-price">Prix réservé aux pros</span>';
  }
  return `<span class="product-price">${esc(euros(cents))} <em class="small muted">HT</em></span>`;
}

function flash(message, type = "") {
  if (!message) return "";
  return `<div class="flash ${esc(type)}">${esc(message)}</div>`;
}

// ---------------------------------------------------------------------------
// Accueil
// ---------------------------------------------------------------------------

function home(ctx, { families, highlights, totalRefs, inStock }) {
  const body = `
  <main class="main">
    <section class="hero">
      <div class="hero-copy">
        <p class="kicker">Gamme orthodontie · ${new Date().getFullYear()}</p>
        <h1>Les pinces d'orthodontie,<br><em style="font-style:italic;color:var(--slate)">acier chirurgical.</em></h1>
        <p class="hero-text">Une gamme resserrée de ${totalRefs} pinces sélectionnées pour le geste quotidien :
        coupe, ligature, sertissage, débaguage. Acier inoxydable, marquage laser de la référence,
        stock tenu à jour et livraison cabinet en 48 h.</p>
        <div class="hero-actions">
          <a class="btn primary" href="/catalogue">Voir les ${totalRefs} références</a>
          <a class="btn secondary" href="/contact">Demander un devis</a>
        </div>
      </div>
      <div class="hero-proof-grid" aria-label="Indicateurs Dental Pacific">
        <article><strong>${totalRefs}</strong><span>références orthodontie</span></article>
        <article><strong>${inStock}</strong><span>en stock immédiat</span></article>
        <article><strong>48 h</strong><span>livraison cabinet</span></article>
        <article><strong>134 °C</strong><span>autoclavables</span></article>
      </div>
    </section>

    <section class="assurance" aria-label="Réassurance clinique">
      <div class="assurance-inner">
        <article>${ICONS.shield}<h2>Réservé aux professionnels</h2></article>
        <article>${ICONS.microscope}<h2>Acier inoxydable</h2></article>
        <article>${ICONS.package}<h2>Commande directe</h2></article>
        <article>${ICONS.repeat}<h2>Réassort en un clic</h2></article>
      </div>
    </section>

    <section class="ranges" id="familles">
      <div class="section-head">
        <div>
          <p class="kicker">Familles</p>
          <h2>Cinq familles, un geste chacune.</h2>
        </div>
        <a href="/catalogue" class="text-link">Voir le catalogue ${ICONS.chevron}</a>
      </div>
      <div class="range-grid">
        ${families
          .map(
            (family) => `
        <a class="range-card" href="/catalogue?famille=${esc(family.key)}">
          <div class="range-editorial">
            <span>${esc(family.num)}</span>
            <strong>${esc(family.label)}</strong>
            <em>${family.product_count} référence${family.product_count > 1 ? "s" : ""}</em>
          </div>
          <h3>${esc(family.label)}</h3>
        </a>`
          )
          .join("")}
      </div>
    </section>

    <section class="catalogue" id="selection">
      <div class="section-head catalog-head">
        <div>
          <p class="kicker">Sélection</p>
          <h2>Les références les plus commandées.</h2>
          <p class="section-sub">Stock temps réel — mis à jour à chaque commande et à chaque réception.</p>
        </div>
        <a href="/catalogue" class="text-link">Tout le catalogue ${ICONS.chevron}</a>
      </div>
      <div class="product-list">
        ${highlights.map((product) => productCard(ctx, product)).join("")}
      </div>
    </section>

    <section class="account-band">
      <div>
        <p class="kicker gold">Compte cabinet</p>
        <h2>Commandes, factures et réassort au même endroit.</h2>
      </div>
      <div class="account-band-actions">
        ${ctx.user
          ? '<a class="btn primary" href="/compte">Mon espace cabinet</a>'
          : '<a class="btn primary" href="/connexion">Connexion</a><a class="btn secondary" href="/inscription">Créer un compte</a>'}
      </div>
    </section>

    <section class="delivery" id="livraison">
      <div class="section-head">
        <div>
          <p class="kicker">Commande</p>
          <h2>De la sélection à la livraison cabinet.</h2>
        </div>
      </div>
      <div class="range-grid">
        <article class="range-card" style="cursor:default">
          <div class="range-editorial"><span>01</span><strong>Sélection</strong><em>Panier &amp; stock</em></div>
          <h3>Ajoutez vos pinces</h3>
        </article>
        <article class="range-card" style="cursor:default">
          <div class="range-editorial"><span>02</span><strong>Validation</strong><em>Paiement sécurisé</em></div>
          <h3>Réglez ou payez à 30 j</h3>
        </article>
        <article class="range-card" style="cursor:default">
          <div class="range-editorial"><span>03</span><strong>Expédition</strong><em>Suivi colis</em></div>
          <h3>Livré sous 48 h</h3>
        </article>
      </div>
    </section>
  </main>`;

  return layout(ctx, {
    title: "Pinces d'orthodontie professionnelles",
    description:
      "Catalogue de pinces d'orthodontie pour cabinets : coupe, ligature, sertissage, débaguage. Stock temps réel, commande en ligne, livraison 48 h.",
    body
  });
}

// ---------------------------------------------------------------------------
// Carte produit (partagée accueil / catalogue)
// ---------------------------------------------------------------------------

function productCard(ctx, product) {
  const available = Number(product.available) || 0;
  const tone = available <= 0 ? "out" : available <= 3 ? "low" : "ok";
  const stockText =
    available <= 0 ? "Rupture — réappro en cours" : available <= 3 ? `Dernières pièces (${available})` : `En stock (${available})`;

  return `
  <article class="product-card">
    <a class="product-card-img" href="/produit/${esc(product.slug)}" tabindex="-1" aria-hidden="true">
      <img src="${esc(product.image)}" alt="${esc(product.name)}" loading="lazy" style="mix-blend-mode:multiply">
      <span class="ref-chip">${esc(product.ref)}</span>
    </a>
    <div class="product-card-body">
      <strong><a href="/produit/${esc(product.slug)}">${esc(product.name)}</a></strong>
      <span class="product-card-meta">${esc(product.family_label || "Orthodontie")}</span>
      <div class="product-card-ref">${esc(product.ref)}</div>
      <p class="small muted" style="margin:8px 0 0">${esc(product.summary)}</p>
      <div class="product-card-footer">
        <div>
          ${priceCell(ctx, product.min_price_cents)}
          <div class="product-card-stock ${tone}">${esc(stockText)}</div>
        </div>
        <form method="post" action="/panier/ajouter">
          <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
          <input type="hidden" name="product_slug" value="${esc(product.slug)}">
          <input type="hidden" name="qty" value="1">
          <button class="add-btn" type="submit" ${available <= 0 ? "disabled" : ""}
            aria-label="Ajouter ${esc(product.name)} au panier">+</button>
        </form>
      </div>
    </div>
  </article>`;
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

function catalogue(ctx, { products, families, activeFamily, query, message }) {
  const filterLink = (key, label) =>
    `<a class="filter" href="/catalogue${key === "all" ? "" : `?famille=${esc(key)}`}"
        aria-current="${activeFamily === key ? "true" : "false"}">${esc(label)}</a>`;

  const body = `
  <main class="main">
    <section class="catalogue" style="padding-top:130px">
      ${flash(message, "success")}
      <div class="section-head catalog-head">
        <div>
          <p class="kicker">Commande en ligne</p>
          <h2>Catalogue pinces d'orthodontie.</h2>
          <p class="section-sub"><strong>${products.length}</strong> référence${products.length > 1 ? "s" : ""} affichée${products.length > 1 ? "s" : ""}.</p>
        </div>
        <div class="catalog-search" id="recherche">
          <form method="get" action="/catalogue" role="search">
            ${activeFamily && activeFamily !== "all" ? `<input type="hidden" name="famille" value="${esc(activeFamily)}">` : ""}
            <input type="search" name="q" value="${esc(query)}" placeholder="OP 37, Weingart, distal-end…" aria-label="Rechercher une référence">
            <button class="mini-btn" type="submit">Rechercher</button>
          </form>
        </div>
      </div>

      <div class="filters" aria-label="Filtres catalogue">
        ${filterLink("all", "Toutes")}
        ${families.map((family) => filterLink(family.key, family.label)).join("")}
      </div>

      <div class="catalog-layout">
        <aside class="catalog-aside">
          <p class="aside-label">Gamme orthodontie</p>
          <strong>Acier inoxydable · autoclavable 134 °C</strong>
          <p class="small muted" style="margin-top:12px">Les désignations reprennent le catalogue papier Dental Pacific.
          Une référence manquante ? <a href="/contact">Écrivez-nous</a>.</p>
        </aside>
        <div>
          <div class="product-list">
            ${products.length
              ? products.map((product) => productCard(ctx, product)).join("")
              : '<div class="no-results">Aucune référence ne correspond à cette recherche.</div>'}
          </div>
        </div>
      </div>
    </section>
  </main>`;

  return layout(ctx, {
    title: "Catalogue pinces d'orthodontie",
    description: "Toutes les pinces d'orthodontie Dental Pacific : coupe, ligature, sertissage, torsion, débaguage.",
    body
  });
}

// ---------------------------------------------------------------------------
// Fiche produit
// ---------------------------------------------------------------------------

function productPage(ctx, { product, variants, related, message, error }) {
  const publicPrices = ctx.settings.public_prices === "1" || ctx.user;

  const variantRows = variants
    .map((variant, index) => {
      const available = variant.stock - variant.reserved;
      const tone = available <= 0 ? "out" : available <= variant.stock_alert ? "low" : "ok";
      const label = available <= 0 ? "Rupture" : available <= variant.stock_alert ? `Dernières pièces (${available})` : `En stock (${available})`;
      return `
      <label class="variant-option">
        <span style="display:flex;align-items:center">
          <input type="radio" name="variant_id" value="${variant.id}" ${index === 0 ? "checked" : ""} ${available <= 0 ? "disabled" : ""}>
          <span>
            <strong style="font-size:14px">${esc(variant.label)}</strong>
            <span class="small muted" style="display:block">${esc(variant.sku)}</span>
          </span>
        </span>
        <span style="text-align:right">
          ${publicPrices ? `<strong>${esc(euros(variant.price_cents))} HT</strong>` : '<strong class="small">Prix pro</strong>'}
          <span class="badge ${tone}" style="margin-top:6px">${esc(label)}</span>
        </span>
      </label>`;
    })
    .join("");

  const anyStock = variants.some((v) => v.stock - v.reserved > 0);
  const minPriceCents = variants.length ? Math.min(...variants.map((v) => v.price_cents)) : null;

  const productSchema = structuredData({
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.ref,
    description: product.summary || product.description,
    image: product.image,
    category: product.family_label || "Orthodontie",
    material: product.material,
    manufacturer: { "@type": "Organization", name: product.manufacturer || "Dental Pacific" },
    ...(publicPrices && minPriceCents !== null
      ? {
          offers: {
            "@type": "Offer",
            priceCurrency: "EUR",
            price: (minPriceCents / 100).toFixed(2),
            availability: anyStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            itemCondition: "https://schema.org/NewCondition"
          }
        }
      : {})
  });

  const body = `
  <main class="main product-main">
    ${productSchema}
    <div class="page-wrap">
      <a class="product-back" href="/catalogue">&larr; Retour au catalogue</a>
      ${flash(message, "success")}
      ${flash(error, "error")}
      <div class="product-detail">
        <div class="product-media">
          <div class="product-page-image">
            <button type="button" class="zoom-trigger" data-zoom="${esc(product.image)}" data-zoom-alt="${esc(product.name)}" aria-label="Agrandir la photo de ${esc(product.name)}">
              <img src="${esc(product.image)}" alt="${esc(product.name)}" style="mix-blend-mode:multiply">
              <span class="zoom-hint">${ICONS.search}</span>
            </button>
          </div>
          ${product.drawing
            ? `<div class="product-page-image" style="margin-top:16px">
                 <button type="button" class="zoom-trigger" data-zoom="${esc(product.drawing)}" data-zoom-alt="Schéma technique ${esc(product.ref)}" aria-label="Agrandir le schéma technique">
                   <img src="${esc(product.drawing)}" alt="Schéma technique ${esc(product.ref)}" style="mix-blend-mode:multiply">
                   <span class="zoom-hint">${ICONS.search}</span>
                 </button>
               </div>`
            : ""}
        </div>

        <div class="product-info">
          <p class="kicker">${esc(product.family_label || "Orthodontie")}</p>
          <h1>${esc(product.name)}</h1>
          <p class="product-description">${esc(product.description || product.summary)}</p>

          <form method="post" action="/panier/ajouter" class="stack">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <input type="hidden" name="product_slug" value="${esc(product.slug)}">
            <div class="variant-picker">${variantRows}</div>
            <div class="product-order-actions" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
              <span class="qty-field">
                <button type="button" data-qty="-1" aria-label="Diminuer">−</button>
                <input type="number" name="qty" value="1" min="1" max="99" aria-label="Quantité">
                <button type="button" data-qty="1" aria-label="Augmenter">+</button>
              </span>
              <button class="btn primary" type="submit" ${anyStock ? "" : "disabled"}>
                ${anyStock ? "Ajouter au panier" : "Rupture de stock"}
              </button>
              <a class="btn secondary" href="/contact?ref=${encodeURIComponent(product.ref)}">Demander un devis</a>
            </div>
          </form>

          <table class="spec-table">
            <tbody>
              <tr><th>Référence</th><td>${esc(product.ref)}</td></tr>
              <tr><th>Famille</th><td>${esc(product.family_label || "—")}</td></tr>
              <tr><th>Matériau</th><td>${esc(product.material)}</td></tr>
              <tr><th>Stérilisation</th><td>${esc(product.sterilization)}</td></tr>
              <tr><th>Marquage CE</th><td>${product.ce_marking ? "Oui — dispositif médical classe " + esc(product.dm_class) : "Non renseigné"}</td></tr>
              <tr><th>Fabricant / distributeur</th><td>${esc(product.manufacturer)}</td></tr>
              ${product.udi ? `<tr><th>Identifiant UDI</th><td>${esc(product.udi)}</td></tr>` : ""}
              <tr><th>TVA</th><td>${Math.round(product.vat_rate * 100)} %</td></tr>
            </tbody>
          </table>

          <p class="small muted" style="margin-top:16px">
            Dispositif médical réservé aux professionnels de santé. Lire attentivement la notice avant utilisation.
            ${product.price_source === "provisoire"
              ? "<br><em>Tarif catalogue provisoire — confirmé à la validation de commande.</em>"
              : ""}
          </p>
        </div>
      </div>

      ${related.length
        ? `<section class="catalogue" style="padding:70px 0 0">
             <div class="section-head"><div><p class="kicker">Même famille</p><h2>À associer.</h2></div></div>
             <div class="product-list">${related.map((item) => productCard(ctx, item)).join("")}</div>
           </section>`
        : ""}
    </div>
  </main>`;

  return layout(ctx, {
    title: `${product.name} — ${product.ref}`,
    description: product.summary,
    body
  });
}

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

function cartPage(ctx, { summary, message, error }) {
  const { lines } = summary;

  const rows = lines
    .map(
      (line) => `
    <tr>
      <td>
        <div class="cart-line">
          <img src="${esc(line.image)}" alt="">
          <div>
            <strong><a href="/produit/${esc(line.slug)}">${esc(line.name)}</a></strong>
            <div class="small muted">${esc(line.ref)} · ${esc(line.label)}</div>
          </div>
        </div>
      </td>
      <td class="right nowrap">${esc(euros(line.price_cents))}</td>
      <td class="right">
        <form method="post" action="/panier/quantite" class="inline-form">
          <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
          <input type="hidden" name="variant_id" value="${line.id}">
          <input type="number" name="qty" value="${line.qty}" min="0" max="${Math.max(line.stock - line.reserved, line.qty)}" style="width:74px">
          <button class="mini-btn" type="submit">OK</button>
        </form>
      </td>
      <td class="right nowrap"><strong>${esc(euros(line.price_cents * line.qty))}</strong></td>
      <td class="actions">
        <form method="post" action="/panier/retirer" class="inline-form">
          <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
          <input type="hidden" name="variant_id" value="${line.id}">
          <button class="mini-btn danger" type="submit" aria-label="Retirer ${esc(line.name)}">Retirer</button>
        </form>
      </td>
    </tr>`
    )
    .join("");

  const body = `
  <main class="main">
    <div class="page-wrap">
      <p class="kicker">Commande</p>
      <h1 class="page-title">Mon panier</h1>
      ${flash(message, "success")}
      ${flash(error, "error")}

      ${lines.length
        ? `
      <div class="cart-grid" style="margin-top:34px">
        <div>
          <table class="cart-table">
            <thead><tr><th>Référence</th><th class="right">P.U. HT</th><th class="right">Qté</th><th class="right">Total HT</th><th></th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          <div style="display:flex;gap:12px;margin-top:22px;flex-wrap:wrap">
            <a class="btn secondary" href="/catalogue">Continuer mes achats</a>
            <form method="post" action="/panier/vider">
              <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
              <button class="mini-btn danger" type="submit">Vider le panier</button>
            </form>
          </div>
        </div>

        <aside class="summary-box">
          <h2 style="font-family:var(--serif);font-weight:500;font-size:22px;margin:0 0 16px">Récapitulatif</h2>
          <div class="summary-row"><span>Total HT</span><span>${esc(euros(summary.subtotalCents))}</span></div>
          ${summary.discountCents ? `<div class="summary-row"><span>Remise cabinet</span><span>− ${esc(euros(summary.discountCents))}</span></div>` : ""}
          <div class="summary-row"><span>Livraison</span><span>${summary.shippingCents ? esc(euros(summary.shippingCents)) : "Offerte"}</span></div>
          <div class="summary-row"><span>TVA</span><span>${esc(euros(summary.vatCents))}</span></div>
          <div class="summary-row total"><span>Total TTC</span><span>${esc(euros(summary.totalCents))}</span></div>
          <a class="btn primary full-btn" href="/commande" style="margin-top:20px;display:block;text-align:center">Valider ma commande</a>
          <p class="small muted" style="margin-top:14px">Livraison offerte à partir de ${esc(euros(Number(ctx.settings.free_shipping_threshold_cents)))} HT.</p>
        </aside>
      </div>`
        : `<div class="empty-order" style="margin-top:34px">
             Votre panier est vide. <a href="/catalogue">Parcourir le catalogue</a>.
           </div>`}
    </div>
  </main>`;

  return layout(ctx, { title: "Mon panier", body });
}

// ---------------------------------------------------------------------------
// Tunnel de commande
// ---------------------------------------------------------------------------

function checkoutPage(ctx, { summary, prefill, error, simulationMode }) {
  const { lines } = summary;

  const recap = lines
    .map(
      (line) => `
      <div class="summary-row">
        <span>${esc(line.name)} <em class="muted small">× ${line.qty}</em></span>
        <span>${esc(euros(line.price_cents * line.qty))}</span>
      </div>`
    )
    .join("");

  const body = `
  <main class="main">
    <div class="page-wrap">
      <div class="steps">
        <span>Panier</span> › <span class="current">Coordonnées &amp; paiement</span> › <span>Confirmation</span>
      </div>
      <h1 class="page-title">Valider ma commande</h1>
      ${flash(error, "error")}

      <form method="post" action="/commande" class="cart-grid" style="margin-top:30px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <div class="stack">
          <section>
            <h2 style="font-family:var(--serif);font-weight:500;font-size:24px">Coordonnées professionnelles</h2>
            <div class="field-grid" style="margin-top:16px">
              <label class="field">Prénom<input name="first_name" required value="${esc(prefill.first_name)}" autocomplete="given-name"></label>
              <label class="field">Nom<input name="last_name" required value="${esc(prefill.last_name)}" autocomplete="family-name"></label>
              <label class="field full">Cabinet / structure<input name="company" required value="${esc(prefill.company)}" autocomplete="organization"></label>
              <label class="field">E-mail<input type="email" name="email" required value="${esc(prefill.email)}" autocomplete="email"></label>
              <label class="field">Téléphone<input name="phone" value="${esc(prefill.phone)}" autocomplete="tel"></label>
              <label class="field">SIRET<input name="siret" value="${esc(prefill.siret)}" inputmode="numeric" placeholder="14 chiffres"></label>
              <label class="field">RPPS / ADELI<input name="rpps" value="${esc(prefill.rpps)}" inputmode="numeric" placeholder="11 ou 9 chiffres"></label>
            </div>
          </section>

          <section>
            <h2 style="font-family:var(--serif);font-weight:500;font-size:24px">Adresse de livraison</h2>
            <div class="field-grid" style="margin-top:16px">
              <label class="field full">Destinataire<input name="ship_recipient" required value="${esc(prefill.ship_recipient)}"></label>
              <label class="field full">Adresse<input name="ship_line1" required value="${esc(prefill.ship_line1)}" autocomplete="address-line1"></label>
              <label class="field full">Complément<input name="ship_line2" value="${esc(prefill.ship_line2)}" autocomplete="address-line2"></label>
              <label class="field">Code postal<input name="ship_postal" required value="${esc(prefill.ship_postal)}" autocomplete="postal-code"></label>
              <label class="field">Ville<input name="ship_city" required value="${esc(prefill.ship_city)}" autocomplete="address-level2"></label>
              <label class="field full">Pays<input name="ship_country" value="${esc(prefill.ship_country || "France")}" autocomplete="country-name"></label>
            </div>
            <label class="field inline" style="margin-top:14px">
              <input type="checkbox" name="billing_same" value="1" checked data-billing-toggle>
              <span>L'adresse de facturation est identique</span>
            </label>
            <div class="field-grid" id="billingFields" hidden style="margin-top:14px">
              <label class="field full">Raison sociale<input name="bill_recipient" value=""></label>
              <label class="field full">Adresse<input name="bill_line1" value=""></label>
              <label class="field">Code postal<input name="bill_postal" value=""></label>
              <label class="field">Ville<input name="bill_city" value=""></label>
            </div>
          </section>

          <section>
            <h2 style="font-family:var(--serif);font-weight:500;font-size:24px">Paiement</h2>
            <fieldset class="pay-options" style="margin-top:16px">
              ${["carte", "virement", "cheque"]
                .map(
                  (method, index) => `<label class="pay-option">
                <input type="radio" name="payment_method" value="${method}" ${index === 0 ? "checked" : ""}>
                <span><strong>${esc(payments.PAYMENT_METHODS[method].label)}</strong><span>${esc(payments.PAYMENT_METHODS[method].description)}</span></span>
              </label>`
                )
                .join("")}
              ${ctx.user && ctx.user.payment_terms && ctx.user.payment_terms !== "immediat"
                ? `<label class="pay-option">
                     <input type="radio" name="payment_method" value="${ctx.user.payment_terms}">
                     <span><strong>${esc(payments.PAYMENT_METHODS[ctx.user.payment_terms].label)}</strong><span>Autorisé sur votre compte cabinet.</span></span>
                   </label>`
                : ""}
            </fieldset>
            ${simulationMode
              ? `<p class="sim-notice"><strong>Mode démonstration.</strong> Aucun prestataire bancaire n'est branché :
                 la commande est enregistrée et facturée normalement, mais aucun paiement réel n'est effectué.
                 Le branchement Stripe se fait dans <code>src/lib/shop.js</code> + clés dans <code>.env</code>.</p>`
              : ""}
          </section>

          <section>
            <label class="field">Message pour l'équipe (facultatif)
              <textarea name="note" placeholder="Délai souhaité, référence de bon de commande, précision technique…"></textarea>
            </label>
            <label class="field inline" style="margin-top:14px">
              <input type="checkbox" name="accept_cgv" value="1" required>
              <span>J'accepte les <a href="/cgv">conditions générales de vente</a> et confirme être un professionnel de santé.</span>
            </label>
          </section>
        </div>

        <aside class="summary-box">
          <h2 style="font-family:var(--serif);font-weight:500;font-size:22px;margin:0 0 16px">Votre commande</h2>
          ${recap}
          <div class="summary-row" style="border-top:1px solid var(--line);margin-top:10px;padding-top:14px"><span>Total HT</span><span>${esc(euros(summary.subtotalCents))}</span></div>
          ${summary.discountCents ? `<div class="summary-row"><span>Remise cabinet</span><span>− ${esc(euros(summary.discountCents))}</span></div>` : ""}
          <div class="summary-row"><span>Livraison</span><span>${summary.shippingCents ? esc(euros(summary.shippingCents)) : "Offerte"}</span></div>
          <div class="summary-row"><span>TVA</span><span>${esc(euros(summary.vatCents))}</span></div>
          <div class="summary-row total"><span>Total TTC</span><span>${esc(euros(summary.totalCents))}</span></div>
          <button class="btn primary full-btn" type="submit" style="margin-top:20px;width:100%">Confirmer et payer</button>
          <p class="small muted" style="margin-top:12px">Paiement sécurisé · Données chiffrées en transit · Aucune donnée bancaire stockée.</p>
        </aside>
      </form>
    </div>
  </main>`;

  return layout(ctx, { title: "Valider ma commande", body, scripts: ["/assets/js/checkout.js"] });
}

function confirmationPage(ctx, { order, items, invoices }) {
  const body = `
  <main class="main">
    <div class="page-wrap narrow">
      <div class="steps"><span>Panier</span> › <span>Coordonnées</span> › <span class="current">Confirmation</span></div>
      <p class="kicker">Commande enregistrée</p>
      <h1 class="page-title">Merci — commande ${esc(order.reference)}</h1>
      <p class="muted">Un récapitulatif a été envoyé à ${esc(order.customer_email)}.
      Notre équipe confirme la disponibilité et vous transmet le suivi d'expédition.</p>

      <div class="bo-panel" style="margin-top:30px">
        <div class="bo-panel-head"><h2>Détail</h2><span class="badge info">${esc(order.status)}</span></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Réf.</th><th>Désignation</th><th class="right">Qté</th><th class="right">P.U. HT</th><th class="right">Total HT</th></tr></thead>
            <tbody>
              ${items
                .map(
                  (item) => `<tr>
                    <td>${esc(item.ref)}</td>
                    <td>${esc(item.name)}</td>
                    <td class="right">${item.qty}</td>
                    <td class="right">${esc(euros(item.unit_cents))}</td>
                    <td class="right">${esc(euros(item.total_cents))}</td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
        <div class="bo-panel-body">
          <div class="summary-row"><span>Total HT</span><span>${esc(euros(order.subtotal_cents))}</span></div>
          <div class="summary-row"><span>Livraison</span><span>${order.shipping_cents ? esc(euros(order.shipping_cents)) : "Offerte"}</span></div>
          <div class="summary-row"><span>TVA</span><span>${esc(euros(order.vat_cents))}</span></div>
          <div class="summary-row total"><span>Total TTC</span><span>${esc(euros(order.total_cents))}</span></div>
        </div>
      </div>

      <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px">
        ${invoices
          .map(
            (inv) => `<a class="btn ${inv.kind === "avoir" ? "secondary" : "primary"}" href="/commande/${esc(order.reference)}/facture.pdf?numero=${esc(inv.number)}">${inv.kind === "avoir" ? "Télécharger l'avoir" : "Télécharger la facture"} PDF</a>`
          )
          .join("")}
        ${order.user_id
          ? `<a class="btn secondary" href="/compte/commandes/${esc(order.reference)}">Suivre ma commande</a>`
          : ""}
        <a class="btn secondary" href="/catalogue">Retour au catalogue</a>
      </div>

      ${!order.user_id
        ? `<div class="flash" style="margin-top:24px">
             Vous avez commandé sans créer de compte. Gardez cette page en favori, ou retrouvez votre commande
             à tout moment depuis <a href="/suivi-commande">Suivre ma commande</a> avec la référence
             <strong>${esc(order.reference)}</strong> et l'adresse ${esc(order.customer_email)}.
             <a href="/inscription">Créer un compte cabinet</a> pour retrouver toutes vos commandes automatiquement.
           </div>`
        : ""}
    </div>
  </main>`;

  return layout(ctx, { title: `Commande ${order.reference}`, body });
}

function orderLookupPage(ctx, { reference, error }) {
  const body = `
  <main class="main">
    <div class="page-wrap tight">
      <p class="kicker">Commande</p>
      <h1 class="page-title">Suivre ma commande</h1>
      <p class="muted">Vous avez commandé sans créer de compte ? Indiquez votre référence de commande
      (visible sur l'e-mail de confirmation, au format DP-2026-00001) et l'adresse e-mail utilisée.</p>
      ${flash(error, "error")}
      <form method="post" action="/suivi-commande" class="stack" style="margin-top:24px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <label class="field">Référence de commande<input name="reference" required value="${esc(reference)}" placeholder="DP-2026-00001" autocapitalize="characters"></label>
        <label class="field">Adresse e-mail<input type="email" name="email" required autocomplete="email"></label>
        <button class="btn primary" type="submit">Retrouver ma commande</button>
      </form>
      <p class="small muted" style="margin-top:20px">
        Un compte cabinet ? <a href="/connexion">Connectez-vous</a> pour retrouver toutes vos commandes automatiquement.
      </p>
    </div>
  </main>`;
  return layout(ctx, { title: "Suivre ma commande", body });
}

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

function contactPage(ctx, { message, error, prefill }) {
  const body = `
  <main class="main">
    <div class="page-wrap narrow">
      <p class="kicker">Contact</p>
      <h1 class="page-title">Écrire à l'équipe Dental Pacific.</h1>
      <p class="muted">Disponibilité, devis quantité, référence introuvable, suivi de commande : notre équipe répond
      sous 24 h ouvrées. Chaque message crée un fil suivi dans votre espace cabinet.</p>
      ${flash(message, "success")}
      ${flash(error, "error")}

      <form method="post" action="/contact" class="stack" style="margin-top:28px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <div class="field-grid">
          <label class="field">Nom${ctx.user ? "" : " *"}<input name="name" required value="${esc(prefill.name)}"></label>
          <label class="field">E-mail *<input type="email" name="email" required value="${esc(prefill.email)}"></label>
          <label class="field full">Objet *<input name="subject" required value="${esc(prefill.subject)}"></label>
          <label class="field full">Message *<textarea name="body" required minlength="10">${esc(prefill.body)}</textarea></label>
        </div>
        <label class="field inline">
          <input type="checkbox" name="accept_privacy" value="1" required>
          <span>J'accepte que ces informations soient utilisées pour traiter ma demande
          (<a href="/confidentialite">politique de confidentialité</a>).</span>
        </label>
        <button class="btn primary" type="submit">Envoyer le message</button>
      </form>

      <div class="bo-cards" style="margin-top:44px">
        <div class="bo-card"><span>E-mail</span><strong style="font-size:18px">${esc(ctx.settings.contact_email)}</strong></div>
        <div class="bo-card"><span>Téléphone</span><strong style="font-size:18px">${esc(ctx.settings.contact_phone)}</strong></div>
        <div class="bo-card"><span>Horaires</span><strong style="font-size:18px">Lun — Ven · 9 h à 17 h</strong></div>
      </div>
    </div>
  </main>`;

  return layout(ctx, { title: "Contact", body });
}

module.exports = {
  home,
  catalogue,
  productPage,
  productCard,
  cartPage,
  checkoutPage,
  confirmationPage,
  orderLookupPage,
  contactPage,
  flash
};
