"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");

/** Chargeur .env minimal (évite une dépendance externe). */
function loadEnvFile() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (/^".*"$/.test(value) || /^'.*'$/.test(value)) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
loadEnvFile();

const env = process.env.NODE_ENV || "development";
const isProd = env === "production";

/**
 * En production le secret est obligatoire : sans lui toutes les sessions
 * seraient signées avec une clé connue. En dev on en génère un persistant
 * dans data/ pour ne pas invalider les sessions à chaque redémarrage.
 */
function resolveSessionSecret() {
  const fromEnv = (process.env.SESSION_SECRET || "").trim();
  if (fromEnv.length >= 32) return fromEnv;
  if (isProd) {
    throw new Error(
      "SESSION_SECRET manquant ou trop court (32 caractères minimum) — refus de démarrer en production."
    );
  }
  const devFile = path.join(ROOT, "data", ".dev-session-secret");
  fs.mkdirSync(path.dirname(devFile), { recursive: true });
  if (fs.existsSync(devFile)) return fs.readFileSync(devFile, "utf8").trim();
  const generated = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(devFile, generated, { mode: 0o600 });
  return generated;
}

// Les assets statiques sont mis en cache longuement par le navigateur
// (voir server.js). Ce jeton, propre à chaque démarrage du serveur, est
// ajouté en suffixe de leurs URL : à chaque déploiement le lien change,
// ce qui force le navigateur à retélécharger plutôt que de servir une
// version périmée depuis son cache.
const assetVersion = crypto.randomBytes(4).toString("hex");

module.exports = {
  ROOT,
  env,
  isProd,
  assetVersion,
  port: Number(process.env.PORT || 3000),
  sessionSecret: resolveSessionSecret(),
  secureCookies: String(process.env.SECURE_COOKIES || "").toLowerCase() === "true" || isProd,
  sessionTtlMs: 1000 * 60 * 60 * 12,
  // En test, une base dédiée évite que `npm run check` ne mute — et ne finisse
  // par invalider — les données de démonstration de l'environnement de dev.
  dbFile: path.join(ROOT, "data", env === "test" ? "dental-pacific.test.db" : "dental-pacific.db"),
  mailDir: path.join(ROOT, "data", "mail"),
  uploadDir: path.join(ROOT, "public", "uploads"),
  bootstrapAdmin: {
    email: process.env.BOOTSTRAP_ADMIN_EMAIL || "direction@dental-pacific.fr",
    password: process.env.BOOTSTRAP_ADMIN_PASSWORD || ""
  },
  payment: {
    provider: (process.env.PAYMENT_PROVIDER || "simulation").toLowerCase(),
    stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
    stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || ""
  },
  smtp: {
    host: process.env.SMTP_HOST || "",
    port: Number(process.env.SMTP_PORT || 0),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.MAIL_FROM || "Dental Pacific <ne-pas-repondre@dental-pacific.fr>"
  },
  company: {
    // Identité légale reprise de l'annuaire des entreprises (SIREN 479 774 291,
    // établissement 47977429100013), capital social et président vérifiés
    // par recoupement de plusieurs sources — à reconfirmer si la direction
    // dispose de sources internes plus à jour (Kbis récent, PV d'AG...).
    name: "Dental Pacific",
    legalName: "Dental Pacific SAS",
    address: "4 bis rue des Bordeaux",
    postalCode: "94220",
    city: "Charenton-le-Pont",
    country: "France",
    email: "dental-pacific@neuf.fr",
    phone: "+33 1 43 68 00 00",
    siret: "479 774 291 00013",
    rcs: "RCS Créteil 479 774 291",
    vatNumber: "FR25479774291",
    vatRate: 0.20,
    // Capital social vérifié via l'annuaire des entreprises (societe.com,
    // recoupé avec une seconde source) au SIREN 479 774 291.
    capital: "50 000 €",
    // Président en exercice, vérifié via le même annuaire (Kbis) — directeur
    // de la publication au sens de la LCEN.
    publicationDirector: "Gérard Tibi"
  }
};
