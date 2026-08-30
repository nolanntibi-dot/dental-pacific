"use strict";

/**
 * Amorçage de la base : familles, catalogue orthodontie (22 pinces reprises du
 * catalogue papier Dental Pacific), comptes de démonstration et jeu de données
 * minimal pour que le back-office ne soit pas vide.
 *
 *   node src/db/seed.js            ajoute ce qui manque, ne touche pas à l'existant
 *   node src/db/seed.js --reset    vide les tables métier et réamorce
 *   node src/db/seed.js --demo     ajoute en plus commandes et messages fictifs
 */

const fs = require("fs");
const config = require("../config");
const { migrate, all, get, run, tx, seedDefaultSettings, getSetting } = require("./index");
const auth = require("../lib/auth");
const validate = require("../lib/validate");

const FAMILIES = [
  { key: "coupe", label: "Coupe & arcs", num: "01", intro: "Coupe des ligatures et des arcs, du fil fin au .021 x .025." },
  { key: "ligature", label: "Ligature & pose", num: "02", intro: "Insertion de l'arc, pose et retrait des ligatures, préhension." },
  { key: "distal", label: "Distal-end & sertissage", num: "03", intro: "Sertissage des stops, butées et crochets crimpables." },
  { key: "torsion", label: "Torsion & boucles", num: "04", intro: "Formation de boucles calibrées, coudes et torsions de finition." },
  { key: "depose", label: "Débaguage & dépose", num: "05", intro: "Dépose atraumatique des bagues, brackets et reliquats de colle." }
];

/**
 * Désignations et visuels repris du catalogue Dental Pacific.
 * `price` : tarif HT en euros — PROVISOIRE, à valider par la direction avant
 * exploitation commerciale (marqué price_source = 'provisoire' en base).
 */
const CATALOGUE = [
  { ref: "OP 04", name: "Pince coupe-ligature courbée", family: "coupe", img: "op04.jpg", price: 46,
    detail: "Becs fins courbés pour la coupe des ligatures métalliques au ras du bracket.", stock: 24 },
  { ref: "OP 11", name: "Pince de Weingart", family: "ligature", img: "op11.jpg", drawing: "op11-dessin.jpg", price: 52,
    detail: "Becs striés effilés pour l'insertion et la mise en place de l'arc.", stock: 31,
    variants: [{ label: "Becs carbure", price: 71, stock: 9 }] },
  { ref: "OP 12", name: "Pince à ligature How droite", family: "ligature", img: "op12.jpg", price: 39,
    detail: "Préhension universelle, becs droits striés, pose et retrait de ligature.", stock: 28 },
  { ref: "OP 14", name: "Pince de Mathieu porte-ligature", family: "ligature", img: "op14.jpg", price: 58,
    detail: "Verrou à cliquet, becs fins pour torsader la ligature.", stock: 17,
    variants: [{ label: "Becs carbure", price: 79, stock: 6 }] },
  { ref: "OP 16", name: "Pince à embout de protection", family: "depose", img: "op16.jpg", drawing: "op16-zoom.jpg", price: 47,
    detail: "Bec à embout plastique amovible — désignation à confirmer avec le fournisseur.", stock: 12 },
  { ref: "OP 16 Bis", name: "Pince porte-crampon à ressort", family: "ligature", img: "op16bis.jpg", price: 42,
    detail: "Pince à ressort de rappel, préhension du crampon de digue.", stock: 19 },
  { ref: "OP 19", name: "Pince coupe-arc lourd", family: "coupe", img: "op19.jpg", drawing: "op19-dessin.jpg", price: 78,
    detail: "Lames massives pour arcs .021 x .025 et fils de forte section.", stock: 8 },
  { ref: "OP 27", name: "Pince à sertir stops crimpables", family: "distal", img: "op27-zoom.jpg", price: 62,
    detail: "Becs de précision pour sertir stops, butées et crochets crimpables.", stock: 14 },
  { ref: "OP 28 B", name: "Pince de précision bec effilé", family: "ligature", img: "op28b.jpg", price: 41,
    detail: "Becs pointus très fins pour manipulation de petits auxiliaires.", stock: 22 },
  { ref: "OP 36", name: "Pince à boucles crantée", family: "torsion", img: "op36.jpg", price: 54,
    detail: "Trois gorges étagées pour la formation de boucles calibrées.", stock: 16 },
  { ref: "OP 37", name: "Pince de Tweed", family: "torsion", img: "op37.jpg", drawing: "op37-zoom.jpg", price: 57,
    detail: "Bec plat et bec conique pour torsion et coudes de finition.", stock: 21 },
  { ref: "OP 39", name: "Pince coupe-ligature fine", family: "coupe", img: "op39.jpg", price: 44,
    detail: "Coupe nette des ligatures fines, accès postérieur facilité.", stock: 26 },
  { ref: "OP 50", name: "Pince à sertir Gurin", family: "distal", img: "op50.jpg", drawing: "op50-zoom.jpg", price: 66,
    detail: "Sertissage des stops Gurin et butées sur arc rond ou rectangulaire.", stock: 11 },
  { ref: "OP 60", name: "Pince à sertir crochets", family: "distal", img: "op60.jpg", price: 61,
    detail: "Pose de crochets crimpables sans déformation de l'arc.", stock: 13 },
  { ref: "OP 70", name: "Pince à sertir universelle", family: "distal", img: "op70.jpg", price: 74,
    detail: "Becs interchangeables pour l'ensemble des auxiliaires crimpables.", stock: 7 },
  { ref: "OP 100", name: "Pince de débaguage postérieure", family: "depose", img: "op100.jpg", drawing: "op100-dessin.png", price: 63,
    detail: "Bec long à embout amovible pour la dépose des bagues molaires.", stock: 15 },
  { ref: "OP 101", name: "Pince de décollement de bracket", family: "depose", img: "op101.jpg", price: 59,
    detail: "Lames biseautées, décollement sans contrainte sur l'émail.", stock: 18 },
  { ref: "OP 102", name: "Pince de dépose antérieure", family: "depose", img: "op102.jpg", drawing: "op102-dessin.jpg", price: 61,
    detail: "Profil coudé pour l'accès aux faces vestibulaires antérieures.", stock: 9 },
  { ref: "OP 103", name: "Pince de dépose de composite", family: "depose", img: "op103.jpg", drawing: "op103-dessin.jpg", price: 58,
    detail: "Becs larges pour l'élimination du reliquat de colle.", stock: 2 },
  { ref: "OP 104", name: "Pince de débaguage antérieure", family: "depose", img: "op104.jpg", price: 64,
    detail: "Embout plastique de protection, dépose atraumatique.", stock: 0 },
  { ref: "OP 442", name: "Pince à torsion droite", family: "torsion", img: "op442.jpg", drawing: "op442-dessin.jpg", price: 49,
    detail: "Becs plats parallèles pour torsion et cintrage de précision.", stock: 20 },
  { ref: "OP HOV", name: "Pince de Hov porte-digue", family: "ligature", img: "op-hov.jpg", price: 44,
    detail: "Ressort de rappel, préhension et pose du crampon de digue.", stock: 23 }
];


/** Les visuels sont servis en WebP optimisé : voir scripts/optimize-images.js. */
function assetPath(file) {
  return `/assets/pinces/${file.replace(/\.(jpe?g|png)$/i, ".webp")}`;
}

const RESET = process.argv.includes("--reset");
const DEMO = process.argv.includes("--demo") || RESET;
// En production, les comptes autres que la direction (mot de passe généré,
// voir config.bootstrapAdmin) ne sont créés qu'avec --demo explicite : leurs
// identifiants sont fixes et documentés publiquement (README), donc sans
// aucune valeur en exploitation réelle — les recréer par défaut sur la base
// de production reviendrait à publier des accès valides.
const SEED_DEMO_ACCOUNTS = DEMO || !config.isProd;

function main() {
  migrate();
  seedDefaultSettings();

  if (RESET) {
    console.log("→ purge des tables métier…");
    tx(() => {
      for (const table of [
        "order_events", "order_items", "invoices", "orders",
        "cart_items", "carts", "messages", "threads",
        "stock_movements", "variants", "products", "families",
        "addresses", "consents", "gdpr_requests", "sessions", "password_resets", "audit_log"
      ]) {
        run(`DELETE FROM ${table}`);
      }
      run("DELETE FROM users WHERE role = 'client' OR email LIKE '%@dental-pacific.fr'");
    });
  }

  seedFamilies();
  seedProducts();
  const accounts = seedAccounts();
  if (DEMO) seedDemoActivity(accounts);

  const counts = {
    familles: get("SELECT COUNT(*) AS n FROM families").n,
    produits: get("SELECT COUNT(*) AS n FROM products").n,
    variantes: get("SELECT COUNT(*) AS n FROM variants").n,
    comptes: get("SELECT COUNT(*) AS n FROM users").n,
    commandes: get("SELECT COUNT(*) AS n FROM orders").n
  };
  console.log("→ base prête :", counts);
  console.log(`→ base SQLite : ${config.dbFile}`);
}

function seedFamilies() {
  FAMILIES.forEach((family, index) => {
    run(
      `INSERT INTO families (key, label, num, intro, sort_order) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET label = excluded.label, num = excluded.num, intro = excluded.intro`,
      family.key,
      family.label,
      family.num,
      family.intro,
      index
    );
  });
}

function seedProducts() {
  CATALOGUE.forEach((item, index) => {
    const slug = validate.slug(`${item.ref}-${item.name}`);
    const existing = get("SELECT * FROM products WHERE ref = ?", item.ref);
    const description = [
      item.detail,
      "Instrument d'orthodontie en acier inoxydable chirurgical, articulation ajustée, référence gravée au laser.",
      "Autoclavable à 134 °C. Réservé aux professionnels de santé."
    ].join(" ");

    if (existing) {
      run(
        `UPDATE products SET name = ?, family_key = ?, summary = ?, description = ?, image = ?, drawing = ?,
                             sort_order = ?, updated_at = datetime('now') WHERE id = ?`,
        item.name,
        item.family,
        item.detail,
        description,
        assetPath(item.img),
        item.drawing ? assetPath(item.drawing) : "",
        index,
        existing.id
      );
      return;
    }

    run(
      `INSERT INTO products (slug, ref, name, family_key, summary, description, image, drawing,
                             material, sterilization, ce_marking, dm_class, manufacturer,
                             price_source, vat_rate, status, sort_order, meta_title, meta_desc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Acier inoxydable chirurgical', 'Autoclavable 134 °C', 1, 'I',
               'Dental Pacific', 'provisoire', 0.20, 'actif', ?, ?, ?)`,
      slug,
      item.ref,
      item.name,
      item.family,
      item.detail,
      description,
      assetPath(item.img),
      item.drawing ? assetPath(item.drawing) : "",
      index,
      `${item.name} ${item.ref} — Dental Pacific`,
      item.detail.slice(0, 155)
    );

    const product = get("SELECT * FROM products WHERE ref = ?", item.ref);
    const base = item.ref.replace(/\s+/g, "");
    addVariant(product.id, `${base}-STD`, "Standard", item.price, item.stock, 1);

    for (const variant of item.variants || []) {
      addVariant(
        product.id,
        `${base}-${validate.slug(variant.label).toUpperCase().slice(0, 8)}`,
        variant.label,
        variant.price,
        variant.stock,
        0
      );
    }
  });
}

function addVariant(productId, sku, label, priceEuros, stock, isDefault) {
  if (get("SELECT id FROM variants WHERE sku = ?", sku)) return;
  run(
    `INSERT INTO variants (product_id, sku, label, option_name, price_cents, stock, stock_alert, is_default)
     VALUES (?, ?, ?, 'Finition', ?, ?, ?, ?)`,
    productId,
    sku,
    label,
    Math.round(priceEuros * 100),
    stock,
    Number(getSetting("low_stock_alert")) || 3,
    isDefault
  );
  const variant = get("SELECT * FROM variants WHERE sku = ?", sku);
  if (stock > 0) {
    run(
      "INSERT INTO stock_movements (variant_id, delta, reason, note) VALUES (?, ?, 'creation', 'stock initial catalogue')",
      variant.id,
      stock
    );
  }
}

function seedAccounts() {
  const created = {};

  const ensure = (key, data) => {
    let user = get("SELECT * FROM users WHERE email = ?", data.email);
    if (!user) {
      run(
        `INSERT INTO users (email, password_hash, role, status, first_name, last_name, phone, company,
                            siret, rpps, profession, payment_terms, discount_rate, pro_verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${data.verified ? "datetime('now')" : "NULL"})`,
        data.email,
        auth.hashPassword(data.password),
        data.role,
        data.status || "actif",
        data.first_name,
        data.last_name,
        data.phone || "",
        data.company || "",
        data.siret || "",
        data.rpps || "",
        data.profession || "",
        data.payment_terms || "immediat",
        data.discount_rate || 0
      );
      user = get("SELECT * FROM users WHERE email = ?", data.email);
      console.log(`   compte ${data.role} : ${data.email} / ${data.password}`);
    }
    created[key] = user;
    return user;
  };

  // Le mot de passe de la direction peut venir de .env ; sinon valeur de démo
  // qu'il faut changer à la première connexion (rappelé dans le README).
  ensure("direction", {
    email: config.bootstrapAdmin.email,
    password: config.bootstrapAdmin.password || "DirectionDP!2026",
    role: "direction",
    first_name: "Jean",
    last_name: "Pacific",
    profession: "Direction"
  });

  if (SEED_DEMO_ACCOUNTS) {
    ensure("employe", {
      email: "equipe@dental-pacific.fr",
      password: "EquipeDP!2026",
      role: "employe",
      first_name: "Camille",
      last_name: "Renard",
      profession: "Service client"
    });

    ensure("client", {
      email: "cabinet@example.fr",
      password: "CabinetDP!2026",
      role: "client",
      status: "actif",
      verified: true,
      first_name: "Sophie",
      last_name: "Marchand",
      phone: "01 43 68 12 34",
      company: "Cabinet d'orthodontie Marchand",
      siret: "55210055400013",
      rpps: "10101234567",
      profession: "Orthodontiste",
      payment_terms: "30j",
      discount_rate: 0.05
    });

    ensure("prospect", {
      email: "nouveau-cabinet@example.fr",
      password: "ProspectDP!2026",
      role: "client",
      status: "en_attente",
      first_name: "Luc",
      last_name: "Baptiste",
      company: "Centre dentaire Bastille",
      profession: "Chirurgien-dentiste"
    });
  }

  const client = created.client;
  if (client && !get("SELECT id FROM addresses WHERE user_id = ?", client.id)) {
    run(
      `INSERT INTO addresses (user_id, label, kind, recipient, line1, postal_code, city, country, is_default)
       VALUES (?, 'Cabinet', 'livraison', ?, '18 avenue de la République', '75011', 'Paris', 'France', 1)`,
      client.id,
      client.company
    );
  }

  return created;
}

/** Quelques commandes et échanges pour que les écrans ne soient pas vides. */
function seedDemoActivity(accounts) {
  if (get("SELECT COUNT(*) AS n FROM orders").n > 0) return;

  const client = accounts.client;
  const shop = require("../lib/shop");

  const scenarios = [
    { skus: ["OP11-STD", "OP37-STD", "OP04-STD"], status: "livree", payment: "payee", method: "carte", daysAgo: 41 },
    { skus: ["OP50-STD", "OP60-STD"], status: "expediee", payment: "payee", method: "carte", daysAgo: 12 },
    { skus: ["OP14-STD", "OP14-CARBURE"], status: "en_preparation", payment: "a_terme", method: "30j", daysAgo: 3 },
    { skus: ["OP103-STD", "OP19-STD"], status: "en_attente", payment: "en_attente", method: "virement", daysAgo: 1 },
    { skus: ["OP28B-STD"], status: "en_attente", payment: "en_attente", method: "cheque", daysAgo: 0 }
  ];

  for (const scenario of scenarios) {
    const cart = ensureDemoCart(client.id);
    let added = 0;
    for (const sku of scenario.skus) {
      const variant = get("SELECT * FROM variants WHERE sku = ?", sku);
      if (!variant || variant.stock < 2) continue;
      try {
        shop.addToCart(cart.id, variant.id, 1 + (added % 2));
        added += 1;
      } catch {
        /* stock insuffisant : la ligne est simplement ignorée */
      }
    }
    if (!added) continue;

    const order = shop.createOrderFromCart({
      cart,
      user: client,
      customer: {
        name: `${client.first_name} ${client.last_name}`,
        company: client.company,
        email: client.email,
        phone: client.phone,
        rpps: client.rpps,
        siret: client.siret
      },
      shipping: {
        recipient: client.company,
        line1: "18 avenue de la République",
        line2: "",
        postal_code: "75011",
        city: "Paris",
        country: "France"
      },
      billing: {
        recipient: client.company,
        line1: "18 avenue de la République",
        postal_code: "75011",
        city: "Paris",
        country: "France"
      },
      paymentMethod: scenario.method,
      note: ""
    });

    run(
      `UPDATE orders SET status = ?, payment_status = ?, created_at = datetime('now', '-${scenario.daysAgo} days'),
                         updated_at = datetime('now', '-${scenario.daysAgo} days')
       WHERE id = ?`,
      scenario.status,
      scenario.payment,
      order.id
    );

    if (scenario.status === "expediee" || scenario.status === "livree") {
      run(
        "UPDATE orders SET carrier = 'Colissimo', tracking_number = ?, tracking_url = ? WHERE id = ?",
        `6A${String(order.id).padStart(11, "0")}`,
        "https://www.laposte.fr/outils/suivre-vos-envois",
        order.id
      );
      shop.addOrderEvent(order.id, "Colis expédié", "Colissimo");
    }
    if (scenario.status === "livree") shop.addOrderEvent(order.id, "Colis livré", "");
  }

  // Un fil de discussion ouvert pour l'écran « Messages » de l'équipe.
  run(
    "INSERT INTO threads (subject, user_id, status) VALUES ('Disponibilité OP 104', ?, 'nouveau')",
    client.id
  );
  const thread = get("SELECT * FROM threads ORDER BY id DESC LIMIT 1");
  run(
    `INSERT INTO messages (thread_id, author_id, author_side, author_name, body, read_by_client)
     VALUES (?, ?, 'client', ?, ?, 1)`,
    thread.id,
    client.id,
    `${client.first_name} ${client.last_name}`,
    "Bonjour, la pince OP 104 est affichée en rupture. Avez-vous une date de réapprovisionnement ? Nous en aurions besoin pour la fin du mois. Merci."
  );

  run(
    "INSERT INTO threads (subject, guest_name, guest_email, status) VALUES ('Demande de tarif quantité', 'Dr Nadia Ferreira', 'nadia.ferreira@example.fr', 'nouveau')"
  );
  const guestThread = get("SELECT * FROM threads ORDER BY id DESC LIMIT 1");
  run(
    `INSERT INTO messages (thread_id, author_side, author_name, body, read_by_client)
     VALUES (?, 'client', 'Dr Nadia Ferreira', ?, 1)`,
    guestThread.id,
    "Bonjour, quel est votre tarif pour un lot de 10 pinces de Weingart pour équiper notre centre ? Cordialement."
  );
}

function ensureDemoCart(userId) {
  const crypto = require("crypto");
  const token = crypto.randomBytes(18).toString("base64url");
  run("INSERT INTO carts (token, user_id) VALUES (?, ?)", token, userId);
  return get("SELECT * FROM carts WHERE token = ?", token);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error("Échec de l'amorçage :", error);
    process.exit(1);
  }
}

module.exports = { CATALOGUE, FAMILIES };
