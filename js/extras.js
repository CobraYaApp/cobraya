/* CobraYa — extras.js: pedir pago por WhatsApp, fecha prometida de fiados, "Mi negocio en números", stock bajo y cajeros.
 * Todo vive en el teléfono (no envía nada a ningún servidor). Se engancha con data-x="..." y un solo listener global.
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;
  var APP = (root.APP_CONFIG && root.APP_CONFIG.app) || 'app';
  var KC = APP + '-cajero';
  var rango = 7;

  function S() {
    return TC.store.data;
  }
  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /* ================= Cajeros ================= */
  function cajeros() {
    var n = S().negocio;
    return Array.isArray(n.cajeros) ? n.cajeros : [];
  }
  function cajeroActual() {
    var id = '';
    try {
      id = sessionStorage.getItem(KC) || '';
    } catch (e) {}
    var c = cajeros().filter(function (x) {
      return x.id === id;
    })[0];
    return c ? { id: c.id, nombre: c.nombre } : null;
  }
  function fijarCajero(id) {
    try {
      if (id) sessionStorage.setItem(KC, id);
      else sessionStorage.removeItem(KC);
    } catch (e) {}
  }
  function elegirCajero() {
    var lista = cajeros();
    var act = cajeroActual();
    var sh = TC.ui.abrirSheet({
      titulo: '¿Quién cobra ahora?',
      html:
        '<div class="lista">' +
        '<button type="button" class="fila-venta" data-xc=""><div class="fv-izq"><b>👑 Dueño</b><small>Sin PIN</small></div>' + (!act ? '<b>✔</b>' : '') + '</button>' +
        lista
          .map(function (c) {
            return '<button type="button" class="fila-venta" data-xc="' + esc(c.id) + '"><div class="fv-izq"><b>👤 ' + esc(c.nombre) + '</b><small>' + (c.pin ? 'Pide PIN' : 'Sin PIN') + '</small></div>' + (act && act.id === c.id ? '<b>✔</b>' : '') + '</button>';
          })
          .join('') +
        '</div><div id="xc-pin" hidden><label class="campo"><span>PIN de <b id="xc-nom"></b></span><input class="input" id="xc-pin-in" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="PIN"></label><button type="button" class="btn pri grande" id="xc-ok">Entrar</button></div>'
    });
    var elegido = null;
    function listo() {
      fijarCajero(elegido ? elegido.id : '');
      sh.cerrar();
      TC.app.ir('cobrar');
    }
    sh.el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-xc]');
      if (b) {
        var id = b.getAttribute('data-xc');
        elegido =
          lista.filter(function (c) {
            return c.id === id;
          })[0] || null;
        if (elegido && elegido.pin) {
          sh.el.querySelector('#xc-nom').textContent = elegido.nombre;
          sh.el.querySelector('#xc-pin').hidden = false;
          sh.el.querySelector('#xc-pin-in').focus();
        } else listo();
      } else if (e.target.closest('#xc-ok')) {
        var v = sh.el.querySelector('#xc-pin-in').value.trim();
        if (elegido && v === String(elegido.pin)) listo();
        else U.toast('PIN incorrecto', 'error');
      }
    });
  }
  function htmlCajeros() {
    var l = cajeros();
    return (
      '<p class="nota">Si varias personas cobran en este teléfono, agrega a cada una. Cada venta queda con el nombre de quien cobró y verás cuánto vendió cada quien en «Mi negocio en números». El PIN evita equivocaciones entre compañeros; <b>no es una clave de seguridad</b>.</p>' +
      (l.length
        ? '<div class="lista">' +
          l
            .map(function (c) {
              return '<div class="fila-simple"><div><b>👤 ' + esc(c.nombre) + '</b><small>' + (c.pin ? 'Con PIN' : 'Sin PIN') + '</small></div><button type="button" class="link" data-x="caj-del" data-id="' + esc(c.id) + '">quitar</button></div>';
            })
            .join('') +
          '</div>'
        : '<p class="vacio">Todavía no hay cajeros. Todo se registra a nombre del dueño.</p>') +
      '<button type="button" class="btn sec" data-x="caj-nuevo">+ Agregar cajero</button>'
    );
  }
  function refrescarCajeros() {
    var d = document.querySelector('details[data-sec=cajeros] .sec-cuerpo');
    if (d) d.innerHTML = htmlCajeros();
  }
  function nuevoCajero() {
    var sh = TC.ui.abrirSheet({
      titulo: 'Nuevo cajero',
      html:
        '<label class="campo"><span>Nombre</span><input class="input" id="nc-nom" maxlength="30" autocomplete="off"></label>' +
        '<label class="campo"><span>PIN de 4 números (opcional)</span><input class="input" id="nc-pin" inputmode="numeric" maxlength="4" autocomplete="off"></label>' +
        '<button type="button" class="btn pri grande" data-g>Guardar</button>'
    });
    sh.el.addEventListener('click', function (e) {
      if (!e.target.closest('[data-g]')) return;
      var nom = sh.el.querySelector('#nc-nom').value.trim();
      var pin = sh.el.querySelector('#nc-pin').value.trim();
      if (!nom) return U.toast('Escribe el nombre', 'error');
      if (pin && !/^\d{4}$/.test(pin)) return U.toast('El PIN son 4 números', 'error');
      var n = S().negocio;
      n.cajeros = cajeros().concat([{ id: U.uid(), nombre: nom, pin: pin }]);
      TC.store.commit('negocio');
      sh.cerrar();
      refrescarCajeros();
      U.toast('Cajero agregado ✔');
    });
  }

  /* ================= Pedir pago por WhatsApp ================= */
  function pedirPago() {
    var neg = S().negocio;
    var tasa = TC.tasa.actual();
    if (!(tasa.valor > 0)) return U.toast('Primero define la tasa del día', 'error');
    var sh = TC.ui.abrirSheet({
      titulo: 'Pedir pago por WhatsApp',
      html:
        '<label class="campo"><span>Monto en dólares</span><input class="input" id="pp-monto" inputmode="decimal" placeholder="0,00" autocomplete="off"></label>' +
        '<label class="campo"><span>Por qué concepto (opcional)</span><input class="input" id="pp-con" maxlength="60" autocomplete="off" placeholder="Ej: pedido de hoy"></label>' +
        '<label class="campo"><span>WhatsApp del cliente (opcional)</span><input class="input" id="pp-tel" inputmode="tel" maxlength="20" placeholder="0414-1234567" autocomplete="off"></label>' +
        '<pre class="ticket" id="pp-vista">Escribe el monto…</pre>' +
        '<div class="acciones">' + TC.ui.btnWhatsApp('#', 'Enviar por WhatsApp') + '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>'
    });
    var a = sh.el.querySelector('a');
    var texto = '';
    function armar() {
      var m = U.parseNum(sh.el.querySelector('#pp-monto').value);
      var con = sh.el.querySelector('#pp-con').value.trim();
      var tel = U.normTel(sh.el.querySelector('#pp-tel').value, neg.pais_cc);
      if (!(m > 0)) {
        texto = '';
        sh.el.querySelector('#pp-vista').textContent = 'Escribe el monto…';
        a.href = '#';
        return;
      }
      var L = ['Hola 👋, te escribe *' + (neg.nombre || 'tu negocio') + '*.', ''];
      L.push('Te paso el monto a pagar' + (con ? ' por ' + con : '') + ':');
      L.push('💰 *' + U.usd(m) + '*  (≈ ' + U.bs(C.usdABs(m, tasa.valor)) + ' a tasa ' + tasa.etiqueta + ' de hoy: ' + U.fmt(tasa.valor, 4) + ')');
      var dp = C.lineasDatosPago(neg);
      if (dp.length) {
        L.push('', '💳 *Puedes pagarme por:*');
        dp.forEach(function (x) {
          L.push(x);
        });
      }
      L.push('', 'Cuando pagues, envíame el comprobante por aquí. ¡Gracias! 🙏');
      texto = L.join('\n');
      sh.el.querySelector('#pp-vista').textContent = texto;
      a.href = U.waLink(tel, texto);
    }
    sh.el.addEventListener('input', armar);
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]') && texto)
        U.copiarTexto(texto).then(function (ok) {
          U.toast(ok ? 'Mensaje copiado' : 'No se pudo copiar', ok ? '' : 'error');
        });
    });
  }

  /* ================= Stock bajo ================= */
  function stockBajo() {
    return S().productos.filter(function (p) {
      if (p.activo === false || !p.controla_stock) return false;
      var min = p.stock_min != null && p.stock_min !== '' ? Number(p.stock_min) : 2;
      return (Number(p.stock) || 0) <= min;
    });
  }

  /* ================= Barra superior de Cobrar ================= */
  function htmlCobrarTop() {
    var h = '';
    var l = cajeros();
    if (l.length) {
      var a = cajeroActual();
      h += '<button type="button" class="chip-x" data-x="cajero">👤 Cobra: <b>' + esc(a ? a.nombre : 'Dueño') + '</b> · cambiar</button>';
    }
    var sb = stockBajo();
    if (sb.length)
      h += '<button type="button" class="chip-x aviso" data-x="stock">⚠️ Se acaba: ' + esc(sb.slice(0, 3).map(function (p) { return p.nombre; }).join(', ')) + (sb.length > 3 ? ' y ' + (sb.length - 3) + ' más' : '') + '</button>';
    if (TC.mej) h += TC.mej.chips();
    h += '<button type="button" class="chip-x" data-x="pedir-pago">📲 Pedir pago por WhatsApp</button>';
    return '<section class="extras-fila">' + h + '</section>';
  }
  function verStock() {
    var sb = stockBajo();
    TC.ui.abrirSheet({
      titulo: 'Productos que se acaban',
      html:
        '<div class="lista">' +
        sb
          .map(function (p) {
            return '<div class="fila-simple"><div><b>' + esc(p.nombre) + '</b><small>Quedan ' + U.fmt(p.stock || 0, (p.stock || 0) % 1 ? 2 : 0) + '</small></div><b class="ambar-t">⚠️</b></div>';
          })
          .join('') +
        '</div><p class="nota">Ajusta la existencia o el mínimo en Mi Negocio → Catálogo.</p>'
    });
  }

  /* ================= Fiados: fecha prometida ================= */
  function difDias(fecha) {
    return Math.round((new Date(fecha + 'T12:00:00') - new Date(U.diaKey() + 'T12:00:00')) / 864e5);
  }
  function badgePromesa(c) {
    if (!c || !c.promesa) return '';
    var d = difDias(c.promesa);
    if (d < 0) return ' · ⏰ vencido hace ' + -d + (d === -1 ? ' día' : ' días');
    if (d === 0) return ' · 📅 paga hoy';
    return ' · 📅 paga ' + U.fmtDiaCorto(c.promesa);
  }
  function htmlFiadosTop() {
    var venc = 0,
      hoy = 0;
    TC.fiados.deudores().forEach(function (x) {
      if (!x.cliente.promesa) return;
      var d = difDias(x.cliente.promesa);
      if (d < 0) venc++;
      else if (d === 0) hoy++;
    });
    if (!venc && !hoy) return '';
    return '<section class="card aviso-fiado">' + (hoy ? '<div>📅 <b>' + hoy + '</b> ' + (hoy === 1 ? 'cliente prometió pagar hoy' : 'clientes prometieron pagar hoy') + '</div>' : '') + (venc ? '<div>⏰ <b>' + venc + '</b> ' + (venc === 1 ? 'promesa vencida' : 'promesas vencidas') + ': toca para recordarles</div>' : '') + '</section>';
  }
  function promesaTexto(c) {
    return c && c.promesa && difDias(c.promesa) >= 0 ? '\n📅 Quedamos en que pagabas el ' + U.fmtDiaCorto(c.promesa) + '.' : '';
  }
  function editarPromesa(id) {
    var c = S().clientes.filter(function (x) {
      return x.id === id;
    })[0];
    if (!c) return;
    var sh = TC.ui.abrirSheet({
      titulo: 'Fecha prometida de pago',
      html:
        '<p class="nota">Anota cuándo te prometió pagar ' + esc(c.nombre) + '. Ese día te avisamos en Fiados.</p>' +
        '<label class="campo"><span>Fecha</span><input class="input" id="pr-f" type="date" value="' + esc(c.promesa || '') + '" min="' + U.diaKey() + '"></label>' +
        '<div class="fila-botones"><button type="button" class="btn sec" data-q>Quitar fecha</button><button type="button" class="btn pri" data-g>Guardar</button></div>'
    });
    sh.el.addEventListener('click', function (e) {
      var g = e.target.closest('[data-g]');
      var q = e.target.closest('[data-q]');
      if (!g && !q) return;
      var v = sh.el.querySelector('#pr-f').value;
      if (g && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return U.toast('Elige una fecha', 'error');
      if (g) c.promesa = v;
      else delete c.promesa;
      TC.store.commit('clientes');
      sh.cerrar();
      TC.app.ir('fiados');
      U.toast(g ? 'Fecha guardada ✔' : 'Fecha quitada');
    });
  }

  /* ================= Mi negocio en números ================= */
  function numeros(dias) {
    var corte = U.diaKey(new Date(Date.now() - (dias - 1) * 864e5));
    var vendido = 0,
      n = 0,
      ganancia = 0,
      conCosto = 0,
      fiado = 0,
      abonos = 0;
    var prod = {};
    var caj = {};
    S().ventas.forEach(function (v) {
      if (v.estado === 'anulada' || v.dia < corte) return;
      n++;
      vendido += v.subtotal_usd;
      fiado += v.fiado_inicial_usd || 0;
      var k = v.cajero_nombre || 'Dueño';
      caj[k] = caj[k] || { n: 0, usd: 0 };
      caj[k].n++;
      caj[k].usd += v.subtotal_usd;
      v.items.forEach(function (it) {
        var m = it.precio_usd * it.cant;
        prod[it.nombre] = (prod[it.nombre] || 0) + m;
        if (it.costo_usd != null) {
          ganancia += (it.precio_usd - it.costo_usd) * it.cant;
          conCosto += m;
        }
      });
    });
    S().abonos.forEach(function (a) {
      if (a.estado !== 'anulado' && a.dia >= corte) abonos += a.aplicado_usd;
    });
    var top = Object.keys(prod)
      .map(function (k) {
        return { nombre: k, usd: prod[k] };
      })
      .sort(function (a, b) {
        return b.usd - a.usd;
      })
      .slice(0, 5);
    return { n: n, vendido: r2(vendido), ganancia: r2(ganancia), cobertura: vendido > 0 ? Math.round((conCosto / vendido) * 100) : 0, fiado: r2(fiado), abonos: r2(abonos), top: top, caj: caj };
  }
  function htmlNumeros() {
    var m = numeros(rango);
    var cajKeys = Object.keys(m.caj);
    return (
      '<div class="grid2"><button type="button" class="btn ' + (rango === 7 ? 'pri' : 'sec') + '" data-x="rango" data-d="7">Últimos 7 días</button><button type="button" class="btn ' + (rango === 30 ? 'pri' : 'sec') + '" data-x="rango" data-d="30">Últimos 30 días</button></div>' +
      '<section class="card kpis dos"><div><small>Vendido</small><b>' + U.usd(m.vendido) + '</b></div><div><small>' + m.n + (m.n === 1 ? ' venta' : ' ventas') + '</small><b>' + (m.n ? U.usd(m.vendido / m.n) : '—') + '</b><small>promedio</small></div></section>' +
      '<section class="card kpis dos"><div><small>Ganancia real</small><b class="verde-t">' + (m.cobertura ? U.usd(m.ganancia) : '—') + '</b></div><div><small>Fiado nuevo / abonos</small><b>' + U.usd(m.fiado) + ' / ' + U.usd(m.abonos) + '</b></div></section>' +
      (m.cobertura && m.cobertura < 100 ? '<p class="nota">La ganancia cuenta solo los productos con costo (' + m.cobertura + '% de lo vendido). Agrega el costo en el catálogo para verla completa.</p>' : '') +
      (!m.cobertura && m.n ? '<p class="nota">Para ver tu ganancia real, escribe el costo de tus productos en el catálogo.</p>' : '') +
      (m.top.length ? '<div class="etq">Lo que más vendes</div><div class="lista">' + m.top.map(function (p) { return '<div class="fila-simple"><b>' + esc(p.nombre) + '</b><b>' + U.usd(p.usd) + '</b></div>'; }).join('') + '</div>' : '') +
      (cajKeys.length > 1 || cajeros().length ? '<div class="etq">Por cajero</div><div class="lista">' + cajKeys.map(function (k) { return '<div class="fila-simple"><div><b>' + esc(k) + '</b><small>' + m.caj[k].n + ' ventas</small></div><b>' + U.usd(m.caj[k].usd) + '</b></div>'; }).join('') + '</div>' : '')
    );
  }
  function refrescarNumeros() {
    var d = document.querySelector('details[data-sec=numeros] .sec-cuerpo');
    if (d) d.innerHTML = htmlNumeros();
  }

  /* ================= Listener global ================= */
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-x]');
    if (!b) return;
    var a = b.getAttribute('data-x');
    if (a === 'pedir-pago') pedirPago();
    else if (a === 'cajero') elegirCajero();
    else if (a === 'stock') verStock();
    else if (a === 'promesa') editarPromesa(b.getAttribute('data-id'));
    else if (a === 'caj-nuevo') nuevoCajero();
    else if (a === 'caj-del') {
      var id = b.getAttribute('data-id');
      TC.ui.confirmar({ titulo: 'Quitar cajero', mensaje: 'Sus ventas anteriores se conservan con su nombre.', ok: 'Quitar', peligro: true }).then(function (si) {
        if (!si) return;
        S().negocio.cajeros = cajeros().filter(function (c) {
          return c.id !== id;
        });
        if ((cajeroActual() || {}).id === id) fijarCajero('');
        TC.store.commit('negocio');
        refrescarCajeros();
      });
    } else if (a === 'rango') {
      rango = Number(b.getAttribute('data-d')) === 30 ? 30 : 7;
      refrescarNumeros();
    }
  });

  TC.extras = {
    htmlCobrarTop: htmlCobrarTop,
    cajeroActual: cajeroActual,
    htmlCajeros: htmlCajeros,
    htmlNumeros: htmlNumeros,
    numeros: numeros,
    stockBajo: stockBajo,
    badgePromesa: badgePromesa,
    htmlFiadosTop: htmlFiadosTop,
    promesaTexto: promesaTexto
  };
})();
