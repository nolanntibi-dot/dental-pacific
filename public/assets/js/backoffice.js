/* Back-office : réponses rapides et confirmation des actions destructives. */
(function () {
  "use strict";

  document.addEventListener("click", function (event) {
    var toggle = event.target.closest("[data-toggle-password]");
    if (toggle) {
      var field = toggle.closest(".password-field");
      var input = field && field.querySelector("input");
      if (!input) return;
      var willShow = input.type === "password";
      input.type = willShow ? "text" : "password";
      toggle.querySelector(".icon-eye").hidden = willShow;
      toggle.querySelector(".icon-eye-off").hidden = !willShow;
      toggle.setAttribute("aria-pressed", String(willShow));
      toggle.setAttribute("aria-label", willShow ? "Masquer le mot de passe" : "Afficher le mot de passe");
      return;
    }

    var quick = event.target.closest("[data-quick]");
    if (quick) {
      var form = quick.closest("form");
      var field = form && form.querySelector("textarea");
      if (field) {
        field.value = quick.getAttribute("data-quick");
        field.focus();
      }
      return;
    }

    var danger = event.target.closest(".mini-btn.danger");
    if (danger && danger.type === "submit") {
      if (!window.confirm("Confirmer cette action ?")) event.preventDefault();
    }
  });

  var toastNode = document.getElementById("toast");
  if (toastNode) {
    var flash = document.querySelector(".flash.success");
    if (flash) {
      toastNode.textContent = flash.textContent.trim();
      toastNode.classList.add("show");
      setTimeout(function () { toastNode.classList.remove("show"); }, 2600);
    }
  }
})();
