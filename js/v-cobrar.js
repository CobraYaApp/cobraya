/* CobraYa — v-cobrar.js
 * Pantalla principal: monto en USD → Bs al instante, catálogo express, método de pago,
 * ticket de WhatsApp y registro en caja en un toque. El borrador sobrevive a cierres de la app.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var C = TC.calc;
  var esc = U.esc;
  var round2 = U.round2;
  var $ = function (s, r) {
    return TC.ui.$(s, r);
  };

  var cont = null;
  var d = null; // borrador
  var registrando = false;

  function S() {
    return TC.store.data;
  }
  function borrador() {
    var st = S();
    if (!st.draft || typeof st.draft !== 'object') st.draft = { monto: '', concepto: '', items: [], metodo: 'pago_movil', ref: '', cliente: '', tel: '', usaCredito: false };
    var x = st.draft;
    if (!Array.isArray(x.items)) x.items = [];
    if (!x.metodo) x.metodo = 'pago_movil';
    x.usaCredito = x.usaCredito === true;
    ['monto', 'concepto', 'ref', 'cliente', 'tel'].forEach(function (k) {
      if (typeof x[k] !== 'string') x[k] = '';
    });
    return x;
  }
  function guardar() {
    TC.store.commit('draft');
  }

  /* ---------- cálculo ---------- */

  // Precio dual: % de descuento si el negocio lo activó (0 = apagado)
  function dualPct() {
    var n = S().negocio;
    var p = Number(n.dual_pct);
    return n.dual_activo && p > 0 && p < 100 ? p : 0;
  }
  function esDivisa(metodo) {
    return !!(C.METODOS[metodo] && C.METODOS[metodo].moneda === 'USD');
  }
  function clienteActual() {
    return d && d.cliente.trim() ? TC.caja.buscarCliente(d.cliente) : null;
  }

  function calcular() {
    var montoLibre = Math.max(0, U.parseNum(d.monto));
    var items = TC.caja.normalizarItems(d.items, montoLibre, d.concepto);
    var sub = TC.caja.subtotalItems(items);
    var tasa = TC.tasa.actual();
    var cfg = C.cfgIgtf(S().negocio);
    var pct = dualPct();
    var desc = pct > 0 && d.metodo !== 'fiado' && esDivisa(d.metodo) ? round2((sub * pct) / 100) : 0;
    var neto = round2(sub - desc);
    var cl = clienteActual();
    var disponible = cl ? round2(Number(cl.credito_usd) || 0) : 0;
    var credito = d.usaCredito && disponible > 0 ? round2(Math.min(disponible, neto)) : 0;
    var subCobro = round2(neto - credito);
    var igtf = 0;
    var aCobrar = 0;
    if (d.metodo !== 'fiado' && subCobro > 0 && tasa.valor > 0) {
      aCobrar = C.sugerir(d.metodo, subCobro, [], tasa.valor, cfg);
      igtf = C.resolver(subCobro, [{ metodo: d.metodo, monto: aCobrar }], tasa.valor, cfg).igtfUsd;
    }
    return {
      montoLibre: montoLibre,
      items: items,
      sub: sub,
      desc: desc,
      pct: desc > 0 ? pct : 0,
      credito: credito,
      disponible: disponible,
      subCobro: subCobro,
      igtf: igtf,
      total: round2(subCobro + igtf),
      tasa: tasa,
      aCobrar: aCobrar
    };
  }

  /* ---------- vista ---------- */

  function montar(c) {
    cont = c;
    d = borrador();
    var st = S();
    var prods = st.productos.filter(function (p) {
      return p.activo !== false;
    });
    if (TC.mej) prods = TC.mej.ordenarProductos(prods);
    var nuevo = st.negocio.nombre === 'Mi Negocio' && !st.ventas.length;

    var metodos = C.ORDEN_METODOS.concat(['fiado'])
      .map(function (m) {
        var M = C.METODOS[m] || { icono: '📒', corto: 'Fiado' };
        return '<button type="button" class="metodo' + (d.metodo === m ? ' sel' : '') + '" data-metodo="' + m + '" aria-pressed="' + (d.metodo === m) + '"><span class="m-ico" aria-hidden="true">' + M.icono + '</span><span class="m-nom">' + esc(M.corto) + '</span></button>';
      })
      .join('');

    c.innerHTML =
      (nuevo
        ? '<section class="card bienvenida"><b>¡Bienvenido a CobraYa!</b><p>Configura el nombre de tu negocio y tus datos de Pago Móvil para que salgan en cada ticket.</p><div class="acciones"><button type="button" class="btn pri" data-act="guia">¿Para qué sirve? Ver guía</button><button type="button" class="btn sec" data-act="ir-negocio">Configurar mi negocio</button><button type="button" class="btn sec" data-act="demo">Ver con datos de ejemplo</button></div><p class="nota">Los datos de ejemplo se borran en Mi Negocio → Borrar todos los datos.</p></section>'
        : '') +
      (TC.extras ? TC.extras.htmlCobrarTop() : '') +
      '<section class="card tarjeta-monto">' +
      '<label for="in-monto" class="etq">Monto a cobrar en dólares</label>' +
      '<div class="monto-fila"><span class="signo" aria-hidden="true">$</span><input id="in-monto" class="input-gigante" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + esc(d.monto) + '"></div>' +
      '<div class="bs-gigante" id="out-bs" aria-live="polite">Bs 0,00</div>' +
      '<input id="in-concepto" class="input" placeholder="Concepto (opcional)" maxlength="60" autocomplete="off" value="' + esc(d.concepto) + '">' +
      '</section>' +
      (prods.length
        ? '<section class="card"><div class="etq-fila"><span class="etq">Catálogo express</span><button type="button" class="link" data-act="ir-negocio">editar</button></div>' +
          '<div class="chips-scroll" id="chips-prod">' +
          prods
            .map(function (p) {
              return '<button type="button" class="chip-prod" data-prod="' + esc(p.id) + '"><b>' + esc(p.nombre) + '</b><span>' + U.usd(p.precio_usd) + '</span></button>';
            })
            .join('') +
          '</div></section>'
        : '') +
      '<section class="card" id="sec-carrito" hidden></section>' +
      '<section class="card totales" id="totales"></section>' +
      '<section class="card"><div class="etq">Método de pago</div><div class="metodos" id="metodos">' + metodos + '</div>' +
      '<label class="campo" id="w-ref" hidden><span id="lbl-ref">Número de referencia (opcional)</span><input id="in-ref" class="input" inputmode="numeric" placeholder="Ej: 4821" maxlength="30" autocomplete="off" value="' + esc(d.ref) + '"><small class="nota" id="ayuda-ref"></small></label>' +
      '</section>' +
      '<section class="card" id="sec-cliente">' +
      '<label class="etq" for="in-cliente" id="lbl-cliente">Cliente (opcional)</label>' +
      '<input id="in-cliente" class="input" list="dl-clientes" placeholder="Nombre del cliente" maxlength="60" autocomplete="off" value="' + esc(d.cliente) + '">' +
      '<input id="in-tel" class="input" inputmode="tel" placeholder="WhatsApp del cliente (opcional)" maxlength="20" autocomplete="off" value="' + esc(d.tel) + '" hidden>' +
      '<div class="credito-box" id="credito-box" hidden></div>' +
      '</section>' +
      '<button type="button" class="fx" data-act="billete" data-x="billete"><span class="fx-ico"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="3"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v.01M18 14.5v.01"/></svg></span><span class="fx-txt"><b>El cliente paga con billete</b><small>Calcula el vuelto: Bs, $, Pago Móvil o saldo a favor</small></span><span class="fx-tag">VUELTO</span></button>' +
      '<div class="acciones dock">' +
      '<div class="dock-tot"><small>TOTAL</small><b id="dock-tot">$0,00</b><span id="dock-bs"></span></div>' +
      '<button type="button" class="btn sec dock-copiar" data-act="copiar-ticket" aria-label="Copiar ticket">📋</button>' +
      '<button type="button" class="btn pri" id="btn-registrar" data-act="registrar">✓ Registrar en Caja</button>' +
      '</div>' +
      '<button type="button" class="link centro" data-act="mixto">Pago mixto · vuelto · abono inicial de fiado</button>';
    renderCarrito();
    actualizar();
  }

  function renderCarrito() {
    var sec = $('#sec-carrito', cont);
    if (!sec) return;
    if (!d.items.length) {
      sec.hidden = true;
      sec.innerHTML = '';
      return;
    }
    sec.hidden = false;
    sec.innerHTML =
      '<div class="etq-fila"><span class="etq">Productos</span><button type="button" class="link" data-act="vaciar">vaciar</button></div>' +
      d.items
        .map(function (it, i) {
          return (
            '<div class="linea-carrito"><div class="lc-nom"><b>' + esc(it.nombre) + '</b><small>' + U.usd(it.precio_usd) + ' c/u</small></div>' +
            '<div class="lc-cant"><button type="button" class="btn mini" data-menos="' + i + '" aria-label="Quitar uno">−</button><span>' + U.fmt(it.cant, it.cant % 1 ? 2 : 0) + '</span><button type="button" class="btn mini" data-mas="' + i + '" aria-label="Agregar uno">+</button></div>' +
            '<div class="lc-tot">' + U.usd(round2(it.cant * it.precio_usd)) + '</div></div>'
          );
        })
        .join('');
  }

  function actualizar() {
    if (!cont || !$('#out-bs', cont)) return;
    var k = calcular();
    var tasaOk = k.tasa.valor > 0;
    $('#out-bs', cont).textContent = tasaOk ? 'Bs ' + U.fmt(C.usdABs(k.total, k.tasa.valor), 2) : 'Define la tasa del día';
    $('#out-bs', cont).classList.toggle('alerta', !tasaOk);

    var tot = $('#totales', cont);
    if (k.sub > 0) {
      tot.hidden = false;
      var pctD = dualPct();
      tot.innerHTML =
        (pctD > 0
          ? '<div class="dual-box"><div class="rm-fila"><span>💵 En divisa (efectivo $, Zelle, USDT)</span><b class="verde-t">' + U.usd(round2(k.sub - round2((k.sub * pctD) / 100))) + '</b></div>' +
            '<div class="rm-fila"><span>📱 En bolívares (Pago Móvil, punto, efectivo Bs)</span><b>' + U.usd(k.sub) + (tasaOk ? ' ≈ ' + U.bs(C.usdABs(k.sub, k.tasa.valor)) : '') + '</b></div></div>'
          : '') +
        (k.igtf > 0 || k.desc > 0 || k.credito > 0
          ? '<div class="rm-fila"><span>Subtotal</span><b>' + U.usd(k.sub) + '</b></div>' +
            (k.desc > 0 ? '<div class="rm-fila verde-t"><span>Descuento por pagar en divisa ' + U.fmt(k.pct, 0) + '%</span><b>-' + U.usd(k.desc) + '</b></div>' : '') +
            (k.credito > 0 ? '<div class="rm-fila verde-t"><span>💰 Saldo a favor aplicado</span><b>-' + U.usd(k.credito) + '</b></div>' : '') +
            (k.igtf > 0 ? '<div class="rm-fila ambar-t"><span>IGTF ' + S().negocio.igtf_pct + '%</span><b>' + U.usd(k.igtf) + '</b></div>' : '')
          : '') +
        '<div class="tot-fila"><span>TOTAL</span><b class="verde-t">' + U.usd(k.total) + '</b></div>' +
        (tasaOk ? '<div class="tot-fila"><span>TOTAL Bs</span><b>' + U.bs(C.usdABs(k.total, k.tasa.valor)) + '</b></div>' : '') +
        (d.metodo !== 'fiado' && tasaOk && k.subCobro > 0 ? '<div class="rm-fila sub"><span>A recibir en ' + esc(C.METODOS[d.metodo].nombre) + '</span><b>' + (C.METODOS[d.metodo].moneda === 'USD' ? U.usd(k.aCobrar) : U.bs(k.aCobrar)) + '</b></div>' : '') +
        (d.metodo === 'fiado' ? '<div class="rm-fila sub"><span>Queda por cobrar (fiado)</span><b class="ambar-t">' + U.usd(k.subCobro) + '</b></div>' : '');
    } else {
      tot.hidden = true;
      tot.innerHTML = '';
    }

    // Saldo a favor del cliente escrito en el campo "Cliente"
    var cb = $('#credito-box', cont);
    if (k.disponible > 0 && k.sub > 0) {
      cb.hidden = false;
      cb.innerHTML = '<label class="check grande"><input type="checkbox" id="chk-credito"' + (d.usaCredito ? ' checked' : '') + '> 💰 Tiene saldo a favor de ' + U.usd(k.disponible) + ': usarlo en esta compra</label>';
    } else {
      cb.hidden = true;
      cb.innerHTML = '';
    }

    var M = C.METODOS[d.metodo];
    var ref = $('#in-ref', cont);
    $('#w-ref', cont).hidden = !(M && M.ref);
    var AY = {
      pago_movil: ['Referencia del Pago Móvil', 'Los últimos 4 a 6 números del comprobante que te muestra el cliente. Sirve para comprobar el pago en tu banco y sale en el ticket.'],
      zelle: ['Código de confirmación de Zelle', 'El código o nombre del remitente que sale en el comprobante. Sirve para comprobar el pago.'],
      usdt: ['ID de la transacción (TxID)', 'El código de la transferencia en Binance o tu billetera. Sirve para comprobar el pago.'],
      punto: ['Número de aprobación del punto', 'El número que sale en el voucher del punto de venta.']
    };
    if (M && AY[d.metodo]) {
      $('#lbl-ref', cont).textContent = AY[d.metodo][0] + ' (opcional)';
      $('#ayuda-ref', cont).textContent = AY[d.metodo][1];
    }
    var esFiado = d.metodo === 'fiado';
    $('#in-tel', cont).hidden = !esFiado;
    $('#lbl-cliente', cont).textContent = esFiado ? 'Cliente (obligatorio para fiar)' : 'Cliente (opcional)';

    $('#dock-tot', cont).textContent = U.usd(k.total);
    $('#dock-bs', cont).textContent = tasaOk ? 'Bs ' + U.fmt(C.usdABs(k.total, k.tasa.valor), 2) : '';
    var btn = $('#btn-registrar', cont);
    btn.disabled = !(k.sub > 0 && tasaOk) || registrando;
    btn.textContent = esFiado ? '📒 Fiar' : '✓ Registrar';
    $('[data-act="copiar-ticket"]', cont).disabled = !(k.sub > 0 && tasaOk);
  }

  /* ---------- acciones ---------- */

  function agregarProducto(id) {
    var p = TC.caja.productoPorId(id);
    if (!p) return;
    var ex = d.items.filter(function (i) {
      return i.producto_id === id;
    })[0];
    if (ex) ex.cant += 1;
    else d.items.push({ producto_id: p.id, nombre: p.nombre, precio_usd: p.precio_usd, costo_usd: p.costo_usd == null ? null : p.costo_usd, cant: 1 });
    guardar();
    renderCarrito();
    actualizar();
  }

  function clienteDelBorrador(obligatorio) {
    var nombre = d.cliente.trim();
    if (obligatorio) return { cliente: TC.caja.upsertCliente(nombre, d.tel), nombre: nombre };
    if (!nombre) return { cliente: null, nombre: '' };
    return { cliente: TC.caja.buscarCliente(nombre), nombre: nombre };
  }

  function limpiarBorrador() {
    d.monto = '';
    d.concepto = '';
    d.items = [];
    d.ref = '';
    d.cliente = '';
    d.tel = '';
    d.usaCredito = false;
    guardar();
  }

  function registrarRapido() {
    if (registrando) return;
    var k = calcular();
    if (!(k.sub > 0)) return;
    registrando = true;
    try {
      var esFiado = d.metodo === 'fiado';
      if (esFiado && !d.cliente.trim()) {
        TC.util.toast('Escribe el nombre del cliente para fiar', 'error');
        $('#in-cliente', cont).focus();
        return;
      }
      var cl = clienteDelBorrador(esFiado);
      var venta = TC.caja.registrarVenta({
        items: d.items,
        montoLibre: k.montoLibre,
        concepto: d.concepto,
        clienteId: cl.cliente ? cl.cliente.id : null,
        clienteNombre: cl.nombre,
        descuentoPct: k.pct,
        creditoUsd: k.credito,
        pagos: esFiado || !(k.aCobrar > 0) ? [] : [{ metodo: d.metodo, monto: k.aCobrar, ref: d.ref.trim() }]
      });
      finalizar(venta);
    } catch (e) {
      TC.util.toast(e.message || 'No se pudo registrar', 'error');
    } finally {
      registrando = false;
      actualizar();
    }
  }

  function abrirMixto(conBillete) {
    var k = calcular();
    if (!(k.sub > 0)) {
      TC.util.toast('Primero escribe un monto', 'error');
      return;
    }
    if (!(k.tasa.valor > 0)) {
      TC.util.toast('Define la tasa del día', 'error');
      return;
    }
    var cfg = C.cfgIgtf(S().negocio);
    var pct = dualPct();
    var inicialDual = pct > 0 && (conBillete || (d.metodo !== 'fiado' && esDivisa(d.metodo)));
    var subPre = round2(k.sub - (inicialDual ? round2((k.sub * pct) / 100) : 0) - (k.disponible > 0 && d.usaCredito ? Math.min(k.disponible, round2(k.sub - (inicialDual ? round2((k.sub * pct) / 100) : 0))) : 0));
    var preset = conBillete
      ? [{ metodo: 'efectivo_usd', monto: 0, ref: '' }]
      : d.metodo === 'fiado' || !(subPre > 0)
        ? []
        : [{ metodo: d.metodo, monto: C.sugerir(d.metodo, subPre, [], k.tasa.valor, cfg), ref: d.ref.trim() }];
    var sh = TC.pagos.abrirCobroMixto({
      titulo: conBillete ? 'Cobro con vuelto' : 'Cobro mixto',
      etiqueta: 'Total de la venta',
      subUsd: k.sub,
      dualPct: pct,
      dualInicial: inicialDual,
      creditoUsd: d.usaCredito ? k.disponible : 0,
      permiteFiado: true,
      permiteCredito: true,
      colapsar: !!conBillete,
      textoOk: '✓ Registrar en Caja',
      preset: preset,
      clienteNombre: d.cliente,
      clienteTel: d.tel,
      onOk: function (x) {
        var dejaCredito = x.vueltoMetodo === 'credito' && x.resultado.vueltoUsd > 0 && x.resultado.pendienteUsd === 0;
        var cl;
        if (x.resultado.pendienteUsd > 0 || dejaCredito) cl = { cliente: TC.caja.upsertCliente(x.clienteNombre, x.clienteTel), nombre: x.clienteNombre };
        else {
          var nombre = (x.clienteNombre || d.cliente).trim();
          cl = { cliente: nombre ? TC.caja.buscarCliente(nombre) : null, nombre: nombre };
        }
        var venta = TC.caja.registrarVenta({
          items: d.items,
          montoLibre: k.montoLibre,
          concepto: d.concepto,
          clienteId: cl.cliente ? cl.cliente.id : null,
          clienteNombre: cl.nombre,
          pagos: x.pagos,
          vueltoMetodo: x.vueltoMetodo,
          descuentoPct: x.descuentoPct,
          creditoUsd: x.creditoUsd
        });
        setTimeout(function () {
          finalizar(venta);
        }, 0);
      }
    });
    if (conBillete && sh) {
      var inp = sh.el.querySelector('.fila-pago[data-m="efectivo_usd"] [data-monto]');
      if (inp) inp.focus();
    }
  }

  function finalizar(venta) {
    limpiarBorrador();
    TC.ui.actualizarListas();
    montar(cont);
    TC.app.refrescarInsignias();
    mostrarRecibo(venta);
  }

  function vueltoPagoMovil(venta) {
    var l = (venta.pagos || []).filter(function (p) {
      return p.tipo === 'vuelto' && p.metodo === 'pago_movil';
    })[0];
    return l ? -l.monto : 0;
  }

  function mostrarRecibo(venta) {
    var texto = TC.caja.ticketVenta(venta);
    var tel = TC.caja.telefonoDeVenta(venta);
    var vpm = vueltoPagoMovil(venta);
    var msgPm = vpm > 0 ? 'Hola 👋, para enviarte tu vuelto de ' + U.bs(vpm) + ' por Pago Móvil, pásame tu banco, cédula y teléfono. ¡Gracias por tu compra!' : '';
    var sh = TC.ui.abrirSheet({
      titulo: venta.estado === 'fiada' ? 'Fiado registrado' : 'Venta registrada',
      html:
        '<div class="recibo-ok">' + (venta.estado === 'fiada' ? '📒' : '✅') + '</div>' +
        '<div class="recibo-tot">' + U.usd(venta.subtotal_usd + (venta.igtf_usd || 0)) + '<small>' + U.bs(venta.total_bs) + '</small></div>' +
        (vpm > 0
          ? '<div class="aviso-vuelto"><b>📱 Envía ' + U.bs(vpm) + ' por Pago Móvil al cliente</b><small>Es su vuelto a la tasa de hoy. Ya quedó descontado de tus Bs digitales en Caja.</small>' +
            TC.ui.btnWhatsApp(U.waLink(tel, msgPm), 'Pedirle sus datos de Pago Móvil') + '</div>'
          : '') +
        (venta.credito_generado_usd > 0 ? '<div class="aviso-vuelto"><b>💰 ' + esc(venta.cliente_nombre) + ' queda con ' + U.usd(venta.credito_generado_usd) + ' de saldo a favor</b><small>Lo verás al escribir su nombre en Cobrar y lo puede usar en su próxima compra.</small></div>' : '') +
        '<pre class="ticket">' + esc(texto) + '</pre>' +
        '<div class="acciones">' +
        TC.ui.btnWhatsApp(U.waLink(tel, texto), tel ? 'Enviar al cliente' : 'Enviar por WhatsApp') +
        '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>' +
        '<button type="button" class="btn sec ancho" data-comprobante data-x="comprobante">🧾 Comprobante (imprimir / PDF)</button>' +
        '<button type="button" class="btn pri grande" data-cerrar>Nueva venta</button>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) {
        U.copiarTexto(texto).then(function (ok) {
          U.toast(ok ? 'Ticket copiado' : 'No se pudo copiar', ok ? '' : 'error');
        });
      } else if (e.target.closest('[data-comprobante]') && TC.comprobante) {
        TC.comprobante.abrir(venta);
      }
    });
  }

  function copiarTicket() {
    var k = calcular();
    if (!(k.sub > 0) || !(k.tasa.valor > 0)) return;
    var texto = C.ticketTexto({
      neg: S().negocio,
      items: k.items,
      subtotalUsd: k.sub,
      igtfUsd: k.desc > 0 || k.credito > 0 ? 0 : k.igtf, // la cotización va a precio de lista
      igtfPct: S().negocio.igtf_pct,
      tasa: k.tasa.valor,
      etiquetaTasa: k.tasa.etiqueta,
      fecha: new Date().toISOString(),
      modo: 'cotizacion',
      cliente: d.cliente.trim(),
      dual: dualPct() > 0 ? { pct: dualPct(), usd: round2(k.sub - round2((k.sub * dualPct()) / 100)) } : null
    });
    U.copiarTexto(texto).then(function (ok) {
      if (ok) U.toast('Ticket copiado. Pégalo en WhatsApp ✔');
      else {
        var sh = TC.ui.abrirSheet({ titulo: 'Copia manual', html: '<pre class="ticket">' + esc(texto) + '</pre><p class="texto">Tu navegador no permitió copiar. Mantén presionado el texto para copiarlo.</p>' });
        void sh;
      }
    });
  }

  /* ---------- eventos (delegados desde app.js) ---------- */

  function onInput(e) {
    var t = e.target;
    if (t.id === 'in-monto') d.monto = t.value;
    else if (t.id === 'in-concepto') d.concepto = t.value;
    else if (t.id === 'in-ref') d.ref = t.value;
    else if (t.id === 'in-cliente') d.cliente = t.value;
    else if (t.id === 'in-tel') d.tel = t.value;
    else return;
    guardar();
    actualizar();
  }

  function onClick(e) {
    var b;
    if ((b = e.target.closest('[data-prod]'))) return agregarProducto(b.getAttribute('data-prod'));
    if ((b = e.target.closest('[data-metodo]'))) {
      d.metodo = b.getAttribute('data-metodo');
      guardar();
      TC.ui.$$('.metodo', cont).forEach(function (x) {
        var sel = x === b;
        x.classList.toggle('sel', sel);
        x.setAttribute('aria-pressed', sel);
      });
      return actualizar();
    }
    if ((b = e.target.closest('[data-mas]'))) {
      d.items[Number(b.getAttribute('data-mas'))].cant += 1;
      guardar();
      renderCarrito();
      return actualizar();
    }
    if ((b = e.target.closest('[data-menos]'))) {
      var i = Number(b.getAttribute('data-menos'));
      d.items[i].cant -= 1;
      if (d.items[i].cant <= 0) d.items.splice(i, 1);
      guardar();
      renderCarrito();
      return actualizar();
    }
    if (e.target.id === 'chk-credito') {
      d.usaCredito = e.target.checked;
      guardar();
      return actualizar();
    }
    b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'registrar') registrarRapido();
    else if (a === 'billete') abrirMixto(true);
    else if (a === 'copiar-ticket') copiarTicket();
    else if (a === 'mixto') abrirMixto(false);
    else if (a === 'vaciar') {
      d.items = [];
      guardar();
      renderCarrito();
      actualizar();
    } else if (a === 'ir-negocio') TC.app.ir('negocio');
    else if (a === 'guia') TC.guia.abrir(0);
    else if (a === 'demo') cargarDemo();
  }

  // Carga 4 ventas de ejemplo (3 cobradas y 1 fiada) solo si no hay ninguna venta real.
  function cargarDemo() {
    try {
      if (TC.store.data.ventas.length) return TC.util.toast('Ya tienes ventas: no se cargan ejemplos', 'error');
      var tasa = TC.tasa.actual();
      if (!(tasa.valor > 0)) return TC.util.toast('Primero define la tasa del día (BCV, paralelo o manual).', 'error');
      var cobro = function (monto, concepto, metodo, ref) {
        TC.caja.registrarVenta({ items: [], montoLibre: monto, concepto: concepto, clienteNombre: '', pagos: [{ metodo: metodo, monto: metodo === 'pago_movil' || metodo === 'punto' ? Math.round(monto * tasa.valor * 100) / 100 : monto, ref: ref || '' }] });
      };
      cobro(5, 'Ejemplo: harina y arroz', 'efectivo_usd');
      cobro(8.5, 'Ejemplo: refrescos', 'pago_movil', '1234');
      cobro(12, 'Ejemplo: mercado', 'punto', '5678');
      var cl = TC.caja.upsertCliente('Pedro (ejemplo)', '');
      TC.caja.registrarVenta({ items: [], montoLibre: 3, concepto: 'Ejemplo: fiado', clienteId: cl.id, clienteNombre: cl.nombre, pagos: [] });
      TC.util.toast('Datos de ejemplo cargados. Mira Caja y Fiados.');
      TC.app.ir('caja');
    } catch (e) {
      TC.util.toast(e.message || 'No se pudieron cargar los ejemplos', 'error');
    }
  }

  TC.views = TC.views || {};
  TC.views.cobrar = { agregarProducto: agregarProducto, montar: montar, actualizar: actualizar, onClick: onClick, onInput: onInput, mostrarRecibo: mostrarRecibo };
})();
