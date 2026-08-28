"use strict";

const crypto = require("crypto");
const config = require("../config");
const { get, run } = require("../db");

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };
const SESSION_COOKIE = "dp_session";
const CART_COOKIE = "dp_cart";
const MAX_FAILED_LOGINS = 8;
const LOCK_MINUTES = 15;

// ---------------------------------------------------------------------------
// Mots de passe
// ---------------------------------------------------------------------------

/** scrypt + sel aléatoire. Format : scrypt$N$r$p$sel$hash (tout en hex). */
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  const derived = crypto.scryptSync(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltHex, hashHex] = String(stored).split("$");
    if (scheme !== "scrypt") return false;
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(hashHex, "hex");
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024
    });
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/**
 * Politique de mot de passe : 10 caractères minimum avec trois familles de
 * caractères. Renvoie un message d'erreur ou null.
 */
function checkPasswordPolicy(password) {
  const value = String(password || "");
  if (value.length < 10) return "Le mot de passe doit contenir au moins 10 caractères.";
  if (value.length > 200) return "Mot de passe trop long.";
  const families = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((re) => re.test(value)).length;
  if (families < 3) {
    return "Le mot de passe doit combiner au moins trois types de caractères (minuscules, majuscules, chiffres, symboles).";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Cookies signés
// ---------------------------------------------------------------------------

function sign(value) {
  const mac = crypto.createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
  return `${value}.${mac}`;
}

function unsign(signed) {
  if (typeof signed !== "string") return null;
  const index = signed.lastIndexOf(".");
  if (index === -1) return null;
  const value = signed.slice(0, index);
  const mac = signed.slice(index + 1);
  const expected = crypto.createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return value;
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function setCookie(res, name, value, { maxAgeMs = null, httpOnly = true } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, "Path=/", "SameSite=Lax"];
  if (httpOnly) parts.push("HttpOnly");
  if (config.secureCookies) parts.push("Secure");
  if (maxAgeMs !== null) parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  appendHeader(res, "Set-Cookie", parts.join("; "));
}

function clearCookie(res, name) {
  const parts = [`${name}=`, "Path=/", "SameSite=Lax", "Max-Age=0", "HttpOnly"];
  if (config.secureCookies) parts.push("Secure");
  appendHeader(res, "Set-Cookie", parts.join("; "));
}

function appendHeader(res, name, value) {
  const current = res.getHeader(name);
  if (!current) res.setHeader(name, [value]);
  else if (Array.isArray(current)) res.setHeader(name, current.concat(value));
  else res.setHeader(name, [current, value]);
}

// ---------------------------------------------------------------------------
// Sessions serveur (table sessions : révocables, contrairement à un JWT)
// ---------------------------------------------------------------------------

function createSession(res, user, req) {
  const id = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + config.sessionTtlMs).toISOString().replace("T", " ").slice(0, 19);
  run(
    "INSERT INTO sessions (id, user_id, ip, user_agent, expires_at) VALUES (?, ?, ?, ?, ?)",
    id,
    user.id,
    clientIp(req),
    String(req.headers["user-agent"] || "").slice(0, 250),
    expiresAt
  );
  setCookie(res, SESSION_COOKIE, sign(id), { maxAgeMs: config.sessionTtlMs });
  return id;
}

function destroySession(req, res) {
  const raw = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const id = unsign(raw);
  if (id) run("DELETE FROM sessions WHERE id = ?", id);
  clearCookie(res, SESSION_COOKIE);
}

function destroyAllSessionsForUser(userId) {
  run("DELETE FROM sessions WHERE user_id = ?", userId);
}

function readSession(req) {
  const raw = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const id = unsign(raw);
  if (!id) return null;
  const row = get(
    `SELECT s.id AS session_id, u.*
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > datetime('now') AND u.deleted_at IS NULL`,
    id
  );
  if (!row) return null;
  if (row.status === "suspendu") return null;
  return row;
}

function purgeExpiredSessions() {
  run("DELETE FROM sessions WHERE expires_at <= datetime('now')");
}

// ---------------------------------------------------------------------------
// Verrouillage de compte après échecs répétés
// ---------------------------------------------------------------------------

function isLocked(user) {
  if (!user || !user.locked_until) return false;
  return new Date(`${user.locked_until}Z`).getTime() > Date.now();
}

function registerFailedLogin(user) {
  const failed = (user.failed_logins || 0) + 1;
  if (failed >= MAX_FAILED_LOGINS) {
    run(
      `UPDATE users SET failed_logins = 0, locked_until = datetime('now', '+${LOCK_MINUTES} minutes') WHERE id = ?`,
      user.id
    );
  } else {
    run("UPDATE users SET failed_logins = ? WHERE id = ?", failed, user.id);
  }
}

function registerSuccessfulLogin(user) {
  run(
    "UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?",
    user.id
  );
}

// ---------------------------------------------------------------------------
// CSRF : double soumission (cookie lisible + champ de formulaire)
// ---------------------------------------------------------------------------

const CSRF_COOKIE = "dp_csrf";

function ensureCsrfToken(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const existing = unsign(cookies[CSRF_COOKIE]);
  if (existing) return existing;
  const token = crypto.randomBytes(24).toString("base64url");
  setCookie(res, CSRF_COOKIE, sign(token), { maxAgeMs: config.sessionTtlMs, httpOnly: false });
  return token;
}

function verifyCsrf(req) {
  const cookies = parseCookies(req.headers.cookie);
  const expected = unsign(cookies[CSRF_COOKIE]);
  const provided = (req.body && req.body._csrf) || req.headers["x-csrf-token"];
  if (!expected || !provided) return false;
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(provided));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) return forwarded.split(",")[0].trim();
  return req.socket?.remoteAddress || "";
}

function hashIp(ip) {
  return crypto.createHmac("sha256", config.sessionSecret).update(String(ip)).digest("hex").slice(0, 32);
}

module.exports = {
  SESSION_COOKIE,
  CART_COOKIE,
  CSRF_COOKIE,
  hashPassword,
  verifyPassword,
  checkPasswordPolicy,
  sign,
  unsign,
  parseCookies,
  setCookie,
  clearCookie,
  createSession,
  destroySession,
  destroyAllSessionsForUser,
  readSession,
  purgeExpiredSessions,
  isLocked,
  registerFailedLogin,
  registerSuccessfulLogin,
  ensureCsrfToken,
  verifyCsrf,
  clientIp,
  hashIp,
  LOCK_MINUTES
};
