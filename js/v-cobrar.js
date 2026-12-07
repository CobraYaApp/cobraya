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
    if (!st.draft || typeof st.draft !== 'object') st.draft = { monto: '', concepto: '', items: [], metodo: 'pago_movil', ref: '', cliente: '', tel: '' };
    var x = st.draft;
    if (!Array.isArray(x.items)) x.items = [];
    if (!x.metodo) x.metodo = 'pago_movil';
    ['monto', 'concepto', 'ref', 'cliente', 'tel'].forEach(function (k) {
      if (typeof x[k] !== 'string') x[k] = '';
    });
    return x;
  }
  function guardar() {
    TC.store.commit('draft');
  }

  /* ---------- cálculo ---------- */

  function calcular() {
    var montoLibre = Math.max(0, U.parseNum(d.monto));
    var items = TC.caja.normalizarItems(d.items, montoLibre, d.concepto);
    var sub = TC.caja.subtotalItems(items);
    var tasa = TC.tasa.actual();
    var cfg = C.cfgIgtf(S().negocio);
    var igtf = 0;
    var aCobrar = 0;
    if (d.metodo !== 'fiado' && sub > 0 && tasa.valor > 0) {
      aCobrar = C.sugerir(d.metodo, sub, [], tasa.valor, cfg);
      igtf = C.resolver(sub, [{ metodo: d.metodo, monto: aCobrar }], tasa.valor, cfg).igtfUsd;
    }
    return { montoLibre: montoLibre, items: items, sub: sub, igtf: igtf, total: round2(sub + igtf), tasa: tasa, aCobrar: aCobrar };
  }

  /* ---------- vista ---------- */

  function montar(c) {
    cont = c;
    d = borrador();
    var st = S();
    var prods = st.productos.filter(function (p) {
      return p.activo !== false;
    });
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
      '</section>' +
      '<div class="acciones">' +
      '<button type="button" class="btn sec" data-act="copiar-ticket">📋 Copiar ticket</button>' +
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
      tot.innerHTML =
        (k.igtf > 0 ? '<div class="rm-fila"><span>Subtotal</span><b>' + U.usd(k.sub) + '</b></div><div class="rm-fila ambar-t"><span>IGTF ' + S().negocio.igtf_pct + '%</span><b>' + U.usd(k.igtf) + '</b></div>' : '') +
        '<div class="tot-fila"><span>TOTAL</span><b class="verde-t">' + U.usd(k.total) + '</b></div>' +
        (tasaOk ? '<div class="tot-fila"><span>TOTAL Bs</span><b>' + U.bs(C.usdABs(k.total, k.tasa.valor)) + '</b></div>' : '') +
        (d.metodo !== 'fiado' && tasaOk ? '<div class="rm-fila sub"><span>A recibir en ' + esc(C.METODOS[d.metodo].nombre) + '</span><b>' + (C.METODOS[d.metodo].moneda === 'USD' ? U.usd(k.aCobrar) : U.bs(k.aCobrar)) + '</b></div>' : '') +
        (d.metodo === 'fiado' ? '<div class="rm-fila sub"><span>Queda por cobrar (fiado)</span><b class="ambar-t">' + U.usd(k.sub) + '</b></div>' : '');
    } else {
      tot.hidden = true;
      tot.innerHTML = '';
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

    var btn = $('#btn-registrar', cont);
    btn.disabled = !(k.sub > 0 && tasaOk) || registrando;
    btn.textContent = esFiado ? '📒 Registrar fiado' : '✓ Registrar en Caja';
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
        pagos: esFiado ? [] : [{ metodo: d.metodo, monto: k.aCobrar, ref: d.ref.trim() }]
      });
      finalizar(venta);
    } catch (e) {
      TC.util.toast(e.message || 'No se pudo registrar', 'error');
    } finally {
      registrando = false;
      actualizar();
    }
  }

  function abrirMixto() {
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
    var preset = d.metodo === 'fiado' ? [] : [{ metodo: d.metodo, monto: C.sugerir(d.metodo, k.sub, [], k.tasa.valor, cfg), ref: d.ref.trim() }];
    TC.pagos.abrirCobroMixto({
      titulo: 'Cobro mixto',
      etiqueta: 'Total de la venta',
      subUsd: k.sub,
      permiteFiado: true,
      textoOk: '✓ Registrar en Caja',
      preset: preset,
      clienteNombre: d.cliente,
      clienteTel: d.tel,
      onOk: function (x) {
        var cl;
        if (x.resultado.pendienteUsd > 0) cl = { cliente: TC.caja.upsertCliente(x.clienteNombre, x.clienteTel), nombre: x.clienteNombre };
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
          vueltoMetodo: x.vueltoMetodo
        });
        setTimeout(function () {
          finalizar(venta);
        }, 0);
      }
    });
  }

  function finalizar(venta) {
    limpiarBorrador();
    TC.ui.actualizarListas();
    montar(cont);
    TC.app.refrescarInsignias();
    mostrarRecibo(venta);
  }

  function mostrarRecibo(venta) {
    var texto = TC.caja.ticketVenta(venta);
    var tel = TC.caja.telefonoDeVenta(venta);
    var sh = TC.ui.abrirSheet({
      titulo: venta.estado === 'fiada' ? 'Fiado registrado' : 'Venta registrada',
      html:
        '<div class="recibo-ok">' + (venta.estado === 'fiada' ? '📒' : '✅') + '</div>' +
        '<div class="recibo-tot">' + U.usd(venta.subtotal_usd + (venta.igtf_usd || 0)) + '<small>' + U.bs(venta.total_bs) + '</small></div>' +
        '<pre class="ticket">' + esc(texto) + '</pre>' +
        '<div class="acciones">' +
        TC.ui.btnWhatsApp(U.waLink(tel, texto), tel ? 'Enviar al cliente' : 'Enviar por WhatsApp') +
        '<button type="button" class="btn sec" data-copiar>📋 Copiar</button></div>' +
        '<button type="button" class="btn pri grande" data-cerrar>Nueva venta</button>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) {
        U.copiarTexto(texto).then(function (ok) {
          U.toast(ok ? 'Ticket copiado' : 'No se pudo copiar', ok ? '' : 'error');
        });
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
      igtfUsd: k.igtf,
      igtfPct: S().negocio.igtf_pct,
      tasa: k.tasa.valor,
      etiquetaTasa: k.tasa.etiqueta,
      fecha: new Date().toISOString(),
      modo: 'cotizacion',
      cliente: d.cliente.trim()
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
    b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'registrar') registrarRapido();
    else if (a === 'copiar-ticket') copiarTicket();
    else if (a === 'mixto') abrirMixto();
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
  TC.views.cobrar = { montar: montar, actualizar: actualizar, onClick: onClick, onInput: onInput, mostrarRecibo: mostrarRecibo };
})();
