/* CobraYa — ui.js
 * Ayudas de interfaz compartidas: hojas inferiores (bottom sheets), confirmaciones, WhatsApp, listas auxiliares.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;

  function $(s, r) {
    return (r || document).querySelector(s);
  }
  function $$(s, r) {
    return Array.prototype.slice.call((r || document).querySelectorAll(s));
  }

  var pila = [];

  /**
   * @param {{titulo:string, html:string, onAbrir?:function, onCerrar?:function, cerrable?:boolean}} o
   */
  function abrirSheet(o) {
    var raiz = $('#sheet-root');
    var fondo = document.createElement('div');
    fondo.className = 'sheet-fondo';
    fondo.innerHTML =
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + U.esc(o.titulo || '') + '">' +
      '<div class="sheet-cab"><h2>' + U.esc(o.titulo || '') + '</h2>' +
      '<button class="x" type="button" data-cerrar aria-label="Cerrar">✕</button></div>' +
      '<div class="sheet-cuerpo">' + (o.html || '') + '</div></div>';
    raiz.appendChild(fondo);
    document.body.classList.add('sheet-abierto');

    var api = { el: $('.sheet-cuerpo', fondo), fondo: fondo, cerrar: cerrar };
    function cerrar() {
      if (!fondo.parentNode) return;
      fondo.parentNode.removeChild(fondo);
      pila = pila.filter(function (x) {
        return x !== api;
      });
      if (!pila.length) document.body.classList.remove('sheet-abierto');
      if (o.onCerrar) o.onCerrar();
    }
    fondo.addEventListener('click', function (e) {
      if (e.target === fondo && o.cerrable !== false) cerrar();
      else if (e.target.closest && e.target.closest('[data-cerrar]')) cerrar();
    });
    pila.push(api);
    if (o.onAbrir) o.onAbrir(api);
    return api;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && pila.length) pila[pila.length - 1].cerrar();
  });

  function confirmar(o) {
    return new Promise(function (resolve) {
      var listo = false;
      var s = abrirSheet({
        titulo: o.titulo || 'Confirmar',
        html:
          '<p class="texto">' + U.esc(o.mensaje || '') + '</p>' +
          (o.pedirTexto ? '<input class="input" id="cf-texto" autocomplete="off" placeholder="' + U.esc(o.pedirTexto) + '">' : '') +
          '<div class="fila-botones"><button type="button" class="btn sec" data-no>Cancelar</button>' +
          '<button type="button" class="btn ' + (o.peligro ? 'peligro' : 'pri') + '" data-si>' + U.esc(o.ok || 'Aceptar') + '</button></div>',
        onCerrar: function () {
          if (!listo) {
            listo = true;
            resolve(false);
          }
        }
      });
      s.el.addEventListener('click', function (e) {
        if (e.target.closest('[data-si]')) {
          if (o.pedirTexto) {
            var t = ($('#cf-texto', s.el).value || '').trim().toUpperCase();
            if (t !== String(o.pedirTexto).toUpperCase()) {
              U.toast('Escribe ' + o.pedirTexto + ' para confirmar', 'error');
              return;
            }
          }
          listo = true;
          s.cerrar();
          resolve(true);
        } else if (e.target.closest('[data-no]')) s.cerrar();
      });
    });
  }

  // Botón-enlace que abre WhatsApp (wa.me). Es un <a> real: funciona en la app instalada y en el navegador.
  function btnWhatsApp(url, etiqueta, clase) {
    return '<a class="btn ' + (clase || 'wa') + '" href="' + U.esc(url) + '" target="_blank" rel="noopener noreferrer">💬 ' + U.esc(etiqueta) + '</a>';
  }

  function actualizarListas() {
    var S = TC.store.data;
    var dl = $('#dl-clientes');
    if (dl)
      dl.innerHTML = S.clientes
        .map(function (c) {
          return '<option value="' + U.esc(c.nombre) + '"></option>';
        })
        .join('');
    var db = $('#dl-bancos');
    if (db && !db.children.length) {
      db.innerHTML = TC.ui.BANCOS.map(function (b) {
        return '<option value="' + U.esc(b) + '"></option>';
      }).join('');
    }
  }

  var BANCOS = [
    'Venezuela (0102)', 'Venezolano de Crédito (0104)', 'Mercantil (0105)', 'Provincial (0108)', 'Bancaribe (0114)',
    'Exterior (0115)', 'BOD (0116)', 'Caroní (0128)', 'Banesco (0134)', 'Sofitasa (0137)', 'Plaza (0138)',
    'Bangente (0146)', 'BFC Fondo Común (0151)', '100% Banco (0156)', 'Del Sur (0157)', 'Banco del Tesoro (0163)',
    'Agrícola de Venezuela (0166)', 'Bancrecer (0168)', 'Mi Banco (0169)', 'Activo (0171)', 'Bancamiga (0172)',
    'Banplus (0174)', 'Bicentenario (0175)', 'Banfanb (0177)', 'BNC (0191)'
  ];

  function numInput(n) {
    // Número → texto editable con coma decimal
    return n === '' || n == null ? '' : String(n).replace('.', ',');
  }

  TC.ui = {
    $: $,
    $$: $$,
    abrirSheet: abrirSheet,
    confirmar: confirmar,
    btnWhatsApp: btnWhatsApp,
    actualizarListas: actualizarListas,
    numInput: numInput,
    BANCOS: BANCOS
  };
})();
