"use strict";

const { esc, backofficeLayout, passwordToggle, pagination } = require("./layout");
const { euros } = require("../lib/money");
const payments = require("../lib/payments");
const { flash } = require("./public");
const { head } = require("./staff");

// ---------------------------------------------------------------------------
// Tableau de bord direction
// ---------------------------------------------------------------------------

function dashboard(ctx, { stats, topProducts, monthly, lowStock }) {
  const maxMonth = Math.max(1, ...monthly.map((m) => m.revenue));

  const body = `
    ${head("Direction", "Vue d'ensemble de l'activité, du catalogue et des équipes.")}
    <div class="bo-cards">
      <div class="bo-card"><span>CA total TTC</span><strong style="font-size:28px">${esc(euros(stats.revenue))}</strong><em>${stats.orders} commande(s)</em></div>
      <div class="bo-card"><span>Panier moyen</span><strong style="font-size:28px">${esc(euros(stats.average))}</strong><em>TTC par commande</em></div>
      <div class="bo-card"><span>Comptes clients</span><strong>${stats.customers}</strong><em>${stats.pendingCustomers} en attente de validation</em></div>
      <div class="bo-card"><span>Références actives</span><strong>${stats.products}</strong><em>${stats.lowStock} en alerte de stock</em></div>
      <div class="bo-card"><span>Valeur du stock</span><strong style="font-size:26px">${esc(euros(stats.stockValue))}</strong><em>au prix catalogue HT</em></div>
      <div class="bo-card"><span>Impayés</span><strong style="font-size:26px">${esc(euros(stats.unpaid))}</strong><em>factures non réglées</em></div>
    </div>

    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Chiffre d'affaires — 12 derniers mois</h2></div>
        <div class="bo-panel-body">
          <div style="display:flex;align-items:flex-end;gap:8px;height:190px">
            ${monthly
              .map(
                (m) => `<div style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:6px">
                  <span class="small muted">${m.revenue ? esc(euros(m.revenue)) : ""}</span>
                  <div title="${esc(m.label)} : ${esc(euros(m.revenue))}"
                       style="width:100%;background:var(--navy);height:${Math.round((m.revenue / maxMonth) * 130)}px;min-height:2px"></div>
                  <span class="small muted">${esc(m.short)}</span>
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Meilleures ventes</h2></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Référence</th><th class="right">Qté</th><th class="right">CA HT</th></tr></thead>
            <tbody>
              ${topProducts.length
                ? topProducts
                    .map(
                      (p) => `<tr><td>${esc(p.ref)}<br><span class="small muted">${esc(p.name)}</span></td>
                      <td class="right">${p.qty}</td><td class="right">${esc(euros(p.revenue))}</td></tr>`
                    )
                    .join("")
                : '<tr><td colspan="3" class="muted">Pas encore de vente enregistrée.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="bo-panel">
      <div class="bo-panel-head"><h2>À réapprovisionner</h2><a class="mini-btn" href="/equipe/stock">Gérer le stock</a></div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Référence</th><th>Désignation</th><th class="right">Disponible</th><th class="right">Seuil</th></tr></thead>
          <tbody>
            ${lowStock.length
              ? lowStock
                  .map(
                    (v) => `<tr><td><strong>${esc(v.ref)}</strong></td><td>${esc(v.name)}</td>
                    <td class="right">${v.stock - v.reserved}</td><td class="right">${v.stock_alert}</td></tr>`
                  )
                  .join("")
              : '<tr><td colspan="4" class="muted">Aucune alerte.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;

  return backofficeLayout(ctx, { title: "Direction", body, active: "admin" });
}

// ---------------------------------------------------------------------------
// Produits
// ---------------------------------------------------------------------------

function products(ctx, { products, families, query, message, error }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const body = `
    ${head("Produits", "Créer, modifier, tarifer et publier les références du catalogue.",
      `<a class="btn primary" href="/admin/produits/nouveau">Nouvelle référence</a>`)}
    ${flash(message, "success")}
    ${flash(error, "error")}

    <div class="bo-panel">
      <div class="bo-panel-head">
        <h2>${products.length} référence(s)</h2>
        <form method="get" action="/admin/produits" class="inline-form">
          <input type="text" name="q" value="${esc(query)}" placeholder="Référence ou nom">
          <button class="mini-btn" type="submit">Chercher</button>
        </form>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th></th><th>Réf.</th><th>Désignation</th><th>Famille</th><th class="right">Prix HT</th><th class="right">Stock</th><th>État</th><th></th></tr></thead>
          <tbody>
            ${products
              .map(
                (p) => `<tr>
                  <td><img src="${esc(p.image)}" alt="" style="width:46px;height:46px;object-fit:contain;background:var(--warm);border:1px solid var(--line);mix-blend-mode:multiply"></td>
                  <td><strong>${esc(p.ref)}</strong></td>
                  <td>${esc(p.name)}<br><span class="small muted">${esc(p.variant_count)} variante(s)</span></td>
                  <td class="small">${esc(p.family_label || "—")}</td>
                  <td class="right">${esc(euros(p.min_price_cents || 0))}</td>
                  <td class="right">${p.available}</td>
                  <td><span class="badge ${p.status === "actif" ? "ok" : "low"}">${esc(p.status)}</span></td>
                  <td class="actions">
                    <a class="mini-btn" href="/admin/produits/${p.id}">Éditer</a>
                    <a class="mini-btn" href="/produit/${esc(p.slug)}" target="_blank" rel="noopener">Voir</a>
                  </td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Produits", body, active: "products" });
}

function productForm(ctx, { product, variants, families, message, error }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const isNew = !product.id;
  const v = (key, fallback = "") => esc(product[key] ?? fallback);

  const body = `
    ${head(isNew ? "Nouvelle référence" : `Éditer ${product.ref}`, isNew ? "Ajouter une pince au catalogue." : product.name,
      `<a class="mini-btn" href="/admin/produits">Retour</a>`)}
    ${flash(message, "success")}
    ${flash(error, "error")}

    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Fiche produit</h2></div>
        <div class="bo-panel-body">
          <form method="post" action="${isNew ? "/admin/produits" : `/admin/produits/${product.id}`}"
                enctype="multipart/form-data" class="stack">
            ${csrf}
            <div class="bo-form-grid">
              <label class="field">Référence *<input name="ref" required value="${v("ref")}" placeholder="OP 37"></label>
              <label class="field">Famille
                <select name="family_key">
                  <option value="">—</option>
                  ${families
                    .map((f) => `<option value="${esc(f.key)}" ${product.family_key === f.key ? "selected" : ""}>${esc(f.label)}</option>`)
                    .join("")}
                </select>
              </label>
              <label class="field full">Désignation *<input name="name" required value="${v("name")}"></label>
              <label class="field full">Résumé (carte catalogue)<input name="summary" value="${v("summary")}" maxlength="220"></label>
              <label class="field full">Description<textarea name="description">${v("description")}</textarea></label>
              <label class="field">Matériau<input name="material" value="${v("material")}"></label>
              <label class="field">Stérilisation<input name="sterilization" value="${v("sterilization")}"></label>
              <label class="field">Classe DM<input name="dm_class" value="${v("dm_class", "I")}"></label>
              <label class="field">Fabricant<input name="manufacturer" value="${v("manufacturer")}"></label>
              <label class="field">Identifiant UDI<input name="udi" value="${v("udi")}"></label>
              <label class="field">TVA<select name="vat_rate">
                ${[0.2, 0.055, 0.1, 0]
                  .map((rate) => `<option value="${rate}" ${Number(product.vat_rate) === rate ? "selected" : ""}>${Math.round(rate * 1000) / 10} %</option>`)
                  .join("")}
              </select></label>
              <label class="field">État
                <select name="status">
                  ${["actif", "brouillon", "archive"]
                    .map((s) => `<option value="${s}" ${product.status === s ? "selected" : ""}>${s}</option>`)
                    .join("")}
                </select>
              </label>
              <label class="field">Tarif
                <select name="price_source">
                  <option value="provisoire" ${product.price_source === "provisoire" ? "selected" : ""}>Provisoire (à valider)</option>
                  <option value="valide" ${product.price_source === "valide" ? "selected" : ""}>Validé</option>
                </select>
              </label>
              <label class="field">Ordre d'affichage<input type="number" name="sort_order" value="${v("sort_order", 0)}"></label>
              <label class="field inline full">
                <input type="checkbox" name="ce_marking" value="1" ${product.ce_marking ? "checked" : ""}>
                <span>Dispositif médical marqué CE</span>
              </label>
              <label class="field full">Photo principale<input type="file" name="image" accept="image/*"></label>
              <label class="field full">Schéma technique<input type="file" name="drawing" accept="image/*"></label>
            </div>
            <button class="btn primary" type="submit">${isNew ? "Créer la référence" : "Enregistrer"}</button>
          </form>
        </div>
      </div>

      <div>
        ${product.image
          ? `<div class="bo-panel"><div class="bo-panel-head"><h2>Visuel</h2></div>
             <div class="bo-panel-body" style="text-align:center">
               <img src="${esc(product.image)}" alt="" style="max-width:100%;max-height:230px;object-fit:contain;mix-blend-mode:multiply">
               ${product.drawing ? `<img src="${esc(product.drawing)}" alt="" style="max-width:100%;max-height:130px;object-fit:contain;margin-top:14px;opacity:.6">` : ""}
             </div></div>`
          : ""}

        ${!isNew
          ? `<div class="bo-panel">
              <div class="bo-panel-head"><h2>Variantes &amp; stock</h2></div>
              <div class="table-scroll">
                <table class="data-table">
                  <thead><tr><th>SKU</th><th>Libellé</th><th class="right">Prix HT</th><th class="right">Stock</th><th class="right">Seuil</th><th></th></tr></thead>
                  <tbody>
                    ${variants
                      .map(
                        (variant) => `<tr>
                          <td class="small">${esc(variant.sku)}</td>
                          <td>
                            <form method="post" action="/admin/variantes/${variant.id}" class="inline-form">
                              ${csrf}
                              <input type="text" name="label" value="${esc(variant.label)}" style="width:120px">
                              <input type="text" name="price" value="${(variant.price_cents / 100).toFixed(2)}" style="width:80px" aria-label="Prix HT">
                              <input type="number" name="stock" value="${variant.stock}" style="width:70px" aria-label="Stock">
                              <input type="number" name="stock_alert" value="${variant.stock_alert}" style="width:60px" aria-label="Seuil">
                              <button class="mini-btn" type="submit">OK</button>
                            </form>
                          </td>
                          <td class="right">${esc(euros(variant.price_cents))}</td>
                          <td class="right">${variant.stock}</td>
                          <td class="right">${variant.stock_alert}</td>
                          <td class="actions">
                            <form method="post" action="/admin/variantes/${variant.id}/supprimer" class="inline-form">
                              ${csrf}<button class="mini-btn danger" type="submit">Archiver</button>
                            </form>
                          </td>
                        </tr>`
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
              <div class="bo-panel-body">
                <form method="post" action="/admin/produits/${product.id}/variantes" class="inline-form" style="flex-wrap:wrap;gap:8px">
                  ${csrf}
                  <input type="text" name="label" placeholder="Libellé (ex. Carbure)" required>
                  <input type="text" name="sku" placeholder="SKU">
                  <input type="text" name="price" placeholder="Prix HT" required>
                  <input type="number" name="stock" placeholder="Stock" value="0">
                  <button class="mini-btn gold" type="submit">Ajouter une variante</button>
                </form>
              </div>
            </div>

            <div class="bo-panel">
              <div class="bo-panel-head"><h2>Zone sensible</h2></div>
              <div class="bo-panel-body">
                <form method="post" action="/admin/produits/${product.id}/supprimer">
                  ${csrf}
                  <p class="small muted">L'archivage retire la référence du catalogue public sans toucher à
                  l'historique des commandes.</p>
                  <button class="mini-btn danger" type="submit">Archiver cette référence</button>
                </form>
              </div>
            </div>`
          : '<div class="bo-panel"><div class="bo-panel-body muted">Les variantes et le stock se configurent après la création.</div></div>'}
      </div>
    </div>`;

  return backofficeLayout(ctx, { title: isNew ? "Nouveau produit" : product.ref, body, active: "products" });
}

// ---------------------------------------------------------------------------
// Utilisateurs
// ---------------------------------------------------------------------------

function users(ctx, { users, editing, message, error }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const body = `
    ${head("Utilisateurs", "Comptes clients, employés et direction — rôles, statut et conditions commerciales.")}
    ${flash(message, "success")}
    ${flash(error, "error")}

    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>${users.length} compte(s)</h2></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Compte</th><th>Rôle</th><th>Statut</th><th class="right">Remise</th><th>Règlement</th><th></th></tr></thead>
            <tbody>
              ${users
                .map(
                  (u) => `<tr>
                    <td><strong>${esc(u.company || `${u.first_name} ${u.last_name}`.trim() || u.email)}</strong>
                      <br><span class="small muted">${esc(u.email)}</span></td>
                    <td><span class="badge ${u.role === "direction" ? "info" : ""}">${esc(u.role)}</span></td>
                    <td><span class="badge ${u.status === "actif" ? "ok" : u.status === "suspendu" ? "out" : "low"}">${esc(u.status)}</span></td>
                    <td class="right">${Math.round((u.discount_rate || 0) * 100)} %</td>
                    <td class="small">${esc(payments.paymentTermsLabel(u.payment_terms))}</td>
                    <td class="actions"><a class="mini-btn" href="/admin/utilisateurs?edit=${u.id}">Éditer</a></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        ${editing
          ? `<div class="bo-panel">
              <div class="bo-panel-head"><h2>Éditer ${esc(editing.email)}</h2><a class="mini-btn" href="/admin/utilisateurs">Fermer</a></div>
              <div class="bo-panel-body">
                <form method="post" action="/admin/utilisateurs/${editing.id}" class="stack">
                  ${csrf}
                  <div class="bo-form-grid">
                    <label class="field">Prénom<input name="first_name" value="${esc(editing.first_name)}"></label>
                    <label class="field">Nom<input name="last_name" value="${esc(editing.last_name)}"></label>
                    <label class="field full">Cabinet<input name="company" value="${esc(editing.company)}"></label>
                    <label class="field">Rôle
                      <select name="role">
                        ${["client", "employe", "direction"]
                          .map((r) => `<option value="${r}" ${editing.role === r ? "selected" : ""}>${r}</option>`)
                          .join("")}
                      </select>
                    </label>
                    <label class="field">Statut
                      <select name="status">
                        ${["actif", "en_attente", "suspendu"]
                          .map((s) => `<option value="${s}" ${editing.status === s ? "selected" : ""}>${s}</option>`)
                          .join("")}
                      </select>
                    </label>
                    <label class="field">Remise (%)<input type="number" name="discount" min="0" max="60" value="${Math.round((editing.discount_rate || 0) * 100)}"></label>
                    <label class="field">Règlement
                      <select name="payment_terms">
                        ${payments.PAYMENT_TERMS
                          .map((t) => `<option value="${t.value}" ${editing.payment_terms === t.value ? "selected" : ""}>${esc(t.label)}</option>`)
                          .join("")}
                      </select>
                    </label>
                    <label class="field">SIRET<input name="siret" value="${esc(editing.siret)}"></label>
                    <label class="field">RPPS / ADELI<input name="rpps" value="${esc(editing.rpps)}"></label>
                  </div>
                  <button class="btn primary" type="submit">Enregistrer</button>
                </form>

                <hr style="border:0;border-top:1px solid var(--line);margin:22px 0">
                <form method="post" action="/admin/utilisateurs/${editing.id}/mot-de-passe" class="inline-form">
                  ${csrf}
                  <div class="password-field"><input type="password" name="password" placeholder="Nouveau mot de passe" minlength="10" required>${passwordToggle()}</div>
                  <button class="mini-btn" type="submit">Réinitialiser</button>
                </form>
                <form method="post" action="/admin/utilisateurs/${editing.id}/sessions" style="margin-top:10px">
                  ${csrf}
                  <button class="mini-btn danger" type="submit">Déconnecter toutes les sessions</button>
                </form>
              </div>
            </div>`
          : ""}

        <div class="bo-panel">
          <div class="bo-panel-head"><h2>Créer un compte équipe</h2></div>
          <div class="bo-panel-body">
            <form method="post" action="/admin/utilisateurs" class="stack">
              ${csrf}
              <div class="bo-form-grid">
                <label class="field">Prénom<input name="first_name" required></label>
                <label class="field">Nom<input name="last_name" required></label>
                <label class="field full">E-mail<input type="email" name="email" required></label>
                <label class="field">Rôle
                  <select name="role"><option value="employe">employé</option><option value="direction">direction</option></select>
                </label>
                <label class="field">Mot de passe<div class="password-field"><input type="password" name="password" minlength="10" required>${passwordToggle()}</div></label>
              </div>
              <button class="btn primary" type="submit">Créer le compte</button>
            </form>
          </div>
        </div>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Utilisateurs", body, active: "users" });
}

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

function settings(ctx, { settings, gdprRequests, message }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const s = (key) => esc(settings[key] ?? "");
  const body = `
    ${head("Réglages", "Paramètres boutique, livraison, tarification et affichage.")}
    ${flash(message, "success")}

    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Boutique</h2></div>
        <div class="bo-panel-body">
          <form method="post" action="/admin/reglages" class="stack">
            ${csrf}
            <div class="bo-form-grid">
              <label class="field full">Nom de la boutique<input name="shop_name" value="${s("shop_name")}"></label>
              <label class="field full">Accroche<input name="shop_tagline" value="${s("shop_tagline")}"></label>
              <label class="field full">Bandeau d'information (vide = masqué)<input name="banner_message" value="${s("banner_message")}"></label>
              <label class="field">E-mail de contact<input name="contact_email" value="${s("contact_email")}"></label>
              <label class="field">Téléphone<input name="contact_phone" value="${s("contact_phone")}"></label>
              <label class="field">Livraison standard (€ HT)<input name="shipping_standard" value="${(Number(settings.shipping_standard_cents) / 100).toFixed(2)}"></label>
              <label class="field">Franco de port à partir de (€ HT)<input name="free_shipping_threshold" value="${(Number(settings.free_shipping_threshold_cents) / 100).toFixed(2)}"></label>
              <label class="field">Préfixe commande<input name="order_prefix" value="${s("order_prefix")}"></label>
              <label class="field">Préfixe facture<input name="invoice_prefix" value="${s("invoice_prefix")}"></label>
              <label class="field">Préfixe avoir<input name="avoir_prefix" value="${s("avoir_prefix")}"></label>
              <label class="field">Seuil d'alerte stock par défaut<input type="number" name="low_stock_alert" value="${s("low_stock_alert")}"></label>
            </div>
            <label class="field inline">
              <input type="checkbox" name="public_prices" value="1" ${settings.public_prices === "1" ? "checked" : ""}>
              <span>Afficher les prix aux visiteurs non connectés</span>
            </label>
            <label class="field inline">
              <input type="checkbox" name="auto_validate_accounts" value="1" ${settings.auto_validate_accounts === "1" ? "checked" : ""}>
              <span>Valider automatiquement les nouveaux comptes professionnels</span>
            </label>
            <label class="field inline">
              <input type="checkbox" name="maintenance" value="1" ${settings.maintenance === "1" ? "checked" : ""}>
              <span>Mode maintenance (site fermé sauf back-office)</span>
            </label>
            <button class="btn primary" type="submit">Enregistrer les réglages</button>
          </form>
        </div>
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Demandes RGPD</h2></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Compte</th><th>Type</th><th>Date</th><th>Statut</th><th></th></tr></thead>
            <tbody>
              ${gdprRequests.length
                ? gdprRequests
                    .map(
                      (r) => `<tr>
                        <td>${esc(r.email)}</td><td>${esc(r.kind)}</td><td class="small">${esc(r.created_at)}</td>
                        <td><span class="badge ${r.status === "traite" ? "ok" : "low"}">${esc(r.status)}</span></td>
                        <td class="actions">
                          ${r.status === "nouveau"
                            ? `<form method="post" action="/admin/rgpd/${r.id}" class="inline-form">${csrf}
                                 <button class="mini-btn" name="action" value="traite" type="submit">Traiter</button>
                               </form>`
                            : ""}
                        </td>
                      </tr>`
                    )
                    .join("")
                : '<tr><td colspan="5" class="muted">Aucune demande.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Sauvegarde</h2></div>
        <div class="bo-panel-body">
          <p class="small muted">
            Sur l'hébergement gratuit actuel, le disque n'est pas persistant : toute donnée saisie
            (commandes, stock, comptes) est perdue au prochain déploiement du site. Téléchargez une
            copie de la base avant toute mise à jour du code, et régulièrement en exploitation.
          </p>
          <a class="btn secondary" href="/admin/sauvegarde">Télécharger une sauvegarde (.db)</a>
        </div>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Réglages", body, active: "settings" });
}

function audit(ctx, { entries, page = 1, pageSize = 50, total = entries.length }) {
  const body = `
    ${head("Journal d'activité", "Trace horodatée des actions sensibles du back-office.")}
    <div class="bo-panel">
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Auteur</th><th>Action</th><th>Cible</th><th>Détail</th><th>IP</th></tr></thead>
          <tbody>
            ${entries
              .map(
                (e) => `<tr>
                  <td class="small nowrap">${esc(e.created_at)}</td>
                  <td class="small">${esc(e.actor)}</td>
                  <td><span class="badge">${esc(e.action)}</span></td>
                  <td class="small">${esc(e.target)}</td>
                  <td class="small muted">${esc(e.detail)}</td>
                  <td class="small muted">${esc(e.ip)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
      ${pagination({ page, pageSize, total, baseUrl: "/admin/journal" })}
    </div>`;
  return backofficeLayout(ctx, { title: "Journal", body, active: "audit" });
}

module.exports = { dashboard, products, productForm, users, settings, audit };
