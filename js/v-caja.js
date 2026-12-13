/* CobraYa — v-caja.js
 * Cuadre del día por "bolsillo" real (no mezcla bolívares con dólares), arqueo de efectivo y cierre por WhatsApp.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;
  var $ = function (s, r) {
    return TC.ui.$(s, r);
  };

  var cont = null;
  var dia = null;

  function S() {
    return TC.store.data;
  }

  function monto(def, n) {
    return def.moneda === 'USD' ? U.usd(n) : U.bs(n);
  }

  function montar(c) {
    cont = c;
    if (!dia) dia = U.diaKey();
    render();
  }

  function render() {
    var hoy = U.diaKey();
    var r = TC.caja.resumenDia(dia);
    var cierre = TC.caja.cierreDe(dia);
    var ventas = TC.caja.ventasDelDia(dia);

    var bolsillos = Object.keys(C.BOLSILLOS)
      .map(function (k) {
        var def = C.BOLSILLOS[k];
        var b = r.bolsillos[k];
        return (
          '<div class="bolsillo b-' + k + '"><div class="b-nom">' + esc(def.nombre) + '</div>' +
          '<div class="b-monto' + (b.monto < 0 ? ' neg' : '') + '">' + monto(def, b.monto) + '</div>' +
          (b.metodos.length > 1
            ? '<div class="b-det">' + b.metodos.map(function (m) { return esc(C.METODOS[m.metodo].corto) + ' ' + monto(def, m.monto); }).join(' · ') + '</div>'
            : '<div class="b-det">' + esc(def.detalle) + '</div>') +
          '</div>'
        );
      })
      .join('');

    var lista = ventas.length
      ? ventas
          .slice()
          .reverse()
          .map(function (v) {
            var resumen = v.items.map(function (i) { return i.nombre; }).join(', ');
            var iconos = v.pagos.filter(function (p) { return p.tipo !== 'vuelto'; }).map(function (p) { return C.METODOS[p.metodo].icono; }).join('');
            return (
              '<button type="button" class="fila-venta' + (v.estado === 'anulada' ? ' anulada' : '') + '" data-venta="' + esc(v.id) + '">' +
              '<div class="fv-izq"><b>' + esc(resumen.length > 34 ? resumen.slice(0, 33) + '…' : resumen) + '</b>' +
              '<small>' + esc(U.fmtHora(v.fecha)) + ' · ' + esc(v.cliente_nombre) + ' ' + iconos + '</small></div>' +
              '<div class="fv-der"><b>' + U.usd(v.subtotal_usd + (v.igtf_usd || 0)) + '</b>' +
              (v.estado === 'fiada' ? '<span class="tag ambar">FIADO ' + U.usd(v.saldo_usd) + '</span>' : v.estado === 'anulada' ? '<span class="tag rojo">ANULADA</span>' : '') +
              '</div></button>'
            );
          })
          .join('')
      : '<p class="vacio">Sin ventas este día.</p>';

    cont.innerHTML =
      '<div class="selector-dia">' +
      '<button type="button" class="btn mini" data-act="dia-ant" aria-label="Día anterior">◀</button>' +
      '<input type="date" id="in-dia" value="' + esc(dia) + '" max="' + esc(hoy) + '" aria-label="Día">' +
      '<button type="button" class="btn mini" data-act="dia-sig" aria-label="Día siguiente"' + (dia >= hoy ? ' disabled' : '') + '>▶</button></div>' +
      '<section class="card kpis">' +
      '<div><small>Vendido</small><b class="verde-t">' + U.usd(r.vendidoUsd) + '</b></div>' +
      '<div><small>Ventas</small><b>' + r.nVentas + '</b></div>' +
      '<div><small>Cobrado (eq. $)</small><b>' + U.usd(r.cobradoUsd) + '</b></div></section>' +
      '<div class="etq">Dinero real por bolsillo</div>' +
      '<div class="bolsillos">' + bolsillos + '</div>' +
      '<section class="card filas">' +
      '<div class="rm-fila"><span>📒 Fiado nuevo</span><b class="ambar-t">' + U.usd(r.fiadoNuevoUsd) + '</b></div>' +
      '<div class="rm-fila"><span>💚 Abonos recibidos' + (r.nAbonos ? ' (' + r.nAbonos + ')' : '') + '</span><b>' + U.usd(r.abonadoUsd) + '</b></div>' +
      (r.igtfUsd > 0 ? '<div class="rm-fila"><span>🏛️ IGTF percibido</span><b>' + U.usd(r.igtfUsd) + '</b></div>' : '') +
      '<div class="rm-fila"><span>📈 Ganancia estimada</span><b>' + (r.coberturaCosto > 0 ? U.usd(r.gananciaUsd) : '—') + '</b></div>' +
      (r.coberturaCosto > 0 && r.coberturaCosto < 100 ? '<small class="nota">Calculada con el ' + r.coberturaCosto + '% de lo vendido (productos con costo cargado).</small>' : '') +
      (r.coberturaCosto === 0 && r.nVentas ? '<small class="nota">Carga el costo de tus productos en Mi Negocio para ver la ganancia.</small>' : '') +
      '</section>' +
      '<section class="card" id="arqueo"><div class="etq">Arqueo de efectivo</div>' +
      '<div class="grid2">' +
      '<label class="campo"><span>Fondo inicial Bs</span><input class="input" id="aq-fbs" inputmode="decimal" placeholder="0,00" value="' + esc(TC.ui.numInput(cierre ? cierre.fondo_bs || '' : '')) + '"></label>' +
      '<label class="campo"><span>Fondo inicial $</span><input class="input" id="aq-fusd" inputmode="decimal" placeholder="0,00" value="' + esc(TC.ui.numInput(cierre ? cierre.fondo_usd || '' : '')) + '"></label>' +
      '<label class="campo"><span>Efectivo Bs contado</span><input class="input" id="aq-cbs" inputmode="decimal" placeholder="Cuenta tus billetes" value="' + esc(TC.ui.numInput(cierre && cierre.contado_bs != null ? cierre.contado_bs : '')) + '"></label>' +
      '<label class="campo"><span>Efectivo $ contado</span><input class="input" id="aq-cusd" inputmode="decimal" placeholder="Cuenta tus billetes" value="' + esc(TC.ui.numInput(cierre && cierre.contado_usd != null ? cierre.contado_usd : '')) + '"></label></div>' +
      '<div id="aq-res" class="aq-res"></div>' +
      '<input class="input" id="aq-nota" placeholder="Nota del cierre (opcional)" maxlength="120" value="' + esc(cierre ? cierre.nota : '') + '">' +
      '<div class="acciones"><button type="button" class="btn sec" data-act="guardar-cierre">💾 Guardar cierre</button>' +
      '<button type="button" class="btn pri" data-act="enviar-reporte">💬 Cerrar y enviar</button></div></section>' +
      (TC.mej ? TC.mej.htmlCaja(dia) : '') +
      '<div class="etq">Ventas del día</div><div class="lista" id="lista-ventas">' + lista + '</div>';
    arqueoActualizar();
  }

  function leerArqueo() {
    var v = function (id) {
      var t = $(id, cont).value.trim();
      return t === '' ? null : U.parseNum(t);
    };
    return { dia: dia, fondo_bs: v('#aq-fbs') || 0, fondo_usd: v('#aq-fusd') || 0, contado_bs: v('#aq-cbs'), contado_usd: v('#aq-cusd'), nota: $('#aq-nota', cont).value };
  }

  function arqueoActualizar() {
    var a = leerArqueo();
    var r = TC.caja.resumenDia(dia);
    var esp = TC.caja.esperadoEfectivo(r, a.fondo_bs, a.fondo_usd);
    function fila(nombre, esperado, contado, fm) {
      var dif = contado == null ? null : U.round2(contado - esperado);
      var clase = dif == null ? '' : dif === 0 ? 'verde-t' : 'rojo-t';
      return '<div class="rm-fila"><span>' + nombre + ' esperado</span><b>' + fm(esperado) + '</b></div>' +
        (dif == null ? '' : '<div class="rm-fila"><span>Diferencia</span><b class="' + clase + '">' + (dif > 0 ? '+' : '') + fm(dif) + (dif === 0 ? ' ✓' : '') + '</b></div>');
    }
    $('#aq-res', cont).innerHTML = fila('Efectivo Bs', esp.bs, a.contado_bs, U.bs) + fila('Efectivo $', esp.usd, a.contado_usd, U.usd);
  }

  function guardarCierre() {
    return TC.caja.guardarCierre(leerArqueo());
  }

  function verVenta(id) {
    var v = S().ventas.filter(function (x) { return x.id === id; })[0];
    if (!v) return;
    var texto = TC.caja.ticketVenta(v);
    var tel = TC.caja.telefonoDeVenta(v);
    var sh = TC.ui.abrirSheet({
      titulo: v.estado === 'anulada' ? 'Venta anulada' : 'Detalle de la venta',
      html:
        '<pre class="ticket">' + esc(texto) + '</pre>' +
        (v.estado === 'anulada' ? '<p class="texto">Anulada' + (v.motivo ? ': ' + esc(v.motivo) : '') + '</p>' : '') +
        '<div class="acciones">' + TC.ui.btnWhatsApp(U.waLink(tel, texto), 'Enviar') + '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>' +
        '<button type="button" class="btn sec ancho" data-comprobante data-x="comprobante">🧾 Comprobante (imprimir / PDF)</button>' +
        (v.estado !== 'anulada' ? '<button type="button" class="btn peligro" data-anular>Anular esta venta</button>' : '')
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) {
        U.copiarTexto(texto).then(function (ok) { U.toast(ok ? 'Ticket copiado' : 'No se pudo copiar', ok ? '' : 'error'); });
      } else if (e.target.closest('[data-comprobante]') && TC.comprobante) {
        TC.comprobante.abrir(v);
      } else if (e.target.closest('[data-anular]')) {
        TC.ui.confirmar({ titulo: 'Anular venta', mensaje: 'La venta saldrá de la caja y se devolverá el inventario. Esta acción queda registrada.', ok: 'Sí, anular', peligro: true }).then(function (si) {
          if (!si) return;
          try {
            TC.caja.anularVenta(id, 'Anulada por el usuario');
            sh.cerrar();
            U.toast('Venta anulada');
            render();
            TC.app.refrescarInsignias();
          } catch (err) {
            U.toast(err.message, 'error');
          }
        });
      }
    });
  }

  function onInput(e) {
    if (e.target.closest('#arqueo')) arqueoActualizar();
  }

  function onClick(e) {
    var b = e.target.closest('[data-venta]');
    if (b) return verVenta(b.getAttribute('data-venta'));
    if (TC.mej && TC.mej.alClickCaja(e, render)) return;
    b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'dia-ant') {
      dia = U.sumarDias(dia, -1);
      render();
    } else if (a === 'dia-sig') {
      var sig = U.sumarDias(dia, 1);
      if (sig <= U.diaKey()) {
        dia = sig;
        render();
      }
    } else if (a === 'guardar-cierre') {
      guardarCierre();
      U.toast('Cierre guardado ✔');
    } else if (a === 'enviar-reporte') {
      var c = guardarCierre();
      var texto = TC.caja.reporteTexto(dia, c);
      var sh = TC.ui.abrirSheet({
        titulo: 'Reporte de cierre',
        html: '<pre class="ticket">' + esc(texto) + '</pre><div class="acciones">' + TC.ui.btnWhatsApp(U.waLink(U.normTel(S().negocio.whatsapp, S().negocio.pais_cc), texto), 'Enviar por WhatsApp') + '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>'
      });
      sh.el.addEventListener('click', function (ev) {
        if (ev.target.closest('[data-copiar]')) U.copiarTexto(texto).then(function (ok) { U.toast(ok ? 'Reporte copiado' : 'No se pudo copiar', ok ? '' : 'error'); });
      });
    }
  }

  function onChange(e) {
    if (e.target.id === 'in-dia') {
      var v = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= U.diaKey()) {
        dia = v;
        render();
      }
    }
  }

  TC.views = TC.views || {};
  TC.views.caja = {
    montar: montar,
    actualizar: function () {},
    onClick: onClick,
    onInput: onInput,
    onChange: onChange,
    reset: function () {
      dia = null;
    }
  };
})();
