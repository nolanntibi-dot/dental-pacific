/* Tunnel de commande : affichage conditionnel de l'adresse de facturation. */
(function () {
  "use strict";
  var toggle = document.querySelector("[data-billing-toggle]");
  var fields = document.getElementById("billingFields");
  if (!toggle || !fields) return;

  function sync() {
    fields.hidden = toggle.checked;
  }
  toggle.addEventListener("change", sync);
  sync();
})();
