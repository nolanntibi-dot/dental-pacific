"use strict";

const fs = require("fs");
const express = require("express");
const { all, get, run } = require("../db");
const shop = require("../lib/shop");
const auth = require("../lib/auth");
const audit = require("../lib/audit");
const validate = require("../lib/validate");
const views = require("../views/account");
const { invoicePath, issueCreditNote } = require("../lib/invoices");
const { requireAuth } = require("../middleware/guards");
const { viewCtx } = require("./public");

const router = express.Router();
router.use("/compte", requireAuth);

/** Les comptes équipe utilisent le back-office, pas l'espace cabinet. */
router.use("/compte", (req, res, next) => {
  if (req.user.role !== "client") return res.redirect(req.user.role === "direction" ? "/admin" : "/equipe");
  next();
});

function ordersOf(userId) {
  return all("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC", userId);
}

// ---------------------------------------------------------------------------
// Tableau de bord
// ---------------------------------------------------------------------------

router.get("/compte", (req, res) => {
  const orders = ordersOf(req.user.id);
  const unread = get(
    `SELECT COUNT(*) AS n FROM messages m JOIN threads t ON t.id = m.thread_id
      WHERE t.user_id = ? AND m.author_side = 'equipe' AND m.read_by_client = 0`,
    req.user.id
  ).n;

  // Suggestions de réassort : références les plus commandées par ce cabinet.
  const lowStockFavourites = all(
    `SELECT oi.variant_id, oi.name, SUM(oi.qty) AS total, MAX(oi.qty) AS qty
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.user_id = ? AND oi.variant_id IS NOT NULL
      GROUP BY oi.variant_id ORDER BY total DESC LIMIT 4`,
    req.user.id
  );

  res.send(
    views.accountHome(viewCtx(req, res), {
      orders,
      unread,
      lowStockFavourites,
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

router.get("/compte/commandes", (req, res) => {
  res.send(views.accountOrders(viewCtx(req, res), { orders: ordersOf(req.user.id) }));
});

router.get("/compte/commandes/:reference", (req, res, next) => {
  const order = get(
    "SELECT * FROM orders WHERE reference = ? AND user_id = ?",
    validate.str(req.params.reference, { max: 40 }),
    req.user.id
  );
  if (!order) return next();

  res.send(
    views.accountOrderDetail(viewCtx(req, res), {
      order,
      items: shop.orderItems(order.id),
      events: shop.orderEvents(order.id),
      invoices: all("SELECT * FROM invoices WHERE order_id = ? ORDER BY id", order.id),
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.post("/compte/commandes/:reference/reassort", (req, res) => {
  const order = get(
    "SELECT * FROM orders WHERE reference = ? AND user_id = ?",
    validate.str(req.params.reference, { max: 40 }),
    req.user.id
  );
  if (!order) return res.redirect("/compte/commandes");

  const skipped = [];
  for (const item of shop.orderItems(order.id)) {
    if (!item.variant_id) continue;
    try {
      shop.addToCart(req.cart.id, item.variant_id, item.qty);
    } catch {
      skipped.push(item.ref);
    }
  }

  const message = skipped.length
    ? `Panier recomposé — indisponible pour : ${skipped.join(", ")}.`
    : "Panier recomposé à l'identique.";
  res.redirect(`/panier?err=${encodeURIComponent(skipped.length ? message : "")}${skipped.length ? "" : "&ok=1"}`);
});

router.post("/compte/commandes/:reference/annuler", async (req, res) => {
  const order = get(
    "SELECT * FROM orders WHERE reference = ? AND user_id = ?",
    validate.str(req.params.reference, { max: 40 }),
    req.user.id
  );
  if (!order) return res.redirect("/compte/commandes");

  if (order.status !== "en_attente") {
    return res.redirect(`/compte/commandes/${order.reference}`);
  }

  shop.releaseOrderStock(order, req.user.id);
  run("UPDATE orders SET status = 'annulee', updated_at = datetime('now') WHERE id = ?", order.id);
  shop.addOrderEvent(order.id, "Commande annulée par le client", "", req.user.id);

  const credit = await issueCreditNote(order, {
    reason: "Annulation par le client",
    authorId: req.user.id
  });

  audit.log(req, "commande_annulee_client", { target: order.reference, detail: credit ? credit.number : "" });

  res.redirect(`/compte/commandes/${order.reference}?ok=${encodeURIComponent("Commande annulée. Le stock a été recrédité.")}`);
});

// ---------------------------------------------------------------------------
// Factures
// ---------------------------------------------------------------------------

router.get("/compte/factures", (req, res) => {
  const invoices = all(
    `SELECT i.*, o.reference FROM invoices i JOIN orders o ON o.id = i.order_id
      WHERE o.user_id = ? ORDER BY i.id DESC`,
    req.user.id
  );
  res.send(views.accountInvoices(viewCtx(req, res), { invoices }));
});

router.get("/compte/factures/:number.pdf", (req, res, next) => {
  const invoice = get(
    `SELECT i.* FROM invoices i JOIN orders o ON o.id = i.order_id
      WHERE i.number = ? AND o.user_id = ?`,
    validate.str(req.params.number, { max: 40 }),
    req.user.id
  );
  if (!invoice) return next();

  const file = invoicePath(invoice);
  if (!fs.existsSync(file)) return next();
  res.type("application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${invoice.number}.pdf"`);
  fs.createReadStream(file).pipe(res);
});

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

router.get("/compte/messages", (req, res) => {
  const threads = all(
    `SELECT t.*, (SELECT COUNT(*) FROM messages m
                   WHERE m.thread_id = t.id AND m.author_side = 'equipe' AND m.read_by_client = 0) AS unread
       FROM threads t WHERE t.user_id = ? ORDER BY t.updated_at DESC`,
    req.user.id
  );

  const threadId = req.query.fil ? Number(req.query.fil) : null;
  let thread = null;
  let messages = [];

  if (threadId) {
    thread = get("SELECT * FROM threads WHERE id = ? AND user_id = ?", threadId, req.user.id);
    if (thread) {
      messages = all("SELECT * FROM messages WHERE thread_id = ? ORDER BY id", thread.id);
      run("UPDATE messages SET read_by_client = 1 WHERE thread_id = ? AND author_side = 'equipe'", thread.id);
    }
  }

  res.send(
    views.accountMessages(viewCtx(req, res), {
      threads,
      thread,
      messages,
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.post("/compte/messages", (req, res) => {
  const subject = validate.required(req.body.subject, "L'objet");
  const body = validate.required(req.body.body, "Le message");

  run("INSERT INTO threads (subject, user_id, status) VALUES (?, ?, 'nouveau')", subject, req.user.id);
  const thread = get("SELECT * FROM threads WHERE user_id = ? ORDER BY id DESC LIMIT 1", req.user.id);
  run(
    `INSERT INTO messages (thread_id, author_id, author_side, author_name, body, read_by_client)
     VALUES (?, ?, 'client', ?, ?, 1)`,
    thread.id,
    req.user.id,
    `${req.user.first_name} ${req.user.last_name}`.trim() || req.user.email,
    body
  );

  res.redirect(`/compte/messages?fil=${thread.id}&ok=${encodeURIComponent("Message envoyé.")}`);
});

router.post("/compte/messages/:id", (req, res) => {
  const thread = get("SELECT * FROM threads WHERE id = ? AND user_id = ?", Number(req.params.id), req.user.id);
  if (!thread) return res.redirect("/compte/messages");

  const body = validate.required(req.body.body, "Le message");
  run(
    `INSERT INTO messages (thread_id, author_id, author_side, author_name, body, read_by_client)
     VALUES (?, ?, 'client', ?, ?, 1)`,
    thread.id,
    req.user.id,
    `${req.user.first_name} ${req.user.last_name}`.trim() || req.user.email,
    body
  );
  run("UPDATE threads SET status = 'en_cours', updated_at = datetime('now') WHERE id = ?", thread.id);

  res.redirect(`/compte/messages?fil=${thread.id}`);
});

// ---------------------------------------------------------------------------
// Profil & adresses
// ---------------------------------------------------------------------------

router.get("/compte/profil", (req, res) => {
  res.send(
    views.accountProfile(viewCtx(req, res), {
      addresses: all("SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC", req.user.id),
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

router.post("/compte/profil", (req, res) => {
  try {
    run(
      `UPDATE users SET first_name = ?, last_name = ?, company = ?, phone = ?, siret = ?, rpps = ?,
                        vat_number = ?, marketing_consent = ?, updated_at = datetime('now')
       WHERE id = ?`,
      validate.required(req.body.first_name, "Le prénom"),
      validate.required(req.body.last_name, "Le nom"),
      validate.required(req.body.company, "Le cabinet"),
      validate.phone(req.body.phone),
      validate.siret(req.body.siret),
      validate.rpps(req.body.rpps),
      validate.str(req.body.vat_number, { max: 20 }),
      validate.bool(req.body.marketing) ? 1 : 0,
      req.user.id
    );
    audit.log(req, "profil_modifie", { target: req.user.email });
    res.redirect(`/compte/profil?ok=${encodeURIComponent("Profil mis à jour.")}`);
  } catch (error) {
    res.redirect(`/compte/profil?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/compte/mot-de-passe", (req, res) => {
  try {
    if (!auth.verifyPassword(String(req.body.current || ""), req.user.password_hash)) {
      throw new validate.ValidationError("Mot de passe actuel incorrect.");
    }
    const password = String(req.body.password || "");
    const policyError = auth.checkPasswordPolicy(password);
    if (policyError) throw new validate.ValidationError(policyError);
    if (password !== String(req.body.password2 || "")) {
      throw new validate.ValidationError("Les deux mots de passe ne correspondent pas.");
    }

    run("UPDATE users SET password_hash = ? WHERE id = ?", auth.hashPassword(password), req.user.id);
    auth.destroyAllSessionsForUser(req.user.id);
    audit.log(req, "mot_de_passe_change", { target: req.user.email });
    res.redirect("/connexion?inscrit=1");
  } catch (error) {
    res.redirect(`/compte/profil?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/compte/adresses", (req, res) => {
  try {
    run(
      `INSERT INTO addresses (user_id, label, kind, recipient, line1, line2, postal_code, city, country)
       VALUES (?, ?, 'livraison', ?, ?, ?, ?, ?, 'France')`,
      req.user.id,
      validate.required(req.body.label, "Le libellé"),
      validate.required(req.body.recipient, "Le destinataire"),
      validate.required(req.body.line1, "L'adresse"),
      validate.str(req.body.line2, { max: 160 }),
      validate.postalCode(req.body.postal_code),
      validate.required(req.body.city, "La ville")
    );
    res.redirect(`/compte/profil?ok=${encodeURIComponent("Adresse ajoutée.")}`);
  } catch (error) {
    res.redirect(`/compte/profil?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/compte/adresses/:id/supprimer", (req, res) => {
  run("DELETE FROM addresses WHERE id = ? AND user_id = ?", Number(req.params.id), req.user.id);
  res.redirect(`/compte/profil?ok=${encodeURIComponent("Adresse supprimée.")}`);
});

// ---------------------------------------------------------------------------
// RGPD
// ---------------------------------------------------------------------------

router.get("/compte/donnees", (req, res) => {
  res.send(
    views.accountGdpr(viewCtx(req, res), {
      requests: all("SELECT * FROM gdpr_requests WHERE user_id = ? ORDER BY id DESC", req.user.id),
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.get("/compte/donnees/export.json", (req, res) => {
  const user = { ...req.user };
  delete user.password_hash;
  delete user.session_id;

  const payload = {
    exporte_le: new Date().toISOString(),
    compte: user,
    adresses: all("SELECT * FROM addresses WHERE user_id = ?", req.user.id),
    commandes: all("SELECT * FROM orders WHERE user_id = ?", req.user.id).map((order) => ({
      ...order,
      lignes: shop.orderItems(order.id),
      evenements: shop.orderEvents(order.id)
    })),
    factures: all(
      "SELECT i.* FROM invoices i JOIN orders o ON o.id = i.order_id WHERE o.user_id = ?",
      req.user.id
    ),
    messages: all(
      `SELECT m.*, t.subject FROM messages m JOIN threads t ON t.id = m.thread_id WHERE t.user_id = ?`,
      req.user.id
    ),
    consentements: all("SELECT purpose, granted, created_at FROM consents WHERE user_id = ?", req.user.id)
  };

  run("INSERT INTO gdpr_requests (user_id, kind, status) VALUES (?, 'export', 'traite')", req.user.id);
  audit.log(req, "rgpd_export", { target: req.user.email });

  res.setHeader("Content-Disposition", `attachment; filename="dental-pacific-donnees-${req.user.id}.json"`);
  res.type("application/json").send(JSON.stringify(payload, null, 2));
});

router.post("/compte/donnees/suppression", (req, res) => {
  const existing = get(
    "SELECT id FROM gdpr_requests WHERE user_id = ? AND kind = 'suppression' AND status = 'nouveau'",
    req.user.id
  );
  if (!existing) {
    run("INSERT INTO gdpr_requests (user_id, kind) VALUES (?, 'suppression')", req.user.id);
    audit.log(req, "rgpd_suppression_demandee", { target: req.user.email });
  }
  res.redirect(
    `/compte/donnees?ok=${encodeURIComponent(
      "Demande enregistrée. Notre équipe la traite sous 30 jours ; les factures sont conservées 10 ans au titre de l'obligation comptable."
    )}`
  );
});

module.exports = router;
