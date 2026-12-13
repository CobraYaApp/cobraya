/* CobraYa — mejoras.js (v1.12): funciones del día a día
 *  1) Pagos por confirmar: Pago Móvil, Zelle, USDT y Punto con referencia, que el comerciante marca cuando los ve en su banco.
 *  2) Gastos del día y ganancia neta (ganancia estimada menos gastos).
 *  3) Lista de precios del día en bolívares, lista para enviar por WhatsApp, y aviso cuando la tasa salta.
 *  4) Los productos más vendidos salen primero en el catálogo express.
 * La lógica es pura (se prueba en Node); la parte visual solo se usa en el navegador.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;

  function D() {
    return TC.store.data;
  }
  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }
  function esc(s) {
    return U.esc(s);
  }

  /* ================= 1) Pagos por confirmar ================= */
  function pendientesConfirmar(dias) {
    var corte = U.diaKey(new Date(Date.now() - ((dias || 7) - 1) * 864e5));
    var out = [];
    function recorrer(kind, doc, numero, cliente) {
      (doc.pagos || []).forEach(function (p, i) {
        var m = C.METODOS[p.metodo];
        if (!m || !m.ref || p.tipo === 'vuelto' || p.confirmado || !(Number(p.monto) > 0)) return;
        out.push({ kind: kind, id: doc.id, pagoId: p.id || 'i' + i, numero: numero, fecha: doc.fecha, cliente: cliente, metodo: p.metodo, monto: p.monto, moneda: m.moneda, usd: p.usd, ref: p.ref || '' });
      });
    }
    D().ventas.forEach(function (v) {
      if (v.estado === 'anulada' || v.dia < corte) return;
      recorrer('venta', v, v.numero, v.cliente_nombre);
    });
    D().abonos.forEach(function (a) {
      if (a.estado === 'anulado' || a.dia < corte) return;
      recorrer('abono', a, null, a.cliente_nombre || 'Abono');
    });
    return out.sort(function (x, y) {
      return x.fecha < y.fecha ? 1 : -1;
    });
  }
  function confirmarPago(kind, id, pagoId) {
    var col = kind === 'abono' ? D().abonos : D().ventas;
    var doc = col.find(function (x) {
      return x.id === id;
    });
    if (!doc) return false;
    var p = (doc.pagos || []).find(function (q, i) {
      return (q.id || 'i' + i) === pagoId;
    });
    if (!p) return false;
    p.confirmado = true;
    p.confirmado_ts = new Date().toISOString();
    TC.store.commit(kind === 'abono' ? 'abonos' : 'ventas');
    return true;
  }

  /* ================= 2) Gastos ================= */
  function registrarGasto(o) {
    var concepto = String(o.concepto || '').trim().slice(0, 60);
    var monto = Number(o.monto);
    if (!concepto) throw new Error('Escribe en qué gastaste.');
    if (!(monto > 0)) throw new Error('Escribe el monto del gasto.');
    var moneda = o.moneda === 'VES' ? 'VES' : 'USD';
    var tasa = TC.tasa.actual();
    if (moneda === 'VES' && !(tasa.valor > 0)) throw new Error('Para un gasto en Bs primero define la tasa del día.');
    var ahora = new Date();
    var g = {
      id: U.uid(),
      fecha: ahora.toISOString(),
      dia: U.diaKey(ahora),
      concepto: concepto,
      moneda: moneda,
      monto: r2(monto),
      tasa: tasa.valor || 0,
      monto_usd: moneda === 'USD' ? r2(monto) : r2(monto / tasa.valor),
      estado: 'activo'
    };
    D().gastos.push(g);
    TC.store.commit('gastos');
    return g;
  }
  function gastosDelDia(dia) {
    return D().gastos
      .filter(function (g) {
        return g.dia === dia && g.estado !== 'anulado';
      })
      .sort(function (a, b) {
        return a.fecha < b.fecha ? -1 : 1;
      });
  }
  function totalGastosUsd(dia) {
    return r2(
      gastosDelDia(dia).reduce(function (a, g) {
        return a + g.monto_usd;
      }, 0)
    );
  }
  function anularGasto(id) {
    var g = D().gastos.find(function (x) {
      return x.id === id;
    });
    if (!g) return false;
    g.estado = 'anulado';
    TC.store.commit('gastos');
    return true;
  }
  function netoDia(dia) {
    var r = TC.caja.resumenDia(dia);
    var gas = totalGastosUsd(dia);
    return { gananciaUsd: r.gananciaUsd, gastosUsd: gas, netoUsd: r2(r.gananciaUsd - gas), conCosto: r.coberturaCosto > 0 };
  }
  function lineasReporte(dia) {
    var gas = gastosDelDia(dia);
    var L = [];
    var pend = pendientesConfirmar(1).filter(function (x) {
      return U.diaKey(x.fecha) === dia;
    });
    if (gas.length) {
      var n = netoDia(dia);
      L.push('🧾 Gastos: ' + U.usd(n.gastosUsd) + ' (' + gas.length + ')');
      if (n.conCosto) L.push('💚 Ganancia neta (ganancia − gastos): ' + U.usd(n.netoUsd));
    }
    if (pend.length) L.push('🕒 Pagos por confirmar en el banco: ' + pend.length);
    return L;
  }

  /* ================= 3) Lista de precios y salto de tasa ================= */
  function listaPrecios() {
    var tasa = TC.tasa.actual();
    var neg = D().negocio;
    var dual = neg.dual_activo ? Number(neg.dual_pct) || 0 : 0;
    var prods = D().productos.filter(function (p) {
      return p.activo !== false && Number(p.precio_usd) > 0;
    });
    prods.sort(function (a, b) {
      return String(a.nombre).localeCompare(String(b.nombre), 'es');
    });
    return {
      tasa: tasa,
      dual: dual,
      filas: prods.map(function (p) {
        var f = { nombre: p.nombre, usd: p.precio_usd, bs: tasa.valor > 0 ? C.usdABs(p.precio_usd, tasa.valor) : 0 };
        if (dual > 0) {
          f.usdDivisa = r2(p.precio_usd * (1 - dual / 100));
        }
        return f;
      })
    };
  }
  function textoLista() {
    var l = listaPrecios();
    var neg = D().negocio;
    var L = ['📋 *Lista de precios — ' + (neg.nombre || 'Mi Negocio') + '*', '📅 ' + U.fmtDia(U.diaKey()) + ' · tasa ' + l.tasa.etiqueta + ' ' + U.fmt(l.tasa.valor, 2), ''];
    l.filas.forEach(function (f) {
      L.push('• ' + f.nombre + ': ' + U.usd(f.usd) + ' · ' + U.bs(f.bs) + (f.usdDivisa != null ? ' (pagando en divisa: ' + U.usd(f.usdDivisa) + ')' : ''));
    });
    L.push('', '_Los precios en Bs cambian con la tasa del día._');
    return L.join('\n');
  }

  var KREF = 'cobraya-tasa-ref';
  /* Compara la tasa de hoy con la del último día anterior en que se abrió la app. */
  function variacionTasa(ahoraMs) {
    var t = TC.tasa.actual();
    if (!(t.valor > 0)) return null;
    var hoy = U.diaKey(ahoraMs ? new Date(ahoraMs) : new Date());
    var ref = null;
    try {
      ref = JSON.parse(localStorage.getItem(KREF) || 'null');
    } catch (e) {}
    if (!ref || ref.fuente !== t.fuente) ref = { fuente: t.fuente, dia: hoy, valor: t.valor, prev: 0, visto: '' };
    if (ref.dia !== hoy) ref = { fuente: t.fuente, dia: hoy, valor: t.valor, prev: ref.valor, visto: '' };
    ref.valor = t.valor;
    try {
      localStorage.setItem(KREF, JSON.stringify(ref));
    } catch (e) {}
    if (!(ref.prev > 0)) return null;
    var pct = ((t.valor - ref.prev) / ref.prev) * 100;
    if (Math.abs(pct) < 2) return null;
    return { pct: Math.round(pct * 10) / 10, de: ref.prev, a: t.valor, visto: ref.visto === hoy };
  }
  function descartarAvisoTasa() {
    try {
      var ref = JSON.parse(localStorage.getItem(KREF) || 'null');
      if (ref) {
        ref.visto = ref.dia;
        localStorage.setItem(KREF, JSON.stringify(ref));
      }
    } catch (e) {}
  }

  /* ================= 4) Más vendidos primero ================= */
  function ordenarProductos(prods) {
    var corte = U.diaKey(new Date(Date.now() - 29 * 864e5));
    var cuenta = {};
    D().ventas.forEach(function (v) {
      if (v.estado === 'anulada' || v.dia < corte) return;
      (v.items || []).forEach(function (it) {
        if (it.producto_id) cuenta[it.producto_id] = (cuenta[it.producto_id] || 0) + (Number(it.cant) || 1);
      });
    });
    return prods
      .map(function (p, i) {
        return { p: p, n: cuenta[p.id] || 0, i: i };
      })
      .sort(function (a, b) {
        return b.n - a.n || a.i - b.i;
      })
      .map(function (x) {
        return x.p;
      });
  }

  /* ================= Parte visual ================= */
  function chips() {
    var h = '';
    var pend = pendientesConfirmar(7).length;
    if (pend) h += '<button type="button" class="chip-x aviso" data-x="mej-pend">🕒 ' + pend + (pend === 1 ? ' pago por confirmar' : ' pagos por confirmar') + '</button>';
    var v = variacionTasa();
    if (v && !v.visto) h += '<button type="button" class="chip-x ' + (v.pct > 0 ? 'aviso' : '') + '" data-x="mej-tasa">' + (v.pct > 0 ? '📈 La tasa subió ' : '📉 La tasa bajó ') + Math.abs(v.pct).toString().replace('.', ',') + '% · ver precios</button>';
    if (D().productos.some(function (p) { return p.activo !== false && Number(p.precio_usd) > 0; })) h += '<button type="button" class="chip-x" data-x="mej-lista">📋 Lista de precios del día</button>';
    return h;
  }

  function monto(g) {
    return g.moneda === 'VES' ? U.bs(g.monto) : U.usd(g.monto);
  }
  function htmlCaja(dia) {
    var pend = pendientesConfirmar(7);
    var gas = gastosDelDia(dia);
    var n = netoDia(dia);
    var h = '';
    if (pend.length) {
      h +=
        '<section class="card" id="mej-pend"><div class="etq">🕒 Por confirmar en tu banco (' + pend.length + ')</div><p class="nota">Revisa en tu banco que el dinero llegó y toca ✔. Así evitas comprobantes falsos.</p><div class="lista">' +
        pend
          .slice(0, 12)
          .map(function (x) {
            var M = C.METODOS[x.metodo];
            return (
              '<div class="fila-simple"><div><b>' + M.icono + ' ' + esc(M.corto) + ' · ' + (x.moneda === 'VES' ? U.bs(x.monto) : U.usd(x.monto)) + '</b><small>' + (x.numero ? '#' + x.numero + ' · ' : '') + esc(x.cliente || '') + ' · ' + esc(U.fmtDia(U.diaKey(x.fecha))) + ' ' + esc(U.fmtHora(x.fecha)) + (x.ref ? ' · ref ' + esc(x.ref) : ' · sin referencia') + '</small></div>' +
              '<button type="button" class="btn mini pri" data-act="mej-confirmar" data-kind="' + x.kind + '" data-id="' + esc(x.id) + '" data-pago="' + esc(x.pagoId) + '" aria-label="Confirmar pago">✔</button></div>'
            );
          })
          .join('') +
        '</div>' + (pend.length > 12 ? '<p class="nota">Y ' + (pend.length - 12) + ' más. Confirma estos y aparecerán.</p>' : '') + '</section>';
    }
    h +=
      '<section class="card" id="mej-gastos"><div class="etq-fila"><span class="etq">🧾 Gastos del día</span><button type="button" class="btn mini sec" data-act="mej-gasto">＋ Gasto</button></div>' +
      (gas.length
        ? '<div class="lista">' +
          gas
            .map(function (g) {
              return '<div class="fila-simple"><div><b>' + esc(g.concepto) + '</b><small>' + esc(U.fmtHora(g.fecha)) + '</small></div><div class="fv-der"><b>' + monto(g) + '</b><button type="button" class="link" data-act="mej-gasto-del" data-id="' + esc(g.id) + '">quitar</button></div></div>';
            })
            .join('') +
          '</div>'
        : '<p class="vacio">Sin gastos este día. Anota lo que compras o pagas (transporte, mercancía, servicios) para ver tu ganancia neta.</p>') +
      (gas.length
        ? '<div class="rm-fila"><span>Total gastos</span><b class="ambar-t">' + U.usd(n.gastosUsd) + '</b></div>' + (n.conCosto ? '<div class="rm-fila"><span>💚 Ganancia neta</span><b class="' + (n.netoUsd < 0 ? 'neg' : 'verde-t') + '">' + U.usd(n.netoUsd) + '</b></div>' : '<small class="nota">Carga el costo de tus productos para ver la ganancia neta.</small>') + '<small class="nota">Los gastos son informativos: no cambian el arqueo de efectivo.</small>'
        : '') +
      '</section>';
    return h;
  }

  function abrirGasto(alGuardar) {
    var sh = TC.ui.abrirSheet({
      titulo: 'Anotar un gasto',
      html:
        '<label class="campo"><span>¿En qué gastaste?</span><input class="input" id="g-con" maxlength="60" autocomplete="off" placeholder="Ej: mercancía, transporte, luz"></label>' +
        '<div class="grid2"><label class="campo"><span>Monto</span><input class="input" id="g-monto" inputmode="decimal" placeholder="0,00" autocomplete="off"></label>' +
        '<label class="campo"><span>Moneda</span><select class="input" id="g-mon"><option value="USD">Dólares $</option><option value="VES">Bolívares Bs</option></select></label></div>' +
        '<div class="msg" id="g-msg" role="status" aria-live="polite"></div><button type="button" class="btn pri grande" id="g-ok">Guardar gasto</button>'
    });
    sh.el.querySelector('#g-ok').addEventListener('click', function () {
      try {
        registrarGasto({ concepto: sh.el.querySelector('#g-con').value, monto: U.parseNum(sh.el.querySelector('#g-monto').value), moneda: sh.el.querySelector('#g-mon').value });
      } catch (e) {
        sh.el.querySelector('#g-msg').textContent = e.message;
        return;
      }
      sh.cerrar();
      U.toast('Gasto anotado ✔');
      if (alGuardar) alGuardar();
    });
  }

  function abrirLista() {
    var l = listaPrecios();
    if (!l.filas.length) return U.toast('Primero agrega productos con precio en Mi Negocio', 'error');
    var texto = textoLista();
    var sh = TC.ui.abrirSheet({
      titulo: 'Lista de precios del día',
      html:
        '<p class="nota">Tasa ' + esc(l.tasa.etiqueta) + ': ' + U.fmt(l.tasa.valor, 2) + ' Bs por dólar. Los precios en dólares no cambian; los bolívares se recalculan solos.</p>' +
        '<div class="lista">' +
        l.filas
          .map(function (f) {
            return '<div class="fila-simple"><div><b>' + esc(f.nombre) + '</b>' + (f.usdDivisa != null ? '<small>Pagando en divisa: ' + U.usd(f.usdDivisa) + '</small>' : '') + '</div><div class="fv-der"><b>' + U.usd(f.usd) + '</b><small>' + U.bs(f.bs) + '</small></div></div>';
          })
          .join('') +
        '</div><div class="acciones">' + TC.ui.btnWhatsApp(U.waLink('', texto), 'Enviar por WhatsApp') + '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) U.copiarTexto(texto).then(function (ok) { U.toast(ok ? 'Lista copiada' : 'No se pudo copiar', ok ? '' : 'error'); });
    });
  }

  /* Clics dentro de la pestaña Caja */
  function alClickCaja(e, rerender) {
    var b = e.target.closest && e.target.closest('[data-act^="mej-"]');
    if (!b) return false;
    var a = b.getAttribute('data-act');
    if (a === 'mej-confirmar') {
      confirmarPago(b.getAttribute('data-kind'), b.getAttribute('data-id'), b.getAttribute('data-pago'));
      U.toast('Pago confirmado ✔');
      rerender();
    } else if (a === 'mej-gasto') abrirGasto(rerender);
    else if (a === 'mej-gasto-del') {
      anularGasto(b.getAttribute('data-id'));
      rerender();
    }
    return true;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-x^="mej-"]');
      if (!b) return;
      var a = b.getAttribute('data-x');
      if (a === 'mej-lista') abrirLista();
      else if (a === 'mej-tasa') {
        descartarAvisoTasa();
        abrirLista();
        if (TC.app && TC.app.ir) TC.app.ir('cobrar');
      } else if (a === 'mej-pend') {
        if (TC.app && TC.app.ir) TC.app.ir('caja');
      }
    });
  }

  TC.mej = {
    pendientesConfirmar: pendientesConfirmar,
    confirmarPago: confirmarPago,
    registrarGasto: registrarGasto,
    gastosDelDia: gastosDelDia,
    totalGastosUsd: totalGastosUsd,
    anularGasto: anularGasto,
    netoDia: netoDia,
    lineasReporte: lineasReporte,
    listaPrecios: listaPrecios,
    textoLista: textoLista,
    variacionTasa: variacionTasa,
    ordenarProductos: ordenarProductos,
    chips: chips,
    htmlCaja: htmlCaja,
    alClickCaja: alClickCaja
  };
})();
