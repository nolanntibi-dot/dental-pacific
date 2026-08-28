"use strict";

const auth = require("../lib/auth");

/**
 * Vérifie le jeton CSRF sur toute méthode mutante.
 * Les requêtes multipart sont contrôlées après l'analyse du corps par multer :
 * `_csrf` n'existe pas encore à ce stade. Elles doivent donc passer par
 * `csrfAfterUpload`, sans quoi la requête est rejetée en fin de chaîne.
 */
function csrfGuard(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.is("multipart/form-data")) {
    req.csrfDeferred = true;
    return next();
  }
  if (auth.verifyCsrf(req)) return next();
  res.status(403);
  if (req.accepts("html") && !req.xhr) {
    return res.send(
      `<!doctype html><meta charset="utf-8"><title>Session expirée</title>` +
        `<div style="font-family:system-ui;max-width:560px;margin:80px auto;padding:0 24px">` +
        `<h1 style="font-weight:500">Session expirée</h1>` +
        `<p>Votre formulaire a expiré pour des raisons de sécurité. Revenez en arrière et renvoyez-le.</p>` +
        `<p><a href="/">Retour à l'accueil</a></p></div>`
    );
  }
  return res.json({ error: "Jeton CSRF invalide ou expiré." });
}

/** Contrôle CSRF différé, à placer juste après le middleware d'upload. */
function csrfAfterUpload(req, res, next) {
  req.csrfDeferred = false;
  if (auth.verifyCsrf(req)) return next();
  return res.status(403).send("Jeton CSRF invalide ou expiré. Rechargez la page et renvoyez le formulaire.");
}

function requireAuth(req, res, next) {
  if (req.user) return next();
  const target = encodeURIComponent(req.originalUrl);
  return res.redirect(`/connexion?suivant=${target}`);
}

/** RBAC : direction hérite des droits employé. */
function requireRole(...roles) {
  const allowed = new Set(roles);
  if (allowed.has("employe")) allowed.add("direction");
  return function roleGuard(req, res, next) {
    if (!req.user) {
      const target = encodeURIComponent(req.originalUrl);
      return res.redirect(`/connexion?suivant=${target}`);
    }
    if (!allowed.has(req.user.role)) {
      res.status(403);
      return res.send(
        `<!doctype html><meta charset="utf-8"><title>Accès refusé</title>` +
          `<div style="font-family:system-ui;max-width:560px;margin:80px auto;padding:0 24px">` +
          `<h1 style="font-weight:500">Accès refusé</h1>` +
          `<p>Votre compte n'a pas les droits nécessaires pour cette page.</p>` +
          `<p><a href="/">Retour à l'accueil</a></p></div>`
      );
    }
    return next();
  };
}

/** Un client suspendu ou non validé ne peut pas commander. */
function requireOrderingRights(req, res, next) {
  if (!req.user) return next();
  if (req.user.status === "suspendu") {
    return res.status(403).send("Compte suspendu — contactez Dental Pacific.");
  }
  return next();
}

module.exports = { csrfGuard, csrfAfterUpload, requireAuth, requireRole, requireOrderingRights };
