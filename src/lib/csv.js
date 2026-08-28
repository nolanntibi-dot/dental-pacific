"use strict";

/**
 * Génère un CSV compatible Excel/LibreOffice à partir de lignes d'objets.
 * BOM UTF-8 en tête (Excel sinon interprète les accents en Latin-1),
 * séparateur point-virgule (convention française — Excel FR l'attend).
 */
function toCsv(rows, columns) {
  const header = columns.map((c) => c.label).join(";");
  const body = rows
    .map((row) => columns.map((c) => cell(c.value(row))).join(";"))
    .join("\r\n");
  return "﻿" + header + "\r\n" + body;
}

function cell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Envoie la réponse CSV avec les en-têtes appropriés au téléchargement. */
function sendCsv(res, filename, rows, columns) {
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.type("text/csv; charset=utf-8");
  res.send(toCsv(rows, columns));
}

module.exports = { toCsv, sendCsv };
