"use strict";

/**
 * Vérification de rendu : ouvre chaque écran avec le bon rôle et contrôle que
 * la page est complète (contenu attendu présent, aucun gabarit non résolu,
 * aucune trace d'erreur). Complète les tests fonctionnels de `npm run check`.
 *
 *   node scripts/render-check.js
 */

const path = require("path");
const { execFileSync } = require("child_process");

process.env.NODE_ENV = process.env.NODE_ENV || "test";

// Base de test dédiée (voir config.js) : réamorcée avant chaque run, comme
// smoke-test.js, pour ne jamais dépendre — ni interférer — avec la base dev.
execFileSync(
  process.execPath,
  [path.join(__dirname, "..", "src", "db", "seed.js"), "--reset", "--demo"],
  { env: process.env, stdio: "inherit" }
);

const app = require(path.join(__dirname, "..", "src", "server.js"));
const { get } = require(path.join(__dirname, "..", "src", "db"));

let base = "";
let problems = 0;

function makeClient() {
  const jar = new Map();
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

  function store(response) {
    for (const line of response.headers.getSetCookie?.() || []) {
      const [pair] = line.split(";");
      const eq = pair.indexOf("=");
      if (eq === -1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === "") jar.delete(name);
      else jar.set(name, value);
    }
  }

  async function request(method, url, body) {
    const headers = { Cookie: cookieHeader() };
    let payload;
    if (body) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      const params = new URLSearchParams(body);
      const signed = decodeURIComponent(jar.get("dp_csrf") || "");
      params.set("_csrf", signed.slice(0, signed.lastIndexOf(".")));
      payload = params.toString();
    }
    const response = await fetch(base + url, { method, headers, body: payload, redirect: "manual" });
    store(response);
    return { status: response.status, text: await response.text() };
  }

  return {
    get: (url) => request("GET", url),
    post: (url, body) => request("POST", url, body || {}),
    login: async (email, password) => {
      await request("GET", "/connexion");
      return request("POST", "/connexion", { email, password });
    }
  };
}

/** Signes qu'une page est cassée même si le serveur répond 200. */
const RED_FLAGS = [
  { pattern: /\[object Object\]/, label: "objet non sérialisé affiché" },
  { pattern: /undefined<\/|>undefined</, label: "valeur undefined affichée" },
  { pattern: /\$\{[a-zA-Z]/, label: "gabarit non interpolé" },
  { pattern: /Erreur du serveur/, label: "page d'erreur serveur" },
  { pattern: /NaN\s*€|€\s*NaN/, label: "montant NaN" }
];

async function page(client, url, mustContain = [], expected = 200) {
  const res = await client.get(url);
  const label = `${url}`.padEnd(42);

  if (res.status !== expected) {
    console.error(`  ÉCHEC ${label} statut ${res.status}`);
    problems += 1;
    return;
  }

  const issues = [];
  for (const flag of RED_FLAGS) {
    if (flag.pattern.test(res.text)) issues.push(flag.label);
  }
  for (const needle of mustContain) {
    if (!res.text.includes(needle)) issues.push(`« ${needle} » absent`);
  }
  if (!res.text.includes("</html>")) issues.push("page tronquée");

  if (issues.length) {
    console.error(`  ÉCHEC ${label} ${issues.join(" · ")}`);
    problems += 1;
  } else {
    console.log(`  ok   ${label} ${Math.round(res.text.length / 1024)} Ko`);
  }
}

async function main() {
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const order = get("SELECT reference FROM orders ORDER BY id DESC LIMIT 1");
  const product = get("SELECT slug FROM products ORDER BY id LIMIT 1");
  const productId = get("SELECT id FROM products ORDER BY id LIMIT 1").id;

  console.log("Site public");
  const guest = makeClient();
  await page(guest, "/", ["Dental Pacific", "cartCount"]);
  await page(guest, "/catalogue", ["Catalogue pinces"]);
  await page(guest, "/catalogue?famille=distal", ["Distal-end"]);
  await page(guest, `/produit/${product.slug}`, ["Marquage CE", "Ajouter au panier"]);
  await page(guest, "/panier", ["Mon panier"]);
  await page(guest, "/contact", ["Écrire à l'équipe"]);
  await page(guest, "/livraison", ["Commande, livraison"]);
  await page(guest, "/cgv", ["Conditions générales"]);
  await page(guest, "/confidentialite", ["RGPD"]);
  await page(guest, "/cookies", ["Cookies strictement nécessaires"]);
  await page(guest, "/mentions-legales", ["Éditeur du site"]);
  await page(guest, "/conformite", ["dispositifs médicaux"]);
  await page(guest, "/connexion", ["Connexion"]);
  await page(guest, "/inscription", ["compte professionnel"]);
  await page(guest, "/mot-de-passe-oublie", ["Mot de passe oublié"]);
  await page(guest, "/suivi-commande", ["Suivre ma commande"]);

  console.log("\nTunnel de commande");
  await guest.post("/panier/ajouter", { product_slug: product.slug, qty: "1" });
  await page(guest, "/commande", ["Coordonnées professionnelles", "Confirmer et payer"]);

  console.log("\nEspace cabinet");
  const client = makeClient();
  await client.login("cabinet@example.fr", "CabinetDP!2026");
  await page(client, "/compte", ["Tableau de bord"]);
  await page(client, "/compte/commandes", ["Mes commandes"]);
  await page(client, "/compte/factures", ["Mes factures"]);
  await page(client, "/compte/messages", ["Fils"]);
  await page(client, "/compte/profil", ["Informations professionnelles"]);
  await page(client, "/compte/donnees", ["Vos droits sur vos données"]);
  const clientOrder = get(
    "SELECT reference FROM orders WHERE user_id = (SELECT id FROM users WHERE email = 'cabinet@example.fr') ORDER BY id DESC LIMIT 1"
  );
  if (clientOrder) await page(client, `/compte/commandes/${clientOrder.reference}`, ["Suivi de commande"]);

  console.log("\nEspace équipe");
  const staff = makeClient();
  await staff.login("equipe@dental-pacific.fr", "EquipeDP!2026");
  await page(staff, "/equipe", ["Commandes à traiter"]);
  await page(staff, "/equipe/commandes", ["Référence"]);
  await page(staff, "/equipe/messages", ["Boîte de réception"]);
  await page(staff, "/equipe/stock", ["Derniers mouvements"]);
  await page(staff, "/equipe/clients", ["compte(s)"]);
  if (order) await page(staff, `/equipe/commandes/${order.reference}`, ["Traitement", "Livraison"]);

  console.log("\nEspace direction");
  const admin = makeClient();
  await admin.login("direction@dental-pacific.fr", "DirectionDP!2026");
  await page(admin, "/admin", ["CA total TTC", "Valeur du stock"]);
  await page(admin, "/admin/produits", ["référence(s)"]);
  await page(admin, "/admin/produits/nouveau", ["Nouvelle référence"]);
  await page(admin, `/admin/produits/${productId}`, ["Variantes"]);
  await page(admin, "/admin/utilisateurs", ["Créer un compte équipe"]);
  await page(admin, "/admin/reglages", ["Réglages", "Sauvegarde"]);
  await page(admin, "/admin/journal", ["Journal"]);

  console.log("\nPage inconnue");
  await page(guest, "/page-qui-nexiste-pas", ["Cette page n'existe pas"], 404);

  server.close();
  console.log(problems ? `\n${problems} page(s) en défaut.` : "\nToutes les pages se rendent correctement.");
  process.exit(problems ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
