"use strict";

/**
 * Toute la monnaie circule en centimes entiers. Les conversions en flottant
 * ne servent qu'à l'affichage.
 */

const formatter = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

function euros(cents) {
  return formatter.format((Number(cents) || 0) / 100);
}

function toCents(value) {
  return Math.round(Number(value) * 100);
}

/** Remise en pourcentage appliquée à un montant HT, arrondie au centime. */
function applyDiscount(cents, rate) {
  const r = Number(rate) || 0;
  if (r <= 0) return 0;
  return Math.round(cents * Math.min(r, 0.9));
}

function vatOf(cents, rate) {
  return Math.round(cents * (Number(rate) || 0));
}

/**
 * Calcule le total d'une commande à partir des lignes.
 * lines: [{ unit_cents, qty, vat_rate }]
 */
function totals(lines, { discountRate = 0, shippingCents = 0, shippingVatRate = 0.2 } = {}) {
  let subtotal = 0;
  for (const line of lines) subtotal += line.unit_cents * line.qty;

  const discount = applyDiscount(subtotal, discountRate);
  const netHt = subtotal - discount;

  let vat = 0;
  for (const line of lines) {
    const lineHt = line.unit_cents * line.qty;
    const share = subtotal > 0 ? lineHt / subtotal : 0;
    const lineNet = lineHt - Math.round(discount * share);
    vat += vatOf(lineNet, line.vat_rate ?? 0.2);
  }
  vat += vatOf(shippingCents, shippingVatRate);

  return {
    subtotalCents: subtotal,
    discountCents: discount,
    netHtCents: netHt,
    shippingCents,
    vatCents: vat,
    totalCents: netHt + shippingCents + vat
  };
}

module.exports = { euros, toCents, applyDiscount, vatOf, totals };
