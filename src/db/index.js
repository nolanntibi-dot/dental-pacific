"use strict";

const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const config = require("../config");

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });

const db = new DatabaseSync(config.dbFile);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA busy_timeout = 5000;");

function migrate() {
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
  db.exec(schema);
}

/** SELECT renvoyant plusieurs lignes. */
function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

/** SELECT renvoyant une ligne ou undefined. */
function get(sql, ...params) {
  return db.prepare(sql).get(...params);
}

/** INSERT / UPDATE / DELETE. */
function run(sql, ...params) {
  return db.prepare(sql).run(...params);
}

/**
 * Exécute `fn` dans une transaction. Indispensable pour les opérations
 * panier -> commande -> stock qui doivent être atomiques.
 */
function tx(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* la transaction a déjà été annulée */
    }
    throw error;
  }
}

const DEFAULT_SETTINGS = {
  shop_name: "Dental Pacific",
  shop_tagline: "Pinces d'orthodontie — acier chirurgical",
  public_prices: "1",
  auto_validate_accounts: "1",
  free_shipping_threshold_cents: "40000",
  shipping_standard_cents: "890",
  shipping_express_cents: "1690",
  vat_rate: "0.20",
  order_prefix: "DP",
  invoice_prefix: "FA",
  avoir_prefix: "AV",
  low_stock_alert: "3",
  contact_email: "dental-pacific@neuf.fr",
  contact_phone: "+33 1 43 68 00 00",
  banner_message: "",
  maintenance: "0"
};

function getSetting(key, fallback = null) {
  const row = get("SELECT value FROM settings WHERE key = ?", key);
  if (row) return row.value;
  if (key in DEFAULT_SETTINGS) return DEFAULT_SETTINGS[key];
  return fallback;
}

function getSettings() {
  const rows = all("SELECT key, value FROM settings");
  const map = { ...DEFAULT_SETTINGS };
  for (const row of rows) map[row.key] = row.value;
  return map;
}

function setSetting(key, value) {
  run(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    String(value)
  );
}

function seedDefaultSettings() {
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", key, value);
  }
}

/**
 * Replie le journal WAL dans le fichier principal : indispensable avant de
 * copier `config.dbFile` pour une sauvegarde, sinon les écritures récentes
 * ne vivent que dans `-wal` et manqueraient à la copie.
 */
function checkpoint() {
  db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
}

module.exports = {
  db,
  migrate,
  all,
  get,
  run,
  tx,
  getSetting,
  getSettings,
  setSetting,
  seedDefaultSettings,
  checkpoint,
  DEFAULT_SETTINGS
};
