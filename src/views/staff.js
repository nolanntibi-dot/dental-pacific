"use strict";

const { esc, backofficeLayout, pagination } = require("./layout");
const { euros } = require("../lib/money");
const { ORDER_LABELS, PAYMENT_LABELS, statusBadge } = require("./account");
const { flash } = require("./public");

function head(title, subtitle, actions = "") {
  return `<div class="bo-head">
    <div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">${actions}</div>
  </div>`;
}

// ---------------------------------------------------------------------------
// Tableau de bord équipe
// ---------------------------------------------------------------------------

function dashboard(ctx, { stats, recentOrders, openThreads, lowStock }) {
  const body = `
    ${head("Tableau de bord", `Bonjour ${ctx.user.first_name || ctx.user.email} — voici l'état du jour.`)}
    <div class="bo-cards">
      <div class="bo-card"><span>Commandes à traiter</span><strong>${stats.toProcess}</strong><em>en attente ou en préparation</em></div>
      <div class="bo-card"><span>Messages ouverts</span><strong>${stats.openThreads}</strong><em>dont ${stats.newThreads} nouveaux</em></div>
      <div class="bo-card"><span>Références en alerte</span><strong>${stats.lowStock}</strong><em>stock sous le seuil</em></div>
      <div class="bo-card"><span>CA du mois (TTC)</span><strong style="font-size:26px">${esc(euros(stats.monthRevenue))}</strong><em>${stats.monthOrders} commande(s)</em></div>
    </div>

    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Dernières commandes</h2><a class="mini-btn" href="/equipe/commandes">Tout voir</a></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Référence</th><th>Client</th><th>Statut</th><th class="right">Total</th><th></th></tr></thead>
            <tbody>
              ${recentOrders.length
                ? recentOrders
                    .map(
                      (o) => `<tr>
                        <td><strong>${esc(o.reference)}</strong><br><span class="small muted">${esc(o.created_at)}</span></td>
                        <td>${esc(o.customer_company || o.customer_name)}<br><span class="small muted">${esc(o.customer_email)}</span></td>
                        <td>${statusBadge(o.status)}</td>
                        <td class="right">${esc(euros(o.total_cents))}</td>
                        <td class="actions"><a class="mini-btn" href="/equipe/commandes/${esc(o.reference)}">Ouvrir</a></td>
                      </tr>`
                    )
                    .join("")
                : '<tr><td colspan="5" class="muted">Aucune commande.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Stock en alerte</h2><a class="mini-btn" href="/equipe/stock">Gérer</a></div>
        <div class="table-scroll">
          <table class="data-table">
            <thead><tr><th>Référence</th><th class="right">Dispo</th><th class="right">Seuil</th></tr></thead>
            <tbody>
              ${lowStock.length
                ? lowStock
                    .slice(0, 8)
                    .map(
                      (v) => `<tr>
                        <td>${esc(v.ref)}<br><span class="small muted">${esc(v.name)}</span></td>
                        <td class="right"><strong>${v.stock - v.reserved}</strong></td>
                        <td class="right">${v.stock_alert}</td>
                      </tr>`
                    )
                    .join("")
                : '<tr><td colspan="3" class="muted">Tous les stocks sont au-dessus du seuil.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Messages en attente de réponse</h2><a class="mini-btn" href="/equipe/messages">Boîte de réception</a></div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Sujet</th><th>Client</th><th>Dernier message</th><th>Statut</th><th></th></tr></thead>
          <tbody>
            ${openThreads.length
              ? openThreads
                  .map(
                    (t) => `<tr>
                      <td><strong>${esc(t.subject)}</strong></td>
                      <td>${esc(t.client_label)}</td>
                      <td class="small muted">${esc(t.updated_at)}</td>
                      <td><span class="badge ${t.status === "nouveau" ? "low" : "info"}">${esc(t.status)}</span></td>
                      <td class="actions"><a class="mini-btn" href="/equipe/messages?fil=${t.id}">Répondre</a></td>
                    </tr>`
                  )
                  .join("")
              : '<tr><td colspan="5" class="muted">Aucun message en attente.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;

  return backofficeLayout(ctx, { title: "Tableau de bord", body, active: "dashboard" });
}

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

function orders(ctx, { orders, filter, query, page = 1, pageSize = 50, total = orders.length, message }) {
  const filters = ["tous", ...Object.keys(ORDER_LABELS)];
  const exportHref = `/equipe/commandes.csv?statut=${esc(filter)}&q=${encodeURIComponent(query)}`;
  const listUrl = `/equipe/commandes?statut=${esc(filter)}&q=${encodeURIComponent(query)}`;
  const body = `
    ${head("Commandes", "Suivi, préparation, expédition et facturation.",
      `<a class="mini-btn" href="${exportHref}">Exporter en CSV</a>`)}
    ${flash(message, "success")}
    <div class="bo-panel">
      <div class="bo-panel-head">
        <div class="filters" style="margin:0">
          ${filters
            .map(
              (key) =>
                `<a class="filter" href="/equipe/commandes?statut=${esc(key)}" aria-current="${filter === key ? "true" : "false"}">${esc(
                  key === "tous" ? "Toutes" : ORDER_LABELS[key]
                )}</a>`
            )
            .join("")}
        </div>
        <form method="get" action="/equipe/commandes" class="inline-form">
          <input type="hidden" name="statut" value="${esc(filter)}">
          <input type="text" name="q" value="${esc(query)}" placeholder="Référence, client, e-mail">
          <button class="mini-btn" type="submit">Filtrer</button>
        </form>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Référence</th><th>Client</th><th>Date</th><th>Statut</th><th>Paiement</th><th class="right">Total TTC</th><th></th></tr></thead>
          <tbody>
            ${orders.length
              ? orders
                  .map(
                    (o) => `<tr>
                      <td><strong>${esc(o.reference)}</strong></td>
                      <td>${esc(o.customer_company || o.customer_name)}<br><span class="small muted">${esc(o.customer_email)}</span></td>
                      <td class="small">${esc(o.created_at)}</td>
                      <td>${statusBadge(o.status)}</td>
                      <td class="small">${esc(PAYMENT_LABELS[o.payment_status] || o.payment_status)}</td>
                      <td class="right">${esc(euros(o.total_cents))}</td>
                      <td class="actions"><a class="mini-btn" href="/equipe/commandes/${esc(o.reference)}">Ouvrir</a></td>
                    </tr>`
                  )
                  .join("")
              : '<tr><td colspan="7" class="muted">Aucune commande ne correspond.</td></tr>'}
          </tbody>
        </table>
      </div>
      ${pagination({ page, pageSize, total, baseUrl: listUrl })}
    </div>`;
  return backofficeLayout(ctx, { title: "Commandes", body, active: "orders" });
}

function orderDetail(ctx, { order, items, events, invoices, message, error }) {
  const shipping = safeJson(order.shipping_json);
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;

  const body = `
    ${head(`Commande ${order.reference}`, `${order.customer_company || order.customer_name} · ${order.customer_email}`,
      `<a class="mini-btn" href="/equipe/commandes">Retour</a>`)}
    ${flash(message, "success")}
    ${flash(error, "error")}

    <div class="bo-two">
      <div>
        <div class="bo-panel">
          <div class="bo-panel-head"><h2>Lignes</h2><span class="badge">${items.length} ligne(s)</span></div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Réf.</th><th>Désignation</th><th class="right">Qté</th><th class="right">P.U. HT</th><th class="right">Total HT</th></tr></thead>
              <tbody>
                ${items
                  .map(
                    (i) => `<tr><td>${esc(i.ref)}</td><td>${esc(i.name)}</td><td class="right">${i.qty}</td>
                    <td class="right">${esc(euros(i.unit_cents))}</td><td class="right">${esc(euros(i.total_cents))}</td></tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
          <div class="bo-panel-body">
            <div class="summary-row"><span>Total HT</span><span>${esc(euros(order.subtotal_cents))}</span></div>
            ${order.discount_cents ? `<div class="summary-row"><span>Remise</span><span>− ${esc(euros(order.discount_cents))}</span></div>` : ""}
            <div class="summary-row"><span>Livraison</span><span>${esc(euros(order.shipping_cents))}</span></div>
            <div class="summary-row"><span>TVA</span><span>${esc(euros(order.vat_cents))}</span></div>
            <div class="summary-row total"><span>Total TTC</span><span>${esc(euros(order.total_cents))}</span></div>
          </div>
        </div>

        <div class="bo-panel">
          <div class="bo-panel-head"><h2>Historique</h2></div>
          <div class="bo-panel-body">
            <ul class="timeline">
              ${events
                .map(
                  (e) => `<li><strong>${esc(e.label)}</strong><span>${esc(e.created_at)}${e.detail ? ` — ${esc(e.detail)}` : ""}${
                    e.first_name ? ` · ${esc(e.first_name)} ${esc(e.last_name)}` : ""
                  }</span></li>`
                )
                .join("")}
            </ul>
          </div>
        </div>
      </div>

      <div>
        <div class="bo-panel">
          <div class="bo-panel-head"><h2>Traitement</h2></div>
          <div class="bo-panel-body stack">
            <form method="post" action="/equipe/commandes/${esc(order.reference)}/statut" class="stack">
              ${csrf}
              <label class="field">Statut de commande
                <select name="status">
                  ${Object.entries(ORDER_LABELS)
                    .map(([key, label]) => `<option value="${esc(key)}" ${order.status === key ? "selected" : ""}>${esc(label)}</option>`)
                    .join("")}
                </select>
              </label>
              <label class="field">Statut de paiement
                <select name="payment_status">
                  ${Object.entries(PAYMENT_LABELS)
                    .map(([key, label]) => `<option value="${esc(key)}" ${order.payment_status === key ? "selected" : ""}>${esc(label)}</option>`)
                    .join("")}
                </select>
              </label>
              <button class="btn primary" type="submit">Mettre à jour</button>
            </form>

            <hr style="border:0;border-top:1px solid var(--line)">

            <form method="post" action="/equipe/commandes/${esc(order.reference)}/expedition" class="stack">
              ${csrf}
              <label class="field">Transporteur
                <select name="carrier">
                  ${["", "Colissimo", "Chronopost", "DPD", "UPS", "Retrait sur place"]
                    .map((c) => `<option ${order.carrier === c ? "selected" : ""}>${esc(c)}</option>`)
                    .join("")}
                </select>
              </label>
              <label class="field">Numéro de suivi<input name="tracking_number" value="${esc(order.tracking_number)}"></label>
              <label class="field">URL de suivi<input name="tracking_url" value="${esc(order.tracking_url)}" placeholder="https://…"></label>
              <button class="btn secondary" type="submit">Enregistrer le suivi &amp; notifier</button>
            </form>

            <hr style="border:0;border-top:1px solid var(--line)">

            <a class="btn secondary full-btn" style="text-align:center;display:block" href="/equipe/commandes/${esc(order.reference)}/bon-livraison.pdf" target="_blank" rel="noopener">Bon de livraison (PDF)</a>

            ${invoices.length
              ? invoices
                  .map(
                    (inv) => `<a class="btn secondary full-btn" style="text-align:center;display:block;margin-top:10px" href="/equipe/factures/${esc(inv.number)}.pdf">${inv.kind === "avoir" ? "Avoir" : "Facture"} ${esc(inv.number)}</a>`
                  )
                  .join("")
              : `<form method="post" action="/equipe/commandes/${esc(order.reference)}/facture" style="margin-top:10px">${csrf}
                   <button class="btn secondary" type="submit">Générer la facture</button>
                 </form>`}

            <form method="post" action="/equipe/commandes/${esc(order.reference)}/note" class="stack">
              ${csrf}
              <label class="field">Note interne<textarea name="internal_note">${esc(order.internal_note)}</textarea></label>
              <button class="mini-btn" type="submit">Enregistrer la note</button>
            </form>
          </div>
        </div>

        <div class="bo-panel">
          <div class="bo-panel-head"><h2>Livraison</h2></div>
          <div class="bo-panel-body small">
            <p><strong>${esc(shipping.recipient || "")}</strong><br>
            ${esc(shipping.line1 || "")}<br>${shipping.line2 ? esc(shipping.line2) + "<br>" : ""}
            ${esc(shipping.postal_code || "")} ${esc(shipping.city || "")}<br>${esc(shipping.country || "")}</p>
            <p class="muted">Tél. ${esc(order.customer_phone || "—")}<br>
            RPPS/ADELI : ${esc(order.customer_rpps || "—")}</p>
            ${order.customer_note ? `<p><em>Message client :</em><br>${esc(order.customer_note)}</p>` : ""}
          </div>
        </div>
      </div>
    </div>`;

  return backofficeLayout(ctx, { title: `Commande ${order.reference}`, body, active: "orders" });
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function messages(ctx, { threads, thread, thread_messages, message }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const body = `
    ${head("Messages", "Répondre aux cabinets, qualifier et clôturer les demandes.")}
    ${flash(message, "success")}
    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head">
          <h2>${thread ? esc(thread.subject) : "Sélectionnez un fil"}</h2>
          ${thread
            ? `<form method="post" action="/equipe/messages/${thread.id}/statut" class="inline-form">
                 ${csrf}
                 <select name="status">
                   ${["nouveau", "en_cours", "resolu"]
                     .map((s) => `<option value="${s}" ${thread.status === s ? "selected" : ""}>${s}</option>`)
                     .join("")}
                 </select>
                 <button class="mini-btn" type="submit">Changer</button>
               </form>`
            : ""}
        </div>
        ${thread
          ? `<div class="msg-thread">
               ${thread_messages
                 .map(
                   (m) => `<div class="msg ${esc(m.author_side)}">
                     <em>${esc(m.author_name || (m.author_side === "client" ? "Client" : "Équipe"))} · ${esc(m.created_at)}</em>
                     ${esc(m.body)}
                   </div>`
                 )
                 .join("")}
             </div>
             <div class="bo-panel-body">
               <form method="post" action="/equipe/messages/${thread.id}" class="stack">
                 ${csrf}
                 <label class="field">Réponse<textarea name="body" required minlength="2" placeholder="Bonjour, …"></textarea></label>
                 <div style="display:flex;gap:8px;flex-wrap:wrap">
                   <button class="btn primary" type="submit">Envoyer</button>
                   <button class="mini-btn" type="button" data-quick="Bonjour,&#10;&#10;La référence est disponible en stock, expédition sous 48 h ouvrées.&#10;&#10;Bien cordialement,&#10;L'équipe Dental Pacific">Réponse « en stock »</button>
                   <button class="mini-btn" type="button" data-quick="Bonjour,&#10;&#10;Cette référence est en cours de réapprovisionnement. Nous revenons vers vous dès réception.&#10;&#10;Bien cordialement,&#10;L'équipe Dental Pacific">Réponse « réappro »</button>
                 </div>
               </form>
             </div>`
          : '<div class="bo-panel-body muted">Choisissez une conversation à droite.</div>'}
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Boîte de réception</h2><span class="badge">${threads.length}</span></div>
        <div class="thread-list">
          ${threads.length
            ? threads
                .map(
                  (t) => `<a class="thread-item ${thread && thread.id === t.id ? "active" : ""}" href="/equipe/messages?fil=${t.id}">
                    <strong>${esc(t.subject)}</strong>
                    <span>${esc(t.client_label)} · ${esc(t.updated_at)}
                    ${t.unread ? `· <b>${t.unread} non lu(s)</b>` : ""} · ${esc(t.status)}</span>
                  </a>`
                )
                .join("")
            : '<div class="bo-panel-body muted">Aucun message.</div>'}
        </div>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Messages", body, active: "messages" });
}

// ---------------------------------------------------------------------------
// Stock
// ---------------------------------------------------------------------------

function stock(ctx, { variants, movements, query, message, error }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const body = `
    ${head("Stock", "Entrées, sorties et seuils d'alerte par référence.",
      `<a class="mini-btn" href="/equipe/stock.csv">Exporter le stock</a>
       <a class="mini-btn" href="/equipe/stock/mouvements.csv">Exporter les mouvements</a>`)}
    ${flash(message, "success")}
    ${flash(error, "error")}
    <div class="bo-panel">
      <div class="bo-panel-head">
        <h2>Références</h2>
        <form method="get" action="/equipe/stock" class="inline-form">
          <input type="text" name="q" value="${esc(query)}" placeholder="OP 37, Weingart…">
          <button class="mini-btn" type="submit">Chercher</button>
        </form>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Réf.</th><th>Désignation</th><th>SKU</th><th class="right">Stock</th><th class="right">Dispo</th><th class="right">Seuil</th><th>Mouvement</th></tr></thead>
          <tbody>
            ${variants
              .map((v) => {
                const available = v.stock - v.reserved;
                const tone = available <= 0 ? "out" : available <= v.stock_alert ? "low" : "ok";
                return `<tr>
                  <td><strong>${esc(v.ref)}</strong></td>
                  <td>${esc(v.name)}<br><span class="small muted">${esc(v.label)}</span></td>
                  <td class="small">${esc(v.sku)}</td>
                  <td class="right">${v.stock}</td>
                  <td class="right"><span class="badge ${tone}">${available}</span></td>
                  <td class="right">${v.stock_alert}</td>
                  <td>
                    <form method="post" action="/equipe/stock/mouvement" class="inline-form">
                      ${csrf}
                      <input type="hidden" name="variant_id" value="${v.id}">
                      <input type="number" name="delta" value="1" style="width:74px" aria-label="Quantité">
                      <select name="reason" aria-label="Motif">
                        <option value="reception">Réception</option>
                        <option value="inventaire">Inventaire</option>
                        <option value="casse">Casse / rebut</option>
                        <option value="retour">Retour client</option>
                      </select>
                      <button class="mini-btn" type="submit">Appliquer</button>
                    </form>
                  </td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Derniers mouvements</h2></div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Date</th><th>Référence</th><th class="right">Delta</th><th>Motif</th><th>Auteur</th><th>Note</th></tr></thead>
          <tbody>
            ${movements
              .map(
                (m) => `<tr>
                  <td class="small">${esc(m.created_at)}</td>
                  <td>${esc(m.ref)} <span class="small muted">${esc(m.sku)}</span></td>
                  <td class="right"><strong style="color:${m.delta < 0 ? "var(--danger)" : "var(--ok)"}">${m.delta > 0 ? "+" : ""}${m.delta}</strong></td>
                  <td>${esc(m.reason)}</td>
                  <td class="small">${esc(m.author || "système")}</td>
                  <td class="small muted">${esc(m.note)}</td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Stock", body, active: "stock" });
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

function clients(ctx, { customers, query, message }) {
  const csrf = `<input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">`;
  const canEdit = ctx.user.role === "direction";
  const body = `
    ${head("Clients", "Comptes cabinets, validation professionnelle et historique.",
      `<a class="mini-btn" href="/equipe/clients.csv">Exporter en CSV</a>`)}
    ${flash(message, "success")}
    <div class="bo-panel">
      <div class="bo-panel-head">
        <h2>${customers.length} compte(s)</h2>
        <form method="get" action="/equipe/clients" class="inline-form">
          <input type="text" name="q" value="${esc(query)}" placeholder="Nom, cabinet, e-mail">
          <button class="mini-btn" type="submit">Chercher</button>
        </form>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Cabinet</th><th>Contact</th><th>SIRET / RPPS</th><th>Statut</th><th class="right">Commandes</th><th class="right">CA TTC</th><th></th></tr></thead>
          <tbody>
            ${customers
              .map(
                (c) => `<tr>
                  <td><strong>${esc(c.company || "—")}</strong><br><span class="small muted">${esc(c.profession || "")}</span></td>
                  <td>${esc(c.first_name)} ${esc(c.last_name)}<br><span class="small muted">${esc(c.email)}</span></td>
                  <td class="small">${esc(c.siret || "—")}<br>${esc(c.rpps || "—")}</td>
                  <td>
                    <span class="badge ${c.status === "actif" ? "ok" : c.status === "suspendu" ? "out" : "low"}">${esc(c.status)}</span>
                    ${c.pro_verified_at ? '<br><span class="small muted">Pro vérifié</span>' : ""}
                  </td>
                  <td class="right">${c.order_count}</td>
                  <td class="right">${esc(euros(c.revenue || 0))}</td>
                  <td class="actions">
                    ${c.status !== "actif"
                      ? `<form method="post" action="/equipe/clients/${c.id}/valider" class="inline-form">${csrf}<button class="mini-btn gold" type="submit">Valider</button></form>`
                      : ""}
                    ${canEdit ? `<a class="mini-btn" href="/admin/utilisateurs?edit=${c.id}">Éditer</a>` : ""}
                  </td>
                </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>`;
  return backofficeLayout(ctx, { title: "Clients", body, active: "clients" });
}

function safeJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

module.exports = { dashboard, orders, orderDetail, messages, stock, clients, head };
