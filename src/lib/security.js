"use strict";

const config = require("../config");

/**
 * En-têtes de sécurité. La CSP est stricte : pas de script inline, pas de
 * source distante hormis Google Fonts (feuille + fichiers de police).
 */
function securityHeaders(req, res, next) {
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "object-src 'none'"
    ].join("; ")
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  if (config.secureCookies) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  res.removeHeader("X-Powered-By");
  next();
}

/**
 * Limiteur de débit en mémoire (fenêtre glissante par tranche fixe).
 * Suffisant pour un mono-processus ; à remplacer par Redis en cas de scale-out.
 */
function createRateLimiter({ windowMs, max, key, message }) {
  const hits = new Map();

  setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(k);
    }
  }, windowMs).unref();

  return function rateLimit(req, res, next) {
    const id = key ? key(req) : req.ip;
    const now = Date.now();
    let entry = hits.get(id);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(id, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429);
      if (req.accepts("html")) {
        return res.send(
          `<!doctype html><meta charset="utf-8"><title>Trop de requêtes</title>` +
            `<p style="font-family:system-ui;padding:40px">${message || "Trop de requêtes."} Réessayez dans ${retryAfter} s.</p>`
        );
      }
      return res.json({ error: message || "Trop de requêtes.", retryAfter });
    }
    return next();
  };
}

/** Anti-timing : ralentit toutes les réponses d'authentification de façon uniforme. */
function constantDelay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { securityHeaders, createRateLimiter, constantDelay };
