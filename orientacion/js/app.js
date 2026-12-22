/* MILITOPO Orientación · cargador modular seguro fase 2
   No contiene lógica de la app: carga los bloques en orden clásico para mantener compatibilidad. */
(function(){
  var VERSION = "militopo-r5b-utm-atak-20261019";
  var files = [
    "js/config/iof-symbols-baked.js",
    "js/config/iof-catalogue-published.js",
    "js/config/iof-g-editor.js",
    "js/core/app-main.js",
    "js/pdf/pdf-professional.js",
    "js/results/results-v16.js",
    "js/results/results-classification-fix.js"
  ];
  var base = "";
  var current = document.currentScript && document.currentScript.src ? document.currentScript.src : "";
  if (current) {
    base = current.split("/").slice(0, -1).join("/") + "/";
  }
  for (var i = 0; i < files.length; i++) {
    document.write('<script src="' + base + files[i].replace(/^js\//, "") + '?v=' + (files[i] === "js/config/iof-g-editor.js" ? "2.1.52" : files[i].startsWith("js/config/iof-") ? "2.0.103" : files[i] === "js/core/app-main.js" ? "2.1.79" : files[i] === "js/results/results-classification-fix.js" ? "2.0.26" : files[i] === "js/pdf/pdf-professional.js" ? "2.1.60" : VERSION) + '"><\/script>');
  }
})();
