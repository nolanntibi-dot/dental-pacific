"use strict";

/**
 * Exporte le catalogue au format d'import produits WooCommerce.
 * Sert de pont si le projet bascule (ou revient) sur WordPress/WooCommerce :
 * les 22 références, leurs prix, stocks, familles et visuels sont réinjectables
 * sans ressaisie via « Produits → Importer » dans l'administration WordPress.
 *
 *   node scripts/export-woocommerce.js [dossier]
 *
 * Produit deux fichiers dans exports/ :
 *   - produits-woocommerce.csv   à importer dans WooCommerce
 *   - images/                    les visuels à déposer dans wp-content/uploads
 */

const fs = require("fs");
const path = require("path");
const { all, migrate } = require("../src/db");
const config = require("../src/config");

const OUT_DIR = path.resolve(process.argv[2] || path.join(config.ROOT, "exports"));

const COLUMNS = [
  "ID",
  "Type",
  "SKU",
  "Name",
  "Published",
  "Is featured?",
  "Visibility in catalogue",
  "Short description",
  "Description",
  "Tax status",
  "Tax class",
  "In stock?",
  "Stock",
  "Low stock amount",
  "Backorders allowed?",
  "Sold individually?",
  "Weight (g)",
  "Allow customer reviews?",
  "Regular price",
  "Categories",
  "Tags",
  "Images",
  "Parent",
  "Attribute 1 name",
  "Attribute 1 value(s)",
  "Attribute 1 visible",
  "Attribute 1 global",
  "Meta: _dp_ref",
  "Meta: _dp_dm_class",
  "Meta: _dp_ce_marking",
  "Meta: _dp_manufacturer",
  "Meta: _dp_sterilization",
  "Meta: _dp_price_source"
];

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function main() {
  migrate();
  fs.mkdirSync(path.join(OUT_DIR, "images"), { recursive: true });

  const products = all(`
    SELECT p.*, f.label AS family_label
      FROM products p LEFT JOIN families f ON f.key = p.family_key
     WHERE p.status != 'archive'
     ORDER BY p.sort_order, p.ref`);

  const rows = [];
  let copied = 0;

  for (const product of products) {
    const variants = all(
      "SELECT * FROM variants WHERE product_id = ? AND status = 'actif' ORDER BY is_default DESC, id",
      product.id
    );
    if (!variants.length) continue;

    const images = [product.image, product.drawing].filter(Boolean).map((src) => {
      const file = path.basename(src);
      const source = path.join(config.ROOT, "public", src.replace(/^\//, ""));
      const target = path.join(OUT_DIR, "images", file);
      if (fs.existsSync(source) && !fs.existsSync(target)) {
        fs.copyFileSync(source, target);
        copied += 1;
      }
      return file;
    });

    const isVariable = variants.length > 1;
    const base = {
      ID: "",
      Type: isVariable ? "variable" : "simple",
      SKU: isVariable ? `${product.ref.replace(/\s+/g, "")}` : variants[0].sku,
      Name: `${product.name} — ${product.ref}`,
      Published: 1,
      "Is featured?": 0,
      "Visibility in catalogue": "visible",
      "Short description": product.summary,
      Description: product.description,
      "Tax status": "taxable",
      "Tax class": "",
      "In stock?": isVariable ? 1 : variants[0].stock > 0 ? 1 : 0,
      Stock: isVariable ? "" : variants[0].stock,
      "Low stock amount": isVariable ? "" : variants[0].stock_alert,
      "Backorders allowed?": 0,
      "Sold individually?": 0,
      "Weight (g)": variants[0].weight_grams,
      "Allow customer reviews?": 0,
      "Regular price": isVariable ? "" : (variants[0].price_cents / 100).toFixed(2),
      Categories: `Orthodontie > ${product.family_label || "Pinces"}`,
      Tags: product.ref,
      Images: images.join(", "),
      Parent: "",
      "Attribute 1 name": isVariable ? "Finition" : "",
      "Attribute 1 value(s)": isVariable ? variants.map((v) => v.label).join(" | ") : "",
      "Attribute 1 visible": isVariable ? 1 : "",
      "Attribute 1 global": isVariable ? 1 : "",
      "Meta: _dp_ref": product.ref,
      "Meta: _dp_dm_class": product.dm_class,
      "Meta: _dp_ce_marking": product.ce_marking ? "oui" : "non",
      "Meta: _dp_manufacturer": product.manufacturer,
      "Meta: _dp_sterilization": product.sterilization,
      "Meta: _dp_price_source": product.price_source
    };
    rows.push(base);

    if (isVariable) {
      for (const variant of variants) {
        rows.push({
          ...base,
          Type: "variation",
          SKU: variant.sku,
          Name: `${product.name} — ${product.ref} — ${variant.label}`,
          "Short description": "",
          Description: "",
          "In stock?": variant.stock > 0 ? 1 : 0,
          Stock: variant.stock,
          "Low stock amount": variant.stock_alert,
          "Regular price": (variant.price_cents / 100).toFixed(2),
          Categories: "",
          Images: "",
          Parent: base.SKU,
          "Attribute 1 name": "Finition",
          "Attribute 1 value(s)": variant.label,
          "Attribute 1 visible": "",
          "Attribute 1 global": 1
        });
      }
    }
  }

  const csv = [COLUMNS.join(",")]
    .concat(rows.map((row) => COLUMNS.map((column) => csvCell(row[column])).join(",")))
    .join("\n");

  const file = path.join(OUT_DIR, "produits-woocommerce.csv");
  fs.writeFileSync(file, "﻿" + csv, "utf8");

  console.log(`→ ${rows.length} ligne(s) écrite(s) dans ${file}`);
  console.log(`→ ${copied} visuel(s) copié(s) dans ${path.join(OUT_DIR, "images")}`);
  console.log("   Import : WordPress → Produits → Importer → charger le CSV,");
  console.log("   après avoir déposé le contenu de images/ dans la médiathèque.");
}

if (require.main === module) main();
