"use strict";

const { run, all } = require("../db");
const { clientIp } = require("./auth");

/**
 * Journal d'audit : toute action sensible du back-office y laisse une trace
 * horodatée et nominative. Aucune donnée sensible (mot de passe, jeton) n'y
 * est écrite.
 */
function log(req, action, { target = "", detail = "" } = {}) {
  const user = req?.user || null;
  run(
    "INSERT INTO audit_log (user_id, actor, action, target, detail, ip) VALUES (?, ?, ?, ?, ?, ?)",
    user ? user.id : null,
    user ? `${user.email} (${user.role})` : "anonyme",
    String(action).slice(0, 80),
    String(target).slice(0, 120),
    String(detail).slice(0, 500),
    req ? clientIp(req) : ""
  );
}

function recent(limit = 200) {
  return all("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?", limit);
}

module.exports = { log, recent };
