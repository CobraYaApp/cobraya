/* CobraYa — pedido.js
 * Página pública de pedido: el catálogo viaja dentro del propio link (#...), sin servidor.
 * El cliente arma su pedido, ve el total en $ y en Bs (tasa BCV en vivo) y lo envía por WhatsApp al comercio.
 * Todo dato del link se trata como NO confiable: se valida y se escapa.
 */
(function () {
  'use strict';
  var TC = globalThis.TC;
  var U = TC.util;
  var esc = U.esc;
  var main = document.getElementById('pd-main');
  var cab = document.getElementById('pd-cab');
  var datos = null;
  var cant = [];
  var tasa = 0;
  var nombreCliente = '';

  function leer() {
    try {
      var j = JSON.parse(U.b64urlDecode(location.hash.replace(/^#/, '')));
      if (!j || !Array.isArray(j.p)) return null;
      var prods = j.p
        .slice(0, 200)
        .map(function (x) {
          return { nombre: String(x[0] || '').slice(0, 60), precio: Number(x[1]) };
        })
        .filter(function (x) {
          return x.nombre && isFinite(x.precio) && x.precio > 0 && x.precio < 1e7;
        });
      if (!prods.length) return null;
      return { negocio: String(j.n || 'Negocio').slice(0, 60), wa: String(j.w || '').replace(/\D/g, '').slice(0, 15), prods: prods };
    } catch (e) {
      return null;
    }
  }

  function totalUsd() {
    return U.round2(
      datos.prods.reduce(function (a, p, i) {
        return a + p.precio * cant[i];
      }, 0)
    );
  }

  function mensaje() {
    var L = ['Hola *' + datos.negocio + '* 👋, quiero hacer este pedido:', ''];
    datos.prods.forEach(function (p, i) {
      if (cant[i] > 0) L.push('• ' + cant[i] + ' x ' + p.nombre + ' — ' + U.usd(U.round2(p.precio * cant[i])));
    });
    var t = totalUsd();
    L.push('');
    L.push('*Total: ' + U.usd(t) + '*' + (tasa > 0 ? ' (≈ ' + U.bs(U.round2(t * tasa)) + ' a tasa BCV ' + U.fmt(tasa, 4) + ')' : ''));
    if (nombreCliente.trim()) L.push('A nombre de: ' + nombreCliente.trim());
    L.push('');
    L.push('¿Me confirmas disponibilidad y cómo pagar? Gracias 🙏');
    return L.join('\n');
  }

  function pintarTotales() {
    var t = totalUsd();
    document.getElementById('pd-usd').textContent = U.usd(t);
    document.getElementById('pd-bs').textContent = tasa > 0 ? U.bs(U.round2(t * tasa)) : 'Bs: consultando tasa…';
    var a = document.getElementById('pd-enviar');
    var ok = t > 0 && datos.wa;
    a.classList.toggle('deshabilitado', !ok);
    a.setAttribute('aria-disabled', String(!ok));
    a.href = ok ? U.waLink(datos.wa, mensaje()) : '#';
    datos.prods.forEach(function (p, i) {
      var n = document.getElementById('c' + i);
      if (n) n.textContent = cant[i];
    });
  }

  function pintar() {
    document.title = 'Pedido · ' + datos.negocio;
    cab.innerHTML =
      '<div class="tb-valor"><b>' + esc(datos.negocio) + '</b></div>' +
      '<div class="tb-sub">Arma tu pedido y envíalo por WhatsApp</div>';
    main.innerHTML =
      '<section class="card"><div class="lista">' +
      datos.prods
        .map(function (p, i) {
          return (
            '<div class="linea-carrito"><div class="lc-nom"><b>' + esc(p.nombre) + '</b><small>' + U.usd(p.precio) + '</small></div>' +
            '<div class="lc-cant"><button type="button" class="btn mini" data-menos="' + i + '" aria-label="Quitar uno de ' + esc(p.nombre) + '">−</button><span id="c' + i + '">0</span>' +
            '<button type="button" class="btn mini" data-mas="' + i + '" aria-label="Agregar uno de ' + esc(p.nombre) + '">+</button></div><div></div></div>'
          );
        })
        .join('') +
      '</div></section>' +
      '<section class="card totales"><div class="tot-fila"><span>TOTAL</span><b class="verde-t" id="pd-usd">$0,00</b></div>' +
      '<div class="tot-fila"><span>En bolívares</span><b id="pd-bs">…</b></div></section>' +
      '<section class="card"><label class="campo"><span>Tu nombre (opcional)</span><input class="input" id="pd-nombre" maxlength="40" autocomplete="name"></label>' +
      '<a class="btn wa grande deshabilitado" id="pd-enviar" href="#" target="_blank" rel="noopener noreferrer">💬 Enviar pedido por WhatsApp</a>' +
      (datos.wa ? '' : '<p class="nota ambar-t">Este link no tiene WhatsApp configurado. Avísale al negocio.</p>') + '</section>';
    pintarTotales();
  }

  function init() {
    datos = leer();
    if (!datos) {
      cab.innerHTML = '<div class="tb-valor"><b>Pedido</b></div>';
      main.innerHTML = '<section class="card"><p class="vacio">Este link de pedido no es válido o está incompleto. Pídele al negocio que te envíe uno nuevo.</p></section>';
      return;
    }
    cant = datos.prods.map(function () {
      return 0;
    });
    pintar();
    main.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mas],[data-menos]');
      if (b) {
        var i = Number(b.getAttribute('data-mas') != null ? b.getAttribute('data-mas') : b.getAttribute('data-menos'));
        cant[i] = Math.max(0, Math.min(99, cant[i] + (b.hasAttribute('data-mas') ? 1 : -1)));
        pintarTotales();
        return;
      }
      var a = e.target.closest('#pd-enviar');
      if (a && a.getAttribute('aria-disabled') === 'true') e.preventDefault();
    });
    main.addEventListener('input', function (e) {
      if (e.target.id === 'pd-nombre') {
        nombreCliente = e.target.value;
        pintarTotales();
      }
    });
    TC.tasa.fetchRemoto('bcv').then(
      function (x) {
        tasa = x.valor;
        pintarTotales();
      },
      function () {
        document.getElementById('pd-bs').textContent = 'Bs: no disponible ahora';
      }
    );
  }

  init();
  window.addEventListener('hashchange', function () {
    location.reload();
  });
})();
