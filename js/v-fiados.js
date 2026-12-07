/* CobraYa — v-fiados.js
 * Cuentas por cobrar ancladas en USD, abonos en cualquier moneda y recordatorios por WhatsApp.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;

  var cont = null;

  function S() {
    return TC.store.data;
  }

  function montar(c) {
    cont = c;
    render();
  }

  function render() {
    var tasa = TC.tasa.actual();
    var ds = TC.fiados.deudores();
    var total = TC.fiados.totalPorCobrarUsd();
    var hoy = U.diaKey();
    cont.innerHTML =
      '<section class="card kpis dos">' +
      '<div><small>Por cobrar (anclado en $)</small><b class="ambar-t">' + U.usd(total) + '</b></div>' +
      '<div><small>Equivale hoy a</small><b>' + (tasa.valor > 0 ? U.bs(C.usdABs(total, tasa.valor)) : '—') + '</b></div></section>' +
      (TC.extras ? TC.extras.htmlFiadosTop() : '') +
      '<div class="etq-fila"><span class="etq">Clientes con saldo</span><button type="button" class="link" data-act="nuevo-cliente">+ cliente</button></div>' +
      (ds.length
        ? '<div class="lista">' +
          ds
            .map(function (x) {
              var dias = Math.max(0, Math.round((new Date(hoy + 'T12:00:00') - new Date(x.desde + 'T12:00:00')) / 864e5));
              return (
                '<button type="button" class="fila-venta" data-cli="' + esc(x.cliente.id) + '"><div class="fv-izq"><b>' + esc(x.cliente.nombre) + '</b>' +
                '<small>' + x.ventas.length + (x.ventas.length === 1 ? ' deuda' : ' deudas') + ' · desde hace ' + dias + (dias === 1 ? ' día' : ' días') + (TC.extras ? TC.extras.badgePromesa(x.cliente) : '') + '</small></div>' +
                '<div class="fv-der"><b class="ambar-t">' + U.usd(x.saldoUsd) + '</b><small>' + (tasa.valor > 0 ? U.bs(C.usdABs(x.saldoUsd, tasa.valor)) : '') + '</small></div></button>'
              );
            })
            .join('') +
          '</div>'
        : '<p class="vacio">🎉 Nadie te debe nada. Para fiar, elige “Fiado” en la pantalla Cobrar.</p>');
  }

  function abrirCliente(id) {
    var c = S().clientes.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    var tasa = TC.tasa.actual();
    var vs = TC.fiados.ventasAbiertas(id);
    var saldo = TC.fiados.saldoCliente(id);
    var abonos = TC.fiados.abonosDeCliente(id).slice(0, 8);

    var html =
      '<div class="cli-cab"><div class="cli-saldo">' + U.usd(saldo) + '<small>≈ ' + (tasa.valor > 0 ? U.bs(C.usdABs(saldo, tasa.valor)) : '—') + ' a tasa ' + esc(tasa.etiqueta) + '</small></div>' +
      '<div class="cli-tel">' + (c.telefono ? '📱 ' + esc(c.telefono) : '<span class="ambar-t">Sin WhatsApp registrado</span>') + '</div></div>' +
      (saldo > 0
        ? '<div class="acciones"><button type="button" class="btn pri" data-abonar>💵 Abonar</button><button type="button" class="btn sec" data-recordar>💬 Recordar pago</button></div>'
        : '<p class="vacio">Sin saldo pendiente.</p>') +
      '<button type="button" class="link centro" data-editar>Editar nombre / WhatsApp</button>' +
      '<button type="button" class="link centro" data-x="promesa" data-id="' + esc(c.id) + '">📅 ' + (c.promesa ? 'Pagará el ' + esc(U.fmtDiaCorto(c.promesa)) + ' · cambiar' : 'Fecha prometida de pago') + '</button>' +
      (vs.length
        ? '<div class="etq">Deudas abiertas</div><div class="lista">' +
          vs.map(function (v) {
            return '<div class="fila-simple"><div><b>' + esc(v.items.map(function (i) { return i.nombre; }).join(', ').slice(0, 40)) + '</b><small>' + U.fmtDia(v.dia) + ' · tasa ' + U.fmt(v.tasa, 2) + '</small></div><b class="ambar-t">' + U.usd(v.saldo_usd) + '</b></div>';
          }).join('') + '</div>'
        : '') +
      (abonos.length
        ? '<div class="etq">Últimos abonos</div><div class="lista">' +
          abonos.map(function (a) {
            var det = a.pagos.filter(function (p) { return p.tipo !== 'vuelto'; }).map(function (p) { return C.METODOS[p.metodo].nombre + ' ' + (p.moneda === 'USD' ? U.usd(p.monto) : U.bs(p.monto)); }).join(' + ');
            return '<div class="fila-simple' + (a.estado === 'anulado' ? ' anulada' : '') + '"><div><b>' + U.usd(a.aplicado_usd) + (a.estado === 'anulado' ? ' (anulado)' : '') + '</b><small>' + U.fmtFechaHora(a.fecha) + ' · ' + esc(det) + '</small></div>' +
              (a.estado !== 'anulado' ? '<button type="button" class="link" data-anular-abono="' + esc(a.id) + '">anular</button>' : '') + '</div>';
          }).join('') + '</div>'
        : '');

    var sh = TC.ui.abrirSheet({ titulo: c.nombre, html: html });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-abonar]')) {
        sh.cerrar();
        abrirAbono(id);
      } else if (e.target.closest('[data-recordar]')) {
        recordar(id);
      } else if (e.target.closest('[data-editar]')) {
        sh.cerrar();
        editarCliente(id);
      } else {
        var b = e.target.closest('[data-anular-abono]');
        if (b) {
          TC.ui.confirmar({ titulo: 'Anular abono', mensaje: 'La deuda del cliente volverá a subir por ese monto y el dinero saldrá de la caja del día del abono.', ok: 'Sí, anular', peligro: true }).then(function (si) {
            if (!si) return;
            try {
              TC.fiados.anularAbono(b.getAttribute('data-anular-abono'));
              U.toast('Abono anulado');
              sh.cerrar();
              render();
              TC.app.refrescarInsignias();
              abrirCliente(id);
            } catch (err) {
              U.toast(err.message, 'error');
            }
          });
        }
      }
    });
  }

  function abrirAbono(id) {
    var c = S().clientes.filter(function (x) { return x.id === id; })[0];
    var saldo = TC.fiados.saldoCliente(id);
    var tasa = TC.tasa.actual();
    if (!(tasa.valor > 0)) return U.toast('Define la tasa del día primero', 'error');
    TC.pagos.abrirCobroMixto({
      titulo: 'Abono de ' + c.nombre,
      etiqueta: 'Deuda total',
      subUsd: saldo,
      permiteFiado: false,
      textoOk: '✓ Registrar abono',
      onOk: function (x) {
        var ab = TC.fiados.abonar({ clienteId: id, pagos: x.pagos, vueltoMetodo: x.vueltoMetodo });
        setTimeout(function () {
          U.toast(ab.saldo_restante_usd > 0 ? 'Abono registrado. Resta ' + U.usd(ab.saldo_restante_usd) : '✅ Deuda saldada por completo');
          render();
          TC.app.refrescarInsignias();
        }, 0);
      }
    });
  }

  function recordar(id) {
    var r = TC.fiados.recordatorio(id);
    var sh = TC.ui.abrirSheet({
      titulo: 'Recordatorio de pago',
      html: '<pre class="ticket">' + esc(r.texto) + '</pre>' +
        (r.tel ? '' : '<p class="texto ambar-t">Este cliente no tiene WhatsApp registrado: se abrirá WhatsApp para que elijas el contacto.</p>') +
        '<div class="acciones">' + TC.ui.btnWhatsApp(r.url, 'Enviar por WhatsApp') + '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) U.copiarTexto(r.texto).then(function (ok) { U.toast(ok ? 'Mensaje copiado' : 'No se pudo copiar', ok ? '' : 'error'); });
    });
  }

  function editarCliente(id) {
    var c = id ? S().clientes.filter(function (x) { return x.id === id; })[0] : null;
    var sh = TC.ui.abrirSheet({
      titulo: c ? 'Editar cliente' : 'Nuevo cliente',
      html:
        '<label class="campo"><span>Nombre</span><input class="input" id="ec-nombre" maxlength="60" autocomplete="off" value="' + esc(c ? c.nombre : '') + '"></label>' +
        '<label class="campo"><span>WhatsApp</span><input class="input" id="ec-tel" inputmode="tel" maxlength="20" placeholder="0414-1234567" autocomplete="off" value="' + esc(c ? c.telefono : '') + '"></label>' +
        '<button type="button" class="btn pri grande" data-guardar>Guardar</button>'
    });
    sh.el.addEventListener('click', function (e) {
      if (!e.target.closest('[data-guardar]')) return;
      var nombre = TC.ui.$('#ec-nombre', sh.el).value.trim();
      var tel = TC.ui.$('#ec-tel', sh.el).value.trim();
      if (!nombre) return U.toast('Escribe el nombre', 'error');
      if (c) {
        var otro = TC.caja.buscarCliente(nombre);
        if (otro && otro.id !== c.id) return U.toast('Ya existe un cliente con ese nombre', 'error');
        c.nombre = nombre;
        c.telefono = tel;
        TC.store.commit('clientes');
      } else {
        TC.caja.upsertCliente(nombre, tel);
      }
      TC.ui.actualizarListas();
      sh.cerrar();
      U.toast('Guardado ✔');
      render();
    });
  }

  function onClick(e) {
    var b = e.target.closest('[data-cli]');
    if (b) return abrirCliente(b.getAttribute('data-cli'));
    b = e.target.closest('[data-act]');
    if (b && b.getAttribute('data-act') === 'nuevo-cliente') editarCliente(null);
  }

  TC.views = TC.views || {};
  TC.views.fiados = { montar: montar, actualizar: function () { if (cont && cont.isConnected && cont.querySelector('.kpis')) render(); }, onClick: onClick, onInput: function () {} };
})();
