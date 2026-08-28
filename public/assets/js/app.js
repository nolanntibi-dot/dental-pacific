/* Dental Pacific — comportements front.
   Tout fonctionne sans JavaScript : les formulaires POST classiques restent la
   voie de secours. Ce script ne fait qu'améliorer le confort (ajout au panier
   sans rechargement, compteur, bandeau cookies, sélecteur de quantité). */

(function () {
  "use strict";

  var csrf = document.body.getAttribute("data-csrf") || "";

  // --- menu mobile ------------------------------------------------------------

  var mobileNav = document.getElementById("mobileNav");
  var navOverlay = document.querySelector(".nav-overlay");
  var navToggleBtn = document.querySelector(".nav-toggle");

  function setMobileNav(open) {
    if (!mobileNav) return;
    mobileNav.classList.toggle("open", open);
    if (navOverlay) navOverlay.classList.toggle("open", open);
    if (navToggleBtn) navToggleBtn.setAttribute("aria-expanded", String(open));
    mobileNav.setAttribute("aria-hidden", String(!open));
    document.body.style.overflow = open ? "hidden" : "";
    if (open) {
      var firstLink = mobileNav.querySelector("a");
      if (firstLink) firstLink.focus();
    } else if (navToggleBtn) {
      navToggleBtn.focus();
    }
  }

  document.addEventListener("click", function (event) {
    if (event.target.closest("[data-nav-toggle]")) {
      setMobileNav(!mobileNav.classList.contains("open"));
      return;
    }
    // Un lien cliqué à l'intérieur du panneau referme le menu.
    if (mobileNav && mobileNav.classList.contains("open") && event.target.closest("#mobileNav a")) {
      setMobileNav(false);
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && mobileNav && mobileNav.classList.contains("open")) {
      setMobileNav(false);
    }
  });

  // --- zoom photo produit -----------------------------------------------------

  var lightbox = document.getElementById("lightbox");
  var lightboxImg = document.getElementById("lightboxImg");

  function closeLightbox() {
    if (!lightbox) return;
    lightbox.classList.remove("open");
    lightbox.setAttribute("aria-hidden", "true");
    lightboxImg.src = "";
  }

  document.addEventListener("click", function (event) {
    var trigger = event.target.closest("[data-zoom]");
    if (trigger && lightbox && lightboxImg) {
      lightboxImg.src = trigger.getAttribute("data-zoom");
      lightboxImg.alt = trigger.getAttribute("data-zoom-alt") || "";
      lightbox.classList.add("open");
      lightbox.setAttribute("aria-hidden", "false");
      return;
    }
    if (lightbox && lightbox.classList.contains("open")) {
      if (event.target.closest("[data-lightbox-close]") || event.target === lightbox) {
        closeLightbox();
      }
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && lightbox && lightbox.classList.contains("open")) {
      closeLightbox();
    }
  });

  // --- notifications --------------------------------------------------------

  var toastTimer = null;
  function toast(message) {
    var node = document.getElementById("toast");
    if (!node) return;
    node.textContent = message;
    node.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.classList.remove("show");
    }, 2600);
  }

  function setCartCount(value) {
    var node = document.getElementById("cartCount");
    if (node) node.textContent = String(value);
  }

  // --- ajout au panier sans rechargement -----------------------------------

  document.addEventListener("submit", function (event) {
    var form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.getAttribute("action") !== "/panier/ajouter") return;
    // Sur la fiche produit on laisse le POST classique : l'utilisateur attend
    // une confirmation pleine page après avoir choisi variante et quantité.
    if (form.querySelector('input[name="variant_id"][type="radio"]')) return;

    event.preventDefault();
    var data = new URLSearchParams(new FormData(form));
    data.set("_csrf", csrf);

    fetch("/panier/ajouter", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "X-CSRF-Token": csrf,
        "X-Requested-With": "XMLHttpRequest"
      },
      body: data.toString(),
      credentials: "same-origin"
    })
      .then(function (response) {
        return response.json().then(function (payload) {
          return { ok: response.ok, payload: payload };
        });
      })
      .then(function (result) {
        if (!result.ok) {
          toast(result.payload.error || "Ajout impossible");
          return;
        }
        setCartCount(result.payload.count);
        toast("Référence ajoutée au panier");
      })
      .catch(function () {
        // En cas d'échec réseau, on retombe sur la soumission normale.
        form.submit();
      });
  });

  // --- sélecteur de quantité (fiche produit) --------------------------------

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-qty]");
    if (!button) return;
    var field = button.parentElement.querySelector('input[name="qty"]');
    if (!field) return;
    var next = (parseInt(field.value, 10) || 1) + parseInt(button.getAttribute("data-qty"), 10);
    field.value = String(Math.min(Math.max(next, 1), 99));
  });

  // --- bandeau cookies ------------------------------------------------------

  var CONSENT_KEY = "dp_consent";

  function readConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch (error) {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch (error) {
      /* navigation privée : le choix ne sera pas mémorisé, sans conséquence */
    }
  }

  var banner = document.getElementById("cookieBanner");
  if (banner && !readConsent()) banner.hidden = false;

  document.addEventListener("click", function (event) {
    var button = event.target.closest("[data-consent]");
    if (!button) return;
    var choice = button.getAttribute("data-consent");

    if (choice === "reset") {
      writeConsent("");
      if (banner) banner.hidden = false;
      return;
    }

    var accepted = choice === "accept";
    writeConsent(accepted ? "accepte" : "refuse");
    if (banner) banner.hidden = true;

    fetch("/api/consentement", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ analytics: accepted ? "1" : "0" }),
      credentials: "same-origin"
    }).catch(function () {
      /* l'enregistrement du consentement est best-effort côté serveur */
    });

    toast(accepted ? "Préférences enregistrées" : "Mesure d'audience refusée");
  });

  // --- afficher / masquer un mot de passe ------------------------------------

  document.addEventListener("click", function (event) {
    var toggle = event.target.closest("[data-toggle-password]");
    if (!toggle) return;
    var field = toggle.closest(".password-field");
    var input = field && field.querySelector("input");
    if (!input) return;

    var willShow = input.type === "password";
    input.type = willShow ? "text" : "password";
    toggle.querySelector(".icon-eye").hidden = willShow;
    toggle.querySelector(".icon-eye-off").hidden = !willShow;
    toggle.setAttribute("aria-pressed", String(willShow));
    toggle.setAttribute("aria-label", willShow ? "Masquer le mot de passe" : "Afficher le mot de passe");
  });

  // --- image de secours -----------------------------------------------------

  document.addEventListener(
    "error",
    function (event) {
      var img = event.target;
      if (!(img instanceof HTMLImageElement)) return;
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = "1";
      img.style.visibility = "hidden";
    },
    true
  );
})();
