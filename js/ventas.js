/* Configura aquí tu número de WhatsApp (formato internacional, sin + ni espacios). */
(function () {
  'use strict';
  var NUMERO = '573157876997';
  document.querySelectorAll('a[data-wa]').forEach(function (a) {
    a.href = 'https://wa.me/' + NUMERO + '?text=' + encodeURIComponent(a.getAttribute('data-wa'));
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });
})();
