"use strict";

/**
 * Optimise les visuels produits : les fichiers d'origine issus du catalogue
 * papier montent à 933 Ko l'unité, ce qui rendait la page catalogue très lourde.
 * Chaque image est redimensionnée (1000 px de côté maximum) et réencodée en
 * WebP à côté de l'original, qui est conservé dans `_source/`.
 *
 *   node scripts/optimize-images.js
 *
 * Les visuels déposés par la direction depuis /admin ne passent pas par ce
 * script : relancez-le après un import massif si besoin.
 */

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const DIR = path.join(__dirname, "..", "public", "assets", "pinces");
const SOURCE_DIR = path.join(DIR, "_source");
const MAX_SIDE = 1000;
const QUALITY = 80;

async function main() {
  fs.mkdirSync(SOURCE_DIR, { recursive: true });

  const files = fs
    .readdirSync(DIR)
    .filter((name) => /\.(jpe?g|png)$/i.test(name))
    .filter((name) => fs.statSync(path.join(DIR, name)).isFile());

  if (!files.length) {
    console.log("Rien à optimiser (les originaux sont déjà dans _source/).");
    return;
  }

  let before = 0;
  let after = 0;

  for (const name of files) {
    const input = path.join(DIR, name);
    const output = path.join(DIR, `${path.parse(name).name}.webp`);

    const stats = fs.statSync(input);
    before += stats.size;

    await sharp(input)
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: QUALITY })
      .toFile(output);

    after += fs.statSync(output).size;
    fs.renameSync(input, path.join(SOURCE_DIR, name));
    console.log(`  ${name} → ${path.basename(output)}  ${kb(stats.size)} → ${kb(fs.statSync(output).size)}`);
  }

  console.log(
    `\n${files.length} visuel(s) : ${kb(before)} → ${kb(after)} ` +
      `(${Math.round((1 - after / before) * 100)} % de moins). Originaux conservés dans _source/.`
  );
}

function kb(bytes) {
  return `${Math.round(bytes / 1024)} Ko`;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
