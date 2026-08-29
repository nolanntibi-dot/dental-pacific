"use strict";

const { esc, layout } = require("./layout");
const config = require("../config");

function page(ctx, title, kicker, sections) {
  const body = `
  <main class="main legal-main">
    <div class="page-wrap narrow">
      <p class="kicker">${esc(kicker)}</p>
      <h1 class="page-title">${esc(title)}</h1>
      <div class="stack" style="margin-top:30px">
        ${sections
          .map(
            (section) => `
          <section>
            <h2 style="font-family:var(--serif);font-weight:500;font-size:26px;margin:26px 0 10px">${esc(section.title)}</h2>
            ${section.paragraphs.map((p) => `<p style="line-height:1.75;color:var(--slate);font-size:14.5px">${p}</p>`).join("")}
          </section>`
          )
          .join("")}
      </div>
      <p class="small muted" style="margin-top:44px">Dernière mise à jour : ${new Date().toLocaleDateString("fr-FR")}.</p>
    </div>
  </main>`;
  return layout(ctx, { title, body });
}

const co = config.company;
const IDENTITY = `${esc(co.legalName)} — ${esc(co.address)}, ${esc(co.postalCode)} ${esc(co.city)}, ${esc(co.country)} — ${esc(co.siret)} — TVA ${esc(co.vatNumber)}`;

function mentions(ctx) {
  return page(ctx, "Mentions légales", "Informations légales", [
    {
      title: "Éditeur du site",
      paragraphs: [
        IDENTITY,
        `Forme juridique : société par actions simplifiée (SAS). ${esc(co.rcs)}.`,
        `Contact : <a href="mailto:${esc(co.email)}">${esc(co.email)}</a> — ${esc(co.phone)}.`,
        "Directeur de la publication : le président de Dental Pacific.",
        "<strong>À compléter avant mise en ligne :</strong> le capital social (non public) et la confirmation nominative du directeur de la publication."
      ]
    },
    {
      title: "Hébergement",
      paragraphs: [
        "Le site est hébergé sur l'infrastructure choisie par Dental Pacific. Les coordonnées complètes de l'hébergeur (raison sociale, adresse, téléphone) doivent figurer ici avant la mise en ligne, conformément à l'article 6 III de la loi n° 2004-575 pour la confiance dans l'économie numérique."
      ]
    },
    {
      title: "Propriété intellectuelle",
      paragraphs: [
        "L'ensemble des contenus du site (textes, visuels produits, schémas techniques, charte graphique) est la propriété de Dental Pacific ou de ses partenaires. Toute reproduction, même partielle, est interdite sans autorisation écrite préalable."
      ]
    },
    {
      title: "Public visé",
      paragraphs: [
        "Ce site s'adresse exclusivement aux professionnels de santé, cabinets dentaires, centres de soins et laboratoires de prothèse. Les produits proposés sont des dispositifs médicaux destinés à un usage professionnel."
      ]
    }
  ]);
}

function cgv(ctx) {
  return page(ctx, "Conditions générales de vente", "CGV professionnelles", [
    {
      title: "1. Champ d'application",
      paragraphs: [
        `Les présentes conditions régissent les ventes conclues entre ${IDENTITY} et tout acheteur professionnel (ci-après « le Client »). Toute commande implique l'adhésion sans réserve aux présentes conditions.`,
        "Les ventes sont réservées aux professionnels de santé et structures de soins. Le Client garantit disposer des qualifications requises pour l'acquisition et l'usage des dispositifs commandés."
      ]
    },
    {
      title: "2. Prix",
      paragraphs: [
        "Les prix sont indiqués en euros hors taxes. La TVA applicable au jour de la commande s'ajoute au montant hors taxes. Les prix catalogue peuvent être révisés à tout moment ; le prix applicable est celui affiché au moment de la validation de la commande.",
        "Des remises négociées peuvent être appliquées au compte du Client ; elles apparaissent alors sur le récapitulatif de commande et la facture."
      ]
    },
    {
      title: "3. Commande",
      paragraphs: [
        "La commande devient ferme après validation du panier, acceptation des présentes conditions et confirmation du paiement ou de l'accord de règlement à échéance. Dental Pacific confirme la disponibilité des références commandées et se réserve le droit d'annuler toute commande en cas de rupture prolongée, avec remboursement intégral."
      ]
    },
    {
      title: "4. Paiement",
      paragraphs: [
        "Les moyens de paiement acceptés sont la carte bancaire, le virement bancaire et le chèque à l'ordre de Dental Pacific SAS. Un règlement à échéance (10 ou 30 jours) peut être accordé aux comptes validés par Dental Pacific, sur la base des conditions convenues avec chaque cabinet.",
        "Aucune donnée bancaire n'est stockée sur les serveurs du site : les paiements par carte sont traités par un prestataire de paiement agréé.",
        "En cas de retard de paiement, des pénalités au taux de trois fois le taux d'intérêt légal sont exigibles, ainsi qu'une indemnité forfaitaire de recouvrement de 40 € (articles L441-10 et D441-5 du code de commerce)."
      ]
    },
    {
      title: "5. Livraison",
      paragraphs: [
        "Les commandes sont expédiées sous 48 heures ouvrées lorsque les références sont en stock. Les frais de port sont indiqués avant validation ; ils sont offerts au-delà du seuil de franco affiché.",
        "Le Client dispose d'un numéro de suivi dès l'expédition. Toute avarie ou manquant doit être signalé dans les 48 heures suivant la réception, avec réserves auprès du transporteur."
      ]
    },
    {
      title: "6. Retours et garantie",
      paragraphs: [
        "S'agissant d'une vente entre professionnels, le droit de rétractation applicable aux consommateurs ne s'applique pas. Les retours sont acceptés dans les 14 jours suivant la réception, sur accord préalable, pour des produits neufs, non utilisés, non stérilisés et dans leur emballage d'origine.",
        "Les instruments bénéficient de la garantie légale de conformité et de la garantie des vices cachés. La garantie ne couvre ni l'usure normale, ni les dommages consécutifs à un usage non conforme ou à un cycle de stérilisation inadapté."
      ]
    },
    {
      title: "7. Responsabilité et conformité",
      paragraphs: [
        "Les dispositifs vendus sont des dispositifs médicaux marqués CE. Le Client s'engage à respecter les notices d'utilisation, les protocoles de stérilisation et les obligations de matériovigilance qui lui incombent.",
        "La responsabilité de Dental Pacific ne saurait excéder le montant de la commande concernée."
      ]
    },
    {
      title: "8. Droit applicable",
      paragraphs: [
        "Les présentes conditions sont soumises au droit français. À défaut de résolution amiable, tout litige relève de la compétence des tribunaux du ressort du siège social de Dental Pacific.",
        "<strong>Ces CGV constituent une base de travail : elles doivent être relues et validées par un conseil juridique avant mise en ligne.</strong>"
      ]
    }
  ]);
}

function privacy(ctx) {
  return page(ctx, "Confidentialité et protection des données", "RGPD", [
    {
      title: "Responsable de traitement",
      paragraphs: [
        `${IDENTITY}. Contact : <a href="mailto:${esc(co.email)}">${esc(co.email)}</a>.`
      ]
    },
    {
      title: "Données collectées et finalités",
      paragraphs: [
        "<strong>Compte professionnel</strong> : identité, coordonnées, cabinet, SIRET, numéro RPPS ou ADELI. Finalité : vérification de la qualité de professionnel de santé et gestion du compte. Base légale : exécution du contrat et obligation légale liée à la vente de dispositifs médicaux.",
        "<strong>Commandes et factures</strong> : références commandées, montants, adresses de livraison et de facturation. Finalité : exécution de la commande et obligations comptables. Base légale : contrat et obligation légale.",
        "<strong>Messages</strong> : contenu des échanges avec l'équipe. Finalité : support client. Base légale : intérêt légitime.",
        "<strong>Journaux techniques</strong> : adresse IP, horodatage, actions sensibles du back-office. Finalité : sécurité du service. Base légale : intérêt légitime."
      ]
    },
    {
      title: "Durées de conservation",
      paragraphs: [
        "Compte client : durée de la relation commerciale, puis 3 ans à compter du dernier contact. Factures et pièces comptables : 10 ans (article L123-22 du code de commerce). Journaux de sécurité : 12 mois. Messages : 3 ans."
      ]
    },
    {
      title: "Destinataires",
      paragraphs: [
        "Les données sont traitées par Dental Pacific et ses sous-traitants strictement nécessaires : hébergeur, prestataire de paiement, transporteur. Aucune donnée n'est vendue ni transférée hors de l'Union européenne sans garanties appropriées."
      ]
    },
    {
      title: "Vos droits",
      paragraphs: [
        "Vous disposez d'un droit d'accès, de rectification, d'effacement, de limitation, d'opposition et de portabilité. Ces droits s'exercent depuis votre espace cabinet (<a href=\"/compte/donnees\">Mes données</a>) ou par e-mail.",
        "Vous pouvez introduire une réclamation auprès de la Commission nationale de l'informatique et des libertés (CNIL), 3 place de Fontenoy, 75007 Paris."
      ]
    },
    {
      title: "Sécurité",
      paragraphs: [
        "Les mots de passe sont stockés sous forme d'empreintes scrypt salées, jamais en clair. Les sessions sont signées et révocables. Les accès au back-office sont cloisonnés par rôle et journalisés. Le site impose des en-têtes de sécurité stricts (CSP, HSTS en production, protection CSRF sur tous les formulaires)."
      ]
    }
  ]);
}

function cookies(ctx) {
  return page(ctx, "Gestion des cookies", "Traceurs", [
    {
      title: "Cookies strictement nécessaires",
      paragraphs: [
        "<code>dp_session</code> — maintien de votre connexion. Durée : 12 heures. Signé, HttpOnly.",
        "<code>dp_cart</code> — conservation de votre panier entre deux visites. Durée : 30 jours.",
        "<code>dp_csrf</code> — protection contre la falsification de requête. Durée : 12 heures.",
        "Ces cookies sont indispensables au fonctionnement du site et ne nécessitent pas de consentement (article 82 de la loi Informatique et Libertés)."
      ]
    },
    {
      title: "Mesure d'audience",
      paragraphs: [
        "Aucun outil de mesure d'audience n'est actuellement installé. Si un outil est ajouté, il ne sera déclenché qu'après votre consentement explicite, recueilli via le bandeau affiché lors de votre première visite, et votre choix sera conservé dans <code>dp_consent</code> (13 mois maximum).",
        "Aucun cookie publicitaire, aucun traceur tiers, aucun réseau social embarqué n'est utilisé sur ce site."
      ]
    },
    {
      title: "Modifier votre choix",
      paragraphs: [
        'Vous pouvez à tout moment revenir sur votre décision : <button type="button" class="mini-btn" data-consent="reset">Rouvrir le bandeau cookies</button>'
      ]
    }
  ]);
}

function compliance(ctx) {
  return page(ctx, "Conformité dispositifs médicaux", "Réglementation", [
    {
      title: "Statut des produits",
      paragraphs: [
        "Les pinces d'orthodontie distribuées par Dental Pacific sont des dispositifs médicaux au sens du règlement (UE) 2017/745. Elles portent le marquage CE et sont destinées à un usage exclusivement professionnel.",
        "Chaque fiche produit précise la classe du dispositif, le fabricant, le matériau et le protocole de stérilisation. L'identifiant UDI est renseigné lorsqu'il est communiqué par le fabricant."
      ]
    },
    {
      title: "Obligations du distributeur",
      paragraphs: [
        "En qualité de distributeur, Dental Pacific vérifie la présence du marquage CE et de la notice, assure la traçabilité des lots livrés, et conserve les documents commerciaux permettant d'identifier le fabricant et les destinataires.",
        "<strong>À mettre en place avant exploitation commerciale :</strong> enregistrement dans EUDAMED, procédure documentée de matériovigilance, suivi de lot par commande, conservation des notices fabricant, et désignation d'un référent réglementaire."
      ]
    },
    {
      title: "Matériovigilance",
      paragraphs: [
        `Tout incident ou risque d'incident doit être signalé sans délai à Dental Pacific (<a href="mailto:${esc(co.email)}">${esc(co.email)}</a>) et à l'Agence nationale de sécurité du médicament et des produits de santé (ANSM).`
      ]
    },
    {
      title: "Publicité",
      paragraphs: [
        "La publicité pour les dispositifs médicaux réservés aux professionnels est encadrée par l'article L5213-1 du code de la santé publique. Les contenus de ce site sont destinés aux professionnels de santé et ne constituent pas une publicité grand public."
      ]
    }
  ]);
}

function delivery(ctx) {
  return page(ctx, "Commande, livraison et retours", "Informations pratiques", [
    {
      title: "Passer commande",
      paragraphs: [
        "Ajoutez vos références au panier, validez vos coordonnées professionnelles et choisissez votre mode de règlement. Un récapitulatif vous est adressé par e-mail et la commande apparaît immédiatement dans votre espace cabinet."
      ]
    },
    {
      title: "Délais et frais",
      paragraphs: [
        `Expédition sous 48 heures ouvrées pour les références en stock. Frais de port : ${(Number(ctx.settings.shipping_standard_cents) / 100).toFixed(2)} € HT, offerts au-delà de ${(Number(ctx.settings.free_shipping_threshold_cents) / 100).toFixed(2)} € HT de commande.`,
        "Chaque expédition donne lieu à un numéro de suivi consultable depuis votre espace cabinet."
      ]
    },
    {
      title: "Retours",
      paragraphs: [
        "Les retours sont acceptés sous 14 jours, après accord préalable, pour des instruments neufs et non stérilisés. Contactez l'équipe depuis la page <a href=\"/contact\">Contact</a> ou depuis le détail de votre commande."
      ]
    },
    {
      title: "Réassort",
      paragraphs: [
        "Depuis le détail d'une commande passée, le bouton « Recommander à l'identique » recrée le panier correspondant en un clic, dans la limite des stocks disponibles."
      ]
    }
  ]);
}

module.exports = { mentions, cgv, privacy, cookies, compliance, delivery };
