/* CobraYa — calculadora.js
 * Motor de cobro multimoneda (puro, sin DOM): conversión USD↔Bs, IGTF, pagos mixtos, vuelto,
 * saldo pendiente (fiado) y generación de tickets de WhatsApp.
 *
 * Regla de oro: el precio SIEMPRE vive en USD; los Bs son una conversión a la tasa del momento.
 * El IGTF solo se calcula si el negocio lo activó (solo aplica a Sujetos Pasivos Especiales del SENIAT).
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var round2 = U.round2;

  var METODOS = {
    pago_movil: { id: 'pago_movil', nombre: 'Pago Móvil', corto: 'P. Móvil', moneda: 'VES', icono: '📱', bolsillo: 'bs_digital', ref: true },
    efectivo_usd: { id: 'efectivo_usd', nombre: 'Efectivo $', corto: 'Efectivo $', moneda: 'USD', icono: '💵', bolsillo: 'efectivo_usd', ref: false },
    efectivo_bs: { id: 'efectivo_bs', nombre: 'Efectivo Bs', corto: 'Efectivo Bs', moneda: 'VES', icono: '💴', bolsillo: 'efectivo_bs', ref: false },
    zelle: { id: 'zelle', nombre: 'Zelle', corto: 'Zelle', moneda: 'USD', icono: '🏦', bolsillo: 'digital_usd', ref: true },
    usdt: { id: 'usdt', nombre: 'USDT / Binance', corto: 'USDT', moneda: 'USD', icono: '🪙', bolsillo: 'digital_usd', ref: true },
    punto: { id: 'punto', nombre: 'Punto de venta', corto: 'Punto', moneda: 'VES', icono: '💳', bolsillo: 'bs_digital', ref: true }
  };
  var ORDEN_METODOS = ['pago_movil', 'efectivo_usd', 'efectivo_bs', 'zelle', 'usdt', 'punto'];

  var BOLSILLOS = {
    bs_digital: { nombre: 'Bs digitales', detalle: 'Pago Móvil + Punto', moneda: 'VES' },
    efectivo_bs: { nombre: 'Efectivo Bs', detalle: 'Billetes en bolívares', moneda: 'VES' },
    efectivo_usd: { nombre: 'Efectivo $', detalle: 'Billetes en dólares', moneda: 'USD' },
    digital_usd: { nombre: 'Zelle / USDT', detalle: 'Dólares digitales', moneda: 'USD' }
  };

  var TOLERANCIA = 0.01; // 1 centavo de dólar: diferencias menores se consideran pagadas

  function usdABs(monto, tasa) {
    return round2(Number(monto) * Number(tasa));
  }
  function bsAUsd(monto, tasa) {
    return tasa > 0 ? round2(Number(monto) / Number(tasa)) : 0;
  }

  // Config de IGTF a partir del negocio.
  function cfgIgtf(neg) {
    neg = neg || {};
    return {
      activo: !!neg.igtf_activo,
      pct: Number(neg.igtf_pct) >= 0 ? Number(neg.igtf_pct) : 3,
      metodos: Array.isArray(neg.igtf_metodos) ? neg.igtf_metodos : []
    };
  }

  /**
   * Resuelve un cobro (venta o abono).
   * @param {number} subUsd  bienes a cubrir, en USD (sin IGTF)
   * @param {Array<{metodo:string, monto:number, ref?:string}>} pagos  monto en la moneda NATIVA del método
   * @param {number} tasa    Bs por USD
   * @param {{activo:boolean,pct:number,metodos:string[]}} cfg
   *
   * Reglas:
   *  - Los pagos que no están sujetos a IGTF se aplican primero a los bienes.
   *  - Los pagos sujetos a IGTF cubren el resto; cada $1 de bienes cubierto con ellos cuesta $1 + IGTF%.
   *  - Lo recibido por encima de lo debido es vuelto. Lo que falta es pendiente (fiado).
   */
  function resolver(subUsd, pagos, tasa, cfg) {
    cfg = cfg || { activo: false, pct: 0, metodos: [] };
    var r = cfg.activo ? (Number(cfg.pct) || 0) / 100 : 0;
    var lineas = [];
    var sinIgtf = 0,
      conIgtf = 0;
    (pagos || []).forEach(function (p) {
      var m = METODOS[p.metodo];
      var monto = Number(p.monto) || 0;
      if (!m || !(monto > 0)) return;
      var enUsd = m.moneda === 'USD' ? monto : tasa > 0 ? monto / tasa : 0;
      var sujeto = r > 0 && (cfg.metodos || []).indexOf(p.metodo) >= 0;
      lineas.push({
        metodo: p.metodo,
        moneda: m.moneda,
        monto: round2(monto),
        usd: round2(enUsd),
        sujetoIgtf: sujeto,
        ref: p.ref ? String(p.ref) : ''
      });
      if (sujeto) conIgtf += enUsd;
      else sinIgtf += enUsd;
    });

    var restante = Math.max(0, subUsd - sinIgtf);
    var bienesPorIgtf = Math.min(restante, conIgtf / (1 + r));
    var igtf = bienesPorIgtf * r;
    var cubierto = Math.min(subUsd, sinIgtf) + bienesPorIgtf;
    var pendiente = Math.max(0, subUsd - cubierto);
    var recibido = sinIgtf + conIgtf;
    var debido = cubierto + igtf;
    var vuelto = Math.max(0, recibido - debido);

    pendiente = round2(pendiente);
    if (pendiente <= TOLERANCIA) pendiente = 0;
    vuelto = round2(vuelto);
    if (vuelto < TOLERANCIA) vuelto = 0;

    return {
      lineas: lineas,
      recibidoUsd: round2(recibido),
      cubiertoUsd: pendiente === 0 ? round2(subUsd) : round2(cubierto),
      igtfUsd: round2(igtf),
      pendienteUsd: pendiente,
      vueltoUsd: vuelto,
      totalConIgtfUsd: round2(subUsd + igtf)
    };
  }

  /**
   * Monto (en la moneda nativa de `metodo`) que completa exactamente lo que falta,
   * dados los otros pagos ya capturados. Para el botón "Todo".
   */
  function sugerir(metodo, subUsd, otros, tasa, cfg) {
    var m = METODOS[metodo];
    if (!m) return 0;
    var base = resolver(subUsd, otros, tasa, cfg);
    var falta = base.pendienteUsd;
    if (falta <= 0) return 0;
    var r = cfg && cfg.activo ? (Number(cfg.pct) || 0) / 100 : 0;
    var sujeto = r > 0 && (cfg.metodos || []).indexOf(metodo) >= 0;
    if (sujeto) falta = falta * (1 + r);
    return m.moneda === 'USD' ? round2(falta) : round2(falta * tasa);
  }

  // Línea de vuelto (negativa) para el libro de caja. Métodos: efectivo_bs, efectivo_usd o pago_movil
  // (el comerciante envía el vuelto en Bs a la tasa del día). El "saldo a favor" no genera línea de caja.
  function lineaVuelto(vueltoUsd, metodoVuelto, tasa) {
    if (!(vueltoUsd > 0)) return null;
    var m = metodoVuelto === 'efectivo_usd' ? 'efectivo_usd' : metodoVuelto === 'pago_movil' ? 'pago_movil' : 'efectivo_bs';
    var enUsd = m === 'efectivo_usd';
    return {
      metodo: m,
      moneda: enUsd ? 'USD' : 'VES',
      monto: -(enUsd ? round2(vueltoUsd) : round2(vueltoUsd * tasa)),
      usd: -round2(vueltoUsd),
      sujetoIgtf: false,
      ref: '',
      tipo: 'vuelto'
    };
  }

  /* ---------- Tickets de WhatsApp ---------- */

  function lineasDatosPago(neg) {
    var l = [];
    if (neg.pm_banco || neg.pm_cedula || neg.pm_telefono) {
      l.push('📱 *Pago Móvil:* ' + [neg.pm_banco, neg.pm_cedula, neg.pm_telefono].filter(Boolean).join(' · '));
    }
    if (neg.zelle) l.push('🏦 *Zelle:* ' + neg.zelle);
    if (neg.binance) l.push('🪙 *Binance / USDT:* ' + neg.binance);
    if (neg.otros_pago) l.push('ℹ️ ' + neg.otros_pago);
    return l;
  }

  function lineaItem(it) {
    var total = round2(it.cant * it.precio_usd);
    if (it.cant === 1) return '• ' + it.nombre + ' — ' + U.usd(total);
    return '• ' + U.fmt(it.cant, it.cant % 1 ? 2 : 0) + ' x ' + it.nombre + ' (' + U.usd(it.precio_usd) + ' c/u) — ' + U.usd(total);
  }

  /**
   * @param {object} o {neg, items, subtotalUsd, igtfUsd, tasa, etiquetaTasa, fecha(iso), pagos?, modo:'cotizacion'|'recibo', cliente?, saldoUsd?}
   */
  function numComprobante(n) {
    var t = String(Math.floor(Number(n) || 0));
    return t.length >= 6 ? t : ('000000' + t).slice(-6);
  }

  function ticketTexto(o) {
    var neg = o.neg || {};
    var L = [];
    L.push('🧾 *' + (neg.nombre || 'Mi Negocio').toUpperCase() + '*');
    if (neg.rif) L.push('RIF/CI: ' + neg.rif);
    if (o.numero) L.push('Comprobante N° ' + numComprobante(o.numero));
    L.push('📅 ' + U.fmtFechaHora(o.fecha || new Date().toISOString()));
    if (o.cliente) L.push('👤 ' + o.cliente);
    L.push('');
    (o.items || []).forEach(function (it) {
      L.push(lineaItem(it));
    });
    L.push('──────────────');
    if (o.igtfUsd > 0 || o.descuentoUsd > 0) {
      L.push('Subtotal: ' + U.usd(round2(o.subtotalUsd + (o.descuentoUsd || 0))));
      if (o.descuentoUsd > 0) L.push('Descuento por pagar en divisa' + (o.descuentoPct ? ' (' + U.fmt(o.descuentoPct, 0) + '%)' : '') + ': -' + U.usd(o.descuentoUsd));
      if (o.igtfUsd > 0) L.push('IGTF ' + U.fmt(o.igtfPct != null ? o.igtfPct : 3, 0) + '%: ' + U.usd(o.igtfUsd));
    }
    var totalUsd = round2(o.subtotalUsd + (o.igtfUsd || 0));
    L.push('*TOTAL: ' + U.usd(totalUsd) + '*');
    L.push('*TOTAL Bs: ' + U.fmt(usdABs(totalUsd, o.tasa), 2) + '*');
    L.push('💱 Tasa ' + (o.etiquetaTasa || '') + ': Bs ' + U.fmt(o.tasa, 4) + ' por $1');

    if (o.modo === 'recibo') {
      L.push('');
      if (o.creditoAplicadoUsd > 0) L.push('💰 Saldo a favor aplicado: -' + U.usd(o.creditoAplicadoUsd));
      var cobros = (o.pagos || []).filter(function (p) {
        return p.tipo !== 'vuelto';
      });
      cobros.forEach(function (p) {
        var m = METODOS[p.metodo];
        var monto = p.moneda === 'USD' ? U.usd(p.monto) : U.bs(p.monto);
        L.push('✅ ' + (m ? m.nombre : p.metodo) + ': ' + monto + (p.ref ? ' (ref. ' + p.ref + ')' : ''));
      });
      (o.pagos || [])
        .filter(function (p) {
          return p.tipo === 'vuelto';
        })
        .forEach(function (p) {
          var monto = p.moneda === 'USD' ? U.usd(-p.monto) : U.bs(-p.monto);
          L.push('↩️ Vuelto' + (p.metodo === 'pago_movil' ? ' por Pago Móvil' : '') + ': ' + monto);
        });
      if (o.creditoGeneradoUsd > 0) {
        L.push('💰 *Saldo a favor para tu próxima compra: ' + U.usd(o.creditoGeneradoUsd) + '*');
      }
      if (o.saldoUsd > 0) {
        L.push('⚠️ *Saldo pendiente (fiado): ' + U.usd(o.saldoUsd) + '* (≈ ' + U.bs(usdABs(o.saldoUsd, o.tasa)) + ')');
      }
    } else {
      if (o.dual && o.dual.usd > 0) {
        L.push('💵 *Pagando en divisa (efectivo $, Zelle, USDT): ' + U.usd(o.dual.usd) + '* (-' + U.fmt(o.dual.pct, 0) + '%)');
      }
      var dp = lineasDatosPago(neg);
      if (dp.length) {
        L.push('');
        L.push('💳 *Datos para pagar:*');
        dp.forEach(function (x) {
          L.push(x);
        });
      }
    }
    L.push('');
    L.push(neg.pie_ticket || '¡Gracias por su compra!');
    L.push(o.modo === 'recibo' ? '_Comprobante de venta · Documento no fiscal (no es factura)_' : '_Documento no fiscal_');
    return L.join('\n');
  }

  function recordatorioTexto(o) {
    // o: {neg, cliente, saldoUsd, tasa, etiquetaTasa, detalle:[{fecha, concepto, saldo}]}
    var neg = o.neg || {};
    var L = [];
    L.push('Hola ' + (o.cliente || '') + ' 👋, te escribe *' + (neg.nombre || 'tu negocio') + '*.');
    L.push('');
    L.push('Te recuerdo con cariño tu saldo pendiente:');
    L.push('💰 *' + U.usd(o.saldoUsd) + '*  (≈ ' + U.bs(usdABs(o.saldoUsd, o.tasa)) + ' a tasa ' + (o.etiquetaTasa || '') + ' de hoy: ' + U.fmt(o.tasa, 4) + ')');
    (o.detalle || []).slice(0, 8).forEach(function (d) {
      L.push('• ' + U.fmtDiaCorto(d.dia) + ' ' + d.concepto + ': ' + U.usd(d.saldo));
    });
    var dp = lineasDatosPago(neg);
    if (dp.length) {
      L.push('');
      L.push('💳 *Puedes pagarme por:*');
      dp.forEach(function (x) {
        L.push(x);
      });
    }
    L.push('');
    L.push('Tu deuda está en dólares, así que el monto en Bs cambia con la tasa del día. ¡Gracias! 🙏');
    return L.join('\n');
  }

  TC.calc = {
    METODOS: METODOS,
    ORDEN_METODOS: ORDEN_METODOS,
    BOLSILLOS: BOLSILLOS,
    TOLERANCIA: TOLERANCIA,
    usdABs: usdABs,
    bsAUsd: bsAUsd,
    cfgIgtf: cfgIgtf,
    resolver: resolver,
    sugerir: sugerir,
    lineaVuelto: lineaVuelto,
    ticketTexto: ticketTexto,
    numComprobante: numComprobante,
    recordatorioTexto: recordatorioTexto,
    lineasDatosPago: lineasDatosPago
  };
})();
