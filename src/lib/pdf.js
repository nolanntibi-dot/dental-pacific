"use strict";

const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const config = require("../config");
const { euros } = require("./money");
const { paymentMethodLabel } = require("./payments");

const NAVY = "#0c1e42";
const SLATE = "#64645c";
const LINE = "#e6e4dc";
const GOLD = "#b8963e";

const INVOICE_DIR = path.join(config.ROOT, "data", "invoices");

function frDate(value) {
  const date = value ? new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z")) : new Date();
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

/**
 * Génère la facture PDF d'une commande et renvoie le chemin du fichier.
 * `order.items` doit être fourni.
 */
function buildInvoice({ invoice, order, items, customer, originalInvoice, reason }) {
  fs.mkdirSync(INVOICE_DIR, { recursive: true });
  const file = path.join(INVOICE_DIR, `${invoice.number}.pdf`);
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  const stream = fs.createWriteStream(file);
  doc.pipe(stream);

  const co = config.company;
  const isCredit = invoice.kind === "avoir";
  const sign = isCredit ? -1 : 1;
  const pageWidth = doc.page.width - 96;

  // --- en-tête -------------------------------------------------------------
  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(20).text(co.name, 48, 48);
  doc.font("Helvetica").fontSize(9).fillColor(SLATE);
  doc.text(co.legalName, 48, 74);
  doc.text(`${co.address} — ${co.postalCode} ${co.city}, ${co.country}`);
  doc.text(`${co.email} · ${co.phone}`);
  doc.text(`${co.siret} · TVA ${co.vatNumber}`);

  doc.font("Helvetica-Bold").fontSize(16).fillColor(NAVY);
  doc.text(isCredit ? "AVOIR" : "FACTURE", 340, 48, { width: 206, align: "right" });
  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  doc.text(`N° ${invoice.number}`, 340, 70, { width: 206, align: "right" });
  doc.text(`Date : ${frDate(invoice.issued_at)}`, 340, 84, { width: 206, align: "right" });
  doc.text(`Commande : ${order.reference}`, 340, 98, { width: 206, align: "right" });
  if (invoice.due_at) {
    doc.text(`Échéance : ${frDate(invoice.due_at)}`, 340, 112, { width: 206, align: "right" });
  }
  if (isCredit && originalInvoice) {
    doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(9).text(
      `Annule et remplace la facture n° ${originalInvoice.number} du ${frDate(originalInvoice.issued_at)}`,
      340,
      invoice.due_at ? 126 : 112,
      { width: 206, align: "right" }
    );
    doc.font("Helvetica").fillColor(SLATE);
  }

  // --- client --------------------------------------------------------------
  let y = 150;
  doc.moveTo(48, y).lineTo(48 + pageWidth, y).strokeColor(LINE).lineWidth(1).stroke();
  y += 18;

  const billing = safeJson(order.billing_json);
  const shipping = safeJson(order.shipping_json);

  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(9).text("FACTURÉ À", 48, y);
  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  doc.text(order.customer_company || order.customer_name, 48, y + 14, { width: 230 });
  if (order.customer_company && order.customer_name) doc.text(order.customer_name, { width: 230 });
  if (billing.line1) doc.text(billing.line1, { width: 230 });
  if (billing.line2) doc.text(billing.line2, { width: 230 });
  if (billing.postal_code) doc.text(`${billing.postal_code} ${billing.city || ""}`, { width: 230 });
  doc.text(order.customer_email, { width: 230 });
  if (customer?.siret) doc.text(`SIRET : ${customer.siret}`, { width: 230 });
  if (order.customer_rpps) doc.text(`RPPS/ADELI : ${order.customer_rpps}`, { width: 230 });

  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(9).text("LIVRÉ À", 310, y);
  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  doc.text(shipping.recipient || order.customer_name, 310, y + 14, { width: 236 });
  if (shipping.line1) doc.text(shipping.line1, { width: 236 });
  if (shipping.line2) doc.text(shipping.line2, { width: 236 });
  if (shipping.postal_code) doc.text(`${shipping.postal_code} ${shipping.city || ""}`, { width: 236 });
  if (shipping.country) doc.text(shipping.country, { width: 236 });

  // --- lignes --------------------------------------------------------------
  y = Math.max(doc.y, y + 110) + 18;
  const cols = { ref: 48, name: 130, qty: 350, unit: 400, total: 480 };
  doc.rect(48, y - 6, pageWidth, 22).fill(NAVY);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9);
  doc.text("RÉF.", cols.ref + 6, y);
  doc.text("DÉSIGNATION", cols.name, y);
  doc.text("QTÉ", cols.qty, y, { width: 40, align: "right" });
  doc.text("P.U. HT", cols.unit, y, { width: 60, align: "right" });
  doc.text("TOTAL HT", cols.total, y, { width: 60, align: "right" });
  y += 26;

  doc.font("Helvetica").fontSize(9).fillColor(NAVY);
  for (const item of items) {
    if (y > 690) {
      doc.addPage();
      y = 60;
    }
    const label = item.variant_label && item.variant_label !== "Standard"
      ? `${item.name} — ${item.variant_label}`
      : item.name;
    doc.fillColor(SLATE).text(item.ref, cols.ref + 6, y, { width: 78 });
    doc.fillColor(NAVY).text(label, cols.name, y, { width: 210 });
    doc.text(String(item.qty), cols.qty, y, { width: 40, align: "right" });
    doc.text(euros(item.unit_cents), cols.unit, y, { width: 60, align: "right" });
    doc.text(euros(item.total_cents * sign), cols.total, y, { width: 60, align: "right" });
    y = Math.max(y + 16, doc.y + 4);
    doc.moveTo(48, y - 4).lineTo(48 + pageWidth, y - 4).strokeColor(LINE).stroke();
  }

  // --- totaux --------------------------------------------------------------
  y += 12;
  if (y > 640) {
    doc.addPage();
    y = 60;
  }
  const rightX = 330;
  const rows = [
    ["Total HT", euros(order.subtotal_cents * sign)],
    order.discount_cents ? ["Remise cabinet", euros(-order.discount_cents * sign)] : null,
    ["Livraison HT", euros(order.shipping_cents * sign)],
    [`TVA ${Math.round(config.company.vatRate * 100)} %`, euros(order.vat_cents * sign)]
  ].filter(Boolean);

  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  for (const [label, value] of rows) {
    doc.text(label, rightX, y, { width: 130, align: "right" });
    doc.text(value, rightX + 140, y, { width: 76, align: "right" });
    y += 16;
  }
  doc.rect(rightX, y + 2, 216, 26).fill(NAVY);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(11);
  doc.text(isCredit ? "TOTAL À CRÉDITER" : "TOTAL TTC", rightX + 8, y + 10, { width: 122, align: "left" });
  doc.text(euros(order.total_cents * sign), rightX + 130, y + 10, { width: 78, align: "right" });
  y += 44;

  // --- mentions légales ----------------------------------------------------
  doc.font("Helvetica").fontSize(8).fillColor(SLATE);

  if (isCredit) {
    doc.text(
      `Avoir annulant intégralement la facture n° ${originalInvoice ? originalInvoice.number : "—"}` +
        `${reason ? ` — motif : ${reason}` : ""}.`,
      48,
      y,
      { width: pageWidth }
    );
  } else {
    const paymentLabel = paymentMethodLabel(order.payment_method);
    doc.text(`Règlement : ${paymentLabel}. Statut : ${order.payment_status}.`, 48, y, { width: pageWidth });
    doc.moveDown(0.4);
    doc.text(
      "En cas de retard de paiement, application de pénalités au taux de trois fois le taux d'intérêt légal " +
        "et d'une indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du code de commerce). " +
        "Escompte pour paiement anticipé : néant.",
      { width: pageWidth }
    );
  }
  doc.moveDown(0.4);
  doc.text(
    "Produits réservés aux professionnels de santé. Dispositifs médicaux marqués CE — lire attentivement la notice " +
      "avant utilisation.",
    { width: pageWidth }
  );
  doc.moveDown(0.4);
  doc.fillColor(GOLD).text(
    `${co.legalName} — capital ${co.capital} — ${co.rcs} — TVA intracommunautaire ${co.vatNumber}`,
    { width: pageWidth }
  );

  doc.end();
  return new Promise((resolve, reject) => {
    stream.on("finish", () => resolve(file));
    stream.on("error", reject);
  });
}

/**
 * Bon de livraison : document opérationnel pour l'équipe qui prépare le
 * colis. Pas de prix (ce n'est pas la facture), une colonne à cocher pour la
 * vérification physique des références. Généré à la volée, jamais persisté :
 * contrairement à la facture, ce n'est pas une pièce comptable numérotée.
 */
function buildPackingSlip({ order, items }) {
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  const co = config.company;
  const pageWidth = doc.page.width - 96;
  const shipping = safeJson(order.shipping_json);

  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(20).text(co.name, 48, 48);
  doc.font("Helvetica").fontSize(9).fillColor(SLATE);
  doc.text(`${co.address} — ${co.postalCode} ${co.city}`, 48, 74);
  doc.text(`${co.email} · ${co.phone}`);

  doc.font("Helvetica-Bold").fontSize(16).fillColor(NAVY);
  doc.text("BON DE LIVRAISON", 300, 48, { width: 246, align: "right" });
  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  doc.text(`Commande ${order.reference}`, 300, 72, { width: 246, align: "right" });
  doc.text(`Préparé le ${frDate()}`, 300, 86, { width: 246, align: "right" });
  if (order.carrier) doc.text(`Transporteur : ${order.carrier}`, 300, 100, { width: 246, align: "right" });

  let y = 140;
  doc.moveTo(48, y).lineTo(48 + pageWidth, y).strokeColor(LINE).lineWidth(1).stroke();
  y += 18;

  doc.fillColor(NAVY).font("Helvetica-Bold").fontSize(9).text("LIVRER À", 48, y);
  doc.font("Helvetica").fontSize(11).fillColor(NAVY);
  doc.text(shipping.recipient || order.customer_name, 48, y + 16, { width: 320 });
  doc.font("Helvetica").fontSize(10).fillColor(SLATE);
  if (shipping.line1) doc.text(shipping.line1, { width: 320 });
  if (shipping.line2) doc.text(shipping.line2, { width: 320 });
  if (shipping.postal_code) doc.text(`${shipping.postal_code} ${shipping.city || ""}`, { width: 320 });
  if (shipping.country) doc.text(shipping.country, { width: 320 });
  if (order.customer_phone) doc.text(`Tél. ${order.customer_phone}`, { width: 320 });

  y = Math.max(doc.y, y + 100) + 20;
  const cols = { check: 48, ref: 90, name: 180, qty: 500 };
  doc.rect(48, y - 6, pageWidth, 22).fill(NAVY);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9);
  doc.text("", cols.check + 6, y);
  doc.text("RÉF.", cols.ref, y);
  doc.text("DÉSIGNATION", cols.name, y);
  doc.text("QTÉ", cols.qty, y, { width: 46, align: "right" });
  y += 26;

  doc.font("Helvetica").fontSize(10).fillColor(NAVY);
  for (const item of items) {
    if (y > 700) {
      doc.addPage();
      y = 60;
    }
    doc.rect(cols.check + 4, y - 2, 14, 14).strokeColor(SLATE).lineWidth(1).stroke();
    doc.fillColor(SLATE).fontSize(9).text(item.ref, cols.ref, y, { width: 84 });
    const label = item.variant_label && item.variant_label !== "Standard"
      ? `${item.name} — ${item.variant_label}`
      : item.name;
    doc.fillColor(NAVY).fontSize(10).text(label, cols.name, y, { width: 300 });
    doc.text(String(item.qty), cols.qty, y, { width: 46, align: "right" });
    y = Math.max(y + 20, doc.y + 6);
    doc.moveTo(48, y - 6).lineTo(48 + pageWidth, y - 6).strokeColor(LINE).stroke();
  }

  y += 30;
  if (y > 680) {
    doc.addPage();
    y = 60;
  }
  doc.font("Helvetica").fontSize(9).fillColor(SLATE);
  doc.text(`Total : ${items.reduce((n, i) => n + i.qty, 0)} article(s) sur ${items.length} référence(s).`, 48, y, {
    width: pageWidth
  });
  y += 40;
  doc.text("Préparé par : _______________________        Vérifié par : _______________________", 48, y);
  y += 30;
  if (order.customer_note) {
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text("Note client :", 48, y);
    doc.font("Helvetica").fontSize(9).fillColor(SLATE).text(order.customer_note, 48, y + 14, { width: pageWidth });
  }

  doc.end();
  return doc;
}

function safeJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

module.exports = { buildInvoice, buildPackingSlip, INVOICE_DIR };
