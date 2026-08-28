"use strict";

const { run, all, get } = require("../db");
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

const PAGE_SIZE = 50;

/** Page du journal, la plus récente en premier — le journal grossit vite. */
function page(pageNumber = 1, pageSize = PAGE_SIZE) {
  const total = get("SELECT COUNT(*) AS n FROM audit_log").n;
  const entries = all(
    "SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?",
    pageSize,
    (pageNumber - 1) * pageSize
  );
  return { entries, total, pageSize };
}

module.exports = { log, recent, page, PAGE_SIZE };
