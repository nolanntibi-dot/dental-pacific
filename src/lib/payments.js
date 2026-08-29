"use strict";

/**
 * Source unique des délais de règlement accordables à un compte cabinet.
 * Ajouter une entrée ici suffit à la faire apparaître dans les réglages
 * utilisateur, au tunnel de commande, sur la facture et dans les exports —
 * aucun autre fichier n'a de liste séparée à tenir à jour.
 */
const PAYMENT_TERMS = [
  { value: "immediat", label: "Comptant", days: 0 },
  { value: "10j", label: "10 jours", days: 10 },
  { value: "30j", label: "30 jours", days: 30 }
];

const PAYMENT_TERMS_VALUES = PAYMENT_TERMS.map((t) => t.value);

/**
 * Moyens de paiement proposés au tunnel de commande. `carte`, `virement` et
 * `cheque` sont ouverts à tout client. Les délais de `PAYMENT_TERMS` autres
 * que `immediat` (10j, 30j…) ne s'ajoutent que pour les comptes cabinet
 * auxquels ce délai a été accordé (voir routes/checkout.js).
 */
const PAYMENT_METHODS = {
  carte: { label: "Carte bancaire", description: "Paiement immédiat, encaissement à l'expédition." },
  virement: { label: "Virement bancaire", description: "Coordonnées bancaires envoyées avec la confirmation." },
  cheque: { label: "Chèque", description: "À l'ordre de Dental Pacific SAS, à réception de la facture." },
  ...Object.fromEntries(
    PAYMENT_TERMS.filter((t) => t.value !== "immediat").map((t) => [
      t.value,
      { label: `Virement à ${t.label}`, description: "Réservé aux comptes cabinet auxquels ce délai a été accordé." }
    ])
  )
};

function paymentTermsLabel(value) {
  return PAYMENT_TERMS.find((t) => t.value === value)?.label || "Comptant";
}

function paymentMethodLabel(value) {
  return PAYMENT_METHODS[value]?.label || value;
}

/** Délai de règlement (jours) induit par le moyen de paiement choisi au tunnel. */
function dueDaysForMethod(method) {
  return PAYMENT_TERMS.find((t) => t.value === method)?.days || 0;
}

/** Statut de paiement à l'enregistrement de la commande selon le moyen choisi. */
function initialPaymentStatus(method) {
  return dueDaysForMethod(method) > 0 ? "a_terme" : "en_attente";
}

module.exports = {
  PAYMENT_TERMS,
  PAYMENT_TERMS_VALUES,
  PAYMENT_METHODS,
  paymentTermsLabel,
  paymentMethodLabel,
  dueDaysForMethod,
  initialPaymentStatus
};
