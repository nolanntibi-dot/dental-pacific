"use strict";

/** Validation d'entrée : tout ce qui vient du client passe par ici. */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const COMBINING_MARKS = /[\u0300-\u036F]/g;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
    this.status = 400;
  }
}

function str(value, { max = 500, trim = true } = {}) {
  let out = value === undefined || value === null ? "" : String(value);
  if (trim) out = out.trim();
  out = out.replace(CONTROL_CHARS, "");
  return out.slice(0, max);
}

function required(value, label) {
  const out = str(value);
  if (!out) throw new ValidationError(`${label} est obligatoire.`);
  return out;
}

function email(value) {
  const out = str(value, { max: 254 }).toLowerCase();
  if (!EMAIL_RE.test(out)) throw new ValidationError("Adresse e-mail invalide.");
  return out;
}

function int(value, { min = -Infinity, max = Infinity, label = "Valeur" } = {}) {
  const n = Number.parseInt(String(value ?? "").replace(/\s/g, ""), 10);
  if (!Number.isFinite(n)) throw new ValidationError(`${label} doit être un nombre entier.`);
  if (n < min || n > max) throw new ValidationError(`${label} doit être compris entre ${min} et ${max}.`);
  return n;
}

/** Convertit « 38,50 » ou « 38.5 » en centimes entiers. */
function priceToCents(value, { label = "Prix" } = {}) {
  const raw = String(value ?? "")
    .replace(/[\s€]/g, "")
    .replace(",", ".");
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${label} invalide.`);
  if (n > 1000000) throw new ValidationError(`${label} trop élevé.`);
  return Math.round(n * 100);
}

function oneOf(value, allowed, label = "Valeur") {
  const out = str(value);
  if (!allowed.includes(out)) throw new ValidationError(`${label} invalide.`);
  return out;
}

function bool(value) {
  return value === true || value === "1" || value === "on" || value === "true";
}

function postalCode(value) {
  const out = str(value, { max: 12 });
  if (!/^[0-9A-Z\- ]{4,10}$/i.test(out)) throw new ValidationError("Code postal invalide.");
  return out;
}

function phone(value, { optional = true } = {}) {
  const out = str(value, { max: 30 });
  if (!out) {
    if (optional) return "";
    throw new ValidationError("Téléphone obligatoire.");
  }
  if (!/^[0-9+().\-\s]{6,30}$/.test(out)) throw new ValidationError("Numéro de téléphone invalide.");
  return out;
}

/** SIRET : 14 chiffres, contrôle de Luhn. Vide accepté si `optional`. */
function siret(value, { optional = true } = {}) {
  const out = str(value, { max: 20 }).replace(/\s/g, "");
  if (!out) {
    if (optional) return "";
    throw new ValidationError("SIRET obligatoire.");
  }
  if (!/^\d{14}$/.test(out)) throw new ValidationError("Le SIRET doit comporter 14 chiffres.");
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    let digit = Number(out[13 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  if (sum % 10 !== 0) throw new ValidationError("SIRET invalide (clé de contrôle incorrecte).");
  return out;
}

/** RPPS (11 chiffres) ou ADELI (9 chiffres). */
function rpps(value, { optional = true } = {}) {
  const out = str(value, { max: 20 }).replace(/\s/g, "");
  if (!out) {
    if (optional) return "";
    throw new ValidationError("Numéro RPPS ou ADELI obligatoire.");
  }
  if (!/^\d{9}$|^\d{11}$/.test(out)) {
    throw new ValidationError("Le numéro RPPS (11 chiffres) ou ADELI (9 chiffres) est invalide.");
  }
  return out;
}

function slug(value, fallback = "") {
  const base = str(value, { max: 120 }) || fallback;
  return base
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

module.exports = {
  ValidationError,
  str,
  required,
  email,
  int,
  priceToCents,
  oneOf,
  bool,
  postalCode,
  phone,
  siret,
  rpps,
  slug
};
