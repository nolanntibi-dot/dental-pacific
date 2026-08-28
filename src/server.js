"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const compression = require("compression");

const config = require("./config");
const db = require("./db");
const auth = require("./lib/auth");
const { securityHeaders, createRateLimiter } = require("./lib/security");
const { ValidationError } = require("./lib/validate");
const { context } = require("./middleware/context");
const { csrfGuard } = require("./middleware/guards");
const { layout } = require("./views/layout");

const app = express();

// Derrière un reverse proxy (nginx, Caddy), l'IP réelle vient de X-Forwarded-For.
app.set("trust proxy", config.isProd ? 1 : false);
app.disable("x-powered-by");
app.set("etag", "strong");

// --- préparation de la base -------------------------------------------------
db.migrate();
db.seedDefaultSettings();
auth.purgeExpiredSessions();
fs.mkdirSync(config.uploadDir, { recursive: true });

// --- middlewares globaux ----------------------------------------------------
app.use(compression());
app.use(securityHeaders);
app.use(
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 600,
    key: (req) => `global:${auth.clientIp(req)}`,
    message: "Trop de requêtes."
  })
);
app.use(express.urlencoded({ extended: false, limit: "256kb" }));
app.use(express.json({ limit: "128kb" }));

// Fichiers statiques : cache long sur les assets versionnés par leur contenu.
app.use(
  "/assets",
  express.static(path.join(config.ROOT, "public", "assets"), {
    maxAge: config.isProd ? "30d" : 0,
    immutable: config.isProd
  })
);
app.use(
  "/uploads",
  express.static(config.uploadDir, {
    maxAge: config.isProd ? "7d" : 0,
    // Les fichiers déposés par le back-office ne doivent jamais être interprétés.
    setHeaders: (res) => {
      res.setHeader("Content-Disposition", "inline");
      res.setHeader("X-Content-Type-Options", "nosniff");
    }
  })
);

app.use(context);
app.use(csrfGuard);

// Mode maintenance : le site public est fermé, le back-office reste joignable.
app.use((req, res, next) => {
  if (db.getSetting("maintenance") !== "1") return next();
  const isStaff = req.user && (req.user.role === "employe" || req.user.role === "direction");
  const allowed = ["/connexion", "/deconnexion"].includes(req.path) || req.path.startsWith("/assets");
  if (isStaff || allowed) return next();
  return res.status(503).send(
    layout(
      { user: req.user, settings: req.settings, csrfToken: res.locals.csrfToken, cartCount: 0 },
      {
        title: "Maintenance",
        body: `<main class="main"><div class="page-wrap tight">
                 <h1 class="page-title">Site en maintenance</h1>
                 <p class="muted">Le catalogue est momentanément indisponible. Merci de revenir dans quelques instants.</p>
               </div></main>`
      }
    )
  );
});

// --- routes -----------------------------------------------------------------
app.use(require("./routes/public").router);
app.use(require("./routes/auth"));
app.use(require("./routes/checkout"));
app.use(require("./routes/account"));
app.use(require("./routes/staff"));
app.use(require("./routes/admin"));

app.get("/sante", (req, res) => {
  res.json({ ok: true, version: require("../package.json").version, env: config.env });
});

// --- 404 --------------------------------------------------------------------
app.use((req, res) => {
  res.status(404).send(
    layout(
      { user: req.user, settings: req.settings, csrfToken: res.locals.csrfToken, cartCount: res.locals.cartCount || 0 },
      {
        title: "Page introuvable",
        body: `<main class="main"><div class="page-wrap tight">
                 <p class="kicker">Erreur 404</p>
                 <h1 class="page-title">Cette page n'existe pas.</h1>
                 <p class="muted">Le lien est peut-être obsolète. Reprenez depuis le catalogue.</p>
                 <p style="margin-top:24px"><a class="btn primary" href="/catalogue">Voir le catalogue</a></p>
               </div></main>`
      }
    )
  );
});

// --- erreurs ----------------------------------------------------------------
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const isValidation = error instanceof ValidationError || error.name === "ValidationError";
  const status = isValidation ? 400 : error.status || 500;

  if (!isValidation) {
    // Trace serveur complète, message générique côté client : aucune fuite
    // de chemin, de requête SQL ou de pile d'appel vers le navigateur.
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, error);
  }

  const message = isValidation
    ? error.message
    : "Une erreur inattendue est survenue. L'incident a été enregistré.";

  if ((req.get("accept") || "").includes("application/json")) {
    return res.status(status).json({ error: message });
  }

  return res.status(status).send(
    layout(
      { user: req.user, settings: req.settings || {}, csrfToken: res.locals?.csrfToken, cartCount: 0 },
      {
        title: "Erreur",
        body: `<main class="main"><div class="page-wrap tight">
                 <p class="kicker">Erreur ${status}</p>
                 <h1 class="page-title">${status === 400 ? "Requête invalide" : "Erreur du serveur"}</h1>
                 <p class="muted">${escapeHtml(message)}</p>
                 <p style="margin-top:24px"><a class="btn primary" href="/">Retour à l'accueil</a></p>
               </div></main>`
      }
    )
  );
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]);
}

// --- démarrage --------------------------------------------------------------
if (require.main === module) {
  const server = app.listen(config.port, () => {
    console.log(`Dental Pacific — http://localhost:${config.port}  [${config.env}]`);
    if (config.payment.provider === "simulation") {
      console.log("Paiement : mode simulation (aucun flux bancaire réel).");
    }
    if (!config.smtp.host) {
      console.log(`E-mails : écrits dans ${path.relative(config.ROOT, config.mailDir)}`);
    }
  });

  // Ménage horaire des sessions expirées.
  setInterval(() => auth.purgeExpiredSessions(), 60 * 60 * 1000).unref();

  const shutdown = (signal) => {
    console.log(`\n${signal} reçu — arrêt.`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

module.exports = app;
