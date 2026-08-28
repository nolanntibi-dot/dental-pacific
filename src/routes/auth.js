"use strict";

const crypto = require("crypto");
const express = require("express");
const { get, run, getSetting } = require("../db");
const auth = require("../lib/auth");
const validate = require("../lib/validate");
const audit = require("../lib/audit");
const mailer = require("../lib/mailer");
const views = require("../views/account");
const { createRateLimiter, constantDelay } = require("../lib/security");
const { viewCtx } = require("./public");

const router = express.Router();

const loginLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 20,
  key: (req) => `login:${auth.clientIp(req)}`,
  message: "Trop de tentatives de connexion."
});

const registerLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  key: (req) => `register:${auth.clientIp(req)}`,
  message: "Trop de créations de compte depuis cette adresse."
});

// ---------------------------------------------------------------------------
// Connexion
// ---------------------------------------------------------------------------

router.get("/connexion", (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  res.send(
    views.loginPage(viewCtx(req, res), {
      error: "",
      message: req.query.inscrit ? "Compte créé. Vous pouvez vous connecter." : "",
      next: validate.str(req.query.suivant, { max: 200 })
    })
  );
});

router.post("/connexion", loginLimiter, async (req, res) => {
  const email = validate.str(req.body.email, { max: 254 }).toLowerCase();
  const password = String(req.body.password || "");
  const next = safeNext(req.body.next);

  // Délai constant : empêche de distinguer « compte inexistant » de
  // « mot de passe faux » par le temps de réponse.
  await constantDelay(120);

  const user = get("SELECT * FROM users WHERE email = ? AND deleted_at IS NULL", email);
  const fail = (message) =>
    res.status(401).send(views.loginPage(viewCtx(req, res), { error: message, message: "", next, email }));

  if (!user) {
    audit.log(req, "connexion_echouee", { target: email, detail: "compte inconnu" });
    return fail("Identifiants incorrects.");
  }
  if (auth.isLocked(user)) {
    return fail(`Compte temporairement verrouillé après plusieurs échecs. Réessayez dans ${auth.LOCK_MINUTES} minutes.`);
  }
  if (user.status === "suspendu") {
    audit.log(req, "connexion_refusee", { target: email, detail: "compte suspendu" });
    return fail("Ce compte est suspendu. Contactez Dental Pacific.");
  }
  if (!auth.verifyPassword(password, user.password_hash)) {
    auth.registerFailedLogin(user);
    audit.log(req, "connexion_echouee", { target: email, detail: "mot de passe invalide" });
    return fail("Identifiants incorrects.");
  }

  auth.registerSuccessfulLogin(user);
  auth.createSession(res, user, req);
  req.user = user;
  audit.log(req, "connexion", { target: email });

  return res.redirect(next || homeFor(user));
});

router.post("/deconnexion", (req, res) => {
  if (req.user) audit.log(req, "deconnexion", { target: req.user.email });
  auth.destroySession(req, res);
  res.redirect("/");
});

// ---------------------------------------------------------------------------
// Inscription
// ---------------------------------------------------------------------------

router.get("/inscription", (req, res) => {
  if (req.user) return res.redirect(homeFor(req.user));
  res.send(views.registerPage(viewCtx(req, res), { error: "", values: {} }));
});

router.post("/inscription", registerLimiter, (req, res) => {
  const values = {
    first_name: validate.str(req.body.first_name, { max: 80 }),
    last_name: validate.str(req.body.last_name, { max: 80 }),
    company: validate.str(req.body.company, { max: 160 }),
    profession: validate.str(req.body.profession, { max: 80 }),
    phone: validate.str(req.body.phone, { max: 30 }),
    siret: validate.str(req.body.siret, { max: 20 }),
    rpps: validate.str(req.body.rpps, { max: 20 }),
    email: validate.str(req.body.email, { max: 254 })
  };

  try {
    const email = validate.email(values.email);
    const password = String(req.body.password || "");
    const policyError = auth.checkPasswordPolicy(password);
    if (policyError) throw new validate.ValidationError(policyError);
    if (password !== String(req.body.password2 || "")) {
      throw new validate.ValidationError("Les deux mots de passe ne correspondent pas.");
    }
    if (!validate.bool(req.body.accept_cgv)) {
      throw new validate.ValidationError("Vous devez accepter les CGV et confirmer votre qualité de professionnel.");
    }

    validate.required(values.first_name, "Le prénom");
    validate.required(values.last_name, "Le nom");
    validate.required(values.company, "Le cabinet");
    const siret = validate.siret(values.siret);
    const rpps = validate.rpps(values.rpps);
    const phone = validate.phone(values.phone);

    if (get("SELECT id FROM users WHERE email = ?", email)) {
      throw new validate.ValidationError("Un compte existe déjà avec cette adresse e-mail.");
    }

    const autoValidate = getSetting("auto_validate_accounts") === "1";
    run(
      `INSERT INTO users (email, password_hash, role, status, first_name, last_name, phone,
                          company, siret, rpps, profession, marketing_consent)
       VALUES (?, ?, 'client', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      email,
      auth.hashPassword(password),
      autoValidate ? "actif" : "en_attente",
      values.first_name,
      values.last_name,
      phone,
      values.company,
      siret,
      rpps,
      values.profession,
      validate.bool(req.body.marketing) ? 1 : 0
    );

    const user = get("SELECT * FROM users WHERE email = ?", email);
    run(
      "INSERT INTO consents (user_id, purpose, granted, ip_hash) VALUES (?, 'cgv_confidentialite', 1, ?)",
      user.id,
      auth.hashIp(auth.clientIp(req))
    );

    audit.log(req, "inscription", { target: email, detail: values.company });

    mailer.send({
      to: email,
      subject: "Votre compte professionnel Dental Pacific",
      text: [
        `Bonjour ${values.first_name},`,
        "",
        "Votre compte professionnel Dental Pacific a bien été créé.",
        autoValidate
          ? "Vous pouvez dès à présent commander depuis votre espace cabinet."
          : "Notre équipe vérifie vos informations professionnelles ; vous serez informé dès validation.",
        "",
        "L'équipe Dental Pacific"
      ].join("\n")
    });

    auth.createSession(res, user, req);
    return res.redirect("/compte");
  } catch (error) {
    return res
      .status(error.status || 400)
      .send(views.registerPage(viewCtx(req, res), { error: error.message, values }));
  }
});

// ---------------------------------------------------------------------------
// Mot de passe oublié
// ---------------------------------------------------------------------------

const resetLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 8,
  key: (req) => `reset:${auth.clientIp(req)}`,
  message: "Trop de demandes de réinitialisation."
});

router.get("/mot-de-passe-oublie", (req, res) => {
  res.send(views.forgotPage(viewCtx(req, res), { message: "", error: "" }));
});

router.post("/mot-de-passe-oublie", resetLimiter, (req, res) => {
  const email = validate.str(req.body.email, { max: 254 }).toLowerCase();
  const user = get("SELECT * FROM users WHERE email = ? AND deleted_at IS NULL", email);

  // Réponse identique que le compte existe ou non (pas d'énumération).
  if (user) {
    const token = crypto.randomBytes(32).toString("base64url");
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    run("DELETE FROM password_resets WHERE user_id = ?", user.id);
    run(
      "INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', '+1 hour'))",
      tokenHash,
      user.id
    );
    const link = `${req.protocol}://${req.get("host")}/reinitialiser?token=${token}`;
    mailer.send({
      to: email,
      subject: "Réinitialisation de votre mot de passe Dental Pacific",
      text: `Bonjour,\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure) :\n${link}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message.\n\nL'équipe Dental Pacific`
    });
    audit.log(req, "reinitialisation_demandee", { target: email });
  }

  res.send(
    views.forgotPage(viewCtx(req, res), {
      message: "Si un compte existe avec cette adresse, un lien de réinitialisation vient d'être envoyé.",
      error: ""
    })
  );
});

router.get("/reinitialiser", (req, res) => {
  res.send(views.resetPage(viewCtx(req, res), { token: validate.str(req.query.token, { max: 200 }), error: "" }));
});

router.post("/reinitialiser", resetLimiter, (req, res) => {
  const token = validate.str(req.body.token, { max: 200 });
  const password = String(req.body.password || "");

  try {
    const policyError = auth.checkPasswordPolicy(password);
    if (policyError) throw new validate.ValidationError(policyError);
    if (password !== String(req.body.password2 || "")) {
      throw new validate.ValidationError("Les deux mots de passe ne correspondent pas.");
    }

    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const record = get(
      "SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > datetime('now')",
      tokenHash
    );
    if (!record) throw new validate.ValidationError("Lien invalide ou expiré. Refaites une demande.");

    run("UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?",
      auth.hashPassword(password), record.user_id);
    run("UPDATE password_resets SET used_at = datetime('now') WHERE token_hash = ?", tokenHash);
    auth.destroyAllSessionsForUser(record.user_id);
    audit.log(req, "mot_de_passe_reinitialise", { target: String(record.user_id) });

    return res.redirect("/connexion?inscrit=1");
  } catch (error) {
    return res.status(400).send(views.resetPage(viewCtx(req, res), { token, error: error.message }));
  }
});

function homeFor(user) {
  if (user.role === "direction") return "/admin";
  if (user.role === "employe") return "/equipe";
  return "/compte";
}

/** N'accepte qu'un chemin interne : évite la redirection ouverte. */
function safeNext(value) {
  const next = validate.str(value, { max: 200 });
  if (!next.startsWith("/") || next.startsWith("//")) return "";
  return next;
}

module.exports = router;
