"use strict";

const fs = require("fs");
const path = require("path");
const config = require("../config");

/**
 * Transport e-mail. Sans SMTP configuré, chaque message est écrit dans
 * data/mail/ : le site reste testable de bout en bout hors ligne, et rien
 * n'est envoyé par erreur à de vraies adresses pendant les démonstrations.
 */
function send({ to, subject, text, html = "" }) {
  const record = {
    date: new Date().toISOString(),
    from: config.smtp.from,
    to,
    subject,
    text,
    html
  };

  if (!config.smtp.host) {
    fs.mkdirSync(config.mailDir, { recursive: true });
    const safe = String(to).replace(/[^a-z0-9@._-]/gi, "_");
    const file = path.join(config.mailDir, `${Date.now()}-${safe}.txt`);
    fs.writeFileSync(
      file,
      [
        `Date: ${record.date}`,
        `De: ${record.from}`,
        `À: ${record.to}`,
        `Objet: ${record.subject}`,
        "",
        record.text
      ].join("\n"),
      "utf8"
    );
    return { delivered: false, stored: file };
  }

  // Un envoi SMTP réel demande une bibliothèque dédiée (nodemailer) et des
  // identifiants : le point d'entrée est prêt, le branchement reste à faire.
  throw new Error(
    "SMTP configuré mais aucun transport branché. Installez nodemailer et complétez lib/mailer.js."
  );
}

module.exports = { send };
