"use strict";

const fs = require("fs");
const express = require("express");
const config = require("../config");
const { all, get, run } = require("../db");
const shop = require("../lib/shop");
const payments = require("../lib/payments");
const validate = require("../lib/validate");
const audit = require("../lib/audit");
const mailer = require("../lib/mailer");
const { issueInvoice, invoicePath } = require("../lib/invoices");
const { euros } = require("../lib/money");
const views = require("../views/public");
const { viewCtx } = require("./public");
const { createRateLimiter } = require("../lib/security");
const auth = require("../lib/auth");

const router = express.Router();

const orderLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 12,
  key: (req) => `order:${auth.clientIp(req)}`,
  message: "Trop de tentatives de commande."
});

const lookupLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 15,
  key: (req) => `suivi:${auth.clientIp(req)}`,
  message: "Trop de tentatives de recherche."
});

/**
 * Une commande est consultable par son titulaire connecté, par l'équipe, ou
 * par quiconque présente le laissez-passer signé déposé après validation ou
 * après une recherche réussie sur /suivi-commande. C'est le seul mécanisme
 * d'accès pour un client qui a commandé sans créer de compte : sans lui, sa
 * commande et sa facture lui seraient définitivement inaccessibles.
 */
function canAccessOrder(req, order) {
  if (req.user && req.user.id === order.user_id) return true;
  if (req.user && (req.user.role === "employe" || req.user.role === "direction")) return true;
  return auth.unsign(req.cookies["dp_last_order"]) === order.reference;
}

function prefillFrom(req) {
  const user = req.user;
  const address = user
    ? get("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC LIMIT 1", user.id)
    : null;

  return {
    first_name: user?.first_name || "",
    last_name: user?.last_name || "",
    company: user?.company || "",
    email: user?.email || "",
    phone: user?.phone || "",
    siret: user?.siret || "",
    rpps: user?.rpps || "",
    ship_recipient: address?.recipient || user?.company || "",
    ship_line1: address?.line1 || "",
    ship_line2: address?.line2 || "",
    ship_postal: address?.postal_code || "",
    ship_city: address?.city || "",
    ship_country: address?.country || "France"
  };
}

router.get("/commande", (req, res) => {
  const summary = shop.cartSummary(req.cart.id, req.user);
  if (!summary.lines.length) return res.redirect("/panier");

  res.send(
    views.checkoutPage(viewCtx(req, res), {
      summary,
      prefill: prefillFrom(req),
      error: validate.str(req.query.err, { max: 300 }),
      simulationMode: config.payment.provider === "simulation"
    })
  );
});

router.post("/commande", orderLimiter, async (req, res) => {
  const summary = shop.cartSummary(req.cart.id, req.user);
  if (!summary.lines.length) return res.redirect("/panier");

  const prefill = { ...prefillFrom(req) };
  for (const key of Object.keys(prefill)) {
    if (req.body[key] !== undefined) prefill[key] = validate.str(req.body[key], { max: 200 });
  }

  const fail = (message) =>
    res.status(400).send(
      views.checkoutPage(viewCtx(req, res), {
        summary,
        prefill,
        error: message,
        simulationMode: config.payment.provider === "simulation"
      })
    );

  try {
    if (!validate.bool(req.body.accept_cgv)) {
      throw new validate.ValidationError("Vous devez accepter les conditions générales de vente.");
    }
    if (req.user && req.user.status === "suspendu") {
      throw new validate.ValidationError("Compte suspendu : commande impossible. Contactez Dental Pacific.");
    }
    if (req.user && req.user.status === "en_attente") {
      throw new validate.ValidationError(
        "Votre compte professionnel est en cours de validation par notre équipe : la commande sera possible dès qu'il sera validé."
      );
    }

    const customer = {
      name: `${validate.required(req.body.first_name, "Le prénom")} ${validate.required(req.body.last_name, "Le nom")}`,
      company: validate.required(req.body.company, "Le cabinet"),
      email: validate.email(req.body.email),
      phone: validate.phone(req.body.phone),
      rpps: validate.rpps(req.body.rpps),
      siret: validate.siret(req.body.siret)
    };

    const shipping = {
      recipient: validate.required(req.body.ship_recipient, "Le destinataire"),
      line1: validate.required(req.body.ship_line1, "L'adresse"),
      line2: validate.str(req.body.ship_line2, { max: 160 }),
      postal_code: validate.postalCode(req.body.ship_postal),
      city: validate.required(req.body.ship_city, "La ville"),
      country: validate.str(req.body.ship_country, { max: 60 }) || "France"
    };

    const billing = validate.bool(req.body.billing_same)
      ? { ...shipping, recipient: customer.company }
      : {
          recipient: validate.str(req.body.bill_recipient, { max: 160 }) || customer.company,
          line1: validate.str(req.body.bill_line1, { max: 160 }) || shipping.line1,
          postal_code: validate.str(req.body.bill_postal, { max: 12 }) || shipping.postal_code,
          city: validate.str(req.body.bill_city, { max: 80 }) || shipping.city,
          country: shipping.country
        };

    const allowed = ["carte", "virement", "cheque"];
    if (req.user && req.user.payment_terms && req.user.payment_terms !== "immediat") {
      allowed.push(req.user.payment_terms);
    }
    const paymentMethod = validate.oneOf(req.body.payment_method, allowed, "Le mode de paiement");

    const order = shop.createOrderFromCart({
      cart: req.cart,
      user: req.user,
      customer,
      shipping,
      billing,
      paymentMethod,
      note: validate.str(req.body.note, { max: 2000 })
    });

    // Paiement
    if (paymentMethod === "carte") {
      const payment = shop.processPayment({ order, provider: config.payment.provider });
      if (payment.ok) {
        run(
          "UPDATE orders SET payment_status = 'payee', status = 'payee', payment_ref = ?, updated_at = datetime('now') WHERE id = ?",
          payment.reference,
          order.id
        );
        shop.addOrderEvent(order.id, "Paiement accepté", `${payment.provider} · ${payment.reference}`, req.user?.id || null);
      }
    } else if (paymentMethod === "virement") {
      shop.addOrderEvent(order.id, "En attente de virement", "Coordonnées bancaires transmises", req.user?.id || null);
    } else if (paymentMethod === "cheque") {
      shop.addOrderEvent(order.id, "En attente de règlement par chèque", "Chèque à adresser à réception de la facture", req.user?.id || null);
    } else {
      shop.addOrderEvent(order.id, `Règlement à ${payments.paymentTermsLabel(paymentMethod)} accordé`, "", req.user?.id || null);
    }

    // Mémorise l'adresse de livraison sur le compte
    if (req.user) {
      const known = get(
        "SELECT id FROM addresses WHERE user_id = ? AND line1 = ? AND postal_code = ?",
        req.user.id,
        shipping.line1,
        shipping.postal_code
      );
      if (!known) {
        run(
          `INSERT INTO addresses (user_id, label, kind, recipient, line1, line2, postal_code, city, country, is_default)
           VALUES (?, 'Cabinet', 'livraison', ?, ?, ?, ?, ?, ?, 1)`,
          req.user.id,
          shipping.recipient,
          shipping.line1,
          shipping.line2,
          shipping.postal_code,
          shipping.city,
          shipping.country
        );
      }
    }

    const fresh = get("SELECT * FROM orders WHERE id = ?", order.id);
    const invoice = await issueInvoice(fresh, { customer: req.user });

    audit.log(req, "commande_creee", { target: fresh.reference, detail: euros(fresh.total_cents) });

    mailer.send({
      to: customer.email,
      subject: `Confirmation de commande ${fresh.reference} — Dental Pacific`,
      text: [
        `Bonjour ${customer.name},`,
        "",
        `Nous avons bien enregistré votre commande ${fresh.reference}.`,
        "",
        ...shop.orderItems(fresh.id).map((i) => `- ${i.qty} × ${i.name} (${i.ref}) — ${euros(i.total_cents)}`),
        "",
        `Total TTC : ${euros(fresh.total_cents)}`,
        `Facture : ${invoice.number}`,
        "",
        {
          virement: "Merci d'effectuer le virement à réception de la facture ; la commande est préparée dès encaissement.",
          cheque: `Merci de nous adresser votre chèque à l'ordre de Dental Pacific SAS, ${config.company.address}, ${config.company.postalCode} ${config.company.city} ; la commande est préparée dès réception.`
        }[paymentMethod] || "Votre commande est en cours de préparation. Vous recevrez le numéro de suivi à l'expédition.",
        "",
        "L'équipe Dental Pacific"
      ].join("\n")
    });

    // Laissez-passer signé : seul le navigateur qui vient de commander peut
    // ouvrir la page de confirmation d'une commande sans compte.
    auth.setCookie(res, "dp_last_order", auth.sign(fresh.reference), { maxAgeMs: 1000 * 60 * 60 * 24 });

    return res.redirect(`/commande/confirmation/${fresh.reference}`);
  } catch (error) {
    return fail(error.message);
  }
});

router.get("/commande/confirmation/:reference", (req, res, next) => {
  const order = shop.findOrderByReference(validate.str(req.params.reference, { max: 40 }));
  if (!order) return next();

  if (!canAccessOrder(req, order)) {
    if (order.user_id) {
      return res.redirect(`/connexion?suivant=${encodeURIComponent(req.originalUrl)}`);
    }
    return res.redirect(`/suivi-commande?ref=${encodeURIComponent(order.reference)}`);
  }

  const invoices = all("SELECT * FROM invoices WHERE order_id = ? ORDER BY id", order.id);
  res.send(
    views.confirmationPage(viewCtx(req, res), {
      order,
      items: shop.orderItems(order.id),
      invoices
    })
  );
});

// Facture PDF accessible sans compte : seule alternative pour un client qui a
// commandé en invité, une fois le laissez-passer de la page de confirmation
// obtenu (directement après achat, ou via /suivi-commande).
router.get("/commande/:reference/facture.pdf", (req, res, next) => {
  const order = shop.findOrderByReference(validate.str(req.params.reference, { max: 40 }));
  if (!order) return next();
  if (!canAccessOrder(req, order)) {
    return res.redirect(`/suivi-commande?ref=${encodeURIComponent(order.reference)}`);
  }

  const requestedNumber = validate.str(req.query.numero, { max: 40 });
  const invoice = requestedNumber
    ? get("SELECT * FROM invoices WHERE order_id = ? AND number = ?", order.id, requestedNumber)
    : get("SELECT * FROM invoices WHERE order_id = ? ORDER BY id DESC LIMIT 1", order.id);
  if (!invoice) return next();

  const file = invoicePath(invoice);
  if (!fs.existsSync(file)) return next();
  res.type("application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${invoice.number}.pdf"`);
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------------------
// Suivi de commande sans compte — référence + e-mail de la commande.
// ---------------------------------------------------------------------------

router.get("/suivi-commande", (req, res) => {
  res.send(
    views.orderLookupPage(viewCtx(req, res), {
      reference: validate.str(req.query.ref, { max: 40 }),
      error: ""
    })
  );
});

router.post("/suivi-commande", lookupLimiter, (req, res) => {
  const reference = validate.str(req.body.reference, { max: 40 }).toUpperCase();
  const email = validate.str(req.body.email, { max: 254 }).toLowerCase();

  const order = get(
    "SELECT * FROM orders WHERE reference = ? AND lower(customer_email) = ?",
    reference,
    email
  );

  // Message volontairement identique en cas de référence ou d'e-mail erroné :
  // ne pas laisser deviner quelle des deux informations est fausse.
  if (!order) {
    audit.log(req, "suivi_commande_echec", { target: reference });
    return res.status(404).send(
      views.orderLookupPage(viewCtx(req, res), {
        reference,
        error: "Aucune commande ne correspond à cette référence et cette adresse e-mail."
      })
    );
  }

  auth.setCookie(res, "dp_last_order", auth.sign(order.reference), { maxAgeMs: 1000 * 60 * 60 * 24 * 30 });
  audit.log(req, "suivi_commande", { target: order.reference });
  return res.redirect(`/commande/confirmation/${order.reference}`);
});

module.exports = router;
