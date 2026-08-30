"use strict";

const crypto = require("crypto");
const { all, get, run, tx, getSetting } = require("../db");
const money = require("./money");
const payments = require("./payments");
const { ValidationError } = require("./validate");

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

const PRODUCT_SELECT = `
  SELECT p.*,
         f.label AS family_label,
         f.num   AS family_num,
         (SELECT COUNT(*) FROM variants v WHERE v.product_id = p.id AND v.status = 'actif') AS variant_count,
         (SELECT MIN(v.price_cents) FROM variants v WHERE v.product_id = p.id AND v.status = 'actif') AS min_price_cents,
         (SELECT COALESCE(SUM(v.stock - v.reserved), 0) FROM variants v WHERE v.product_id = p.id AND v.status = 'actif') AS available
    FROM products p
    LEFT JOIN families f ON f.key = p.family_key`;

function listFamilies() {
  return all(`
    SELECT f.*, (SELECT COUNT(*) FROM products p WHERE p.family_key = f.key AND p.status = 'actif') AS product_count
      FROM families f ORDER BY f.sort_order, f.label`);
}

function listProducts({ family = "", query = "", includeDrafts = false } = {}) {
  const clauses = [];
  const params = [];
  if (!includeDrafts) clauses.push("p.status = 'actif'");
  if (family && family !== "all") {
    clauses.push("p.family_key = ?");
    params.push(family);
  }
  if (query) {
    clauses.push("(p.name LIKE ? OR p.ref LIKE ? OR p.summary LIKE ? OR p.description LIKE ?)");
    const like = `%${query}%`;
    params.push(like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return all(`${PRODUCT_SELECT} ${where} ORDER BY p.sort_order, p.ref`, ...params);
}

function findProductBySlug(slug) {
  return get(`${PRODUCT_SELECT} WHERE p.slug = ?`, slug);
}

function findProductById(id) {
  return get(`${PRODUCT_SELECT} WHERE p.id = ?`, id);
}

function variantsOf(productId, { includeArchived = false } = {}) {
  const where = includeArchived ? "" : "AND status = 'actif'";
  return all(
    `SELECT * FROM variants WHERE product_id = ? ${where} ORDER BY is_default DESC, label`,
    productId
  );
}

function defaultVariant(productId) {
  return get(
    "SELECT * FROM variants WHERE product_id = ? AND status = 'actif' ORDER BY is_default DESC, id LIMIT 1",
    productId
  );
}

function stockLabel(variant) {
  if (!variant) return { label: "Indisponible", tone: "out" };
  const available = variant.stock - variant.reserved;
  if (available <= 0) return { label: "Rupture — réapprovisionnement en cours", tone: "out" };
  if (available <= variant.stock_alert) return { label: `Dernières pièces (${available})`, tone: "low" };
  return { label: `En stock (${available})`, tone: "ok" };
}

// ---------------------------------------------------------------------------
// Panier
// ---------------------------------------------------------------------------

function cartLines(cartId) {
  return all(
    `SELECT ci.id AS item_id, ci.qty, v.*, p.name, p.ref, p.slug, p.image, p.vat_rate
       FROM cart_items ci
       JOIN variants v ON v.id = ci.variant_id
       JOIN products p ON p.id = v.product_id
      WHERE ci.cart_id = ?
      ORDER BY ci.id`,
    cartId
  );
}

function cartSummary(cartId, user = null) {
  const lines = cartLines(cartId);
  const discountRate = user ? Number(user.discount_rate) || 0 : 0;
  const shippingCents = shippingFor(lines, discountRate);
  const computed = money.totals(
    lines.map((l) => ({ unit_cents: l.price_cents, qty: l.qty, vat_rate: l.vat_rate })),
    { discountRate, shippingCents }
  );
  return { lines, discountRate, ...computed };
}

function shippingFor(lines, discountRate = 0) {
  const subtotal = lines.reduce((sum, l) => sum + l.price_cents * l.qty, 0);
  const net = subtotal - money.applyDiscount(subtotal, discountRate);
  if (net === 0) return 0;
  const threshold = Number(getSetting("free_shipping_threshold_cents"));
  if (net >= threshold) return 0;
  return Number(getSetting("shipping_standard_cents"));
}

function addToCart(cartId, variantId, qty = 1) {
  const variant = get("SELECT * FROM variants WHERE id = ? AND status = 'actif'", variantId);
  if (!variant) throw new ValidationError("Référence introuvable.");

  const existing = get("SELECT * FROM cart_items WHERE cart_id = ? AND variant_id = ?", cartId, variantId);
  const nextQty = (existing ? existing.qty : 0) + qty;
  const available = variant.stock - variant.reserved;
  if (nextQty > Math.max(available, 0)) {
    throw new ValidationError(
      available > 0
        ? `Stock insuffisant : ${available} pièce(s) disponible(s) pour ${variant.sku}.`
        : `${variant.sku} est en rupture de stock.`
    );
  }
  if (nextQty > 999) throw new ValidationError("Quantité maximale atteinte pour cette référence.");

  run(
    `INSERT INTO cart_items (cart_id, variant_id, qty) VALUES (?, ?, ?)
     ON CONFLICT(cart_id, variant_id) DO UPDATE SET qty = excluded.qty`,
    cartId,
    variantId,
    nextQty
  );
  touchCart(cartId);
  return nextQty;
}

function setCartQty(cartId, variantId, qty) {
  if (qty <= 0) {
    run("DELETE FROM cart_items WHERE cart_id = ? AND variant_id = ?", cartId, variantId);
    touchCart(cartId);
    return 0;
  }
  const variant = get("SELECT * FROM variants WHERE id = ?", variantId);
  if (!variant) throw new ValidationError("Référence introuvable.");
  const available = Math.max(variant.stock - variant.reserved, 0);
  if (qty > available) throw new ValidationError(`Stock insuffisant : ${available} pièce(s) disponible(s).`);
  run(
    `INSERT INTO cart_items (cart_id, variant_id, qty) VALUES (?, ?, ?)
     ON CONFLICT(cart_id, variant_id) DO UPDATE SET qty = excluded.qty`,
    cartId,
    variantId,
    qty
  );
  touchCart(cartId);
  return qty;
}

function removeFromCart(cartId, variantId) {
  run("DELETE FROM cart_items WHERE cart_id = ? AND variant_id = ?", cartId, variantId);
  touchCart(cartId);
}

function clearCart(cartId) {
  run("DELETE FROM cart_items WHERE cart_id = ?", cartId);
  touchCart(cartId);
}

function touchCart(cartId) {
  run("UPDATE carts SET updated_at = datetime('now') WHERE id = ?", cartId);
}

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

/**
 * Enregistre un mouvement de stock et met à jour la quantité.
 * Toujours appelé dans une transaction pour rester cohérent.
 */
function moveStock({ variantId, delta, reason, orderId = null, userId = null, note = "" }) {
  const variant = get("SELECT * FROM variants WHERE id = ?", variantId);
  if (!variant) throw new ValidationError("Référence introuvable.");
  const next = variant.stock + delta;
  if (next < 0) throw new ValidationError(`Stock négatif interdit pour ${variant.sku}.`);
  run("UPDATE variants SET stock = ? WHERE id = ?", next, variantId);
  run(
    "INSERT INTO stock_movements (variant_id, delta, reason, order_id, user_id, note) VALUES (?, ?, ?, ?, ?, ?)",
    variantId,
    delta,
    reason,
    orderId,
    userId,
    note
  );
  return next;
}

function lowStockVariants() {
  return all(`
    SELECT v.*, p.name, p.ref, p.slug
      FROM variants v
      JOIN products p ON p.id = v.product_id
     WHERE v.status = 'actif' AND (v.stock - v.reserved) <= v.stock_alert
     ORDER BY (v.stock - v.reserved), p.ref`);
}

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

function nextOrderReference() {
  const prefix = getSetting("order_prefix") || "DP";
  const year = new Date().getFullYear();
  const row = get(
    "SELECT COUNT(*) AS n FROM orders WHERE reference LIKE ?",
    `${prefix}-${year}-%`
  );
  const seq = String((row ? row.n : 0) + 1).padStart(5, "0");
  return `${prefix}-${year}-${seq}`;
}

/**
 * Numéro de pièce comptable suivant pour un préfixe donné (facture ou avoir),
 * chacun sa série continue et sans trou par année civile. Basé sur le plus
 * grand numéro déjà attribué (pas un COUNT) : une pièce supprimée ou un
 * avoir dans une série séparée ne fait jamais reculer ni sauter la suite.
 */
function nextDocumentNumber(prefix) {
  const year = new Date().getFullYear();
  const like = `${prefix}-${year}-%`;
  const row = get(
    "SELECT MAX(CAST(substr(number, -5) AS INTEGER)) AS maxSeq FROM invoices WHERE number LIKE ?",
    like
  );
  const seq = String((row && row.maxSeq ? row.maxSeq : 0) + 1).padStart(5, "0");
  return `${prefix}-${year}-${seq}`;
}

function nextInvoiceNumber() {
  return nextDocumentNumber(getSetting("invoice_prefix") || "FA");
}

function nextAvoirNumber() {
  return nextDocumentNumber(getSetting("avoir_prefix") || "AV");
}

/**
 * Transforme un panier en commande : fige les prix, décrémente le stock,
 * journalise le mouvement. Atomique — en cas d'erreur rien n'est écrit.
 */
function createOrderFromCart({ cart, user, customer, shipping, billing, paymentMethod, note }) {
  return tx(() => {
    const lines = cartLines(cart.id);
    if (!lines.length) throw new ValidationError("Votre panier est vide.");

    // Re-vérification du stock à l'intérieur de la transaction : le panier a
    // pu rester ouvert pendant qu'une autre commande passait.
    for (const line of lines) {
      const fresh = get("SELECT stock, reserved, sku FROM variants WHERE id = ?", line.id);
      if (!fresh || fresh.stock - fresh.reserved < line.qty) {
        throw new ValidationError(
          `Stock insuffisant pour ${line.ref} — ajustez votre panier avant de valider.`
        );
      }
    }

    const discountRate = user ? Number(user.discount_rate) || 0 : 0;
    const shippingCents = shippingFor(lines, discountRate);
    const computed = money.totals(
      lines.map((l) => ({ unit_cents: l.price_cents, qty: l.qty, vat_rate: l.vat_rate })),
      { discountRate, shippingCents }
    );

    const reference = nextOrderReference();
    const payStatus = payments.initialPaymentStatus(paymentMethod);

    run(
      `INSERT INTO orders
         (reference, user_id, status, payment_status, payment_method,
          subtotal_cents, discount_cents, shipping_cents, vat_cents, total_cents,
          customer_email, customer_name, customer_company, customer_phone, customer_rpps,
          shipping_json, billing_json, customer_note, stock_committed)
       VALUES (?, ?, 'en_attente', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      reference,
      user ? user.id : null,
      payStatus,
      paymentMethod,
      computed.subtotalCents,
      computed.discountCents,
      shippingCents,
      computed.vatCents,
      computed.totalCents,
      customer.email,
      customer.name,
      customer.company,
      customer.phone,
      customer.rpps,
      JSON.stringify(shipping),
      JSON.stringify(billing),
      note || ""
    );

    const order = get("SELECT * FROM orders WHERE reference = ?", reference);

    for (const line of lines) {
      run(
        `INSERT INTO order_items
           (order_id, variant_id, ref, sku, name, variant_label, unit_cents, qty, vat_rate, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        order.id,
        line.id,
        line.ref,
        line.sku,
        line.name,
        line.label,
        line.price_cents,
        line.qty,
        line.vat_rate,
        line.price_cents * line.qty
      );
      moveStock({
        variantId: line.id,
        delta: -line.qty,
        reason: "commande",
        orderId: order.id,
        userId: user ? user.id : null,
        note: reference
      });
    }

    run("DELETE FROM cart_items WHERE cart_id = ?", cart.id);
    addOrderEvent(order.id, "Commande enregistrée", `${lines.length} ligne(s) — ${money.euros(computed.totalCents)}`, user ? user.id : null);
    return get("SELECT * FROM orders WHERE id = ?", order.id);
  });
}

function addOrderEvent(orderId, label, detail = "", authorId = null) {
  run(
    "INSERT INTO order_events (order_id, label, detail, author_id) VALUES (?, ?, ?, ?)",
    orderId,
    label,
    detail,
    authorId
  );
  run("UPDATE orders SET updated_at = datetime('now') WHERE id = ?", orderId);
}

function orderItems(orderId) {
  return all("SELECT * FROM order_items WHERE order_id = ? ORDER BY id", orderId);
}

function orderEvents(orderId) {
  return all(
    `SELECT e.*, u.first_name, u.last_name
       FROM order_events e LEFT JOIN users u ON u.id = e.author_id
      WHERE e.order_id = ? ORDER BY e.id DESC`,
    orderId
  );
}

function findOrderByReference(reference) {
  return get("SELECT * FROM orders WHERE reference = ?", reference);
}

/** Remet le stock en cas d'annulation, une seule fois (stock_committed). */
function releaseOrderStock(order, userId = null) {
  if (!order.stock_committed) return;
  tx(() => {
    for (const item of orderItems(order.id)) {
      if (!item.variant_id) continue;
      moveStock({
        variantId: item.variant_id,
        delta: item.qty,
        reason: "annulation",
        orderId: order.id,
        userId,
        note: order.reference
      });
    }
    run("UPDATE orders SET stock_committed = 0 WHERE id = ?", order.id);
  });
}

// ---------------------------------------------------------------------------
// Paiement
// ---------------------------------------------------------------------------

/**
 * Fournisseur de paiement. `simulation` valide localement (aucun flux
 * bancaire) ; l'adaptateur Stripe est prêt à recevoir les clés réelles.
 */
function processPayment({ order, provider }) {
  if (provider === "stripe") {
    throw new Error(
      "Fournisseur Stripe sélectionné mais non branché : ajoutez la dépendance stripe et complétez lib/shop.js."
    );
  }
  const reference = `SIM-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  return { ok: true, reference, provider: "simulation" };
}

module.exports = {
  listFamilies,
  listProducts,
  findProductBySlug,
  findProductById,
  variantsOf,
  defaultVariant,
  stockLabel,
  cartLines,
  cartSummary,
  shippingFor,
  addToCart,
  setCartQty,
  removeFromCart,
  clearCart,
  moveStock,
  lowStockVariants,
  nextOrderReference,
  nextInvoiceNumber,
  nextAvoirNumber,
  createOrderFromCart,
  addOrderEvent,
  orderItems,
  orderEvents,
  findOrderByReference,
  releaseOrderStock,
  processPayment
};
