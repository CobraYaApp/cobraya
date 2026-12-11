/* CobraYa — v-pagos.js
 * Hoja de cobro mixto: varios métodos a la vez, vuelto, IGTF y saldo pendiente (fiado).
 * Se reutiliza para ventas (Cobrar) y para abonos (Fiados).
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;

  /**
   * @param {object} op {
   *   titulo, etiqueta, subUsd (subtotal de lista), permiteFiado, textoOk,
   *   dualPct? (precio dual: casilla para descontar por pago en divisa), dualInicial?, creditoUsd? (saldo a favor aplicable),
   *   permiteCredito? (ofrece dejar el vuelto como saldo a favor),
   *   preset: [{metodo, monto, ref}], clienteNombre?, clienteTel?,
   *   onOk(datos): se ejecuta al confirmar; si lanza Error la hoja queda abierta y se muestra el mensaje
   * }
   */
  function abrirCobroMixto(op) {
    var S = TC.store.data;
    var tasa = TC.tasa.actual();
    var cfg = C.cfgIgtf(S.negocio);
    var $ = TC.ui.$;

    var filas = C.ORDEN_METODOS.map(function (m) {
      var M = C.METODOS[m];
      var sujeto = cfg.activo && cfg.metodos.indexOf(m) >= 0;
      return (
        '<div class="fila-pago' + (op.colapsar && m !== 'efectivo_usd' ? ' fp-extra' : '') + '" data-m="' + m + '"' + (op.colapsar && m !== 'efectivo_usd' ? ' hidden' : '') + '>' +
        '<div class="fp-top"><span class="fp-nom">' + M.icono + ' ' + esc(M.nombre) + '</span>' +
        '<span class="fp-mon">' + (M.moneda === 'USD' ? '$' : 'Bs') + (sujeto ? ' · +IGTF ' + C.cfgIgtf(S.negocio).pct + '%' : '') + '</span></div>' +
        '<div class="fp-in"><input class="input" data-monto inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Monto en ' + esc(M.nombre) + '">' +
        '<button type="button" class="btn mini" data-todo>Todo</button></div>' +
        (M.ref ? '<input class="input fp-ref" data-ref placeholder="N° de referencia del comprobante (opcional)" maxlength="30" aria-label="Referencia de ' + esc(M.nombre) + '" hidden>' : '') +
        '</div>'
      );
    }).join('');

    var html =
      '<div class="mx-total"><span>' + esc(op.etiqueta || 'Total') + '</span><b id="mx-tot-usd"></b><small id="mx-tot-bs"></small></div>' +
      (op.dualPct > 0
        ? '<label class="check grande dual-chk"><input type="checkbox" id="mx-dual"' + (op.dualInicial ? ' checked' : '') + '> 💵 Paga todo en divisa: descuento de ' + U.fmt(op.dualPct, 0) + '%</label>'
        : '') +
      (op.creditoUsd > 0 ? '<div class="rm-fila"><span>💰 Saldo a favor aplicado</span><b id="mx-cred"></b></div>' : '') +
      filas +
      (op.colapsar ? '<button type="button" class="btn sec ancho" id="mx-mas">＋ Combinar con otros métodos de pago</button>' : '') +
      '<div class="resumen-mixto">' +
      '<div class="rm-fila" id="mx-igtf-fila" hidden><span>IGTF ' + cfg.pct + '%</span><b id="mx-igtf"></b></div>' +
      '<div class="rm-fila"><span>Recibido</span><b id="mx-rec">$0,00</b></div>' +
      '<div class="rm-estado" id="mx-estado" role="status"></div></div>' +
      '<div id="mx-vuelto" class="vuelto vuelto-op" hidden><span>Dar el vuelto en:</span>' +
      '<label><input type="radio" name="mx-vm" value="efectivo_bs" checked> 💴 Efectivo Bs <small id="mx-v-bs"></small></label>' +
      '<label><input type="radio" name="mx-vm" value="efectivo_usd"> 💵 Efectivo $ <small id="mx-v-usd"></small></label>' +
      '<label><input type="radio" name="mx-vm" value="pago_movil"> 📱 Pago Móvil (lo envío yo) <small id="mx-v-pm"></small></label>' +
      (op.permiteCredito ? '<label><input type="radio" name="mx-vm" value="credito"> 💰 Saldo a favor para su próxima compra <small id="mx-v-cr"></small></label>' : '') +
      '</div>' +
      (op.permiteFiado
        ? '<div id="mx-cliente" class="card-int" hidden><div class="etq" id="mx-cli-etq">Cliente (queda fiado)</div>' +
          '<input class="input" id="mx-cli" list="dl-clientes" placeholder="Nombre del cliente" autocomplete="off" maxlength="60">' +
          '<input class="input" id="mx-tel" inputmode="tel" placeholder="WhatsApp del cliente (opcional)" autocomplete="off" maxlength="20"></div>'
        : '') +
      '<button type="button" class="btn pri grande" id="mx-ok">' + esc(op.textoOk || 'Registrar') + '</button>';

    var sh = TC.ui.abrirSheet({ titulo: op.titulo || 'Cobro', html: html });
    var el = sh.el;

    // Subtotal efectivo: lista − descuento por divisa (si la casilla está marcada) − saldo a favor.
    function efectivo() {
      var chk = $('#mx-dual', el);
      var desc = op.dualPct > 0 && chk && chk.checked ? U.round2((op.subUsd * op.dualPct) / 100) : 0;
      var neto = U.round2(op.subUsd - desc);
      var cr = op.creditoUsd > 0 ? U.round2(Math.min(op.creditoUsd, neto)) : 0;
      return { sub: U.round2(neto - cr), desc: desc, credito: cr, pct: desc > 0 ? op.dualPct : 0 };
    }

    function leer() {
      return TC.ui.$$('.fila-pago', el).map(function (f) {
        var r = $('[data-ref]', f);
        return { metodo: f.getAttribute('data-m'), monto: U.parseNum($('[data-monto]', f).value), ref: r ? r.value.trim() : '' };
      });
    }
    function fijar(metodo, monto) {
      var f = $('.fila-pago[data-m="' + metodo + '"]', el);
      $('[data-monto]', f).value = monto > 0 ? TC.ui.numInput(monto) : '';
      var r = $('[data-ref]', f);
      if (r) r.hidden = !(monto > 0);
    }

    if (op.colapsar && $('#mx-mas', el)) {
      $('#mx-mas', el).addEventListener('click', function () {
        el.querySelectorAll('.fp-extra').forEach(function (f) {
          f.hidden = false;
        });
        this.hidden = true;
      });
    }

    function vmSel() {
      var r = el.querySelector('input[name="mx-vm"]:checked');
      return r ? r.value : 'efectivo_bs';
    }

    function recalcular() {
      var pagos = leer();
      TC.ui.$$('.fila-pago', el).forEach(function (f, i) {
        var r = $('[data-ref]', f);
        if (r) r.hidden = !(pagos[i].monto > 0);
      });
      var ef = efectivo();
      var res = C.resolver(ef.sub, pagos, tasa.valor, cfg);
      $('#mx-tot-usd', el).textContent = U.usd(ef.sub);
      $('#mx-tot-bs', el).textContent = '≈ ' + U.bs(C.usdABs(ef.sub, tasa.valor)) + ' · tasa ' + tasa.etiqueta + ' ' + U.fmt(tasa.valor, 4) + (ef.desc > 0 ? ' · incluye -' + U.usd(ef.desc) + ' por divisa' : '');
      if ($('#mx-cred', el)) $('#mx-cred', el).textContent = '-' + U.usd(ef.credito);
      var hayLineas = res.lineas.length > 0;
      $('#mx-igtf-fila', el).hidden = !(res.igtfUsd > 0);
      $('#mx-igtf', el).textContent = U.usd(res.igtfUsd);
      $('#mx-rec', el).textContent = U.usd(res.recibidoUsd);
      var est = $('#mx-estado', el);
      var ok = $('#mx-ok', el);
      var vuelto = $('#mx-vuelto', el);
      var cli = $('#mx-cliente', el);
      vuelto.hidden = !(res.vueltoUsd > 0);
      if (res.vueltoUsd > 0) {
        $('#mx-v-bs', el).textContent = U.bs(C.usdABs(res.vueltoUsd, tasa.valor));
        $('#mx-v-usd', el).textContent = U.usd(res.vueltoUsd);
        $('#mx-v-pm', el).textContent = U.bs(C.usdABs(res.vueltoUsd, tasa.valor));
        if ($('#mx-v-cr', el)) $('#mx-v-cr', el).textContent = U.usd(res.vueltoUsd);
      }
      est.className = 'rm-estado';
      if (res.pendienteUsd > 0) {
        est.classList.add('ambar');
        est.textContent = (op.permiteFiado ? 'Falta ' : 'Quedará pendiente ') + U.usd(res.pendienteUsd) + ' (≈ ' + U.bs(C.usdABs(res.pendienteUsd, tasa.valor)) + ')';
        if (cli) cli.hidden = false;
        if (cli) $('#mx-cli-etq', el).textContent = 'Cliente (queda fiado)';
        if (op.permiteFiado) ok.textContent = hayLineas ? 'Registrar y dejar ' + U.usd(res.pendienteUsd) + ' fiado' : 'Dejar todo fiado (' + U.usd(res.pendienteUsd) + ')';
        else ok.textContent = op.textoOk || 'Registrar';
      } else if (res.vueltoUsd > 0) {
        est.classList.add('azul');
        est.textContent = 'Vuelto: ' + U.usd(res.vueltoUsd) + ' (≈ ' + U.bs(C.usdABs(res.vueltoUsd, tasa.valor)) + ')';
        if (cli) cli.hidden = !(op.permiteCredito && vmSel() === 'credito');
        if (cli) $('#mx-cli-etq', el).textContent = 'Cliente (queda con saldo a favor)';
        ok.textContent = op.textoOk || 'Registrar';
      } else {
        est.classList.add(hayLineas ? 'verde' : '');
        est.textContent = hayLineas ? '✓ Pago completo' : 'Escribe cuánto pagó y con qué método';
        if (cli) cli.hidden = true;
        ok.textContent = op.textoOk || 'Registrar';
      }
      ok.disabled = !hayLineas && !op.permiteFiado;
      if (!op.permiteFiado && hayLineas === false) ok.disabled = true;
      return res;
    }

    el.addEventListener('input', recalcular);
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-todo]');
      if (b) {
        var fila = b.closest('.fila-pago');
        var m = fila.getAttribute('data-m');
        var otros = leer().filter(function (p) {
          return p.metodo !== m;
        });
        fijar(m, C.sugerir(m, efectivo().sub, otros, tasa.valor, cfg));
        recalcular();
        $('[data-monto]', fila).focus();
        return;
      }
      if (e.target.closest('#mx-ok')) {
        var res = recalcular();
        var pagos = leer();
        var nombre = op.permiteFiado ? $('#mx-cli', el).value.trim() : '';
        var conCredito = op.permiteCredito && res.vueltoUsd > 0 && res.pendienteUsd === 0 && vmSel() === 'credito';
        if (op.permiteFiado && (res.pendienteUsd > 0 || conCredito) && !nombre) {
          TC.util.toast(conCredito ? 'Escribe el nombre del cliente para dejarle su saldo a favor' : 'Escribe el nombre del cliente para dejarlo fiado', 'error');
          $('#mx-cli', el).focus();
          return;
        }
        var vm = el.querySelector('input[name="mx-vm"]:checked');
        var ef = efectivo();
        e.target.disabled = true;
        try {
          op.onOk({
            pagos: pagos,
            vueltoMetodo: vm ? vm.value : 'efectivo_bs',
            clienteNombre: nombre,
            clienteTel: op.permiteFiado ? $('#mx-tel', el).value.trim() : '',
            descuentoPct: ef.pct,
            creditoUsd: ef.credito,
            resultado: res
          });
          sh.cerrar();
        } catch (err) {
          e.target.disabled = false;
          TC.util.toast(err.message || 'No se pudo registrar', 'error');
        }
      }
    });

    (op.preset || []).forEach(function (p) {
      fijar(p.metodo, p.monto);
      var r = $('.fila-pago[data-m="' + p.metodo + '"] [data-ref]', el);
      if (r && p.ref) r.value = p.ref;
    });
    if (op.permiteFiado && $('#mx-cli', el)) {
      $('#mx-cli', el).value = op.clienteNombre || '';
      $('#mx-tel', el).value = op.clienteTel || '';
    }
    recalcular();
    return sh;
  }

  TC.pagos = { abrirCobroMixto: abrirCobroMixto };
})();
