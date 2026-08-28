/* Back-office : réponses rapides et confirmation des actions destructives. */
(function () {
  "use strict";

  document.addEventListener("click", function (event) {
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
