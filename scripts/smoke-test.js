"use strict";

/**
 * Test de bout en bout : démarre le serveur sur un port libre et déroule les
 * parcours réels (visiteur, client, employé, direction). Aucun mock : la base
 * SQLite, les transactions de stock et la génération PDF sont exercées.
 *
 *   npm run check
 */

const assert = require("assert");
const path = require("path");
const { execFileSync } = require("child_process");

process.env.NODE_ENV = process.env.NODE_ENV || "test";
process.env.PORT = process.env.PORT || "3999";

// Base dédiée à l'environnement test (voir config.js) : on la vide et on la
// réamorce à l'identique avant chaque run pour que les scénarios ci-dessous
// (ex. OP 104 en rupture) restent vrais quel que soit le nombre de runs
// précédents — sans jamais toucher à la base de démonstration du dev.
execFileSync(
  process.execPath,
  [path.join(__dirname, "..", "src", "db", "seed.js"), "--reset", "--demo"],
  { env: process.env, stdio: "inherit" }
);

const app = require(path.join(__dirname, "..", "src", "server.js"));
const { get, all, run } = require(path.join(__dirname, "..", "src", "db"));

let base = "";
let failures = 0;
let passed = 0;

/** Client HTTP minimal avec bocal à cookies, comme un vrai navigateur. */
function makeClient() {
  const jar = new Map();

  function cookieHeader() {
    return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  function storeCookies(response) {
    const raw = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
    for (const line of raw) {
      const [pair] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === "") jar.delete(name);
      else jar.set(name, value);
    }
  }

  async function request(method, url, body, { redirect = "manual" } = {}) {
    const headers = { Cookie: cookieHeader() };
    let payload;
    if (body) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      const params = new URLSearchParams(body);
      if (!params.has("_csrf")) params.set("_csrf", decodeURIComponent(csrfToken(jar)));
      payload = params.toString();
    }
    const response = await fetch(base + url, { method, headers, body: payload, redirect });
    storeCookies(response);
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, location: response.headers.get("location") };
  }

  return {
    jar,
    get: (url, opts) => request("GET", url, null, opts),
    post: (url, body, opts) => request("POST", url, body || {}, opts)
  };
}

function csrfToken(jar) {
  const signed = jar.get("dp_csrf") || "";
  const decoded = decodeURIComponent(signed);
  const index = decoded.lastIndexOf(".");
  return index === -1 ? decoded : decoded.slice(0, index);
}

async function check(label, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures += 1;
    console.error(`  ÉCHEC ${label}\n        ${error.message}`);
  }
}

async function main() {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  console.log(`Serveur de test sur ${base}\n`);

  // -------------------------------------------------------------------------
  console.log("Visiteur");
  const guest = makeClient();

  await check("accueil affiche le catalogue orthodontie", async () => {
    const res = await guest.get("/");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("pinces d'orthodontie"), "titre orthodontie absent");
    assert.ok(res.text.includes("cartCount"), "compteur panier absent de l'en-tête");
  });

  await check("catalogue filtre par famille", async () => {
    const res = await guest.get("/catalogue?famille=coupe");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("OP 04"), "OP 04 attendue dans la famille coupe");
    assert.ok(!res.text.includes("OP 100"), "OP 100 ne devrait pas apparaître");
  });

  await check("recherche plein texte", async () => {
    const res = await guest.get("/catalogue?q=weingart");
    assert.ok(res.text.includes("OP 11"), "recherche Weingart sans résultat");
  });

  await check("fiche produit expose stock et conformité", async () => {
    const res = await guest.get("/produit/op-37-pince-de-tweed");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("Autoclavable"), "info stérilisation absente");
    assert.ok(res.text.includes("Marquage CE"), "info CE absente");
  });

  await check("produit en rupture ne peut pas être ajouté", async () => {
    const res = await guest.get("/produit/op-104-pince-de-debaguage-anterieure");
    assert.ok(res.text.includes("Rupture"), "état rupture non affiché");
  });

  await check("panier vide", async () => {
    const res = await guest.get("/panier");
    assert.ok(res.text.includes("Votre panier est vide"));
  });

  await check("CSRF : POST sans jeton refusé", async () => {
    const response = await fetch(`${base}/panier/ajouter`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "product_slug=op-11-pince-de-weingart&qty=1",
      redirect: "manual"
    });
    assert.strictEqual(response.status, 403);
  });

  await check("ajout au panier puis persistance", async () => {
    await guest.get("/catalogue");
    const add = await guest.post("/panier/ajouter", { product_slug: "op-11-pince-de-weingart", qty: "2" });
    assert.ok([200, 302].includes(add.status), `statut inattendu ${add.status}`);
    const cart = await guest.get("/panier");
    assert.ok(cart.text.includes("Pince de Weingart"), "article absent du panier");
  });

  await check("stock insuffisant refusé", async () => {
    const res = await guest.post("/panier/quantite", { variant_id: variantIdOf("OP11-STD"), qty: "9999" });
    const cart = await guest.get("/panier");
    assert.ok(cart.text.includes("Stock insuffisant") || res.location.includes("err"), "aucune erreur de stock");
  });

  await check("pages légales publiées", async () => {
    for (const url of ["/cgv", "/confidentialite", "/cookies", "/mentions-legales", "/conformite"]) {
      const res = await guest.get(url);
      assert.strictEqual(res.status, 200, `${url} indisponible`);
    }
  });

  await check("robots et sitemap", async () => {
    const robots = await guest.get("/robots.txt");
    assert.ok(robots.text.includes("Disallow: /admin"));
    const sitemap = await guest.get("/sitemap.xml");
    assert.ok(sitemap.text.includes("/produit/op-11-pince-de-weingart"));
  });

  await check("en-têtes de sécurité présents", async () => {
    const res = await guest.get("/");
    assert.ok(res.headers.get("content-security-policy"), "CSP absente");
    assert.strictEqual(res.headers.get("x-frame-options"), "DENY");
    assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(res.headers.get("x-powered-by"), null);
  });

  // -------------------------------------------------------------------------
  console.log("\nClient");
  const client = makeClient();

  await check("connexion refusée avec un mauvais mot de passe", async () => {
    await client.get("/connexion");
    const res = await client.post("/connexion", { email: "cabinet@example.fr", password: "faux" });
    assert.strictEqual(res.status, 401);
  });

  await check("connexion client", async () => {
    const res = await client.post("/connexion", { email: "cabinet@example.fr", password: "CabinetDP!2026" });
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.location, "/compte");
  });

  await check("espace cabinet accessible", async () => {
    const res = await client.get("/compte");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("orthodontie Marchand"), "nom du cabinet absent");
  });

  await check("client ne peut pas ouvrir le back-office", async () => {
    const staff = await client.get("/equipe");
    assert.strictEqual(staff.status, 403);
    const admin = await client.get("/admin");
    assert.strictEqual(admin.status, 403);
  });

  let orderReference = "";

  await check("commande complète avec décrément du stock", async () => {
    const variantId = variantIdOf("OP37-STD");
    const before = get("SELECT stock FROM variants WHERE id = ?", variantId).stock;

    await client.post("/panier/ajouter", { variant_id: String(variantId), qty: "3" });
    const checkout = await client.get("/commande");
    assert.strictEqual(checkout.status, 200);

    const res = await client.post("/commande", {
      first_name: "Sophie",
      last_name: "Marchand",
      company: "Cabinet d'orthodontie Marchand",
      email: "cabinet@example.fr",
      phone: "0143681234",
      siret: "55210055400013",
      rpps: "10101234567",
      ship_recipient: "Cabinet Marchand",
      ship_line1: "18 avenue de la République",
      ship_postal: "75011",
      ship_city: "Paris",
      ship_country: "France",
      billing_same: "1",
      payment_method: "carte",
      accept_cgv: "1"
    });

    assert.strictEqual(res.status, 302, `redirection attendue, reçu ${res.status}`);
    assert.ok(res.location.startsWith("/commande/confirmation/"), `location inattendue : ${res.location}`);
    orderReference = res.location.split("/").pop();

    const after = get("SELECT stock FROM variants WHERE id = ?", variantId).stock;
    assert.strictEqual(after, before - 3, `stock attendu ${before - 3}, obtenu ${after}`);

    const movement = get(
      "SELECT * FROM stock_movements WHERE variant_id = ? ORDER BY id DESC LIMIT 1",
      variantId
    );
    assert.strictEqual(movement.delta, -3, "mouvement de stock non tracé");
  });

  await check("panier vidé après commande", async () => {
    const cart = await client.get("/panier");
    assert.ok(cart.text.includes("Votre panier est vide"));
  });

  await check("confirmation et facture PDF", async () => {
    const res = await client.get(`/commande/confirmation/${orderReference}`);
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes(orderReference));

    const order = get("SELECT * FROM orders WHERE reference = ?", orderReference);
    const invoice = get("SELECT * FROM invoices WHERE order_id = ?", order.id);
    assert.ok(invoice, "aucune facture générée");

    const pdf = await client.get(`/compte/factures/${invoice.number}.pdf`);
    assert.strictEqual(pdf.status, 200);
    assert.ok(pdf.text.startsWith("%PDF"), "le fichier servi n'est pas un PDF");
  });

  await check("totaux : remise cabinet 5 % appliquée", async () => {
    const order = get("SELECT * FROM orders WHERE reference = ?", orderReference);
    assert.ok(order.discount_cents > 0, "remise non appliquée");
    const expected = Math.round(order.subtotal_cents * 0.05);
    assert.strictEqual(order.discount_cents, expected);
    const recomputed = order.subtotal_cents - order.discount_cents + order.shipping_cents + order.vat_cents;
    assert.strictEqual(order.total_cents, recomputed, "total TTC incohérent");
  });

  await check("cloisonnement : facture d'un autre compte inaccessible", async () => {
    const other = get(
      "SELECT i.number FROM invoices i JOIN orders o ON o.id = i.order_id WHERE o.user_id IS NULL OR o.user_id != ? LIMIT 1",
      get("SELECT id FROM users WHERE email = 'cabinet@example.fr'").id
    );
    if (!other) return; // pas d'autre facture dans ce jeu de données
    const res = await client.get(`/compte/factures/${other.number}.pdf`);
    assert.notStrictEqual(res.status, 200);
  });

  await check("export RGPD", async () => {
    const res = await client.get("/compte/donnees/export.json");
    assert.strictEqual(res.status, 200);
    const payload = JSON.parse(res.text);
    assert.ok(payload.compte, "compte absent de l'export");
    assert.strictEqual(payload.compte.password_hash, undefined, "l'export contient l'empreinte du mot de passe");
    assert.ok(Array.isArray(payload.commandes));
  });

  await check("ouverture d'un fil de discussion", async () => {
    const res = await client.post("/compte/messages", {
      subject: "Test automatisé",
      body: "Message envoyé par le test de bout en bout."
    });
    assert.strictEqual(res.status, 302);
  });

  let selfCancelledReference = "";

  await check("un client peut annuler sa propre commande en attente", async () => {
    await client.get("/catalogue");
    const variantId = variantIdOf("OP19-STD");
    await client.post("/panier/ajouter", { variant_id: String(variantId), qty: "1" });
    const order = await client.post("/commande", {
      first_name: "Sophie",
      last_name: "Marchand",
      company: "Cabinet d'orthodontie Marchand",
      email: "cabinet@example.fr",
      phone: "0143681234",
      siret: "55210055400013",
      rpps: "10101234567",
      ship_recipient: "Cabinet",
      ship_line1: "18 avenue de la République",
      ship_postal: "75011",
      ship_city: "Paris",
      ship_country: "France",
      billing_same: "1",
      payment_method: "virement",
      accept_cgv: "1"
    });
    assert.strictEqual(order.status, 302, `redirection attendue, reçu ${order.status}`);
    selfCancelledReference = order.location.split("/").pop();
    const before = get("SELECT status FROM orders WHERE reference = ?", selfCancelledReference).status;
    assert.strictEqual(before, "en_attente", "un règlement par virement ne devrait pas être encaissé d'office");

    const res = await client.post(`/compte/commandes/${selfCancelledReference}/annuler`);
    assert.strictEqual(res.status, 302);
    const after = get("SELECT status FROM orders WHERE reference = ?", selfCancelledReference).status;
    assert.strictEqual(after, "annulee", "la commande n'a pas été annulée");
  });

  await check("l'annulation côté client émet elle aussi un avoir", async () => {
    const order = get("SELECT * FROM orders WHERE reference = ?", selfCancelledReference);
    const facture = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'facture'", order.id);
    const avoir = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'avoir'", order.id);
    assert.ok(facture, "aucune facture n'avait été émise à la commande");
    assert.ok(avoir, "l'annulation par le client n'a pas déclenché d'avoir");
    assert.strictEqual(avoir.total_cents, -facture.total_cents, "montant de l'avoir incohérent avec la facture");

    const pdf = await client.get(`/compte/factures/${avoir.number}.pdf`);
    assert.strictEqual(pdf.status, 200);
    assert.ok(pdf.text.startsWith("%PDF"), "l'avoir n'est pas un PDF valide");
  });

  // -------------------------------------------------------------------------
  console.log("\nÉquipe");
  const staff = makeClient();

  await check("connexion employé", async () => {
    await staff.get("/connexion");
    const res = await staff.post("/connexion", { email: "equipe@dental-pacific.fr", password: "EquipeDP!2026" });
    assert.strictEqual(res.location, "/equipe");
  });

  await check("tableau de bord équipe", async () => {
    const res = await staff.get("/equipe");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("Commandes à traiter"));
  });

  await check("employé n'accède pas aux pages direction", async () => {
    for (const url of ["/admin", "/admin/produits", "/admin/utilisateurs", "/admin/reglages"]) {
      const res = await staff.get(url);
      assert.strictEqual(res.status, 403, `${url} accessible à un employé`);
    }
  });

  await check("réponse à un message client", async () => {
    const thread = get("SELECT * FROM threads ORDER BY id DESC LIMIT 1");
    await staff.get(`/equipe/messages?fil=${thread.id}`);
    const res = await staff.post(`/equipe/messages/${thread.id}`, { body: "Bonjour, nous revenons vers vous." });
    assert.strictEqual(res.status, 302);
    const reply = get(
      "SELECT * FROM messages WHERE thread_id = ? AND author_side = 'equipe' ORDER BY id DESC LIMIT 1",
      thread.id
    );
    assert.ok(reply, "réponse non enregistrée");
  });

  await check("mouvement de stock (réception)", async () => {
    const variantId = variantIdOf("OP104-STD");
    const before = get("SELECT stock FROM variants WHERE id = ?", variantId).stock;
    await staff.get("/equipe/stock");
    const res = await staff.post("/equipe/stock/mouvement", {
      variant_id: String(variantId),
      delta: "12",
      reason: "reception"
    });
    assert.strictEqual(res.status, 302);
    const after = get("SELECT stock FROM variants WHERE id = ?", variantId).stock;
    assert.strictEqual(after, before + 12);
  });

  await check("export CSV des commandes", async () => {
    const res = await staff.get("/equipe/commandes.csv");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("Référence;Date;Statut"), "en-tête CSV inattendu");
    assert.ok(res.text.includes(orderReference), "la commande de test est absente de l'export");
  });

  await check("export CSV du stock", async () => {
    const res = await staff.get("/equipe/stock.csv");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("OP37-STD") || res.text.includes("OP 37"), "référence attendue absente de l'export stock");
  });

  await check("export CSV des mouvements de stock", async () => {
    const res = await staff.get("/equipe/stock/mouvements.csv");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("Date;Référence"), "en-tête CSV inattendu");
  });

  await check("export CSV des clients", async () => {
    const res = await staff.get("/equipe/clients.csv");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("Marchand"), "client de test absent de l'export");
  });

  await check("un client ne peut pas accéder aux exports CSV", async () => {
    const res = await client.get("/equipe/commandes.csv");
    assert.notStrictEqual(res.status, 200);
  });

  await check("expédition avec suivi", async () => {
    await staff.get(`/equipe/commandes/${orderReference}`);
    const res = await staff.post(`/equipe/commandes/${orderReference}/expedition`, {
      carrier: "Colissimo",
      tracking_number: "6A12345678901",
      tracking_url: "https://www.laposte.fr/outils/suivre-vos-envois"
    });
    assert.strictEqual(res.status, 302);
    const order = get("SELECT * FROM orders WHERE reference = ?", orderReference);
    assert.strictEqual(order.status, "expediee");
    assert.strictEqual(order.tracking_number, "6A12345678901");
  });

  await check("bon de livraison PDF généré pour l'équipe", async () => {
    const res = await staff.get(`/equipe/commandes/${orderReference}/bon-livraison.pdf`);
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.startsWith("%PDF"), "le fichier servi n'est pas un PDF");
  });

  await check("URL de suivi non https refusée", async () => {
    const res = await staff.post(`/equipe/commandes/${orderReference}/expedition`, {
      carrier: "Colissimo",
      tracking_number: "6A12345678901",
      tracking_url: "http://exemple.invalide/suivi"
    });
    assert.ok(res.location.includes("err="), "URL http acceptée à tort");
  });

  await check("validation d'un compte professionnel", async () => {
    const pending = get("SELECT * FROM users WHERE status = 'en_attente' LIMIT 1");
    if (!pending) return;
    await staff.get("/equipe/clients");
    const res = await staff.post(`/equipe/clients/${pending.id}/valider`);
    assert.strictEqual(res.status, 302);
    const after = get("SELECT * FROM users WHERE id = ?", pending.id);
    assert.strictEqual(after.status, "actif");
    assert.ok(after.pro_verified_at, "date de vérification non renseignée");
  });

  // -------------------------------------------------------------------------
  console.log("\nDirection");
  const admin = makeClient();

  await check("connexion direction", async () => {
    await admin.get("/connexion");
    const res = await admin.post("/connexion", {
      email: "direction@dental-pacific.fr",
      password: "DirectionDP!2026"
    });
    assert.strictEqual(res.location, "/admin");
  });

  await check("tableau de bord direction", async () => {
    const res = await admin.get("/admin");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes("CA total TTC"));
    assert.ok(res.text.includes("Valeur du stock"));
  });

  await check("modification du prix et du stock d'une variante", async () => {
    const variant = get("SELECT * FROM variants WHERE sku = 'OP39-STD'");
    await admin.get(`/admin/produits/${variant.product_id}`);
    const res = await admin.post(`/admin/variantes/${variant.id}`, {
      label: "Standard",
      price: "47,50",
      stock: "40",
      stock_alert: "5"
    });
    assert.strictEqual(res.status, 302);
    const after = get("SELECT * FROM variants WHERE id = ?", variant.id);
    assert.strictEqual(after.price_cents, 4750, "prix non enregistré en centimes");
    assert.strictEqual(after.stock, 40);
    const movement = get(
      "SELECT * FROM stock_movements WHERE variant_id = ? ORDER BY id DESC LIMIT 1",
      variant.id
    );
    assert.strictEqual(movement.reason, "inventaire", "ajustement non tracé");
  });

  await check("ajout d'une variante", async () => {
    const product = get("SELECT * FROM products WHERE ref = 'OP 36'");
    const res = await admin.post(`/admin/produits/${product.id}/variantes`, {
      label: "Becs carbure",
      price: "72",
      stock: "5"
    });
    assert.strictEqual(res.status, 302);
    const created = get("SELECT * FROM variants WHERE product_id = ? AND label = 'Becs carbure'", product.id);
    assert.ok(created, "variante non créée");
    assert.strictEqual(created.price_cents, 7200);
  });

  await check("création d'un compte employé", async () => {
    const res = await admin.post("/admin/utilisateurs", {
      first_name: "Test",
      last_name: "Automatisé",
      email: `test-${Date.now()}@dental-pacific.fr`,
      role: "employe",
      password: "MotDePasse!2026"
    });
    assert.strictEqual(res.status, 302);
    assert.ok(res.location.includes("ok="), "création refusée");
  });

  await check("mot de passe trop faible refusé", async () => {
    const res = await admin.post("/admin/utilisateurs", {
      first_name: "Faible",
      last_name: "Test",
      email: `faible-${Date.now()}@dental-pacific.fr`,
      role: "employe",
      password: "azerty"
    });
    assert.ok(res.location.includes("err="), "mot de passe faible accepté");
  });

  await check("la direction ne peut pas se retirer ses droits", async () => {
    const self = get("SELECT * FROM users WHERE email = 'direction@dental-pacific.fr'");
    const res = await admin.post(`/admin/utilisateurs/${self.id}`, {
      first_name: "Jean",
      last_name: "Pacific",
      company: "",
      role: "client",
      status: "actif",
      discount: "0",
      payment_terms: "immediat",
      siret: "",
      rpps: ""
    });
    assert.ok(res.location.includes("err="), "auto-rétrogradation acceptée");
    const after = get("SELECT role FROM users WHERE id = ?", self.id);
    assert.strictEqual(after.role, "direction");
  });

  await check("sauvegarde de la base téléchargeable", async () => {
    const res = await admin.get("/admin/sauvegarde");
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.startsWith("SQLite format 3"), "le fichier téléchargé n'est pas une base SQLite valide");
  });

  await check("un employé ne peut pas télécharger la sauvegarde", async () => {
    const res = await staff.get("/admin/sauvegarde");
    assert.notStrictEqual(res.status, 200);
  });

  await check("réglages boutique enregistrés", async () => {
    await admin.get("/admin/reglages");
    const res = await admin.post("/admin/reglages", {
      shop_name: "Dental Pacific",
      shop_tagline: "Orthodontie",
      banner_message: "",
      contact_email: "dental-pacific@neuf.fr",
      contact_phone: "+33 1 43 68 00 00",
      order_prefix: "DP",
      invoice_prefix: "FA",
      shipping_standard: "9,90",
      free_shipping_threshold: "350",
      low_stock_alert: "3",
      public_prices: "1",
      auto_validate_accounts: "1"
    });
    assert.strictEqual(res.status, 302);
    const { getSetting } = require(path.join(__dirname, "..", "src", "db"));
    assert.strictEqual(getSetting("shipping_standard_cents"), "990");
    assert.strictEqual(getSetting("maintenance"), "0");
  });

  await check("journal d'audit alimenté", async () => {
    const res = await admin.get("/admin/journal");
    assert.strictEqual(res.status, 200);
    const entries = all("SELECT * FROM audit_log ORDER BY id DESC LIMIT 20");
    assert.ok(entries.some((e) => e.action === "variante_modifiee"), "action non journalisée");
    assert.ok(entries.every((e) => !/mot de passe\s*:/i.test(e.detail)), "le journal contient un secret");
  });

  await check("aucune pagination affichée quand tout tient sur une page", async () => {
    const res = await admin.get("/admin/journal");
    assert.strictEqual(res.status, 200);
    assert.ok(!res.text.includes("pagination-page"), "pagination affichée alors qu'une seule page existe");
  });

  await check("le journal d'audit se pagine sans perdre d'entrées", async () => {
    // Peu d'actions en conditions de test réelles : on force le volume
    // pour vérifier la pagination elle-même, pas seulement son absence.
    for (let i = 0; i < 60; i += 1) {
      run(
        "INSERT INTO audit_log (actor, action, target, detail, ip) VALUES ('test', 'test_pagination', ?, '', '')",
        `entree-${i}`
      );
    }
    const page1 = await admin.get("/admin/journal");
    const page2 = await admin.get("/admin/journal?page=2");
    assert.strictEqual(page1.status, 200);
    assert.strictEqual(page2.status, 200);
    assert.ok(page1.text.includes("Page 1 / 2") || page1.text.includes("Page 1 /"), "numéro de page absent sur la page 1");
    assert.ok(page2.text.includes("Page 2"), "numéro de page absent sur la page 2");
    assert.notStrictEqual(page1.text, page2.text, "la page 2 affiche le même contenu que la page 1");
    assert.ok(page1.text.includes("entree-59"), "l'entrée la plus récente devrait être en page 1");
    assert.ok(!page1.text.includes("entree-0<"), "une entrée de la page 2 apparaît en page 1");
  });

  await check("la liste des commandes se pagine correctement", async () => {
    const total = get("SELECT COUNT(*) AS n FROM orders").n;
    const page1 = await admin.get("/equipe/commandes");
    assert.strictEqual(page1.status, 200);
    if (total > 50) {
      const page2 = await admin.get("/equipe/commandes?page=2");
      assert.strictEqual(page2.status, 200);
      assert.notStrictEqual(page1.text, page2.text, "la page 2 affiche le même contenu que la page 1");
    } else {
      // Avec peu de commandes, la pagination doit rester invisible plutôt
      // que d'afficher « Page 1 / 1 » inutilement.
      assert.ok(!page1.text.includes("pagination-page"), "pagination affichée alors qu'une seule page existe");
    }
  });

  await check("annulation d'une commande recrédite le stock", async () => {
    const order = get("SELECT * FROM orders WHERE reference = ?", orderReference);
    const item = get("SELECT * FROM order_items WHERE order_id = ? LIMIT 1", order.id);
    const before = get("SELECT stock FROM variants WHERE id = ?", item.variant_id).stock;

    await admin.get(`/equipe/commandes/${orderReference}`);
    const res = await admin.post(`/equipe/commandes/${orderReference}/statut`, {
      status: "annulee",
      payment_status: "remboursee"
    });
    assert.strictEqual(res.status, 302);

    const after = get("SELECT stock FROM variants WHERE id = ?", item.variant_id).stock;
    assert.strictEqual(after, before + item.qty, "stock non recrédité");

    // Deuxième annulation : le stock ne doit pas bouger une seconde fois.
    await admin.post(`/equipe/commandes/${orderReference}/statut`, {
      status: "annulee",
      payment_status: "remboursee"
    });
    const again = get("SELECT stock FROM variants WHERE id = ?", item.variant_id).stock;
    assert.strictEqual(again, after, "stock recrédité deux fois");
  });

  await check("l'annulation émet un avoir conforme et ne touche jamais la facture d'origine", async () => {
    const order = get("SELECT * FROM orders WHERE reference = ?", orderReference);
    const facture = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'facture'", order.id);
    const avoir = get("SELECT * FROM invoices WHERE order_id = ? AND kind = 'avoir'", order.id);

    assert.ok(facture, "la facture d'origine a disparu");
    assert.ok(avoir, "aucun avoir émis après l'annulation");
    assert.notStrictEqual(avoir.number, facture.number, "l'avoir réutilise le numéro de la facture");
    assert.ok(/^AV-\d{4}-\d{5}$/.test(avoir.number), `numéro d'avoir inattendu : ${avoir.number}`);
    assert.strictEqual(avoir.total_cents, -order.total_cents, "l'avoir ne crédite pas le montant exact de la commande");

    const facturePdf = await admin.get(`/equipe/factures/${facture.number}.pdf`);
    assert.ok(facturePdf.text.startsWith("%PDF"), "la facture d'origine n'est plus téléchargeable après l'avoir");

    const avoirPdf = await admin.get(`/equipe/factures/${avoir.number}.pdf`);
    assert.ok(avoirPdf.text.startsWith("%PDF"), "l'avoir n'est pas un PDF valide");

    // Une seconde annulation (déjà couverte ci-dessus pour le stock) ne doit
    // jamais générer un second avoir pour la même commande.
    const avoirCount = get(
      "SELECT COUNT(*) AS n FROM invoices WHERE order_id = ? AND kind = 'avoir'",
      order.id
    ).n;
    assert.strictEqual(avoirCount, 1, "un avoir en double a été émis pour la même commande");
  });

  await check("déconnexion invalide la session", async () => {
    await admin.post("/deconnexion");
    const res = await admin.get("/admin");
    assert.strictEqual(res.status, 302);
  });

  // -------------------------------------------------------------------------
  console.log("\nInscription");
  const newcomer = makeClient();

  await check("inscription refuse un SIRET invalide", async () => {
    await newcomer.get("/inscription");
    const res = await newcomer.post("/inscription", {
      first_name: "Marc",
      last_name: "Dupont",
      company: "Cabinet Dupont",
      profession: "Chirurgien-dentiste",
      email: `marc-${Date.now()}@example.fr`,
      siret: "12345678901234",
      password: "MotDePasse!2026",
      password2: "MotDePasse!2026",
      accept_cgv: "1"
    });
    assert.strictEqual(res.status, 400);
    assert.ok(res.text.includes("SIRET"), "erreur SIRET non affichée");
  });

  await check("inscription valide et connexion automatique", async () => {
    const email = `marc-${Date.now()}@example.fr`;
    const res = await newcomer.post("/inscription", {
      first_name: "Marc",
      last_name: "Dupont",
      company: "Cabinet Dupont",
      profession: "Chirurgien-dentiste",
      email,
      siret: "55210055400013",
      rpps: "10101234567",
      password: "MotDePasse!2026",
      password2: "MotDePasse!2026",
      accept_cgv: "1"
    });
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.location, "/compte");
    const created = get("SELECT * FROM users WHERE email = ?", email);
    assert.ok(created, "compte non créé");
    assert.ok(created.password_hash.startsWith("scrypt$"), "mot de passe non haché avec scrypt");
    assert.ok(!created.password_hash.includes("MotDePasse"), "mot de passe stocké en clair");
  });

  // -------------------------------------------------------------------------
  console.log("\nCommande sans compte");
  const anon = makeClient();
  let guestReference = "";
  const guestEmail = `invite-${Date.now()}@example.fr`;

  await check("commande invitée aboutit sans création de compte", async () => {
    await anon.get("/catalogue");
    const variantId = variantIdOf("OP12-STD");
    await anon.post("/panier/ajouter", { variant_id: String(variantId), qty: "1" });
    const res = await anon.post("/commande", {
      first_name: "Claire",
      last_name: "Invitee",
      company: "Cabinet Test Invité",
      email: guestEmail,
      phone: "0102030405",
      siret: "",
      rpps: "",
      ship_recipient: "Cabinet Test Invité",
      ship_line1: "1 rue du Test",
      ship_postal: "75001",
      ship_city: "Paris",
      ship_country: "France",
      billing_same: "1",
      payment_method: "virement",
      accept_cgv: "1"
    });
    assert.strictEqual(res.status, 302, `redirection attendue, reçu ${res.status}`);
    guestReference = res.location.split("/").pop();
    const order = get("SELECT * FROM orders WHERE reference = ?", guestReference);
    assert.strictEqual(order.user_id, null, "la commande invitée ne devrait tenir à aucun compte");
  });

  await check("la confirmation reste accessible via le laissez-passer", async () => {
    const res = await anon.get(`/commande/confirmation/${guestReference}`);
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.includes(guestReference));
  });

  await check("la facture invitée est accessible sans compte", async () => {
    const res = await anon.get(`/commande/${guestReference}/facture.pdf`);
    assert.strictEqual(res.status, 200);
    assert.ok(res.text.startsWith("%PDF"), "le fichier servi n'est pas un PDF");
  });

  await check("sans laissez-passer, la confirmation redirige vers le suivi", async () => {
    const freshBrowser = makeClient();
    const res = await freshBrowser.get(`/commande/confirmation/${guestReference}`);
    assert.strictEqual(res.status, 302);
    assert.ok(res.location.startsWith("/suivi-commande"), `redirection inattendue : ${res.location}`);
  });

  await check("le suivi refuse une adresse e-mail incorrecte", async () => {
    const freshBrowser = makeClient();
    await freshBrowser.get("/suivi-commande");
    const res = await freshBrowser.post("/suivi-commande", {
      reference: guestReference,
      email: "mauvaise-adresse@example.fr"
    });
    assert.strictEqual(res.status, 404);
    assert.ok(res.text.includes("Aucune commande"));
  });

  await check("le suivi retrouve la commande avec la bonne référence et le bon e-mail", async () => {
    const freshBrowser = makeClient();
    await freshBrowser.get("/suivi-commande");
    const res = await freshBrowser.post("/suivi-commande", { reference: guestReference, email: guestEmail });
    assert.strictEqual(res.status, 302);
    assert.strictEqual(res.location, `/commande/confirmation/${guestReference}`);

    const confirmation = await freshBrowser.get(res.location);
    assert.strictEqual(confirmation.status, 200);
    assert.ok(confirmation.text.includes(guestReference), "commande retrouvée mais non affichée");

    const invoice = await freshBrowser.get(`/commande/${guestReference}/facture.pdf`);
    assert.strictEqual(invoice.status, 200, "facture inaccessible après un suivi réussi");
  });

  await check("un tiers sans laissez-passer ne peut pas usurper la commande d'un autre", async () => {
    const stranger = makeClient();
    const pdf = await stranger.get(`/commande/${guestReference}/facture.pdf`);
    assert.notStrictEqual(pdf.status, 200, "la facture ne doit pas être accessible sans preuve d'identité");
  });

  // -------------------------------------------------------------------------
  server.close();
  console.log(`\n${passed} test(s) réussi(s), ${failures} échec(s).`);
  process.exit(failures ? 1 : 0);
}

function variantIdOf(sku) {
  const row = get("SELECT id FROM variants WHERE sku = ?", sku);
  if (!row) throw new Error(`SKU introuvable : ${sku}`);
  return row.id;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
