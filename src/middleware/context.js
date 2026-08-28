"use strict";

const crypto = require("crypto");
const auth = require("../lib/auth");
const { get, run, getSettings } = require("../db");

/**
 * Attache à chaque requête : l'utilisateur de session, le panier (par jeton
 * cookie, conservé après connexion), le jeton CSRF et les réglages boutique.
 */
function context(req, res, next) {
  req.cookies = auth.parseCookies(req.headers.cookie);
  req.user = auth.readSession(req) || null;
  req.settings = getSettings();
  res.locals = res.locals || {};
  res.locals.csrfToken = auth.ensureCsrfToken(req, res);
  res.locals.user = req.user;
  res.locals.settings = req.settings;

  req.cart = resolveCart(req, res);
  res.locals.cartCount = cartCount(req.cart.id);
  next();
}

function resolveCart(req, res) {
  const signed = req.cookies[auth.CART_COOKIE];
  let token = auth.unsign(signed);

  // Panier existant rattaché au compte : il prime après connexion.
  if (req.user) {
    const owned = get("SELECT * FROM carts WHERE user_id = ? ORDER BY id DESC LIMIT 1", req.user.id);
    if (owned && token && owned.token !== token) {
      mergeCarts(token, owned);
      token = owned.token;
      auth.setCookie(res, auth.CART_COOKIE, auth.sign(token), { maxAgeMs: 1000 * 60 * 60 * 24 * 30 });
      return owned;
    }
    if (owned && !token) {
      auth.setCookie(res, auth.CART_COOKIE, auth.sign(owned.token), { maxAgeMs: 1000 * 60 * 60 * 24 * 30 });
      return owned;
    }
  }

  let cart = token ? get("SELECT * FROM carts WHERE token = ?", token) : null;

  if (!cart) {
    token = crypto.randomBytes(18).toString("base64url");
    run("INSERT INTO carts (token, user_id) VALUES (?, ?)", token, req.user ? req.user.id : null);
    cart = get("SELECT * FROM carts WHERE token = ?", token);
    auth.setCookie(res, auth.CART_COOKIE, auth.sign(token), { maxAgeMs: 1000 * 60 * 60 * 24 * 30 });
  } else if (req.user && cart.user_id !== req.user.id) {
    run("UPDATE carts SET user_id = ? WHERE id = ?", req.user.id, cart.id);
    cart.user_id = req.user.id;
  }

  return cart;
}

/** Fusionne un panier anonyme dans le panier du compte, puis le supprime. */
function mergeCarts(anonToken, targetCart) {
  const anon = get("SELECT * FROM carts WHERE token = ?", anonToken);
  if (!anon || anon.id === targetCart.id) return;
  const items = get("SELECT COUNT(*) AS n FROM cart_items WHERE cart_id = ?", anon.id);
  if (items && items.n) {
    for (const item of require("../db").all("SELECT * FROM cart_items WHERE cart_id = ?", anon.id)) {
      run(
        `INSERT INTO cart_items (cart_id, variant_id, qty) VALUES (?, ?, ?)
         ON CONFLICT(cart_id, variant_id) DO UPDATE SET qty = qty + excluded.qty`,
        targetCart.id,
        item.variant_id,
        item.qty
      );
    }
  }
  run("DELETE FROM carts WHERE id = ?", anon.id);
}

function cartCount(cartId) {
  const row = get("SELECT COALESCE(SUM(qty), 0) AS n FROM cart_items WHERE cart_id = ?", cartId);
  return row ? Number(row.n) : 0;
}

module.exports = { context, cartCount };
