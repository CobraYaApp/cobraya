/* CobraYa — comprobante.js
 * Comprobante de venta numerado, para ver, enviar por WhatsApp, imprimir o guardar como PDF.
 * NO es una factura fiscal: lo dice en el propio documento. Sin dependencias externas ni scripts en línea.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;

  var LEGAL = 'Comprobante de venta. No es una factura fiscal ni sustituye la factura que el comercio deba emitir según las normas del SENIAT.';

  function filaPago(p) {
    var m = C.METODOS[p.metodo];
    var monto = p.moneda === 'USD' ? U.usd(Math.abs(p.monto)) : U.bs(Math.abs(p.monto));
    var nombre = (m ? m.nombre : p.metodo) + (p.tipo === 'vuelto' ? ' (vuelto)' : '') + (p.ref ? ' · ref. ' + p.ref : '');
    return '<div class="comp-f"><span>' + esc(nombre) + '</span><b>' + (p.tipo === 'vuelto' ? '-' : '') + monto + '</b></div>';
  }

  function html(v) {
    var neg = TC.store.data.negocio;
    var total = U.round2(v.subtotal_usd + (v.igtf_usd || 0));
    var cliente = v.cliente_nombre && v.cliente_nombre !== 'Cliente Mostrador' ? v.cliente_nombre : '';
    var items = (v.items || [])
      .map(function (it) {
        return '<div class="comp-f"><span>' + U.fmt(it.cant, it.cant % 1 ? 2 : 0) + ' × ' + esc(it.nombre) + '<small> ' + U.usd(it.precio_usd) + ' c/u</small></span><b>' + U.usd(U.round2(it.cant * it.precio_usd)) + '</b></div>';
      })
      .join('');
    return (
      '<div class="comp" id="comp-doc">' +
      '<div class="comp-neg"><b>' + esc(neg.nombre || 'Mi Negocio') + '</b>' +
      (neg.rif ? '<small>RIF/CI: ' + esc(neg.rif) + '</small>' : '') +
      (neg.whatsapp ? '<small>Tel: ' + esc(neg.whatsapp) + '</small>' : '') + '</div>' +
      '<div class="comp-tit">COMPROBANTE DE VENTA' + (v.numero ? ' N° ' + C.numComprobante(v.numero) : '') + '</div>' +
      '<div class="comp-meta"><span>' + esc(U.fmtFechaHora(v.fecha)) + '</span>' + (cliente ? '<span>Cliente: ' + esc(cliente) + '</span>' : '') + '</div>' +
      '<div class="comp-bloque">' + items + '</div>' +
      '<div class="comp-bloque">' +
      (v.descuento_usd > 0
        ? '<div class="comp-f"><span>Subtotal</span><b>' + U.usd(U.round2(v.subtotal_usd + v.descuento_usd)) + '</b></div>' +
          '<div class="comp-f"><span>Descuento por pagar en divisa' + (v.descuento_pct ? ' (' + U.fmt(v.descuento_pct, 0) + '%)' : '') + '</span><b>-' + U.usd(v.descuento_usd) + '</b></div>'
        : '') +
      (v.igtf_usd > 0 ? '<div class="comp-f"><span>IGTF ' + U.fmt(neg.igtf_pct, 0) + '%</span><b>' + U.usd(v.igtf_usd) + '</b></div>' : '') +
      '<div class="comp-f comp-total"><span>TOTAL</span><b>' + U.usd(total) + '</b></div>' +
      '<div class="comp-f"><span>Total en Bs (tasa ' + U.fmt(v.tasa, 4) + ')</span><b>' + U.bs(U.round2(total * v.tasa)) + '</b></div>' +
      '</div>' +
      '<div class="comp-bloque">' +
      (v.credito_aplicado_usd > 0 ? '<div class="comp-f"><span>Saldo a favor aplicado</span><b>-' + U.usd(v.credito_aplicado_usd) + '</b></div>' : '') +
      (v.pagos || []).map(filaPago).join('') +
      (v.credito_generado_usd > 0 ? '<div class="comp-f"><span>Saldo a favor del cliente</span><b>' + U.usd(v.credito_generado_usd) + '</b></div>' : '') +
      (v.estado === 'fiada' ? '<div class="comp-f"><span>Pendiente (fiado)</span><b>' + U.usd(v.saldo_usd) + '</b></div>' : '') +
      '</div>' +
      (v.estado === 'anulada' ? '<div class="comp-anulada">ANULADA</div>' : '') +
      '<p class="comp-pie">' + esc(neg.pie_ticket || '¡Gracias por su compra!') + '</p>' +
      '<p class="comp-legal">' + esc(LEGAL) + '</p>' +
      '</div>'
    );
  }

  function abrir(v) {
    var texto = TC.caja.ticketVenta(v);
    var tel = TC.caja.telefonoDeVenta(v);
    var sh = TC.ui.abrirSheet({
      titulo: 'Comprobante' + (v.numero ? ' N° ' + C.numComprobante(v.numero) : ''),
      html:
        html(v) +
        '<div class="acciones comp-acc">' + TC.ui.btnWhatsApp(U.waLink(tel, texto), 'Enviar') +
        '<button type="button" class="btn sec" data-imprimir>🖨️ Imprimir / PDF</button></div>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-imprimir]')) {
        document.body.classList.add('imprimiendo');
        var quitar = function () {
          document.body.classList.remove('imprimiendo');
          window.removeEventListener('afterprint', quitar);
        };
        window.addEventListener('afterprint', quitar);
        try {
          window.print();
        } catch (err) {
          quitar();
          U.toast('Tu navegador no permitió imprimir', 'error');
        }
      }
    });
    return sh;
  }

  TC.comprobante = { abrir: abrir, html: html, LEGAL: LEGAL };
})();
