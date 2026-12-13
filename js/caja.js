/* CobraYa — caja.js
 * Registro de ventas, anulaciones, cuadre multimoneda por "bolsillo", arqueo/cierre y reportes.
 * Lógica pura sobre TC.store (sin DOM).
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

  /* ---------- Clientes ---------- */

  function buscarCliente(nombre) {
    var n = String(nombre || '').trim().toLowerCase();
    if (!n) return null;
    return (
      D().clientes.filter(function (c) {
        return c.nombre.trim().toLowerCase() === n;
      })[0] || null
    );
  }
  // Crea o actualiza (por nombre) un cliente. Devuelve el cliente.
  function upsertCliente(nombre, telefono) {
    nombre = String(nombre || '').trim();
    if (!nombre) throw new Error('Escribe el nombre del cliente.');
    var c = buscarCliente(nombre);
    var tel = String(telefono || '').trim();
    if (!c) {
      c = { id: U.uid(), nombre: nombre, telefono: tel, creado: new Date().toISOString() };
      D().clientes.push(c);
    } else if (tel && tel !== c.telefono) {
      c.telefono = tel;
    }
    TC.store.commit('clientes');
    return c;
  }

  /* ---------- Venta ---------- */

  function normalizarItems(items, montoLibre, concepto) {
    var out = (items || [])
      .map(function (it) {
        return {
          producto_id: it.producto_id || null,
          nombre: String(it.nombre || 'Producto').trim() || 'Producto',
          cant: Number(it.cant) > 0 ? Number(it.cant) : 1,
          precio_usd: round2(it.precio_usd),
          costo_usd: it.costo_usd == null ? null : round2(it.costo_usd)
        };
      })
      .filter(function (it) {
        return it.precio_usd > 0;
      });
    if (Number(montoLibre) > 0) {
      out.push({
        producto_id: null,
        nombre: String(concepto || '').trim() || 'Venta',
        cant: 1,
        precio_usd: round2(montoLibre),
        costo_usd: null
      });
    }
    return out;
  }

  function subtotalItems(items) {
    return round2(
      items.reduce(function (a, it) {
        return a + it.cant * it.precio_usd;
      }, 0)
    );
  }

  function creditoDe(clienteId) {
    var c = D().clientes.filter(function (x) {
      return x.id === clienteId;
    })[0];
    return c ? round2(Number(c.credito_usd) || 0) : 0;
  }

  function ajustarCredito(cliente, delta) {
    cliente.credito_usd = Math.max(0, round2((Number(cliente.credito_usd) || 0) + delta));
    if (cliente.credito_usd < C.TOLERANCIA) cliente.credito_usd = 0;
  }

  function siguienteNumero() {
    var max = Number(D().meta.sec_venta) || 0;
    D().ventas.forEach(function (v) {
      if (v.numero > max) max = v.numero;
    });
    return max + 1;
  }

  /**
   * @param {object} o {items, montoLibre, concepto, clienteId, clienteNombre, pagos:[{metodo,monto,ref}],
   *   vueltoMetodo ('efectivo_bs'|'efectivo_usd'|'pago_movil'|'credito'), nota,
   *   descuentoPct (precio dual: descuento por pagar en divisa), creditoUsd (saldo a favor del cliente que se aplica)}
   * @returns la venta guardada
   */
  function registrarVenta(o) {
    var tasa = TC.tasa.actual();
    if (!(tasa.valor > 0)) throw new Error('Primero define la tasa del día (BCV, paralelo o manual).');
    var items = normalizarItems(o.items, o.montoLibre, o.concepto);
    var subtotalLista = subtotalItems(items);
    if (!(subtotalLista > 0)) throw new Error('Escribe un monto o agrega productos.');

    // Precio dual: descuento por pagar en divisa (solo si todos los cobros son en dólares; lo valida la pantalla)
    var pct = Math.min(90, Math.max(0, Number(o.descuentoPct) || 0));
    var descuento = pct > 0 ? round2((subtotalLista * pct) / 100) : 0;
    var subtotal = round2(subtotalLista - descuento);

    var cfg = C.cfgIgtf(D().negocio);
    var cliente = null;
    if (o.clienteId) {
      cliente =
        D().clientes.filter(function (c) {
          return c.id === o.clienteId;
        })[0] || null;
    }

    // Saldo a favor del cliente que se descuenta de esta venta
    var credito = 0;
    if (Number(o.creditoUsd) > 0) {
      if (!cliente) throw new Error('Elige el cliente para usar su saldo a favor.');
      credito = round2(Math.min(Number(o.creditoUsd), Number(cliente.credito_usd) || 0, subtotal));
    }

    var res = C.resolver(round2(subtotal - credito), o.pagos || [], tasa.valor, cfg);
    var estado = 'pagada';
    if (res.pendienteUsd > 0) {
      if (!cliente) {
        throw new Error(
          res.lineas.length
            ? 'El pago no cubre el total. Completa el pago o elige un cliente para dejar el resto fiado.'
            : 'Indica cómo pagó el cliente, o elige un cliente para dejarlo fiado.'
        );
      }
      estado = 'fiada';
    }

    var pagos = res.lineas.map(function (l) {
      return Object.assign({ id: U.uid(), tipo: 'cobro' }, l);
    });
    var creditoNuevo = 0;
    if (res.vueltoUsd > 0 && o.vueltoMetodo === 'credito') {
      if (!cliente) throw new Error('Para dejar el vuelto como saldo a favor, elige un cliente.');
      creditoNuevo = res.vueltoUsd;
    } else {
      var lv = C.lineaVuelto(res.vueltoUsd, o.vueltoMetodo, tasa.valor);
      if (lv) pagos.push(Object.assign({ id: U.uid() }, lv));
    }

    var ahora = new Date();
    var numero = siguienteNumero();
    var venta = {
      id: U.uid(),
      numero: numero,
      fecha: ahora.toISOString(),
      dia: U.diaKey(ahora),
      cliente_id: cliente ? cliente.id : null,
      cliente_nombre: cliente ? cliente.nombre : String(o.clienteNombre || '').trim() || 'Cliente Mostrador',
      items: items,
      subtotal_usd: subtotal,
      igtf_usd: res.igtfUsd,
      tasa: tasa.valor,
      fuente_tasa: tasa.fuente,
      total_bs: round2((subtotal + res.igtfUsd) * tasa.valor),
      pagos: pagos,
      fiado_inicial_usd: res.pendienteUsd,
      saldo_usd: res.pendienteUsd,
      estado: estado,
      nota: String(o.nota || '').trim(),
      device_id: D().meta.device_id
    };
    if (descuento > 0) {
      venta.descuento_pct = pct;
      venta.descuento_usd = descuento;
    }
    if (credito > 0) venta.credito_aplicado_usd = credito;
    if (creditoNuevo > 0) venta.credito_generado_usd = creditoNuevo;
    var caj = TC.extras && TC.extras.cajeroActual();
    if (caj) {
      venta.cajero_id = caj.id;
      venta.cajero_nombre = caj.nombre;
    }
    D().ventas.push(venta);
    var seqAnt = D().meta.sec_venta;
    D().meta.sec_venta = numero;
    if (cliente && (credito > 0 || creditoNuevo > 0)) ajustarCredito(cliente, creditoNuevo - credito);

    // Inventario (solo productos que controlan stock)
    var tocoProductos = false;
    items.forEach(function (it) {
      var p = it.producto_id && productoPorId(it.producto_id);
      if (p && p.controla_stock) {
        p.stock = round2((Number(p.stock) || 0) - it.cant);
        tocoProductos = true;
      }
    });
    var ok = TC.store.commit('ventas', 'productos', 'clientes', 'meta');
    if (!ok) {
      // Si no se pudo guardar, se revierte en memoria para no mostrar una venta que no existe.
      D().ventas.pop();
      D().meta.sec_venta = seqAnt;
      if (cliente && (credito > 0 || creditoNuevo > 0)) ajustarCredito(cliente, credito - creditoNuevo);
      if (tocoProductos)
        items.forEach(function (it) {
          var p = it.producto_id && productoPorId(it.producto_id);
          if (p && p.controla_stock) p.stock = round2((Number(p.stock) || 0) + it.cant);
        });
      throw new Error('No se pudo guardar: el almacenamiento del teléfono está lleno. Exporta un respaldo y libera espacio.');
    }
    return venta;
  }

  function productoPorId(id) {
    return (
      D().productos.filter(function (p) {
        return p.id === id;
      })[0] || null
    );
  }

  function anularVenta(id, motivo) {
    var v = D().ventas.filter(function (x) {
      return x.id === id;
    })[0];
    if (!v) throw new Error('Venta no encontrada.');
    if (v.estado === 'anulada') throw new Error('La venta ya estaba anulada.');
    if (v.fiado_inicial_usd > 0 && v.saldo_usd < v.fiado_inicial_usd - 0.005) {
      throw new Error('Esta venta ya tiene abonos. Anula primero los abonos del cliente en Fiados.');
    }
    v.estado = 'anulada';
    v.anulada_en = new Date().toISOString();
    v.motivo = String(motivo || '').trim();
    v.saldo_usd = 0;
    v.items.forEach(function (it) {
      var p = it.producto_id && productoPorId(it.producto_id);
      if (p && p.controla_stock) p.stock = round2((Number(p.stock) || 0) + it.cant);
    });
    // Devuelve el saldo a favor usado en la venta y retira el que ella generó
    var cl = v.cliente_id && D().clientes.filter(function (x) { return x.id === v.cliente_id; })[0];
    if (cl && (v.credito_aplicado_usd || v.credito_generado_usd)) {
      ajustarCredito(cl, (v.credito_aplicado_usd || 0) - (v.credito_generado_usd || 0));
    }
    TC.store.commit('ventas', 'productos', 'clientes');
    return v;
  }

  function etiquetaFuente(f) {
    return f === 'bcv' ? 'BCV' : f === 'paralelo' ? 'Paralelo' : 'Manual';
  }

  // Ticket (recibo) de una venta ya registrada.
  function ticketVenta(v) {
    var neg = D().negocio;
    var nombre = v.cliente_nombre && v.cliente_nombre !== 'Cliente Mostrador' ? v.cliente_nombre : '';
    return C.ticketTexto({
      neg: neg,
      items: v.items,
      subtotalUsd: v.subtotal_usd,
      igtfUsd: v.igtf_usd || 0,
      igtfPct: neg.igtf_pct,
      tasa: v.tasa,
      etiquetaTasa: etiquetaFuente(v.fuente_tasa),
      fecha: v.fecha,
      pagos: v.pagos,
      modo: 'recibo',
      cliente: nombre,
      saldoUsd: v.estado === 'fiada' ? v.saldo_usd : 0,
      numero: v.numero,
      descuentoUsd: v.descuento_usd || 0,
      descuentoPct: v.descuento_pct || 0,
      creditoAplicadoUsd: v.credito_aplicado_usd || 0,
      creditoGeneradoUsd: v.credito_generado_usd || 0
    });
  }

  function telefonoDeVenta(v) {
    var c = v.cliente_id
      ? D().clientes.filter(function (x) {
          return x.id === v.cliente_id;
        })[0]
      : null;
    return c ? U.normTel(c.telefono, D().negocio.pais_cc) : '';
  }

  /* ---------- Cuadre del día ---------- */

  function ventasDelDia(dia) {
    return D().ventas
      .filter(function (v) {
        return v.dia === dia;
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
  }

  function resumenDia(dia) {
    var ventas = ventasDelDia(dia).filter(function (v) {
      return v.estado !== 'anulada';
    });
    var abonos = D().abonos.filter(function (a) {
      return a.dia === dia && a.estado !== 'anulado';
    });

    var porMetodo = {};
    function acum(pagos) {
      (pagos || []).forEach(function (p) {
        var x = porMetodo[p.metodo] || (porMetodo[p.metodo] = { monto: 0, usd: 0 });
        x.monto = round2(x.monto + p.monto);
        x.usd = round2(x.usd + p.usd);
      });
    }
    ventas.forEach(function (v) {
      acum(v.pagos);
    });
    abonos.forEach(function (a) {
      acum(a.pagos);
    });

    var bolsillos = {};
    Object.keys(C.BOLSILLOS).forEach(function (k) {
      bolsillos[k] = { id: k, monto: 0, usd: 0, metodos: [] };
    });
    C.ORDEN_METODOS.forEach(function (m) {
      var x = porMetodo[m];
      if (!x) return;
      var b = bolsillos[C.METODOS[m].bolsillo];
      b.monto = round2(b.monto + x.monto);
      b.usd = round2(b.usd + x.usd);
      b.metodos.push({ metodo: m, monto: x.monto, usd: x.usd });
    });

    var descuentos = 0;
    var vendido = 0,
      igtf = 0,
      fiadoNuevo = 0,
      ganancia = 0,
      conCosto = 0;
    ventas.forEach(function (v) {
      vendido += v.subtotal_usd;
      igtf += v.igtf_usd || 0;
      fiadoNuevo += v.fiado_inicial_usd || 0;
      var lineaTotal = 0,
        lineaConCosto = 0;
      v.items.forEach(function (it) {
        lineaTotal += it.precio_usd * it.cant;
        if (it.costo_usd != null) {
          ganancia += (it.precio_usd - it.costo_usd) * it.cant;
          conCosto += it.precio_usd * it.cant;
          lineaConCosto += it.precio_usd * it.cant;
        }
      });
      if (v.descuento_usd > 0) {
        descuentos += v.descuento_usd;
        // el descuento por pago en divisa baja la ganancia en la proporción de lo que tiene costo cargado
        if (lineaTotal > 0) ganancia -= v.descuento_usd * (lineaConCosto / lineaTotal);
      }
    });
    var abonado = 0;
    abonos.forEach(function (a) {
      abonado += a.aplicado_usd;
      igtf += a.igtf_usd || 0;
    });
    var cobrado = 0;
    Object.keys(porMetodo).forEach(function (m) {
      cobrado += porMetodo[m].usd;
    });

    return {
      dia: dia,
      nVentas: ventas.length,
      nAnuladas: ventasDelDia(dia).length - ventas.length,
      vendidoUsd: round2(vendido),
      descuentosUsd: round2(descuentos),
      igtfUsd: round2(igtf),
      fiadoNuevoUsd: round2(fiadoNuevo),
      abonadoUsd: round2(abonado),
      cobradoUsd: round2(cobrado),
      gananciaUsd: round2(ganancia),
      coberturaCosto: vendido > 0 ? Math.round((conCosto / vendido) * 100) : 0,
      porMetodo: porMetodo,
      bolsillos: bolsillos,
      nAbonos: abonos.length
    };
  }

  function esperadoEfectivo(resumen, fondoBs, fondoUsd) {
    return {
      bs: round2((Number(fondoBs) || 0) + resumen.bolsillos.efectivo_bs.monto),
      usd: round2((Number(fondoUsd) || 0) + resumen.bolsillos.efectivo_usd.monto)
    };
  }

  function cierreDe(dia) {
    return (
      D().cierres.filter(function (c) {
        return c.dia === dia;
      })[0] || null
    );
  }

  function guardarCierre(o) {
    var r = resumenDia(o.dia);
    var fb = Number(o.fondo_bs) || 0,
      fu = Number(o.fondo_usd) || 0;
    var esp = esperadoEfectivo(r, fb, fu);
    var cierre = {
      id: (cierreDe(o.dia) || {}).id || U.uid(),
      dia: o.dia,
      fecha: new Date().toISOString(),
      fondo_bs: fb,
      fondo_usd: fu,
      contado_bs: o.contado_bs === '' || o.contado_bs == null ? null : Number(o.contado_bs),
      contado_usd: o.contado_usd === '' || o.contado_usd == null ? null : Number(o.contado_usd),
      esperado_bs: esp.bs,
      esperado_usd: esp.usd,
      nota: String(o.nota || '').trim()
    };
    cierre.dif_bs = cierre.contado_bs == null ? null : round2(cierre.contado_bs - esp.bs);
    cierre.dif_usd = cierre.contado_usd == null ? null : round2(cierre.contado_usd - esp.usd);
    D().cierres = D().cierres.filter(function (c) {
      return c.dia !== o.dia;
    });
    D().cierres.push(cierre);
    TC.store.commit('cierres');
    return cierre;
  }

  function reporteTexto(dia, cierre) {
    var neg = D().negocio;
    var r = resumenDia(dia);
    var L = [];
    L.push('📊 *CIERRE DE CAJA — ' + (neg.nombre || 'Mi Negocio') + '*');
    L.push('📅 ' + U.fmtDia(dia));
    L.push('');
    L.push('🧾 Ventas: ' + r.nVentas + (r.nAnuladas ? ' (+' + r.nAnuladas + ' anuladas)' : ''));
    L.push('💲 Total vendido: *' + U.usd(r.vendidoUsd) + '*');
    L.push('');
    L.push('💰 *Cobrado por bolsillo*');
    Object.keys(C.BOLSILLOS).forEach(function (k) {
      var b = r.bolsillos[k];
      if (!b.metodos.length) return;
      var def = C.BOLSILLOS[k];
      var monto = def.moneda === 'USD' ? U.usd(b.monto) : U.bs(b.monto);
      L.push('• ' + def.nombre + ': ' + monto);
      if (b.metodos.length > 1) {
        b.metodos.forEach(function (m) {
          L.push('    – ' + C.METODOS[m.metodo].nombre + ': ' + (def.moneda === 'USD' ? U.usd(m.monto) : U.bs(m.monto)));
        });
      }
    });
    if (r.igtfUsd > 0) L.push('🏛️ IGTF percibido: ' + U.usd(r.igtfUsd));
    L.push('');
    L.push('📒 Fiado nuevo: ' + U.usd(r.fiadoNuevoUsd) + ' · Abonos recibidos: ' + U.usd(r.abonadoUsd));
    if (r.coberturaCosto > 0) {
      L.push('📈 Ganancia estimada: ' + U.usd(r.gananciaUsd) + ' (' + r.coberturaCosto + '% de lo vendido tiene costo cargado)');
    }
    if (TC.mej) TC.mej.lineasReporte(dia).forEach(function (x) { L.push(x); });
    if (cierre && (cierre.contado_bs != null || cierre.contado_usd != null)) {
      L.push('');
      L.push('🔎 *Arqueo de efectivo*');
      if (cierre.contado_bs != null)
        L.push('• Bs: esperado ' + U.bs(cierre.esperado_bs) + ' · contado ' + U.bs(cierre.contado_bs) + ' · dif. ' + U.bs(cierre.dif_bs));
      if (cierre.contado_usd != null)
        L.push('• $: esperado ' + U.usd(cierre.esperado_usd) + ' · contado ' + U.usd(cierre.contado_usd) + ' · dif. ' + U.usd(cierre.dif_usd));
    }
    if (cierre && cierre.nota) L.push('📝 ' + cierre.nota);
    L.push('');
    L.push('_Generado con CobraYa · MKDdigital_');
    return L.join('\n');
  }

  /* ---------- Exportación CSV (Excel en español: ; y coma decimal) ---------- */

  function csvCelda(v) {
    var s = String(v == null ? '' : v);
    // Evita inyección de fórmulas al abrir en Excel/Sheets.
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  function num(n) {
    return String(round2(n)).replace('.', ',');
  }
  function csvVentas() {
    var cab = ['fecha', 'dia', 'cliente', 'detalle', 'subtotal_usd', 'igtf_usd', 'tasa', 'total_bs', 'estado', 'saldo_usd', 'metodos'];
    var filas = [cab.map(csvCelda).join(';')];
    D().ventas.forEach(function (v) {
      filas.push(
        [
          v.fecha,
          v.dia,
          v.cliente_nombre,
          v.items
            .map(function (i) {
              return i.cant + 'x ' + i.nombre;
            })
            .join(' | '),
          num(v.subtotal_usd),
          num(v.igtf_usd || 0),
          String(v.tasa).replace('.', ','),
          num(v.total_bs),
          v.estado,
          num(v.saldo_usd || 0),
          v.pagos
            .map(function (p) {
              return p.metodo + ':' + p.monto;
            })
            .join(' | ')
        ]
          .map(csvCelda)
          .join(';')
      );
    });
    return '﻿' + filas.join('\r\n');
  }

  TC.caja = {
    buscarCliente: buscarCliente,
    upsertCliente: upsertCliente,
    normalizarItems: normalizarItems,
    subtotalItems: subtotalItems,
    registrarVenta: registrarVenta,
    creditoDe: creditoDe,
    anularVenta: anularVenta,
    ticketVenta: ticketVenta,
    telefonoDeVenta: telefonoDeVenta,
    etiquetaFuente: etiquetaFuente,
    productoPorId: productoPorId,
    ventasDelDia: ventasDelDia,
    resumenDia: resumenDia,
    esperadoEfectivo: esperadoEfectivo,
    cierreDe: cierreDe,
    guardarCierre: guardarCierre,
    reporteTexto: reporteTexto,
    csvVentas: csvVentas
  };
})();
