"use strict";

const { esc, layout, passwordToggle } = require("./layout");
const { euros } = require("../lib/money");
const payments = require("../lib/payments");
const { flash } = require("./public");

const ORDER_LABELS = {
  en_attente: "En attente",
  payee: "Payée",
  en_preparation: "En préparation",
  expediee: "Expédiée",
  livree: "Livrée",
  annulee: "Annulée",
  remboursee: "Remboursée"
};

const PAYMENT_LABELS = {
  en_attente: "En attente",
  payee: "Réglée",
  echouee: "Échouée",
  remboursee: "Remboursée",
  a_terme: "À terme"
};

function statusBadge(status) {
  const tone = { livree: "ok", payee: "ok", expediee: "info", annulee: "out", remboursee: "out", en_attente: "low" }[status] || "";
  return `<span class="badge ${tone}">${esc(ORDER_LABELS[status] || status)}</span>`;
}

// ---------------------------------------------------------------------------
// Connexion / inscription
// ---------------------------------------------------------------------------

function loginPage(ctx, { error, message, next = "", email = "" }) {
  const body = `
  <main class="main">
    <div class="page-wrap tight">
      <p class="kicker">Espace professionnel</p>
      <h1 class="page-title">Connexion</h1>
      ${flash(message, "success")}
      ${flash(error, "error")}
      <form method="post" action="/connexion" class="stack" style="margin-top:26px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <input type="hidden" name="next" value="${esc(next)}">
        <label class="field">Adresse e-mail<input type="email" name="email" required autocomplete="username" value="${esc(email)}"></label>
        <label class="field">Mot de passe
          <div class="password-field"><input type="password" name="password" required autocomplete="current-password" minlength="8">${passwordToggle()}</div>
        </label>
        <button class="btn primary" type="submit">Se connecter</button>
      </form>
      <p class="small muted" style="margin-top:22px">
        Pas encore de compte cabinet ? <a href="/inscription">Créer un compte professionnel</a>.<br>
        Mot de passe oublié ? <a href="/mot-de-passe-oublie">Réinitialiser</a>.
      </p>
    </div>
  </main>`;
  return layout(ctx, { title: "Connexion", body });
}

function registerPage(ctx, { error, values = {} }) {
  const v = (key) => esc(values[key] || "");
  const body = `
  <main class="main">
    <div class="page-wrap narrow">
      <p class="kicker">Compte cabinet</p>
      <h1 class="page-title">Créer un compte professionnel</h1>
      <p class="muted">Le catalogue Dental Pacific est réservé aux professionnels de santé et aux structures de soins.
      Les informations professionnelles sont vérifiées par notre équipe avant la première commande.</p>
      ${flash(error, "error")}
      <form method="post" action="/inscription" class="stack" style="margin-top:26px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <div class="field-grid">
          <label class="field">Prénom *<input name="first_name" required value="${v("first_name")}" autocomplete="given-name"></label>
          <label class="field">Nom *<input name="last_name" required value="${v("last_name")}" autocomplete="family-name"></label>
          <label class="field full">Cabinet / structure *<input name="company" required value="${v("company")}" autocomplete="organization"></label>
          <label class="field">Profession *
            <select name="profession" required>
              ${["Chirurgien-dentiste", "Orthodontiste", "Laboratoire de prothèse", "Centre de santé", "Étudiant / interne", "Autre"]
                .map((p) => `<option ${values.profession === p ? "selected" : ""}>${esc(p)}</option>`)
                .join("")}
            </select>
          </label>
          <label class="field">Téléphone<input name="phone" value="${v("phone")}" autocomplete="tel"></label>
          <label class="field">SIRET (14 chiffres)<input name="siret" value="${v("siret")}" inputmode="numeric"></label>
          <label class="field">N° RPPS ou ADELI<input name="rpps" value="${v("rpps")}" inputmode="numeric"></label>
          <label class="field full">Adresse e-mail *<input type="email" name="email" required value="${v("email")}" autocomplete="email"></label>
          <label class="field">Mot de passe *<div class="password-field"><input type="password" name="password" required autocomplete="new-password" minlength="10">${passwordToggle()}</div></label>
          <label class="field">Confirmation *<div class="password-field"><input type="password" name="password2" required autocomplete="new-password" minlength="10">${passwordToggle()}</div></label>
        </div>
        <p class="small muted">10 caractères minimum, combinant au moins trois types de caractères.</p>
        <label class="field inline">
          <input type="checkbox" name="accept_cgv" value="1" required>
          <span>J'accepte les <a href="/cgv">CGV</a> et la <a href="/confidentialite">politique de confidentialité</a>,
          et je certifie exercer une activité professionnelle de santé.</span>
        </label>
        <label class="field inline">
          <input type="checkbox" name="marketing" value="1">
          <span>Je souhaite recevoir les nouveautés catalogue (facultatif, désinscription à tout moment).</span>
        </label>
        <button class="btn primary" type="submit">Créer mon compte</button>
      </form>
    </div>
  </main>`;
  return layout(ctx, { title: "Créer un compte", body });
}

function forgotPage(ctx, { message, error }) {
  const body = `
  <main class="main">
    <div class="page-wrap tight">
      <p class="kicker">Compte</p>
      <h1 class="page-title">Mot de passe oublié</h1>
      ${flash(message, "success")}
      ${flash(error, "error")}
      <form method="post" action="/mot-de-passe-oublie" class="stack" style="margin-top:24px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <label class="field">Adresse e-mail du compte<input type="email" name="email" required></label>
        <button class="btn primary" type="submit">Recevoir le lien de réinitialisation</button>
      </form>
      <p class="small muted" style="margin-top:18px">Sans serveur SMTP configuré, le message est déposé dans
      <code>data/mail/</code> — pratique en développement, à brancher avant mise en ligne.</p>
    </div>
  </main>`;
  return layout(ctx, { title: "Mot de passe oublié", body });
}

function resetPage(ctx, { token, error }) {
  const body = `
  <main class="main">
    <div class="page-wrap tight">
      <h1 class="page-title">Nouveau mot de passe</h1>
      ${flash(error, "error")}
      <form method="post" action="/reinitialiser" class="stack" style="margin-top:24px">
        <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
        <input type="hidden" name="token" value="${esc(token)}">
        <label class="field">Nouveau mot de passe<div class="password-field"><input type="password" name="password" required minlength="10" autocomplete="new-password">${passwordToggle()}</div></label>
        <label class="field">Confirmation<div class="password-field"><input type="password" name="password2" required minlength="10" autocomplete="new-password">${passwordToggle()}</div></label>
        <button class="btn primary" type="submit">Enregistrer</button>
      </form>
    </div>
  </main>`;
  return layout(ctx, { title: "Réinitialiser le mot de passe", body });
}

// ---------------------------------------------------------------------------
// Espace client
// ---------------------------------------------------------------------------

function accountShell(ctx, { title, active, body }) {
  const tabs = [
    ["/compte", "Tableau de bord", "home"],
    ["/compte/commandes", "Mes commandes", "orders"],
    ["/compte/factures", "Mes factures", "invoices"],
    ["/compte/messages", "Messages", "messages"],
    ["/compte/profil", "Profil &amp; adresses", "profile"],
    ["/compte/donnees", "Mes données (RGPD)", "gdpr"]
  ];

  const content = `
  <main class="main">
    <div class="page-wrap">
      <p class="kicker">Espace cabinet</p>
      <h1 class="page-title">${esc(ctx.user.company || `${ctx.user.first_name} ${ctx.user.last_name}`.trim())}</h1>
      <div class="filters" style="margin:22px 0 30px">
        ${tabs
          .map(
            ([href, label, key]) =>
              `<a class="filter" href="${href}" aria-current="${active === key ? "true" : "false"}">${label}</a>`
          )
          .join("")}
        <form method="post" action="/deconnexion" style="margin-left:auto">
          <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
          <button class="filter" type="submit">Se déconnecter</button>
        </form>
      </div>
      ${body}
    </div>
  </main>`;

  return layout(ctx, { title, body: content });
}

function accountHome(ctx, { orders, unread, lowStockFavourites, message }) {
  const pending = orders.filter((o) => !["livree", "annulee"].includes(o.status)).length;
  const body = `
    ${flash(message, "success")}
    ${ctx.user.status === "en_attente"
      ? '<div class="flash">Votre compte est en cours de vérification par notre équipe. Vous pouvez préparer votre panier ; la commande sera confirmée après validation.</div>'
      : ""}
    <div class="bo-cards">
      <div class="bo-card"><span>Commandes</span><strong>${orders.length}</strong><em>${pending} en cours</em></div>
      <div class="bo-card"><span>Messages non lus</span><strong>${unread}</strong><em>réponses de l'équipe</em></div>
      <div class="bo-card"><span>Conditions</span><strong style="font-size:22px">${esc(payments.paymentTermsLabel(ctx.user.payment_terms))}</strong><em>règlement</em></div>
      <div class="bo-card"><span>Remise cabinet</span><strong style="font-size:22px">${Math.round((ctx.user.discount_rate || 0) * 100)} %</strong><em>sur le catalogue</em></div>
    </div>

    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Dernières commandes</h2><a class="mini-btn" href="/compte/commandes">Tout voir</a></div>
      ${orders.length
        ? `<div class="table-scroll"><table class="data-table">
            <thead><tr><th>Référence</th><th>Date</th><th>Statut</th><th class="right">Total TTC</th><th></th></tr></thead>
            <tbody>${orders
              .slice(0, 5)
              .map(
                (order) => `<tr>
                  <td><strong>${esc(order.reference)}</strong></td>
                  <td>${esc(order.created_at)}</td>
                  <td>${statusBadge(order.status)}</td>
                  <td class="right">${esc(euros(order.total_cents))}</td>
                  <td class="actions"><a class="mini-btn" href="/compte/commandes/${esc(order.reference)}">Détail</a></td>
                </tr>`
              )
              .join("")}</tbody></table></div>`
        : '<div class="bo-panel-body muted">Aucune commande pour le moment. <a href="/catalogue">Parcourir le catalogue</a>.</div>'}
    </div>

    ${lowStockFavourites.length
      ? `<div class="bo-panel">
           <div class="bo-panel-head"><h2>Réassort suggéré</h2><span class="small muted">D'après vos commandes précédentes</span></div>
           <div class="bo-panel-body" style="display:flex;gap:10px;flex-wrap:wrap">
             ${lowStockFavourites
               .map(
                 (item) => `<form method="post" action="/panier/ajouter" class="inline-form">
                   <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
                   <input type="hidden" name="variant_id" value="${item.variant_id}">
                   <input type="hidden" name="qty" value="${item.qty}">
                   <button class="mini-btn" type="submit">${esc(item.name)} × ${item.qty}</button>
                 </form>`
               )
               .join("")}
           </div>
         </div>`
      : ""}`;

  return accountShell(ctx, { title: "Mon espace", active: "home", body });
}

function accountOrders(ctx, { orders }) {
  const body = `
    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Mes commandes</h2></div>
      ${orders.length
        ? `<div class="table-scroll"><table class="data-table">
            <thead><tr><th>Référence</th><th>Date</th><th>Statut</th><th>Paiement</th><th>Suivi</th><th class="right">Total TTC</th><th></th></tr></thead>
            <tbody>${orders
              .map(
                (order) => `<tr>
                  <td><strong>${esc(order.reference)}</strong></td>
                  <td>${esc(order.created_at)}</td>
                  <td>${statusBadge(order.status)}</td>
                  <td>${esc(PAYMENT_LABELS[order.payment_status] || order.payment_status)}</td>
                  <td>${order.tracking_number
                    ? (order.tracking_url
                        ? `<a href="${esc(order.tracking_url)}" rel="noopener noreferrer nofollow" target="_blank">${esc(order.tracking_number)}</a>`
                        : esc(order.tracking_number))
                    : '<span class="muted">—</span>'}</td>
                  <td class="right">${esc(euros(order.total_cents))}</td>
                  <td class="actions"><a class="mini-btn" href="/compte/commandes/${esc(order.reference)}">Détail</a></td>
                </tr>`
              )
              .join("")}</tbody></table></div>`
        : '<div class="bo-panel-body muted">Aucune commande enregistrée.</div>'}
    </div>`;
  return accountShell(ctx, { title: "Mes commandes", active: "orders", body });
}

function accountOrderDetail(ctx, { order, items, events, invoices, message }) {
  const shipping = safeJson(order.shipping_json);
  const body = `
    ${flash(message, "success")}
    <a class="mini-btn" href="/compte/commandes">&larr; Mes commandes</a>
    <div class="bo-panel" style="margin-top:18px">
      <div class="bo-panel-head">
        <h2>Commande ${esc(order.reference)}</h2>
        <div style="display:flex;gap:8px;align-items:center">
          ${statusBadge(order.status)}
          <span class="badge">${esc(PAYMENT_LABELS[order.payment_status] || order.payment_status)}</span>
        </div>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead><tr><th>Réf.</th><th>Désignation</th><th class="right">Qté</th><th class="right">P.U. HT</th><th class="right">Total HT</th></tr></thead>
          <tbody>${items
            .map(
              (item) => `<tr><td>${esc(item.ref)}</td><td>${esc(item.name)}${item.variant_label && item.variant_label !== "Standard" ? ` — ${esc(item.variant_label)}` : ""}</td>
              <td class="right">${item.qty}</td><td class="right">${esc(euros(item.unit_cents))}</td><td class="right">${esc(euros(item.total_cents))}</td></tr>`
            )
            .join("")}</tbody>
        </table>
      </div>
      <div class="bo-panel-body bo-two">
        <div>
          <h3 style="font-family:var(--serif);font-weight:500">Livraison</h3>
          <p class="small muted">${esc(shipping.recipient || "")}<br>${esc(shipping.line1 || "")}<br>
          ${esc(shipping.postal_code || "")} ${esc(shipping.city || "")}<br>${esc(shipping.country || "")}</p>
          ${order.carrier ? `<p class="small">Transporteur : <strong>${esc(order.carrier)}</strong></p>` : ""}
          ${order.tracking_number
            ? `<p class="small">Suivi : ${order.tracking_url
                ? `<a href="${esc(order.tracking_url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(order.tracking_number)}</a>`
                : esc(order.tracking_number)}</p>`
            : ""}
          <h3 style="font-family:var(--serif);font-weight:500;margin-top:22px">Suivi de commande</h3>
          <ul class="timeline">
            ${events.map((e) => `<li><strong>${esc(e.label)}</strong><span>${esc(e.created_at)}${e.detail ? ` — ${esc(e.detail)}` : ""}</span></li>`).join("")}
          </ul>
        </div>
        <div>
          <div class="summary-row"><span>Total HT</span><span>${esc(euros(order.subtotal_cents))}</span></div>
          ${order.discount_cents ? `<div class="summary-row"><span>Remise</span><span>− ${esc(euros(order.discount_cents))}</span></div>` : ""}
          <div class="summary-row"><span>Livraison</span><span>${order.shipping_cents ? esc(euros(order.shipping_cents)) : "Offerte"}</span></div>
          <div class="summary-row"><span>TVA</span><span>${esc(euros(order.vat_cents))}</span></div>
          <div class="summary-row total"><span>Total TTC</span><span>${esc(euros(order.total_cents))}</span></div>
          ${invoices
            .map(
              (inv) => `<a class="btn ${inv.kind === "avoir" ? "secondary" : "primary"} full-btn" style="margin-top:10px;display:block;text-align:center" href="/compte/factures/${esc(inv.number)}.pdf">${inv.kind === "avoir" ? "Avoir" : "Facture"} ${esc(inv.number)} (PDF)</a>`
            )
            .join("")}
          <form method="post" action="/compte/commandes/${esc(order.reference)}/reassort" style="margin-top:12px">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <button class="btn secondary full-btn" type="submit" style="width:100%">Recommander à l'identique</button>
          </form>
          ${["en_attente"].includes(order.status)
            ? `<form method="post" action="/compte/commandes/${esc(order.reference)}/annuler" style="margin-top:10px">
                 <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
                 <button class="mini-btn danger" type="submit">Annuler cette commande</button>
               </form>`
            : ""}
        </div>
      </div>
    </div>`;
  return accountShell(ctx, { title: `Commande ${order.reference}`, active: "orders", body });
}

function accountInvoices(ctx, { invoices }) {
  const body = `
    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Mes factures</h2></div>
      ${invoices.length
        ? `<div class="table-scroll"><table class="data-table">
            <thead><tr><th>Type</th><th>Numéro</th><th>Commande</th><th>Émise le</th><th>Échéance</th><th class="right">Total TTC</th><th></th></tr></thead>
            <tbody>${invoices
              .map(
                (inv) => `<tr>
                  <td><span class="badge ${inv.kind === "avoir" ? "low" : ""}">${inv.kind === "avoir" ? "Avoir" : "Facture"}</span></td>
                  <td><strong>${esc(inv.number)}</strong></td>
                  <td><a href="/compte/commandes/${esc(inv.reference)}">${esc(inv.reference)}</a></td>
                  <td>${esc(inv.issued_at)}</td>
                  <td>${esc(inv.due_at || "—")}</td>
                  <td class="right">${esc(euros(inv.total_cents))}</td>
                  <td class="actions"><a class="mini-btn" href="/compte/factures/${esc(inv.number)}.pdf">PDF</a></td>
                </tr>`
              )
              .join("")}</tbody></table></div>`
        : '<div class="bo-panel-body muted">Aucune facture disponible.</div>'}
    </div>`;
  return accountShell(ctx, { title: "Mes factures", active: "invoices", body });
}

function accountMessages(ctx, { threads, thread, messages, message }) {
  const body = `
    ${flash(message, "success")}
    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>${thread ? esc(thread.subject) : "Mes échanges"}</h2></div>
        ${thread
          ? `<div class="msg-thread">
               ${messages
                 .map(
                   (m) => `<div class="msg ${esc(m.author_side)}">
                     <em>${esc(m.author_side === "client" ? "Vous" : m.author_name || "Dental Pacific")} · ${esc(m.created_at)}</em>
                     ${esc(m.body)}
                   </div>`
                 )
                 .join("")}
             </div>
             <div class="bo-panel-body">
               <form method="post" action="/compte/messages/${thread.id}" class="stack">
                 <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
                 <label class="field">Répondre<textarea name="body" required minlength="2"></textarea></label>
                 <button class="btn primary" type="submit">Envoyer</button>
               </form>
             </div>`
          : `<div class="bo-panel-body">
               <form method="post" action="/compte/messages" class="stack">
                 <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
                 <label class="field">Objet<input name="subject" required></label>
                 <label class="field">Message<textarea name="body" required minlength="10"></textarea></label>
                 <button class="btn primary" type="submit">Ouvrir un nouveau fil</button>
               </form>
             </div>`}
      </div>
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Fils</h2><a class="mini-btn" href="/compte/messages">Nouveau</a></div>
        <div class="thread-list">
          ${threads.length
            ? threads
                .map(
                  (t) => `<a class="thread-item ${thread && thread.id === t.id ? "active" : ""}" href="/compte/messages?fil=${t.id}">
                    <strong>${esc(t.subject)}</strong>
                    <span>${esc(t.updated_at)} · ${esc(t.status)}${t.unread ? ` · <b>${t.unread} non lu(s)</b>` : ""}</span>
                  </a>`
                )
                .join("")
            : '<div class="bo-panel-body muted">Aucun échange pour le moment.</div>'}
        </div>
      </div>
    </div>`;
  return accountShell(ctx, { title: "Messages", active: "messages", body });
}

function accountProfile(ctx, { addresses, message, error }) {
  const u = ctx.user;
  const body = `
    ${flash(message, "success")}
    ${flash(error, "error")}
    <div class="bo-two">
      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Informations professionnelles</h2></div>
        <div class="bo-panel-body">
          <form method="post" action="/compte/profil" class="stack">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <div class="bo-form-grid">
              <label class="field">Prénom<input name="first_name" value="${esc(u.first_name)}" required></label>
              <label class="field">Nom<input name="last_name" value="${esc(u.last_name)}" required></label>
              <label class="field full">Cabinet / structure<input name="company" value="${esc(u.company)}" required></label>
              <label class="field">Téléphone<input name="phone" value="${esc(u.phone)}"></label>
              <label class="field">SIRET<input name="siret" value="${esc(u.siret)}"></label>
              <label class="field">RPPS / ADELI<input name="rpps" value="${esc(u.rpps)}"></label>
              <label class="field">N° TVA intracom.<input name="vat_number" value="${esc(u.vat_number)}"></label>
            </div>
            <label class="field inline">
              <input type="checkbox" name="marketing" value="1" ${u.marketing_consent ? "checked" : ""}>
              <span>Recevoir les nouveautés catalogue</span>
            </label>
            <button class="btn primary" type="submit">Enregistrer</button>
          </form>

          <hr style="border:0;border-top:1px solid var(--line);margin:28px 0">

          <h3 style="font-family:var(--serif);font-weight:500">Changer de mot de passe</h3>
          <form method="post" action="/compte/mot-de-passe" class="stack" style="margin-top:14px">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <div class="bo-form-grid">
              <label class="field">Mot de passe actuel<div class="password-field"><input type="password" name="current" required autocomplete="current-password">${passwordToggle()}</div></label>
              <label class="field">Nouveau<div class="password-field"><input type="password" name="password" required minlength="10" autocomplete="new-password">${passwordToggle()}</div></label>
              <label class="field">Confirmation<div class="password-field"><input type="password" name="password2" required minlength="10" autocomplete="new-password">${passwordToggle()}</div></label>
            </div>
            <button class="btn secondary" type="submit">Mettre à jour</button>
          </form>
        </div>
      </div>

      <div class="bo-panel">
        <div class="bo-panel-head"><h2>Adresses</h2></div>
        <div class="bo-panel-body stack">
          ${addresses.length
            ? addresses
                .map(
                  (a) => `<div style="border:1px solid var(--line);padding:14px">
                    <strong>${esc(a.label)}</strong> ${a.is_default ? '<span class="badge info">Par défaut</span>' : ""}
                    <p class="small muted" style="margin:8px 0 0">${esc(a.recipient)}<br>${esc(a.line1)}<br>${esc(a.postal_code)} ${esc(a.city)}</p>
                    <form method="post" action="/compte/adresses/${a.id}/supprimer" style="margin-top:10px">
                      <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
                      <button class="mini-btn danger" type="submit">Supprimer</button>
                    </form>
                  </div>`
                )
                .join("")
            : '<p class="muted small">Aucune adresse enregistrée.</p>'}

          <form method="post" action="/compte/adresses" class="stack" style="margin-top:14px">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <label class="field">Libellé<input name="label" value="Cabinet" required></label>
            <label class="field">Destinataire<input name="recipient" required></label>
            <label class="field">Adresse<input name="line1" required></label>
            <label class="field">Complément<input name="line2"></label>
            <div class="bo-form-grid">
              <label class="field">Code postal<input name="postal_code" required></label>
              <label class="field">Ville<input name="city" required></label>
            </div>
            <button class="btn secondary" type="submit">Ajouter l'adresse</button>
          </form>
        </div>
      </div>
    </div>`;
  return accountShell(ctx, { title: "Profil", active: "profile", body });
}

function accountGdpr(ctx, { requests, message }) {
  const body = `
    ${flash(message, "success")}
    <div class="bo-panel">
      <div class="bo-panel-head"><h2>Vos droits sur vos données</h2></div>
      <div class="bo-panel-body stack">
        <p class="muted">Conformément au RGPD, vous pouvez à tout moment consulter, exporter, corriger ou faire
        supprimer vos données personnelles. Les factures émises sont conservées 10 ans au titre de l'obligation
        comptable (article L123-22 du code de commerce) : elles ne peuvent pas être effacées avant ce délai.</p>

        <div style="display:flex;gap:12px;flex-wrap:wrap">
          <a class="btn primary" href="/compte/donnees/export.json">Télécharger mes données (JSON)</a>
          <form method="post" action="/compte/donnees/suppression">
            <input type="hidden" name="_csrf" value="${esc(ctx.csrfToken)}">
            <button class="btn secondary" type="submit">Demander la suppression de mon compte</button>
          </form>
        </div>

        ${requests.length
          ? `<table class="data-table" style="margin-top:20px">
              <thead><tr><th>Demande</th><th>Date</th><th>Statut</th></tr></thead>
              <tbody>${requests
                .map((r) => `<tr><td>${esc(r.kind)}</td><td>${esc(r.created_at)}</td><td>${esc(r.status)}</td></tr>`)
                .join("")}</tbody>
            </table>`
          : ""}

        <p class="small muted">Responsable de traitement : Dental Pacific. Contact :
        <a href="mailto:${esc(ctx.settings.contact_email)}">${esc(ctx.settings.contact_email)}</a>.
        Vous pouvez introduire une réclamation auprès de la CNIL.</p>
      </div>
    </div>`;
  return accountShell(ctx, { title: "Mes données", active: "gdpr", body });
}

function safeJson(value) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return {};
  }
}

module.exports = {
  loginPage,
  registerPage,
  forgotPage,
  resetPage,
  accountHome,
  accountOrders,
  accountOrderDetail,
  accountInvoices,
  accountMessages,
  accountProfile,
  accountGdpr,
  statusBadge,
  ORDER_LABELS,
  PAYMENT_LABELS
};
