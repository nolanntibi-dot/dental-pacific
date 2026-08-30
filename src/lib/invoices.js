"use strict";

const path = require("path");
const { get, run } = require("../db");
const shop = require("./shop");
const payments = require("./payments");
const { buildInvoice, INVOICE_DIR } = require("./pdf");

/**
 * Crée la facture d'une commande (numérotation séquentielle, PDF sur disque).
 * Idempotent : si une facture existe déjà pour la commande, elle est renvoyée.
 */
async function issueInvoice(order, { customer = null } = {}) {
  const existing = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'facture'", order.id);
  if (existing) return existing;

  const number = shop.nextInvoiceNumber();
  const dueDays = payments.dueDaysForMethod(order.payment_method);

  run(
    `INSERT INTO invoices (number, order_id, kind, total_cents, due_at, paid_at)
     VALUES (?, ?, 'facture', ?, ${dueDays ? `datetime('now', '+${dueDays} days')` : "NULL"}, ?)`,
    number,
    order.id,
    order.total_cents,
    order.payment_status === "payee" ? new Date().toISOString().slice(0, 19).replace("T", " ") : null
  );

  const invoice = get("SELECT * FROM invoices WHERE number = ?", number);
  const items = shop.orderItems(order.id);
  const resolvedCustomer =
    customer || (order.user_id ? get("SELECT * FROM users WHERE id = ?", order.user_id) : null);

  const file = await buildInvoice({ invoice, order, items, customer: resolvedCustomer });
  run("UPDATE invoices SET pdf_path = ? WHERE id = ?", path.basename(file), invoice.id);

  shop.addOrderEvent(order.id, "Facture émise", number);
  return get("SELECT * FROM invoices WHERE id = ?", invoice.id);
}

/**
 * Émet l'avoir annulant la facture d'une commande (annulation ou
 * remboursement) : numérotation propre et continue, PDF distinct, jamais de
 * modification de la facture d'origine. Sans effet si aucune facture n'a
 * été émise, ou si l'avoir existe déjà (idempotent, comme issueInvoice).
 */
async function issueCreditNote(order, { reason = "", authorId = null } = {}) {
  const originalInvoice = get(
    "SELECT * FROM invoices WHERE order_id = ? AND kind = 'facture'",
    order.id
  );
  if (!originalInvoice) return null;

  const existing = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'avoir'", order.id);
  if (existing) return existing;

  const number = shop.nextAvoirNumber();

  run(
    `INSERT INTO invoices (number, order_id, kind, total_cents, due_at, paid_at)
     VALUES (?, ?, 'avoir', ?, NULL, NULL)`,
    number,
    order.id,
    -order.total_cents
  );

  const invoice = get("SELECT * FROM invoices WHERE number = ?", number);
  const items = shop.orderItems(order.id);
  const customer = order.user_id ? get("SELECT * FROM users WHERE id = ?", order.user_id) : null;

  const file = await buildInvoice({ invoice, order, items, customer, originalInvoice, reason });
  run("UPDATE invoices SET pdf_path = ? WHERE id = ?", path.basename(file), invoice.id);

  shop.addOrderEvent(order.id, "Avoir émis", `${number} — annule ${originalInvoice.number}`, authorId);
  return get("SELECT * FROM invoices WHERE id = ?", invoice.id);
}

function invoicePath(invoice) {
  return path.join(INVOICE_DIR, invoice.pdf_path || `${invoice.number}.pdf`);
}

function markInvoicePaid(invoiceId) {
  run("UPDATE invoices SET paid_at = datetime('now') WHERE id = ? AND paid_at IS NULL", invoiceId);
}

module.exports = { issueInvoice, issueCreditNote, invoicePath, markInvoicePaid };
