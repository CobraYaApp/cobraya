/* CobraYa — fiados.js
 * Cuentas por cobrar ancladas en USD: la deuda no se licúa con la inflación.
 * Los abonos pueden hacerse en Bs, $ o mixtos; se convierten a la tasa DEL MOMENTO del abono
 * y se aplican a las deudas más antiguas primero (FIFO).
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var round2 = U.round2;

  function D() {
    return TC.store.data;
  }

  function ventasAbiertas(clienteId) {
    return D().ventas
      .filter(function (v) {
        return v.cliente_id === clienteId && v.estado === 'fiada' && v.saldo_usd > C.TOLERANCIA;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
  }

  function saldoCliente(clienteId) {
    return round2(
      ventasAbiertas(clienteId).reduce(function (a, v) {
        return a + v.saldo_usd;
      }, 0)
    );
  }

  // Lista de clientes con deuda, la más antigua primero.
  function deudores() {
    var out = [];
    D().clientes.forEach(function (c) {
      var vs = ventasAbiertas(c.id);
      if (!vs.length) return;
      out.push({
        cliente: c,
        saldoUsd: round2(
          vs.reduce(function (a, v) {
            return a + v.saldo_usd;
          }, 0)
        ),
        ventas: vs,
        desde: vs[0].dia
      });
    });
    out.sort(function (a, b) {
      return a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0;
    });
    return out;
  }

  function totalPorCobrarUsd() {
    return round2(
      deudores().reduce(function (a, d) {
        return a + d.saldoUsd;
      }, 0)
    );
  }

  function abonosDeCliente(clienteId) {
    return D().abonos
      .filter(function (a) {
        return a.cliente_id === clienteId;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? 1 : -1;
      });
  }

  /**
   * @param {object} o {clienteId, pagos:[{metodo,monto,ref}], vueltoMetodo}
   */
  function abonar(o) {
    var tasa = TC.tasa.actual();
    if (!(tasa.valor > 0)) throw new Error('Primero define la tasa del día.');
    var cliente = D().clientes.filter(function (c) {
      return c.id === o.clienteId;
    })[0];
    if (!cliente) throw new Error('Cliente no encontrado.');
    var abiertas = ventasAbiertas(cliente.id);
    var deuda = round2(
      abiertas.reduce(function (a, v) {
        return a + v.saldo_usd;
      }, 0)
    );
    if (!(deuda > 0)) throw new Error('Este cliente no tiene deuda.');

    var cfg = C.cfgIgtf(D().negocio);
    var res = C.resolver(deuda, o.pagos || [], tasa.valor, cfg);
    if (!(res.cubiertoUsd > 0) || res.lineas.length === 0) throw new Error('Escribe el monto del abono.');

    var aAplicar = res.pendienteUsd === 0 ? deuda : res.cubiertoUsd;
    var restante = aAplicar;
    var aplicaciones = [];
    abiertas.forEach(function (v) {
      if (restante <= 0) return;
      var x = round2(Math.min(v.saldo_usd, restante));
      if (x <= 0) return;
      v.saldo_usd = round2(v.saldo_usd - x);
      if (v.saldo_usd <= C.TOLERANCIA) {
        v.saldo_usd = 0;
        v.estado = 'pagada';
      }
      restante = round2(restante - x);
      aplicaciones.push({ venta_id: v.id, monto_usd: x });
    });

    var pagos = res.lineas.map(function (l) {
      return Object.assign({ id: U.uid(), tipo: 'cobro' }, l);
    });
    var lv = C.lineaVuelto(res.vueltoUsd, o.vueltoMetodo, tasa.valor);
    if (lv) pagos.push(Object.assign({ id: U.uid() }, lv));

    var ahora = new Date();
    var abono = {
      id: U.uid(),
      fecha: ahora.toISOString(),
      dia: U.diaKey(ahora),
      cliente_id: cliente.id,
      tasa: tasa.valor,
      fuente_tasa: tasa.fuente,
      pagos: pagos,
      aplicado_usd: round2(aAplicar),
      igtf_usd: res.igtfUsd,
      aplicaciones: aplicaciones,
      estado: 'activo',
      device_id: D().meta.device_id
    };
    D().abonos.push(abono);
    TC.store.commit('ventas', 'abonos');
    return Object.assign({}, abono, { saldo_restante_usd: saldoCliente(cliente.id) });
  }

  function anularAbono(id) {
    var a = D().abonos.filter(function (x) {
      return x.id === id;
    })[0];
    if (!a) throw new Error('Abono no encontrado.');
    if (a.estado === 'anulado') throw new Error('El abono ya estaba anulado.');
    a.aplicaciones.forEach(function (ap) {
      var v = D().ventas.filter(function (x) {
        return x.id === ap.venta_id;
      })[0];
      if (!v || v.estado === 'anulada') return;
      v.saldo_usd = round2(v.saldo_usd + ap.monto_usd);
      v.estado = 'fiada';
    });
    a.estado = 'anulado';
    a.anulado_en = new Date().toISOString();
    TC.store.commit('ventas', 'abonos');
    return a;
  }

  function recordatorio(clienteId) {
    var c = D().clientes.filter(function (x) {
      return x.id === clienteId;
    })[0];
    if (!c) throw new Error('Cliente no encontrado.');
    var tasa = TC.tasa.actual();
    var vs = ventasAbiertas(clienteId);
    var texto = C.recordatorioTexto({
      neg: D().negocio,
      cliente: c.nombre,
      saldoUsd: saldoCliente(clienteId),
      tasa: tasa.valor,
      etiquetaTasa: tasa.etiqueta,
      detalle: vs.map(function (v) {
        return {
          dia: v.dia,
          concepto: v.items
            .map(function (i) {
              return i.nombre;
            })
            .join(', ')
            .slice(0, 40),
          saldo: v.saldo_usd
        };
      })
    });
    if (TC.extras) texto += TC.extras.promesaTexto(c);
    var tel = U.normTel(c.telefono, D().negocio.pais_cc);
    return { texto: texto, tel: tel, url: U.waLink(tel, texto) };
  }

  TC.fiados = {
    ventasAbiertas: ventasAbiertas,
    saldoCliente: saldoCliente,
    deudores: deudores,
    totalPorCobrarUsd: totalPorCobrarUsd,
    abonosDeCliente: abonosDeCliente,
    abonar: abonar,
    anularAbono: anularAbono,
    recordatorio: recordatorio
  };
})();
