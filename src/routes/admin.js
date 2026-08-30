"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const config = require("../config");
const { all, get, run, setSetting, getSettings, checkpoint } = require("../db");
const shop = require("../lib/shop");
const auth = require("../lib/auth");
const audit = require("../lib/audit");
const validate = require("../lib/validate");
const payments = require("../lib/payments");
const views = require("../views/admin");
const { requireRole, csrfAfterUpload } = require("../middleware/guards");

const router = express.Router();
router.use("/admin", requireRole("direction"));

// --- upload d'images produit -----------------------------------------------

const ALLOWED_IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, config.uploadDir),
    filename: (req, file, cb) => {
      const ext = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/avif": ".avif" }[file.mimetype] || "";
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
    }
  }),
  limits: { fileSize: 4 * 1024 * 1024, files: 2 },
  fileFilter: (req, file, cb) => {
    // On ne se fie pas à l'extension : seul le type MIME déclaré et vérifié
    // par multer est accepté, et le fichier est servi statiquement sans exécution.
    if (!ALLOWED_IMAGE.has(file.mimetype)) {
      return cb(new validate.ValidationError("Format d'image non accepté (JPEG, PNG, WebP ou AVIF)."));
    }
    return cb(null, true);
  }
});

// L'upload analyse le corps multipart ; le contrôle CSRF suit immédiatement.
const productUpload = [
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "drawing", maxCount: 1 }
  ]),
  csrfAfterUpload
];

function ctxOf(req, res) {
  return { user: req.user, settings: req.settings, csrfToken: res.locals.csrfToken };
}

// ---------------------------------------------------------------------------
// Tableau de bord direction
// ---------------------------------------------------------------------------

router.get("/admin", (req, res) => {
  const revenue = get(
    "SELECT COALESCE(SUM(total_cents), 0) AS total, COUNT(*) AS n FROM orders WHERE status != 'annulee'"
  );
  const customers = get("SELECT COUNT(*) AS n FROM users WHERE role = 'client' AND deleted_at IS NULL").n;
  const pendingCustomers = get("SELECT COUNT(*) AS n FROM users WHERE role = 'client' AND status = 'en_attente'").n;
  const products = get("SELECT COUNT(*) AS n FROM products WHERE status = 'actif'").n;
  const stockValue = get(
    "SELECT COALESCE(SUM(stock * price_cents), 0) AS total FROM variants WHERE status = 'actif'"
  ).total;
  const unpaid = get(
    `SELECT COALESCE(SUM(o.total_cents), 0) AS total FROM orders o
      WHERE o.payment_status IN ('en_attente','a_terme') AND o.status != 'annulee'`
  ).total;
  const lowStock = shop.lowStockVariants();

  const topProducts = all(
    `SELECT oi.ref, oi.name, SUM(oi.qty) AS qty, SUM(oi.total_cents) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status != 'annulee'
      GROUP BY oi.ref ORDER BY revenue DESC LIMIT 8`
  );

  res.send(
    views.dashboard(ctxOf(req, res), {
      stats: {
        revenue: revenue.total,
        orders: revenue.n,
        average: revenue.n ? Math.round(revenue.total / revenue.n) : 0,
        customers,
        pendingCustomers,
        products,
        lowStock: lowStock.length,
        stockValue,
        unpaid
      },
      topProducts,
      monthly: monthlyRevenue(),
      lowStock: lowStock.slice(0, 10)
    })
  );
});

/** 12 derniers mois de chiffre d'affaires, mois vides inclus. */
function monthlyRevenue() {
  const rows = all(
    `SELECT strftime('%Y-%m', created_at) AS ym, COALESCE(SUM(total_cents), 0) AS total
       FROM orders WHERE status != 'annulee' AND created_at >= date('now', '-12 months')
      GROUP BY ym`
  );
  const map = new Map(rows.map((r) => [r.ym, r.total]));
  const out = [];
  const now = new Date();
  for (let i = 11; i >= 0; i -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const ym = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    out.push({
      label: date.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }),
      short: date.toLocaleDateString("fr-FR", { month: "short" }).replace(".", ""),
      revenue: map.get(ym) || 0
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Produits
// ---------------------------------------------------------------------------

router.get("/admin/produits", (req, res) => {
  const query = validate.str(req.query.q, { max: 60 });
  res.send(
    views.products(ctxOf(req, res), {
      products: shop.listProducts({ query, includeDrafts: true }),
      families: shop.listFamilies(),
      query,
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

router.get("/admin/produits/nouveau", (req, res) => {
  res.send(
    views.productForm(ctxOf(req, res), {
      product: {
        ref: "",
        name: "",
        summary: "",
        description: "",
        material: "Acier inoxydable chirurgical",
        sterilization: "Autoclavable 134 °C",
        dm_class: "I",
        manufacturer: "Dental Pacific",
        vat_rate: 0.2,
        status: "brouillon",
        price_source: "provisoire",
        ce_marking: 1,
        sort_order: 0
      },
      variants: [],
      families: shop.listFamilies(),
      message: "",
      error: ""
    })
  );
});

router.get("/admin/produits/:id", (req, res, next) => {
  const product = shop.findProductById(Number(req.params.id));
  if (!product) return next();
  res.send(
    views.productForm(ctxOf(req, res), {
      product,
      variants: shop.variantsOf(product.id, { includeArchived: true }),
      families: shop.listFamilies(),
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

function readProductBody(req) {
  return {
    ref: validate.required(req.body.ref, "La référence"),
    name: validate.required(req.body.name, "La désignation"),
    family_key: validate.str(req.body.family_key, { max: 40 }),
    summary: validate.str(req.body.summary, { max: 300 }),
    description: validate.str(req.body.description, { max: 4000 }),
    material: validate.str(req.body.material, { max: 120 }),
    sterilization: validate.str(req.body.sterilization, { max: 120 }),
    dm_class: validate.str(req.body.dm_class, { max: 10 }) || "I",
    manufacturer: validate.str(req.body.manufacturer, { max: 120 }),
    udi: validate.str(req.body.udi, { max: 80 }),
    vat_rate: Number(req.body.vat_rate) || 0.2,
    status: validate.oneOf(req.body.status, ["actif", "brouillon", "archive"], "L'état"),
    price_source: validate.oneOf(req.body.price_source, ["provisoire", "valide"], "Le statut tarifaire"),
    ce_marking: validate.bool(req.body.ce_marking) ? 1 : 0,
    sort_order: Number(req.body.sort_order) || 0
  };
}

function uploadedPath(files, field) {
  const file = files && files[field] && files[field][0];
  return file ? `/uploads/${path.basename(file.path)}` : null;
}

router.post("/admin/produits", productUpload, (req, res) => {
  try {
    const data = readProductBody(req);
    const slug = validate.slug(`${data.ref}-${data.name}`);
    if (get("SELECT id FROM products WHERE ref = ? OR slug = ?", data.ref, slug)) {
      throw new validate.ValidationError("Une référence identique existe déjà.");
    }

    run(
      `INSERT INTO products (slug, ref, name, family_key, summary, description, image, drawing, material,
                             sterilization, ce_marking, dm_class, manufacturer, udi, price_source, vat_rate,
                             status, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      slug,
      data.ref,
      data.name,
      data.family_key || null,
      data.summary,
      data.description,
      uploadedPath(req.files, "image") || "",
      uploadedPath(req.files, "drawing") || "",
      data.material,
      data.sterilization,
      data.ce_marking,
      data.dm_class,
      data.manufacturer,
      data.udi,
      data.price_source,
      data.vat_rate,
      data.status,
      data.sort_order
    );

    const product = get("SELECT * FROM products WHERE slug = ?", slug);
    run(
      `INSERT INTO variants (product_id, sku, label, price_cents, stock, stock_alert, is_default)
       VALUES (?, ?, 'Standard', 0, 0, ?, 1)`,
      product.id,
      `${data.ref.replace(/\s+/g, "")}-STD`,
      Number(req.settings.low_stock_alert) || 3
    );

    audit.log(req, "produit_cree", { target: data.ref, detail: data.name });
    res.redirect(`/admin/produits/${product.id}?ok=${encodeURIComponent("Référence créée — renseignez le prix et le stock.")}`);
  } catch (error) {
    res.redirect(`/admin/produits?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/produits/:id", productUpload, (req, res) => {
  const id = Number(req.params.id);
  try {
    const data = readProductBody(req);
    const image = uploadedPath(req.files, "image");
    const drawing = uploadedPath(req.files, "drawing");

    run(
      `UPDATE products SET ref = ?, name = ?, family_key = ?, summary = ?, description = ?, material = ?,
                           sterilization = ?, ce_marking = ?, dm_class = ?, manufacturer = ?, udi = ?,
                           price_source = ?, vat_rate = ?, status = ?, sort_order = ?,
                           image = COALESCE(?, image), drawing = COALESCE(?, drawing),
                           updated_at = datetime('now')
       WHERE id = ?`,
      data.ref,
      data.name,
      data.family_key || null,
      data.summary,
      data.description,
      data.material,
      data.sterilization,
      data.ce_marking,
      data.dm_class,
      data.manufacturer,
      data.udi,
      data.price_source,
      data.vat_rate,
      data.status,
      data.sort_order,
      image,
      drawing,
      id
    );

    audit.log(req, "produit_modifie", { target: data.ref });
    res.redirect(`/admin/produits/${id}?ok=${encodeURIComponent("Fiche enregistrée.")}`);
  } catch (error) {
    res.redirect(`/admin/produits/${id}?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/produits/:id/supprimer", (req, res) => {
  const id = Number(req.params.id);
  const product = get("SELECT * FROM products WHERE id = ?", id);
  if (product) {
    run("UPDATE products SET status = 'archive', updated_at = datetime('now') WHERE id = ?", id);
    audit.log(req, "produit_archive", { target: product.ref });
  }
  res.redirect(`/admin/produits?ok=${encodeURIComponent("Référence archivée.")}`);
});

// --- variantes --------------------------------------------------------------

router.post("/admin/produits/:id/variantes", (req, res) => {
  const productId = Number(req.params.id);
  try {
    const label = validate.required(req.body.label, "Le libellé");
    const price = validate.priceToCents(req.body.price);
    const stock = validate.int(req.body.stock || 0, { min: 0, max: 99999, label: "Le stock" });
    const product = get("SELECT * FROM products WHERE id = ?", productId);
    if (!product) throw new validate.ValidationError("Produit introuvable.");

    const sku =
      validate.str(req.body.sku, { max: 40 }) ||
      `${product.ref.replace(/\s+/g, "")}-${validate.slug(label).toUpperCase().slice(0, 10)}`;
    if (get("SELECT id FROM variants WHERE sku = ?", sku)) {
      throw new validate.ValidationError("Ce SKU existe déjà.");
    }

    run(
      "INSERT INTO variants (product_id, sku, label, price_cents, stock, stock_alert) VALUES (?, ?, ?, ?, ?, ?)",
      productId,
      sku,
      label,
      price,
      stock,
      Number(req.settings.low_stock_alert) || 3
    );

    if (stock > 0) {
      const variant = get("SELECT * FROM variants WHERE sku = ?", sku);
      run(
        "INSERT INTO stock_movements (variant_id, delta, reason, user_id, note) VALUES (?, ?, 'creation', ?, 'stock initial')",
        variant.id,
        stock,
        req.user.id
      );
    }

    audit.log(req, "variante_creee", { target: sku });
    res.redirect(`/admin/produits/${productId}?ok=${encodeURIComponent("Variante ajoutée.")}`);
  } catch (error) {
    res.redirect(`/admin/produits/${productId}?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/variantes/:id", (req, res) => {
  const id = Number(req.params.id);
  const variant = get("SELECT * FROM variants WHERE id = ?", id);
  if (!variant) return res.redirect("/admin/produits");

  try {
    const label = validate.required(req.body.label, "Le libellé");
    const price = validate.priceToCents(req.body.price);
    const stock = validate.int(req.body.stock, { min: 0, max: 99999, label: "Le stock" });
    const alert = validate.int(req.body.stock_alert, { min: 0, max: 999, label: "Le seuil" });

    run(
      "UPDATE variants SET label = ?, price_cents = ?, stock_alert = ? WHERE id = ?",
      label,
      price,
      alert,
      id
    );

    // Un ajustement manuel du stock reste un mouvement tracé.
    if (stock !== variant.stock) {
      shop.moveStock({
        variantId: id,
        delta: stock - variant.stock,
        reason: "inventaire",
        userId: req.user.id,
        note: "ajustement direction"
      });
    }

    audit.log(req, "variante_modifiee", { target: variant.sku, detail: `prix ${price} / stock ${stock}` });
    res.redirect(`/admin/produits/${variant.product_id}?ok=${encodeURIComponent("Variante mise à jour.")}`);
  } catch (error) {
    res.redirect(`/admin/produits/${variant.product_id}?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/variantes/:id/supprimer", (req, res) => {
  const variant = get("SELECT * FROM variants WHERE id = ?", Number(req.params.id));
  if (!variant) return res.redirect("/admin/produits");
  run("UPDATE variants SET status = 'archive' WHERE id = ?", variant.id);
  audit.log(req, "variante_archivee", { target: variant.sku });
  res.redirect(`/admin/produits/${variant.product_id}?ok=${encodeURIComponent("Variante archivée.")}`);
});

// ---------------------------------------------------------------------------
// Utilisateurs
// ---------------------------------------------------------------------------

router.get("/admin/utilisateurs", (req, res) => {
  const editing = req.query.edit ? get("SELECT * FROM users WHERE id = ?", Number(req.query.edit)) : null;
  res.send(
    views.users(ctxOf(req, res), {
      users: all("SELECT * FROM users WHERE deleted_at IS NULL ORDER BY role, company, email"),
      editing,
      message: validate.str(req.query.ok, { max: 200 }),
      error: validate.str(req.query.err, { max: 200 })
    })
  );
});

router.post("/admin/utilisateurs", (req, res) => {
  try {
    const email = validate.email(req.body.email);
    const role = validate.oneOf(req.body.role, ["employe", "direction"], "Le rôle");
    const password = String(req.body.password || "");
    const policyError = auth.checkPasswordPolicy(password);
    if (policyError) throw new validate.ValidationError(policyError);
    if (get("SELECT id FROM users WHERE email = ?", email)) {
      throw new validate.ValidationError("Un compte existe déjà avec cette adresse.");
    }

    run(
      `INSERT INTO users (email, password_hash, role, status, first_name, last_name)
       VALUES (?, ?, ?, 'actif', ?, ?)`,
      email,
      auth.hashPassword(password),
      role,
      validate.required(req.body.first_name, "Le prénom"),
      validate.required(req.body.last_name, "Le nom")
    );

    audit.log(req, "compte_equipe_cree", { target: email, detail: role });
    res.redirect(`/admin/utilisateurs?ok=${encodeURIComponent("Compte créé.")}`);
  } catch (error) {
    res.redirect(`/admin/utilisateurs?err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/utilisateurs/:id", (req, res) => {
  const id = Number(req.params.id);
  const target = get("SELECT * FROM users WHERE id = ?", id);
  if (!target) return res.redirect("/admin/utilisateurs");

  try {
    const role = validate.oneOf(req.body.role, ["client", "employe", "direction"], "Le rôle");
    const status = validate.oneOf(req.body.status, ["actif", "en_attente", "suspendu"], "Le statut");

    // Garde-fou : ne jamais se retirer soi-même les droits ni supprimer
    // le dernier compte direction actif.
    if (target.id === req.user.id && (role !== "direction" || status !== "actif")) {
      throw new validate.ValidationError("Vous ne pouvez pas retirer vos propres droits de direction.");
    }
    if (target.role === "direction" && role !== "direction") {
      const remaining = get(
        "SELECT COUNT(*) AS n FROM users WHERE role = 'direction' AND status = 'actif' AND id != ? AND deleted_at IS NULL",
        id
      ).n;
      if (remaining === 0) throw new validate.ValidationError("Il doit rester au moins un compte direction actif.");
    }

    run(
      `UPDATE users SET first_name = ?, last_name = ?, company = ?, role = ?, status = ?,
                        discount_rate = ?, payment_terms = ?, siret = ?, rpps = ?, updated_at = datetime('now')
       WHERE id = ?`,
      validate.str(req.body.first_name, { max: 80 }),
      validate.str(req.body.last_name, { max: 80 }),
      validate.str(req.body.company, { max: 160 }),
      role,
      status,
      Math.min(Math.max(validate.int(req.body.discount || 0, { min: 0, max: 60, label: "La remise" }), 0), 60) / 100,
      validate.oneOf(req.body.payment_terms, payments.PAYMENT_TERMS_VALUES, "Le règlement"),
      validate.siret(req.body.siret),
      validate.rpps(req.body.rpps),
      id
    );

    if (status === "suspendu") auth.destroyAllSessionsForUser(id);

    audit.log(req, "utilisateur_modifie", { target: target.email, detail: `${role} / ${status}` });
    res.redirect(`/admin/utilisateurs?edit=${id}&ok=${encodeURIComponent("Compte mis à jour.")}`);
  } catch (error) {
    res.redirect(`/admin/utilisateurs?edit=${id}&err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/utilisateurs/:id/mot-de-passe", (req, res) => {
  const id = Number(req.params.id);
  const target = get("SELECT * FROM users WHERE id = ?", id);
  if (!target) return res.redirect("/admin/utilisateurs");

  try {
    const password = String(req.body.password || "");
    const policyError = auth.checkPasswordPolicy(password);
    if (policyError) throw new validate.ValidationError(policyError);

    run("UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?",
      auth.hashPassword(password), id);
    auth.destroyAllSessionsForUser(id);
    audit.log(req, "mot_de_passe_reinitialise_admin", { target: target.email });
    res.redirect(`/admin/utilisateurs?edit=${id}&ok=${encodeURIComponent("Mot de passe réinitialisé, sessions fermées.")}`);
  } catch (error) {
    res.redirect(`/admin/utilisateurs?edit=${id}&err=${encodeURIComponent(error.message)}`);
  }
});

router.post("/admin/utilisateurs/:id/sessions", (req, res) => {
  const id = Number(req.params.id);
  auth.destroyAllSessionsForUser(id);
  audit.log(req, "sessions_revoquees", { target: String(id) });
  res.redirect(`/admin/utilisateurs?edit=${id}&ok=${encodeURIComponent("Sessions fermées.")}`);
});

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

router.get("/admin/reglages", (req, res) => {
  res.send(
    views.settings(ctxOf(req, res), {
      settings: getSettings(),
      gdprRequests: all(
        `SELECT g.*, u.email FROM gdpr_requests g JOIN users u ON u.id = g.user_id ORDER BY g.id DESC LIMIT 50`
      ),
      message: validate.str(req.query.ok, { max: 200 })
    })
  );
});

router.post("/admin/reglages", (req, res) => {
  const text = (key, max = 200) => setSetting(key, validate.str(req.body[key], { max }));

  text("shop_name", 80);
  text("shop_tagline", 160);
  text("banner_message", 200);
  text("contact_email", 120);
  text("contact_phone", 40);
  text("order_prefix", 8);
  text("invoice_prefix", 8);
  text("avoir_prefix", 8);

  setSetting("shipping_standard_cents", validate.priceToCents(req.body.shipping_standard, { label: "Frais de port" }));
  setSetting("free_shipping_threshold_cents", validate.priceToCents(req.body.free_shipping_threshold, { label: "Le franco" }));
  setSetting("low_stock_alert", validate.int(req.body.low_stock_alert || 3, { min: 0, max: 999, label: "Le seuil" }));
  setSetting("public_prices", validate.bool(req.body.public_prices) ? "1" : "0");
  setSetting("auto_validate_accounts", validate.bool(req.body.auto_validate_accounts) ? "1" : "0");
  setSetting("maintenance", validate.bool(req.body.maintenance) ? "1" : "0");

  audit.log(req, "reglages_modifies", { target: "boutique" });
  res.redirect(`/admin/reglages?ok=${encodeURIComponent("Réglages enregistrés.")}`);
});

router.post("/admin/rgpd/:id", (req, res) => {
  const id = Number(req.params.id);
  run(
    "UPDATE gdpr_requests SET status = 'traite', handled_by = ?, handled_at = datetime('now') WHERE id = ?",
    req.user.id,
    id
  );
  audit.log(req, "rgpd_traite", { target: String(id) });
  res.redirect(`/admin/reglages?ok=${encodeURIComponent("Demande marquée comme traitée.")}`);
});

// ---------------------------------------------------------------------------
// Journal
// ---------------------------------------------------------------------------

router.get("/admin/journal", (req, res) => {
  const pageNumber = Math.max(1, validate.int(req.query.page || 1, { min: 1, max: 100000, label: "La page" }));
  const { entries, total, pageSize } = audit.page(pageNumber);
  res.send(views.audit(ctxOf(req, res), { entries, page: pageNumber, pageSize, total }));
});

// ---------------------------------------------------------------------------
// Sauvegarde
// ---------------------------------------------------------------------------

/**
 * Télécharge une copie de la base SQLite. Nécessaire tant que le service
 * n'a pas de disque persistant (plan gratuit Render) : le fichier est
 * réinitialisé à chaque déploiement, donc toute donnée saisie entre deux
 * sauvegardes manuelles est perdue au prochain déploiement.
 */
router.get("/admin/sauvegarde", (req, res) => {
  checkpoint();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  audit.log(req, "sauvegarde_telechargee", { target: `dental-pacific-${stamp}.db` });
  res.setHeader("Content-Disposition", `attachment; filename="dental-pacific-${stamp}.db"`);
  res.type("application/octet-stream");
  fs.createReadStream(config.dbFile).pipe(res);
});

module.exports = router;
