"use strict";

const fs = require("fs");
const express = require("express");
const { all, get, run } = require("../db");
const shop = require("../lib/shop");
const audit = require("../lib/audit");
const mailer = require("../lib/mailer");
const validate = require("../lib/validate");
const views = require("../views/staff");
const { euros } = require("../lib/money");
const { issueInvoice, invoicePath, markInvoicePaid } = require("../lib/invoices");
const { buildPackingSlip } = require("../lib/pdf");
const { requireRole } = require("../middleware/guards");
const { ORDER_LABELS, PAYMENT_LABELS } = require("../views/account");

const router = express.Router();
router.use("/equipe", requireRole("employe"));

function ctxOf(req, res) {
  return { user: req.user, settings: req.settings, csrfToken: res.locals.csrfToken };
}

function threadLabel(row) {
  return row.company || row.guest_name || row.guest_email || row.user_email || "Visiteur";
}

function threadsWithMeta(where = "", ...params) {
  return all(
    `SELECT t.*,
            u.company, u.email AS user_email,
            (SELECT COUNT(*) FROM messages m WHERE m.thread_id = t.id AND m.author_side = 'client' AND m.read_by_team = 0) AS unread
       FROM threads t LEFT JOIN users u ON u.id = t.user_id
       ${where}
      ORDER BY (t.status = 'resolu'), t.updated_at DESC`,
    ...params
  ).map((row) => ({ ...row, client_label: threadLabel(row) }));
}

// ---------------------------------------------------------------------------
// Tableau de bord
// ---------------------------------------------------------------------------

router.get("/equipe", (req, res) => {
  const toProcess = get(
    "SELECT COUNT(*) AS n FROM orders WHERE status IN ('en_attente','payee','en_preparation')"
  ).n;
  const openThreadsRows = threadsWithMeta("WHERE t.status != 'resolu'").slice(0, 8);
  const newThreads = get("SELECT COUNT(*) AS n FROM threads WHERE status = 'nouveau'").n;
  const lowStock = shop.lowStockVariants();
  const month = get(
    `SELECT COUNT(*) AS n, COALESCE(SUM(total_cents), 0) AS total FROM orders
      WHERE status NOT IN ('annulee') AND created_at >= date('now', 'start of month')`
  );

  res.send(
    views.dashboard(ctxOf(req, res), {
      stats: {
        toProcess,
        openThreads: openThreadsRows.length,
        newThreads,
        lowStock: lowStock.length,
        monthRevenue: month.total,
        monthOrders: month.n
      },
      recentOrders: all("SELECT * FROM orders ORDER BY id DESC LIMIT 8"),
      openThreads: openThreadsRows,
      lowStock
    })
  );
});

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

router.get("/equipe/commandes", (req, res) => {
  const filter = validate.str(req.query.statut, { max: 30 }) || "tous";
  const query = validate.str(req.query.q, { max: 80 });

  const clauses = [];
  const params = [];
  if (filter !== "tous" && ORDER_LABELS[filter]) {
    clauses.push("status = ?");
    params.push(filter);
  }
  if (query) {
    clauses.push("(reference LIKE ? OR customer_email LIKE ? OR customer_company LIKE ? OR customer_name LIKE ?)");
    const like = `%${query}%`;
    params.push(like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  res.send(
    views.orders(ctxOf(req, res), {
      orders: all(`SELECT * FROM orders ${where} ORDER BY id DESC LIMIT 300`, ...params),
      filter,
      query,
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

function loadOrder(req, res, next) {
  const order = shop.findOrderByReference(validate.str(req.params.reference, { max: 40 }));
  if (!order) return next();
  req.order = order;
  return next();
}

router.get("/equipe/commandes/:reference", loadOrder, (req, res) => {
  res.send(
    views.orderDetail(ctxOf(req, res), {
      order: req.order,
      items: shop.orderItems(req.order.id),
      events: shop.orderEvents(req.order.id),
      invoice: get("SELECT * FROM invoices WHERE order_id = ? ORDER BY id DESC LIMIT 1", req.order.id),
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

router.post("/equipe/commandes/:reference/statut", loadOrder, (req, res) => {
  const order = req.order;
  try {
    const status = validate.oneOf(req.body.status, Object.keys(ORDER_LABELS), "Le statut");
    const paymentStatus = validate.oneOf(req.body.payment_status, Object.keys(PAYMENT_LABELS), "Le statut de paiement");

    // Une annulation recrédite le stock une seule fois.
    if (status === "annulee" && order.status !== "annulee") {
      shop.releaseOrderStock(order, req.user.id);
    }

    run(
      "UPDATE orders SET status = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?",
      status,
      paymentStatus,
      order.id
    );

    if (paymentStatus === "payee") {
      const invoice = get("SELECT * FROM invoices WHERE order_id = ? ORDER BY id DESC LIMIT 1", order.id);
      if (invoice) markInvoicePaid(invoice.id);
    }

    if (status !== order.status) {
      shop.addOrderEvent(order.id, `Statut : ${ORDER_LABELS[status]}`, "", req.user.id);
    }
    if (paymentStatus !== order.payment_status) {
      shop.addOrderEvent(order.id, `Paiement : ${PAYMENT_LABELS[paymentStatus]}`, "", req.user.id);
    }

    audit.log(req, "commande_statut", { target: order.reference, detail: `${status} / ${paymentStatus}` });
    res.redirect(`/equipe/commandes/${order.reference}?ok=${encodeURIComponent("Commande mise à jour.")}`);
  } catch (error) {
    res.redirect(`/equipe/commandes/${order.reference}?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/equipe/commandes/:reference/expedition", loadOrder, (req, res) => {
  const order = req.order;
  const carrier = validate.str(req.body.carrier, { max: 60 });
  const tracking = validate.str(req.body.tracking_number, { max: 80 });
  const url = validate.str(req.body.tracking_url, { max: 300 });

  if (url && !/^https:\/\//i.test(url)) {
    return res.redirect(
      `/equipe/commandes/${order.reference}?err=${encodeURIComponent("L'URL de suivi doit commencer par https://")}`
    );
  }

  run(
    "UPDATE orders SET carrier = ?, tracking_number = ?, tracking_url = ?, updated_at = datetime('now') WHERE id = ?",
    carrier,
    tracking,
    url,
    order.id
  );

  if (tracking) {
    if (order.status !== "expediee" && order.status !== "livree") {
      run("UPDATE orders SET status = 'expediee' WHERE id = ?", order.id);
    }
    shop.addOrderEvent(order.id, "Colis expédié", `${carrier} · ${tracking}`, req.user.id);
    mailer.send({
      to: order.customer_email,
      subject: `Votre commande ${order.reference} est expédiée`,
      text: [
        `Bonjour,`,
        "",
        `Votre commande ${order.reference} vient d'être remise à ${carrier || "notre transporteur"}.`,
        tracking ? `Numéro de suivi : ${tracking}` : "",
        url ? `Suivi en ligne : ${url}` : "",
        "",
        "L'équipe Dental Pacific"
      ]
        .filter(Boolean)
        .join("\n")
    });
  }

  audit.log(req, "commande_expedition", { target: order.reference, detail: `${carrier} ${tracking}` });
  res.redirect(`/equipe/commandes/${order.reference}?ok=${encodeURIComponent("Suivi enregistré et client notifié.")}`);
});

router.post("/equipe/commandes/:reference/facture", loadOrder, async (req, res) => {
  const invoice = await issueInvoice(req.order);
  audit.log(req, "facture_emise", { target: req.order.reference, detail: invoice.number });
  res.redirect(`/equipe/commandes/${req.order.reference}?ok=${encodeURIComponent(`Facture ${invoice.number} générée.`)}`);
});

router.post("/equipe/commandes/:reference/note", loadOrder, (req, res) => {
  run(
    "UPDATE orders SET internal_note = ?, updated_at = datetime('now') WHERE id = ?",
    validate.str(req.body.internal_note, { max: 3000 }),
    req.order.id
  );
  res.redirect(`/equipe/commandes/${req.order.reference}?ok=${encodeURIComponent("Note enregistrée.")}`);
});

router.get("/equipe/factures/:number.pdf", (req, res, next) => {
  const invoice = get("SELECT * FROM invoices WHERE number = ?", validate.str(req.params.number, { max: 40 }));
  if (!invoice) return next();
  const file = invoicePath(invoice);
  if (!fs.existsSync(file)) return next();
  res.type("application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${invoice.number}.pdf"`);
  fs.createReadStream(file).pipe(res);
});

router.get("/equipe/commandes/:reference/bon-livraison.pdf", loadOrder, (req, res) => {
  const doc = buildPackingSlip({ order: req.order, items: shop.orderItems(req.order.id) });
  res.type("application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="bon-livraison-${req.order.reference}.pdf"`);
  doc.pipe(res);
});

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

router.get("/equipe/messages", (req, res) => {
  const threads = threadsWithMeta();
  const threadId = req.query.fil ? Number(req.query.fil) : null;
  let thread = null;
  let messages = [];

  if (threadId) {
    thread = threads.find((t) => t.id === threadId) || null;
    if (thread) {
      messages = all("SELECT * FROM messages WHERE thread_id = ? ORDER BY id", thread.id);
      run("UPDATE messages SET read_by_team = 1 WHERE thread_id = ? AND author_side = 'client'", thread.id);
    }
  }

  res.send(
    views.messages(ctxOf(req, res), {
      threads,
      thread,
      thread_messages: messages,
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.post("/equipe/messages/:id", (req, res) => {
  const thread = get("SELECT * FROM threads WHERE id = ?", Number(req.params.id));
  if (!thread) return res.redirect("/equipe/messages");

  const body = validate.required(req.body.body, "La réponse");
  run(
    `INSERT INTO messages (thread_id, author_id, author_side, author_name, body, read_by_team)
     VALUES (?, ?, 'equipe', ?, ?, 1)`,
    thread.id,
    req.user.id,
    `${req.user.first_name} ${req.user.last_name}`.trim() || "Dental Pacific",
    body
  );
  run("UPDATE threads SET status = 'en_cours', assigned_to = ?, updated_at = datetime('now') WHERE id = ?",
    req.user.id, thread.id);

  const recipient = thread.guest_email || get("SELECT email FROM users WHERE id = ?", thread.user_id)?.email;
  if (recipient) {
    mailer.send({
      to: recipient,
      subject: `Réponse à votre demande — ${thread.subject}`,
      text: `Bonjour,\n\n${body}\n\nVous pouvez répondre depuis votre espace cabinet.\n\nL'équipe Dental Pacific`
    });
  }

  audit.log(req, "message_repondu", { target: `thread:${thread.id}` });
  res.redirect(`/equipe/messages?fil=${thread.id}&ok=${encodeURIComponent("Réponse envoyée.")}`);
});

router.post("/equipe/messages/:id/statut", (req, res) => {
  const status = validate.oneOf(req.body.status, ["nouveau", "en_cours", "resolu"], "Le statut");
  run("UPDATE threads SET status = ?, updated_at = datetime('now') WHERE id = ?", status, Number(req.params.id));
  audit.log(req, "message_statut", { target: `thread:${req.params.id}`, detail: status });
  res.redirect(`/equipe/messages?fil=${Number(req.params.id)}`);
});

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

router.get("/equipe/stock", (req, res) => {
  const query = validate.str(req.query.q, { max: 60 });
  const like = `%${query}%`;
  const variants = query
    ? all(
        `SELECT v.*, p.name, p.ref FROM variants v JOIN products p ON p.id = v.product_id
          WHERE v.status = 'actif' AND (p.ref LIKE ? OR p.name LIKE ? OR v.sku LIKE ?)
          ORDER BY p.sort_order, p.ref`,
        like,
        like,
        like
      )
    : all(
        `SELECT v.*, p.name, p.ref FROM variants v JOIN products p ON p.id = v.product_id
          WHERE v.status = 'actif' ORDER BY p.sort_order, p.ref`
      );

  const movements = all(
    `SELECT sm.*, p.ref, v.sku,
            CASE WHEN u.id IS NULL THEN '' ELSE u.first_name || ' ' || u.last_name END AS author
       FROM stock_movements sm
       JOIN variants v ON v.id = sm.variant_id
       JOIN products p ON p.id = v.product_id
       LEFT JOIN users u ON u.id = sm.user_id
      ORDER BY sm.id DESC LIMIT 60`
  );

  res.send(
    views.stock(ctxOf(req, res), {
      variants,
      movements,
      query,
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

router.post("/equipe/stock/mouvement", (req, res) => {
  try {
    const variantId = validate.int(req.body.variant_id, { label: "Référence" });
    const rawDelta = validate.int(req.body.delta, { min: -9999, max: 9999, label: "Quantité" });
    const reason = validate.oneOf(req.body.reason, ["reception", "inventaire", "casse", "retour"], "Le motif");

    // Casse et rebut sortent du stock même si la quantité est saisie positive.
    const delta = reason === "casse" ? -Math.abs(rawDelta) : rawDelta;
    if (delta === 0) throw new validate.ValidationError("La quantité ne peut pas être nulle.");

    const next = shop.moveStock({ variantId, delta, reason, userId: req.user.id });
    audit.log(req, "stock_mouvement", { target: `variant:${variantId}`, detail: `${delta} (${reason})` });
    res.redirect(`/equipe/stock?ok=${encodeURIComponent(`Stock mis à jour : ${next} pièce(s).`)}`);
  } catch (error) {
    res.redirect(`/equipe/stock?err=${encodeURIComponent(error.message)}`);
  }
});

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

router.get("/equipe/clients", (req, res) => {
  const query = validate.str(req.query.q, { max: 60 });
  const like = `%${query}%`;
  const filter = query ? "AND (u.company LIKE ? OR u.email LIKE ? OR u.last_name LIKE ?)" : "";
  const params = query ? [like, like, like] : [];

  const customers = all(
    `SELECT u.*,
            (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count,
            (SELECT COALESCE(SUM(o.total_cents), 0) FROM orders o
              WHERE o.user_id = u.id AND o.status != 'annulee') AS revenue
       FROM users u
      WHERE u.role = 'client' AND u.deleted_at IS NULL ${filter}
      ORDER BY u.status = 'actif', u.created_at DESC`,
    ...params
  );

  res.send(
    views.clients(ctxOf(req, res), {
      customers,
      query,
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.post("/equipe/clients/:id/valider", (req, res) => {
  const id = Number(req.params.id);
  const user = get("SELECT * FROM users WHERE id = ? AND role = 'client'", id);
  if (!user) return res.redirect("/equipe/clients");

  run(
    "UPDATE users SET status = 'actif', pro_verified_at = datetime('now'), pro_verified_by = ? WHERE id = ?",
    req.user.id,
    id
  );
  audit.log(req, "client_valide", { target: user.email });

  mailer.send({
    to: user.email,
    subject: "Votre compte professionnel est validé",
    text: `Bonjour,\n\nVotre compte professionnel Dental Pacific a été validé. Vous pouvez commander dès maintenant.\n\nL'équipe Dental Pacific`
  });

  res.redirect(`/equipe/clients?ok=${encodeURIComponent("Compte validé et client notifié.")}`);
});

module.exports = router;
