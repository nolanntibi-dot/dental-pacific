PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- ---------------------------------------------------------------------------
-- Comptes & securite
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  email             TEXT    NOT NULL UNIQUE,
  password_hash     TEXT    NOT NULL,
  role              TEXT    NOT NULL CHECK (role IN ('client','employe','direction')),
  status            TEXT    NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','en_attente','suspendu')),
  first_name        TEXT    NOT NULL DEFAULT '',
  last_name         TEXT    NOT NULL DEFAULT '',
  phone             TEXT    NOT NULL DEFAULT '',
  company           TEXT    NOT NULL DEFAULT '',
  siret             TEXT    NOT NULL DEFAULT '',
  vat_number        TEXT    NOT NULL DEFAULT '',
  rpps              TEXT    NOT NULL DEFAULT '',
  profession        TEXT    NOT NULL DEFAULT '',
  pro_verified_at   TEXT,
  pro_verified_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  payment_terms     TEXT    NOT NULL DEFAULT 'immediat' CHECK (payment_terms IN ('immediat','10j','30j')),
  discount_rate     REAL    NOT NULL DEFAULT 0,
  failed_logins     INTEGER NOT NULL DEFAULT 0,
  locked_until      TEXT,
  last_login_at     TEXT,
  marketing_consent INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  deleted_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ip          TEXT NOT NULL DEFAULT '',
  user_agent  TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE IF NOT EXISTS addresses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       TEXT NOT NULL DEFAULT 'Cabinet',
  kind        TEXT NOT NULL DEFAULT 'livraison' CHECK (kind IN ('livraison','facturation')),
  recipient   TEXT NOT NULL,
  line1       TEXT NOT NULL,
  line2       TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL,
  city        TEXT NOT NULL,
  country     TEXT NOT NULL DEFAULT 'France',
  phone       TEXT NOT NULL DEFAULT '',
  is_default  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS families (
  key         TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  num         TEXT NOT NULL DEFAULT '',
  intro       TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL UNIQUE,
  ref           TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  family_key    TEXT REFERENCES families(key) ON DELETE SET NULL,
  summary       TEXT NOT NULL DEFAULT '',
  description   TEXT NOT NULL DEFAULT '',
  image         TEXT NOT NULL DEFAULT '',
  drawing       TEXT NOT NULL DEFAULT '',
  material      TEXT NOT NULL DEFAULT 'Acier inoxydable chirurgical',
  sterilization TEXT NOT NULL DEFAULT 'Autoclavable 134 degres C',
  ce_marking    INTEGER NOT NULL DEFAULT 1,
  dm_class      TEXT NOT NULL DEFAULT 'I',
  manufacturer  TEXT NOT NULL DEFAULT 'Dental Pacific',
  udi           TEXT NOT NULL DEFAULT '',
  notice_url    TEXT NOT NULL DEFAULT '',
  price_source  TEXT NOT NULL DEFAULT 'provisoire' CHECK (price_source IN ('provisoire','valide')),
  vat_rate      REAL NOT NULL DEFAULT 0.20,
  status        TEXT NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','brouillon','archive')),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  meta_title    TEXT NOT NULL DEFAULT '',
  meta_desc     TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_family ON products(family_key);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

CREATE TABLE IF NOT EXISTS variants (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id    INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku           TEXT NOT NULL UNIQUE,
  label         TEXT NOT NULL DEFAULT 'Standard',
  option_name   TEXT NOT NULL DEFAULT 'Finition',
  price_cents   INTEGER NOT NULL DEFAULT 0,
  stock         INTEGER NOT NULL DEFAULT 0,
  reserved      INTEGER NOT NULL DEFAULT 0,
  stock_alert   INTEGER NOT NULL DEFAULT 3,
  weight_grams  INTEGER NOT NULL DEFAULT 200,
  is_default    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'actif' CHECK (status IN ('actif','archive')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  reference        TEXT NOT NULL UNIQUE,
  user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status           TEXT NOT NULL DEFAULT 'en_attente'
                   CHECK (status IN ('en_attente','payee','en_preparation','expediee','livree','annulee','remboursee')),
  payment_status   TEXT NOT NULL DEFAULT 'en_attente'
                   CHECK (payment_status IN ('en_attente','payee','echouee','remboursee','a_terme')),
  payment_method   TEXT NOT NULL DEFAULT 'carte',
  payment_ref      TEXT NOT NULL DEFAULT '',
  subtotal_cents   INTEGER NOT NULL DEFAULT 0,
  discount_cents   INTEGER NOT NULL DEFAULT 0,
  shipping_cents   INTEGER NOT NULL DEFAULT 0,
  vat_cents        INTEGER NOT NULL DEFAULT 0,
  total_cents      INTEGER NOT NULL DEFAULT 0,
  currency         TEXT NOT NULL DEFAULT 'EUR',
  customer_email   TEXT NOT NULL,
  customer_name    TEXT NOT NULL DEFAULT '',
  customer_company TEXT NOT NULL DEFAULT '',
  customer_phone   TEXT NOT NULL DEFAULT '',
  customer_rpps    TEXT NOT NULL DEFAULT '',
  shipping_json    TEXT NOT NULL DEFAULT '{}',
  billing_json     TEXT NOT NULL DEFAULT '{}',
  carrier          TEXT NOT NULL DEFAULT '',
  tracking_number  TEXT NOT NULL DEFAULT '',
  tracking_url     TEXT NOT NULL DEFAULT '',
  customer_note    TEXT NOT NULL DEFAULT '',
  internal_note    TEXT NOT NULL DEFAULT '',
  stock_committed  INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);

CREATE TABLE IF NOT EXISTS stock_movements (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  delta      INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  order_id   INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_movements_variant ON stock_movements(variant_id);

-- ---------------------------------------------------------------------------
-- Panier
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS carts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token      TEXT NOT NULL UNIQUE,
  user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cart_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cart_id    INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL CHECK (qty > 0),
  UNIQUE (cart_id, variant_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id      INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  variant_id    INTEGER REFERENCES variants(id) ON DELETE SET NULL,
  ref           TEXT NOT NULL,
  sku           TEXT NOT NULL,
  name          TEXT NOT NULL,
  variant_label TEXT NOT NULL DEFAULT '',
  unit_cents    INTEGER NOT NULL,
  qty           INTEGER NOT NULL CHECK (qty > 0),
  vat_rate      REAL NOT NULL DEFAULT 0.20,
  total_cents   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  label      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  author_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);

CREATE TABLE IF NOT EXISTS invoices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  number       TEXT NOT NULL UNIQUE,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT 'facture' CHECK (kind IN ('facture','avoir')),
  total_cents  INTEGER NOT NULL,
  issued_at    TEXT NOT NULL DEFAULT (datetime('now')),
  due_at       TEXT,
  paid_at      TEXT,
  pdf_path     TEXT NOT NULL DEFAULT ''
);

-- ---------------------------------------------------------------------------
-- Messagerie client <-> equipe
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS threads (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  subject      TEXT NOT NULL,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  guest_name   TEXT NOT NULL DEFAULT '',
  guest_email  TEXT NOT NULL DEFAULT '',
  order_id     INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'nouveau' CHECK (status IN ('nouveau','en_cours','resolu')),
  assigned_to  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_threads_status ON threads(status);

CREATE TABLE IF NOT EXISTS messages (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id      INTEGER NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  author_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_side    TEXT NOT NULL CHECK (author_side IN ('client','equipe')),
  author_name    TEXT NOT NULL DEFAULT '',
  body           TEXT NOT NULL,
  read_by_client INTEGER NOT NULL DEFAULT 0,
  read_by_team   INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(thread_id);

-- ---------------------------------------------------------------------------
-- RGPD, reglages, journalisation
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  visitor_id  TEXT NOT NULL DEFAULT '',
  purpose     TEXT NOT NULL,
  granted     INTEGER NOT NULL,
  ip_hash     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS gdpr_requests (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('export','suppression')),
  status     TEXT NOT NULL DEFAULT 'nouveau' CHECK (status IN ('nouveau','traite','refuse')),
  handled_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  handled_at TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor      TEXT NOT NULL DEFAULT '',
  action     TEXT NOT NULL,
  target     TEXT NOT NULL DEFAULT '',
  detail     TEXT NOT NULL DEFAULT '',
  ip         TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
