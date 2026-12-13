/* CobraYa — v-negocio.js
 * Configuración del negocio, datos de pago, IGTF, catálogo, link de pedido, respaldos.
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
  var abiertas = { datos: true };

  function S() {
    return TC.store.data;
  }

  function campo(clave, etiqueta, opts) {
    opts = opts || {};
    var n = S().negocio;
    return (
      '<label class="campo"><span>' + esc(etiqueta) + '</span><input class="input" data-neg="' + clave + '"' +
      (opts.tipo ? ' inputmode="' + opts.tipo + '"' : '') +
      (opts.lista ? ' list="' + opts.lista + '"' : '') +
      (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : '') +
      ' maxlength="' + (opts.max || 80) + '" autocomplete="off" value="' + esc(n[clave]) + '"></label>'
    );
  }

  function seccion(id, titulo, cuerpo) {
    return '<details class="card sec" data-sec="' + id + '"' + (abiertas[id] ? ' open' : '') + '><summary>' + titulo + '</summary><div class="sec-cuerpo">' + cuerpo + '</div></details>';
  }

  function montar(c) {
    cont = c;
    render();
  }

  function render() {
    var st = S();
    var n = st.negocio;
    var cfg = C.cfgIgtf(n);
    var prods = st.productos;

    var metodosIgtf = ['efectivo_usd', 'zelle', 'usdt', 'pago_movil', 'efectivo_bs', 'punto']
      .map(function (m) {
        return '<label class="check"><input type="checkbox" data-igtf-m="' + m + '"' + (cfg.metodos.indexOf(m) >= 0 ? ' checked' : '') + '> ' + esc(C.METODOS[m].nombre) + '</label>';
      })
      .join('');

    var cat = prods.length
      ? '<div class="lista">' +
        prods
          .map(function (p) {
            return '<button type="button" class="fila-simple btn-fila' + (p.activo === false ? ' anulada' : '') + '" data-prod-edit="' + esc(p.id) + '"><div><b>' + esc(p.nombre) + (p.activo === false ? ' (oculto)' : '') + '</b><small>' +
              (p.costo_usd != null ? 'Costo ' + U.usd(p.costo_usd) + ' · ' : '') + (p.controla_stock ? 'Stock ' + U.fmt(p.stock, p.stock % 1 ? 2 : 0) : 'Sin control de stock') + '</small></div><b>' + U.usd(p.precio_usd) + '</b></button>';
          })
          .join('') +
        '</div>'
      : '<p class="vacio">Aún no tienes productos. Agrega los que más vendes para cobrar con un toque.</p>';

    cont.innerHTML =
      seccion('datos', '🏪 Datos del negocio',
        campo('nombre', 'Nombre comercial', { max: 50 }) +
        campo('rif', 'RIF o cédula (opcional)', { max: 20 }) +
        campo('whatsapp', 'WhatsApp del negocio (recibe tus reportes)', { tipo: 'tel', ph: '0414-1234567', max: 20 }) +
        campo('pais_cc', 'Código de país para WhatsApp', { tipo: 'numeric', ph: '58', max: 4 }) +
        campo('pie_ticket', 'Mensaje al pie del ticket', { max: 80 })) +
      seccion('pago', '💳 Datos para que te paguen (salen en cada ticket)',
        campo('pm_banco', 'Pago Móvil · Banco', { lista: 'dl-bancos', ph: 'Banesco (0134)' }) +
        campo('pm_cedula', 'Pago Móvil · Cédula / RIF', { ph: 'V-12345678', max: 20 }) +
        campo('pm_telefono', 'Pago Móvil · Teléfono', { tipo: 'tel', ph: '0414-1234567', max: 20 }) +
        campo('zelle', 'Zelle (correo o teléfono)', { max: 60 }) +
        campo('binance', 'Binance Pay / USDT (ID o dirección)', { max: 80 }) +
        campo('otros_pago', 'Otra indicación de pago', { max: 100 })) +
      seccion('impuestos', '🏛️ IGTF y apariencia',
        '<label class="check grande"><input type="checkbox" id="chk-igtf"' + (n.igtf_activo ? ' checked' : '') + '> Cobrar IGTF en pagos en divisas</label>' +
        '<p class="nota">Actívalo <b>solo si el SENIAT te notificó como Sujeto Pasivo Especial</b>. Si no lo eres, déjalo apagado: no debes cobrarlo. Consulta con tu contador.</p>' +
        '<div id="igtf-det"' + (n.igtf_activo ? '' : ' hidden') + '>' +
        '<label class="campo"><span>Alícuota (%)</span><input class="input" id="in-igtf-pct" inputmode="decimal" maxlength="5" value="' + esc(TC.ui.numInput(n.igtf_pct)) + '"></label>' +
        '<div class="etq">Métodos que causan IGTF</div><div class="checks">' + metodosIgtf + '</div></div>' +
        '<label class="campo"><span>Tema</span><select class="input" id="sel-tema"><option value="oscuro"' + (n.tema === 'oscuro' ? ' selected' : '') + '>Oscuro (ahorra batería)</option><option value="claro"' + (n.tema === 'claro' ? ' selected' : '') + '>Claro (para sol directo)</option></select></label>') +
      seccion('dual', '🏷️ Precio dual (descuento por pagar en divisa)',
        '<p class="nota">Si tus precios en bolívares siguen el dólar oficial y en divisa das un mejor precio, actívalo: CobraYa muestra los dos precios y aplica el descuento cuando el cliente paga en efectivo $, Zelle o USDT. Es tu decisión comercial; el descuento queda anotado en cada ticket.</p>' +
        '<label class="check grande"><input type="checkbox" id="chk-dual"' + (n.dual_activo ? ' checked' : '') + '> Activar precio dual</label>' +
        '<div id="dual-det"' + (n.dual_activo ? '' : ' hidden') + '><label class="campo"><span>Descuento por pagar en divisa (%)</span><input class="input" id="in-dual-pct" inputmode="decimal" maxlength="5" value="' + esc(TC.ui.numInput(n.dual_pct)) + '"></label></div>') +
      (TC.extras ? seccion('numeros', '📈 Mi negocio en números', TC.extras.htmlNumeros()) + seccion('cajeros', '👥 Cajeros (varios empleados)', TC.extras.htmlCajeros()) : '') +
      seccion('catalogo', '📦 Catálogo express (' + prods.length + ')',
        cat + '<button type="button" class="btn sec" data-act="nuevo-prod">+ Agregar producto</button>') +
      seccion('pedido', '🔗 Link de pedido para Instagram / WhatsApp',
        '<p class="nota">Genera un link con tu catálogo y precios en $ (con conversión a Bs en vivo). Tus clientes arman el pedido y te llega por WhatsApp. El link es una foto de tu catálogo de hoy: si cambias precios, genera uno nuevo.</p>' +
        '<button type="button" class="btn sec" data-act="gen-link"' + (prods.some(function (p) { return p.activo !== false; }) ? '' : ' disabled') + '>Generar mi link</button>') +
      (TC.nube && TC.nube.htmlNube() ? seccion('nube', '☁️ Copia en la nube', TC.nube.htmlNube()) : '') +
      seccion('respaldo', '💾 Respaldo de tus datos',
        '<p class="nota">Tus ventas viven <b>solo en este teléfono</b>. Descarga un respaldo cada semana y antes de cambiar de teléfono o borrar datos del navegador.</p>' +
        '<div class="grid2"><button type="button" class="btn sec" data-act="bk-bajar">⬇️ Descargar respaldo</button><button type="button" class="btn sec" data-act="bk-compartir">📤 Compartir respaldo</button>' +
        '<button type="button" class="btn sec" data-act="bk-subir">⬆️ Restaurar respaldo</button><button type="button" class="btn sec" data-act="csv">📄 Ventas a Excel (CSV)</button></div>' +
        '<input type="file" id="in-archivo" accept="application/json,.json" hidden>' +
        '<p class="nota">Espacio usado: ' + U.fmt(TC.store.usoBytes() / 1024, 0) + ' KB · ' + st.ventas.length + ' ventas guardadas.</p>' +
        '<button type="button" class="btn peligro" data-act="borrar-todo">Borrar todos los datos</button>') +
      (TC.plan && TC.plan.htmlPlan() ? seccion('plan', '💳 Mi plan', TC.plan.htmlPlan()) : '') +
      (TC.datos && TC.datos.htmlDatos() ? seccion('datos', '🔒 Mis datos (opcional)', TC.datos.htmlDatos()) : '') +
      (TC.auth && TC.auth.htmlCuenta() ? seccion('cuenta', '👤 Mi cuenta', TC.auth.htmlCuenta()) : '') +
      seccion('guia', '📖 Guía de uso', '<p class="nota">Aprende para qué sirve CobraYa y cómo usar Cobrar, Caja y Fiados.</p><button type="button" class="btn pri" data-act="guia">Ver la guía</button>') +
      seccion('acerca', 'ℹ️ Acerca de CobraYa',
        '<p class="nota">Versión ' + esc(TC.VERSION || '1.0.0') + ' · MKDdigital. Funciona sin internet; solo necesita conexión para actualizar la tasa.</p><p class="nota"><a class="link" href="terminos.html" target="_blank" rel="noopener">Términos de uso y privacidad ↗</a></p>' +
        '<p class="nota"><b>Aviso:</b> los tickets son comprobantes internos, <b>no son facturas fiscales</b>. Si tu actividad exige factura, emítela por los medios autorizados por el SENIAT. Las tasas provienen de fuentes públicas (DolarApi); verifica con el BCV ante cualquier duda.</p>' +
        '<p class="nota">Privacidad: las ventas, clientes y fiados de tu negocio se guardan únicamente en tu teléfono. Solo si tú lo autorizas en «Mis datos», se envía un resumen diario de totales (sin nombres de clientes). Solo los datos de tu cuenta (nombre, contacto y correo) se guardan en el servicio de cuentas.</p>' +
        '<div id="zona-instalar"></div>');
    var zi = $('#zona-instalar', cont);
    if (zi) zi.innerHTML = TC.app.htmlInstalar();
  }

  /* ---------- productos ---------- */

  function editarProducto(id) {
    var p = id ? TC.caja.productoPorId(id) : null;
    var sh = TC.ui.abrirSheet({
      titulo: p ? 'Editar producto' : 'Nuevo producto',
      html:
        '<label class="campo"><span>Nombre</span><input class="input" id="pe-nombre" maxlength="50" autocomplete="off" value="' + esc(p ? p.nombre : '') + '"></label>' +
        '<label class="campo"><span>Código de barras (opcional)</span><div class="fp-in"><input class="input" id="pe-codigo" inputmode="numeric" maxlength="40" autocomplete="off" placeholder="Escanéalo o escríbelo" value="' + esc(p && p.codigo ? p.codigo : '') + '"><button type="button" class="btn sec" data-escanear>📷 Escanear</button></div></label>' +
        '<div class="grid2"><label class="campo"><span>Precio en $</span><input class="input" id="pe-precio" inputmode="decimal" placeholder="0,00" value="' + esc(p ? TC.ui.numInput(p.precio_usd) : '') + '"></label>' +
        '<label class="campo"><span>Costo en $ (para ganancia)</span><input class="input" id="pe-costo" inputmode="decimal" placeholder="opcional" value="' + esc(p && p.costo_usd != null ? TC.ui.numInput(p.costo_usd) : '') + '"></label></div>' +
        '<label class="check"><input type="checkbox" id="pe-ctl"' + (p && p.controla_stock ? ' checked' : '') + '> Controlar inventario</label>' +
        '<label class="campo" id="pe-stock-w"' + (p && p.controla_stock ? '' : ' hidden') + '><span>Existencia actual</span><input class="input" id="pe-stock" inputmode="decimal" value="' + esc(p ? TC.ui.numInput(p.stock || 0) : '') + '"></label>' +
        '<label class="campo" id="pe-min-w"' + (p && p.controla_stock ? '' : ' hidden') + '><span>Avisarme cuando queden (o menos)</span><input class="input" id="pe-min" inputmode="decimal" placeholder="2" value="' + esc(p && p.stock_min != null ? TC.ui.numInput(p.stock_min) : '') + '"></label>' +
        '<label class="check"><input type="checkbox" id="pe-act"' + (!p || p.activo !== false ? ' checked' : '') + '> Visible en el catálogo de Cobrar</label>' +
        '<button type="button" class="btn pri grande" data-guardar>Guardar</button>' +
        (p ? '<button type="button" class="btn peligro" data-borrar>Eliminar producto</button>' : '')
    });
    var el = sh.el;
    el.addEventListener('change', function (e) {
      if (e.target.id === 'pe-ctl') { $('#pe-stock-w', el).hidden = !e.target.checked; $('#pe-min-w', el).hidden = !e.target.checked; }
    });
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-escanear]')) return TC.mej.abrirEscaner('asignar', function (c) { $('#pe-codigo', el).value = c; });
      if (e.target.closest('[data-guardar]')) {
        var nombre = $('#pe-nombre', el).value.trim();
        var precio = U.round2(U.parseNum($('#pe-precio', el).value));
        var costoTxt = $('#pe-costo', el).value.trim();
        if (!nombre) return U.toast('Escribe el nombre', 'error');
        if (!(precio > 0)) return U.toast('El precio debe ser mayor a 0', 'error');
        var cod = TC.mej.limpiarCodigo($('#pe-codigo', el).value);
        var otro = cod ? TC.mej.codigoEnUso(cod, p ? p.id : null) : null;
        if (otro) return U.toast('Ese código ya es de «' + otro.nombre + '»', 'error');
        var datos = {
          codigo: cod,
          nombre: nombre,
          precio_usd: precio,
          costo_usd: costoTxt === '' ? null : U.round2(U.parseNum(costoTxt)),
          controla_stock: $('#pe-ctl', el).checked,
          stock_min: $('#pe-ctl', el).checked && $('#pe-min', el).value.trim() !== '' ? U.parseNum($('#pe-min', el).value) : null,
          stock: $('#pe-ctl', el).checked ? U.parseNum($('#pe-stock', el).value) : p ? p.stock || 0 : 0,
          activo: $('#pe-act', el).checked
        };
        if (p) Object.assign(p, datos);
        else S().productos.push(Object.assign({ id: U.uid(), creado: new Date().toISOString() }, datos));
        TC.store.commit('productos');
        sh.cerrar();
        U.toast('Producto guardado ✔');
        render();
      } else if (e.target.closest('[data-borrar]')) {
        TC.ui.confirmar({ titulo: 'Eliminar producto', mensaje: 'Las ventas ya registradas no se alteran.', ok: 'Eliminar', peligro: true }).then(function (si) {
          if (!si) return;
          S().productos = S().productos.filter(function (x) { return x.id !== p.id; });
          TC.store.commit('productos');
          sh.cerrar();
          render();
        });
      }
    });
    if (!p) setTimeout(function () { $('#pe-nombre', el).focus(); }, 50);
  }

  /* ---------- link de pedido ---------- */

  function generarLink() {
    var n = S().negocio;
    var payload = {
      v: 1,
      n: n.nombre,
      w: U.normTel(n.whatsapp, n.pais_cc),
      p: S().productos.filter(function (p) { return p.activo !== false; }).map(function (p) { return [p.nombre, p.precio_usd]; })
    };
    var url = new URL('pedido.html', location.href);
    url.hash = U.b64urlEncode(JSON.stringify(payload));
    var link = url.href;
    var msg = '🛍️ Haz tu pedido de ' + n.nombre + ' aquí: ' + link;
    var sh = TC.ui.abrirSheet({
      titulo: 'Tu link de pedido',
      html:
        (payload.w ? '' : '<p class="texto ambar-t">Agrega tu WhatsApp en “Datos del negocio”: sin él los pedidos no llegan a ti.</p>') +
        '<textarea class="input" id="lk-txt" rows="4" readonly>' + esc(link) + '</textarea>' +
        '<div class="acciones"><button type="button" class="btn sec" data-copiar>📋 Copiar link</button>' + TC.ui.btnWhatsApp(U.waLink('', msg), 'Compartir') + '</div>' +
        '<a class="btn sec" href="' + esc(link) + '" target="_blank" rel="noopener">👁️ Ver cómo lo ve el cliente</a>' +
        '<p class="nota">Pégalo en la biografía de Instagram (puedes acortarlo con bit.ly) o envíalo por WhatsApp. No incluye tus costos.</p>'
    });
    sh.el.addEventListener('click', function (e) {
      if (e.target.closest('[data-copiar]')) U.copiarTexto(link).then(function (ok) { U.toast(ok ? 'Link copiado' : 'No se pudo copiar', ok ? '' : 'error'); });
    });
  }

  /* ---------- respaldo ---------- */

  function nombreRespaldo() {
    return 'cobraya-respaldo-' + U.diaKey() + '.json';
  }
  function bajarRespaldo() {
    U.descargar(nombreRespaldo(), 'application/json', JSON.stringify(TC.store.exportar()));
    U.toast('Respaldo descargado');
  }
  function compartirRespaldo() {
    var archivo;
    try {
      archivo = new File([JSON.stringify(TC.store.exportar())], nombreRespaldo(), { type: 'application/json' });
    } catch (e) {
      return bajarRespaldo();
    }
    if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
      navigator.share({ files: [archivo], title: 'Respaldo CobraYa' }).catch(function () {});
    } else bajarRespaldo();
  }
  function restaurar(texto) {
    var obj;
    try {
      obj = JSON.parse(texto);
    } catch (e) {
      return U.toast('El archivo no es un respaldo válido', 'error');
    }
    TC.ui.confirmar({ titulo: 'Restaurar respaldo', mensaje: 'Esto REEMPLAZA todos los datos actuales de este teléfono por los del archivo. ¿Continuar?', ok: 'Sí, restaurar', peligro: true }).then(function (si) {
      if (!si) return;
      var r = TC.store.importar(obj);
      if (!r.ok) return U.toast(r.error, 'error');
      U.toast('Respaldo restaurado ✔');
      TC.app.recargarTodo();
    });
  }

  /* ---------- eventos ---------- */

  function onInput(e) {
    var t = e.target;
    var k = t.getAttribute && t.getAttribute('data-neg');
    if (k) {
      S().negocio[k] = t.value;
      TC.store.commit('negocio');
    } else if (t.id === 'in-dual-pct') {
      var dv = U.parseNum(t.value);
      S().negocio.dual_pct = dv >= 0 && dv < 100 ? dv : 10;
      TC.store.commit('negocio');
    } else if (t.id === 'in-igtf-pct') {
      var v = U.parseNum(t.value);
      S().negocio.igtf_pct = v >= 0 && v <= 100 ? v : 3;
      TC.store.commit('negocio');
    }
  }

  function onChange(e) {
    var t = e.target;
    if (TC.datos && TC.datos.alCambiar(e, cont)) return;
    if (TC.nube && TC.nube.alCambiar(e)) return;
    if (t.id === 'chk-dual') {
      S().negocio.dual_activo = t.checked;
      $('#dual-det', cont).hidden = !t.checked;
      TC.store.commit('negocio');
    } else if (t.id === 'chk-igtf') {
      S().negocio.igtf_activo = t.checked;
      $('#igtf-det', cont).hidden = !t.checked;
      TC.store.commit('negocio');
    } else if (t.getAttribute && t.getAttribute('data-igtf-m')) {
      var m = t.getAttribute('data-igtf-m');
      var set = S().negocio.igtf_metodos.filter(function (x) { return x !== m; });
      if (t.checked) set.push(m);
      S().negocio.igtf_metodos = set;
      TC.store.commit('negocio');
    } else if (t.id === 'sel-tema') {
      S().negocio.tema = t.value;
      TC.store.commit('negocio');
      TC.app.aplicarTema();
    } else if (t.id === 'in-archivo') {
      var f = t.files && t.files[0];
      if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { restaurar(String(rd.result)); t.value = ''; };
      rd.readAsText(f);
    } else if (t.getAttribute && t.getAttribute('data-neg') === 'nombre') {
      TC.app.refrescarInsignias();
    }
  }

  function onClick(e) {
    if (TC.nube && TC.nube.alClick(e, cont)) return;
    var d = e.target.closest('summary');
    if (d) {
      var det = d.parentNode;
      // El estado abierto se recuerda para no perderlo al re-renderizar.
      setTimeout(function () { abiertas[det.getAttribute('data-sec')] = det.open; }, 0);
      return;
    }
    var b = e.target.closest('[data-prod-edit]');
    if (b) return editarProducto(b.getAttribute('data-prod-edit'));
    b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'nuevo-prod') editarProducto(null);
    else if (a === 'gen-link') generarLink();
    else if (a === 'bk-bajar') bajarRespaldo();
    else if (a === 'bk-compartir') compartirRespaldo();
    else if (a === 'bk-subir') $('#in-archivo', cont).click();
    else if (a === 'csv') {
      U.descargar('cobraya-ventas-' + U.diaKey() + '.csv', 'text/csv;charset=utf-8', TC.caja.csvVentas());
      U.toast('CSV descargado');
    } else if (a === 'borrar-todo') {
      TC.ui.confirmar({ titulo: 'Borrar todo', mensaje: 'Se eliminarán ventas, clientes, productos y configuración de ESTE teléfono. No se puede deshacer. Descarga un respaldo antes.', pedirTexto: 'BORRAR', ok: 'Borrar todo', peligro: true }).then(function (si) {
        if (!si) return;
        TC.store.borrarTodo();
        U.toast('Datos borrados');
        TC.app.recargarTodo();
      });
    } else if (a === 'plan-ver') {
      TC.plan.refrescar().then(function () {
        TC.plan.revisar();
        render();
      });
    } else if (a === 'guia') TC.guia.abrir(0);
    else if (a === 'salir') TC.auth.salirConfirmado();
    else if (a === 'instalar') TC.app.instalar();
  }

  TC.views = TC.views || {};
  TC.views.negocio = { montar: montar, actualizar: function () {}, onClick: onClick, onInput: onInput, onChange: onChange };
})();
