"use strict";

const express = require("express");
const { all, get, run } = require("../db");
const shop = require("../lib/shop");
const views = require("../views/public");
const legalViews = require("../views/legal");
const validate = require("../lib/validate");
const auth = require("../lib/auth");
const { cartCount } = require("../middleware/context");

const router = express.Router();

/** Contexte de rendu passé aux vues. */
function viewCtx(req, res) {
  return {
    user: req.user,
    settings: req.settings,
    csrfToken: res.locals.csrfToken,
    cartCount: cartCount(req.cart.id)
  };
}

// ---------------------------------------------------------------------------
// Accueil & catalogue
// ---------------------------------------------------------------------------

router.get("/", (req, res) => {
  const families = shop.listFamilies();
  const products = shop.listProducts();
  const highlights = products
    .slice()
    .sort((a, b) => (b.available || 0) - (a.available || 0))
    .slice(0, 8);
  const inStock = products.filter((p) => (p.available || 0) > 0).length;

  res.send(
    views.home(viewCtx(req, res), {
      families,
      highlights,
      totalRefs: products.length,
      inStock
    })
  );
});

router.get("/catalogue", (req, res) => {
  const family = validate.str(req.query.famille, { max: 40 });
  const query = validate.str(req.query.q, { max: 80 });
  const products = shop.listProducts({ family, query });
  res.send(
    views.catalogue(viewCtx(req, res), {
      products,
      families: shop.listFamilies(),
      activeFamily: family || "all",
      query,
      message: req.query.ok ? "Référence ajoutée à votre panier." : ""
    })
  );
});

router.get("/produit/:slug", (req, res, next) => {
  const product = shop.findProductBySlug(validate.str(req.params.slug, { max: 100 }));
  if (!product || product.status === "archive") return next();

  const variants = shop.variantsOf(product.id);
  const related = product.family_key
    ? shop.listProducts({ family: product.family_key }).filter((p) => p.id !== product.id).slice(0, 4)
    : [];

  res.send(
    views.productPage(viewCtx(req, res), {
      product,
      variants,
      related,
      message: req.query.ok ? "Référence ajoutée à votre panier." : "",
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

router.post("/panier/ajouter", (req, res) => {
  try {
    let variantId = req.body.variant_id ? validate.int(req.body.variant_id, { label: "Référence" }) : null;
    const qty = validate.int(req.body.qty || 1, { min: 1, max: 99, label: "Quantité" });

    if (!variantId && req.body.product_slug) {
      const product = shop.findProductBySlug(validate.str(req.body.product_slug, { max: 100 }));
      if (!product) throw new validate.ValidationError("Produit introuvable.");
      const variant = shop.defaultVariant(product.id);
      if (!variant) throw new validate.ValidationError("Aucune variante disponible.");
      variantId = variant.id;
    }
    if (!variantId) throw new validate.ValidationError("Référence manquante.");

    shop.addToCart(req.cart.id, variantId, qty);

    if (wantsJson(req)) {
      return res.json({ ok: true, count: cartCount(req.cart.id) });
    }
    return res.redirect(backTo(req, "?ok=1"));
  } catch (error) {
    if (wantsJson(req)) return res.status(400).json({ error: error.message });
    return res.redirect(backTo(req, `?err=${encodeURIComponent(error.message)}`));
  }
});

router.post("/panier/quantite", (req, res) => {
  try {
    const variantId = validate.int(req.body.variant_id, { label: "Référence" });
    const qty = validate.int(req.body.qty, { min: 0, max: 999, label: "Quantité" });
    shop.setCartQty(req.cart.id, variantId, qty);
    if (wantsJson(req)) return res.json({ ok: true, count: cartCount(req.cart.id) });
    return res.redirect("/panier");
  } catch (error) {
    if (wantsJson(req)) return res.status(400).json({ error: error.message });
    return res.redirect(`/panier?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/panier/retirer", (req, res) => {
  const variantId = validate.int(req.body.variant_id, { label: "Référence" });
  shop.removeFromCart(req.cart.id, variantId);
  if (wantsJson(req)) return res.json({ ok: true, count: cartCount(req.cart.id) });
  return res.redirect("/panier");
});

router.post("/panier/vider", (req, res) => {
  shop.clearCart(req.cart.id);
  res.redirect("/panier");
});

router.get("/panier", (req, res) => {
  res.send(
    views.cartPage(viewCtx(req, res), {
      summary: shop.cartSummary(req.cart.id, req.user),
      message: req.query.ok ? "Panier mis à jour." : "",
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

// Petit point d'API utilisé par le JS front pour rafraîchir le compteur.
router.get("/api/panier", (req, res) => {
  const summary = shop.cartSummary(req.cart.id, req.user);
  res.json({
    count: summary.lines.reduce((n, l) => n + l.qty, 0),
    totalCents: summary.totalCents
  });
});

// ---------------------------------------------------------------------------
// Contact
// ---------------------------------------------------------------------------

router.get("/contact", (req, res) => {
  const ref = validate.str(req.query.ref, { max: 40 });
  res.send(
    views.contactPage(viewCtx(req, res), {
      message: "",
      error: "",
      prefill: {
        name: req.user ? `${req.user.first_name} ${req.user.last_name}`.trim() : "",
        email: req.user ? req.user.email : "",
        subject: ref ? `Demande de devis — ${ref}` : "",
        body: ref ? `Bonjour,\n\nJe souhaite un devis pour la référence ${ref}.\n\n` : ""
      }
    })
  );
});

router.post("/contact", (req, res) => {
  const prefill = {
    name: validate.str(req.body.name, { max: 120 }),
    email: validate.str(req.body.email, { max: 254 }),
    subject: validate.str(req.body.subject, { max: 160 }),
    body: validate.str(req.body.body, { max: 5000 })
  };

  try {
    const email = validate.email(prefill.email);
    const subject = validate.required(prefill.subject, "L'objet");
    const body = validate.required(prefill.body, "Le message");
    if (body.length < 10) throw new validate.ValidationError("Merci de détailler votre demande (10 caractères minimum).");
    if (!validate.bool(req.body.accept_privacy)) {
      throw new validate.ValidationError("Merci d'accepter le traitement de vos données pour envoyer le message.");
    }

    run(
      "INSERT INTO threads (subject, user_id, guest_name, guest_email, status) VALUES (?, ?, ?, ?, 'nouveau')",
      subject,
      req.user ? req.user.id : null,
      req.user ? "" : prefill.name,
      req.user ? "" : email
    );
    const thread = get("SELECT * FROM threads ORDER BY id DESC LIMIT 1");
    run(
      `INSERT INTO messages (thread_id, author_id, author_side, author_name, body, read_by_client)
       VALUES (?, ?, 'client', ?, ?, 1)`,
      thread.id,
      req.user ? req.user.id : null,
      req.user ? `${req.user.first_name} ${req.user.last_name}`.trim() || req.user.email : prefill.name,
      body
    );

    run(
      "INSERT INTO consents (user_id, visitor_id, purpose, granted, ip_hash) VALUES (?, '', 'contact', 1, ?)",
      req.user ? req.user.id : null,
      auth.hashIp(auth.clientIp(req))
    );

    return res.send(
      views.contactPage(viewCtx(req, res), {
        message: "Message envoyé. Notre équipe vous répond sous 24 h ouvrées.",
        error: "",
        prefill: { name: prefill.name, email, subject: "", body: "" }
      })
    );
  } catch (error) {
    return res.status(error.status || 400).send(
      views.contactPage(viewCtx(req, res), { message: "", error: error.message, prefill })
    );
  }
});

// ---------------------------------------------------------------------------
// Consentement cookies
// ---------------------------------------------------------------------------

router.post("/api/consentement", (req, res) => {
  const granted = validate.bool(req.body.analytics);
  run(
    "INSERT INTO consents (user_id, visitor_id, purpose, granted, ip_hash) VALUES (?, ?, 'mesure_audience', ?, ?)",
    req.user ? req.user.id : null,
    validate.str(req.body.visitor_id, { max: 60 }),
    granted ? 1 : 0,
    auth.hashIp(auth.clientIp(req))
  );
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Pages légales
// ---------------------------------------------------------------------------

router.get("/mentions-legales", (req, res) => res.send(legalViews.mentions(viewCtx(req, res))));
router.get("/cgv", (req, res) => res.send(legalViews.cgv(viewCtx(req, res))));
router.get("/confidentialite", (req, res) => res.send(legalViews.privacy(viewCtx(req, res))));
router.get("/cookies", (req, res) => res.send(legalViews.cookies(viewCtx(req, res))));
router.get("/conformite", (req, res) => res.send(legalViews.compliance(viewCtx(req, res))));
router.get("/livraison", (req, res) => res.send(legalViews.delivery(viewCtx(req, res))));

// ---------------------------------------------------------------------------
// SEO
// ---------------------------------------------------------------------------

router.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(
    ["User-agent: *", "Disallow: /admin", "Disallow: /equipe", "Disallow: /compte", "Allow: /", "", `Sitemap: ${origin(req)}/sitemap.xml`].join("\n")
  );
});

router.get("/sitemap.xml", (req, res) => {
  const base = origin(req);
  const urls = [
    "/",
    "/catalogue",
    "/livraison",
    "/contact",
    "/mentions-legales",
    "/cgv",
    "/confidentialite",
    "/cookies",
    "/conformite",
    ...shop.listFamilies().map((f) => `/catalogue?famille=${f.key}`),
    ...shop.listProducts().map((p) => `/produit/${p.slug}`)
  ];
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${base}${escapeXml(url)}</loc></url>`),
    "</urlset>"
  ].join("\n");
  res.type("application/xml").send(xml);
});

function escapeXml(value) {
  return String(value).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);
}

function origin(req) {
  return `${req.protocol}://${req.get("host")}`;
}

function wantsJson(req) {
  return req.xhr || (req.get("accept") || "").includes("application/json");
}

function backTo(req, suffix) {
  const referer = req.get("referer");
  if (referer) {
    try {
      const url = new URL(referer);
      if (url.host === req.get("host")) {
        return `${url.pathname}${suffix}`;
      }
    } catch {
      /* referer illisible : on retombe sur le panier */
    }
  }
  return `/panier${suffix}`;
}

module.exports = { router, viewCtx };
