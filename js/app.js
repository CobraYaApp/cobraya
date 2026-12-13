/* CobraYa — app.js
 * Arranque, barra de tasa, navegación por pestañas, instalación PWA y service worker.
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

  TC.VERSION = '1.13.0';

  var TABS = ['cobrar', 'caja', 'fiados', 'negocio'];
  var tab = 'cobrar';
  var instalador = null;
  var ultimaConsulta = 0;

  function S() {
    return TC.store.data;
  }

  /* ---------- tema ---------- */

  function aplicarTema() {
    var claro = S().negocio.tema === 'claro';
    document.documentElement.setAttribute('data-tema', claro ? 'claro' : 'oscuro');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', claro ? '#F3F4F6' : '#0B0F19');
  }

  /* ---------- barra de tasa ---------- */

  function renderBar() {
    var bar = $('#tasa-bar');
    var t = TC.tasa.actual();
    var f = S().negocio.fuente_tasa;
    var sub;
    var claseSub = '';
    if (!(t.valor > 0)) {
      sub = f === 'manual' ? 'Escribe la tasa del día' : 'Sin tasa guardada. Conéctate una vez o usa la tasa manual.';
      claseSub = 'ambar';
    } else if (f === 'manual') {
      sub = 'Tasa escrita por ti';
    } else {
      var vig = TC.tasa.fechaVigencia(t.fecha_api);
      sub = (vig ? 'Tasa del ' + vig + ' · ' : '') + 'consultada ' + U.hace(t.obtenido);
      if (t.obsoleta) {
        sub = '⚠ ' + sub + ' — verifica la tasa';
        claseSub = 'ambar';
      }
    }
    var pend = ['bcv', 'paralelo']
      .filter(function (k) {
        return S().tasas[k] && S().tasas[k].pendiente;
      })
      .map(function (k) {
        return TC.tasa.FUENTES[k].etiqueta;
      });
    var offline = root.navigator && navigator.onLine === false;

    bar.innerHTML =
      '<div class="tb-fila"><div class="seg" role="group" aria-label="Fuente de la tasa">' +
      ['bcv', 'paralelo', 'manual']
        .map(function (k) {
          var et = k === 'bcv' ? 'BCV' : k === 'paralelo' ? 'Paralelo' : 'Manual';
          return '<button type="button" data-fuente="' + k + '" class="' + (f === k ? 'on' : '') + '" aria-pressed="' + (f === k) + '">' + et + '</button>';
        })
        .join('') +
      '</div><button type="button" class="btn mini" data-act="refrescar-tasa" id="btn-refrescar" aria-label="Actualizar tasa">↻</button></div>' +
      '<button type="button" class="tb-valor" data-act="editar-tasa" aria-label="Ver o cambiar la tasa"><span>Bs</span><b>' + (t.valor > 0 ? U.fmt(t.valor, 4) : '—') + '</b><span>por $1</span></button>' +
      '<div class="tb-sub ' + claseSub + '">' + esc(sub) + (offline ? ' · <span class="offline">sin conexión</span>' : '') + '</div>' +
      (pend.length ? '<button type="button" class="tb-alerta" data-act="editar-tasa">⚠ La tasa ' + esc(pend.join(' y ')) + ' cambió mucho. Toca para revisar.</button>' : '');
  }

  function alCambiarTasa() {
    renderBar();
    var v = TC.views[tab];
    if (v && (tab === 'cobrar' || tab === 'fiados')) v.actualizar();
  }

  function refrescarTasa(manual) {
    if (root.navigator && navigator.onLine === false && !manual) {
      renderBar();
      return Promise.resolve();
    }
    var b = $('#btn-refrescar');
    if (b) b.classList.add('girando');
    ultimaConsulta = Date.now();
    return TC.tasa.refrescar().then(function (r) {
      alCambiarTasa();
      if (manual) {
        if (r.ok.length) U.toast('Tasa actualizada ✔');
        else if (r.sospechosa.length) U.toast('La tasa cambió mucho: revísala', 'error');
        else U.toast('No se pudo actualizar. Usa la tasa guardada o escribe una manual.', 'error');
      }
    });
  }

  function abrirSheetTasa() {
    var st = S();
    var t = TC.tasa.actual();
    function linea(k) {
      var x = st.tasas[k];
      var et = TC.tasa.FUENTES[k].etiqueta;
      if (!x) return '<div class="fila-simple"><div><b>' + et + '</b><small>Sin datos todavía</small></div><b>—</b></div>';
      var vig = TC.tasa.fechaVigencia(x.fecha_api);
      return (
        '<div class="fila-simple"><div><b>' + et + '</b><small>' + (vig ? 'del ' + vig + ' · ' : '') + 'consultada ' + U.hace(x.obtenido) + '</small></div><b>' + U.fmt(x.valor, 4) + '</b></div>' +
        (x.pendiente
          ? '<div class="alerta-int">La fuente reporta <b>' + U.fmt(x.pendiente.valor, 4) + '</b> (cambio de ' + U.fmt(((x.pendiente.valor / x.valor) - 1) * 100, 1) + '%). ¿Es correcto? <button type="button" class="btn mini" data-aceptar="' + k + '">Sí, usar</button> <button type="button" class="btn mini sec" data-ignorar="' + k + '">Ignorar</button></div>'
          : '')
      );
    }
    var sh = TC.ui.abrirSheet({
      titulo: 'Tasa del día',
      html:
        '<p class="nota">Cada venta guarda la tasa con la que se hizo. Las deudas (fiados) siempre quedan en dólares.</p>' +
        linea('bcv') + linea('paralelo') +
        '<div class="etq">Tasa manual de emergencia</div>' +
        '<div class="fp-in"><input class="input" id="in-tasa-manual" inputmode="decimal" placeholder="Ej: 940,50" value="' + esc(TC.ui.numInput(st.negocio.tasa_manual || '')) + '"><button type="button" class="btn pri" data-usar-manual>Usar</button></div>' +
        '<button type="button" class="btn sec" data-refrescar>↻ Actualizar ahora</button>'
    });
    void t;
    sh.el.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-aceptar]'))) {
        TC.tasa.aceptarPendiente(b.getAttribute('data-aceptar'));
        sh.cerrar();
        alCambiarTasa();
        U.toast('Tasa actualizada ✔');
      } else if ((b = e.target.closest('[data-ignorar]'))) {
        var x = S().tasas[b.getAttribute('data-ignorar')];
        if (x) delete x.pendiente;
        TC.store.commit('tasas');
        sh.cerrar();
        alCambiarTasa();
      } else if (e.target.closest('[data-usar-manual]')) {
        var v = U.parseNum($('#in-tasa-manual', sh.el).value);
        if (!(v > 0)) return U.toast('Escribe una tasa mayor a 0', 'error');
        S().negocio.tasa_manual = v;
        S().negocio.fuente_tasa = 'manual';
        TC.store.commit('negocio');
        sh.cerrar();
        alCambiarTasa();
        U.toast('Usando tasa manual ✔');
      } else if (e.target.closest('[data-refrescar]')) {
        refrescarTasa(true).then(function () {
          sh.cerrar();
          abrirSheetTasa();
        });
      }
    });
  }

  function onBarClick(e) {
    var b = e.target.closest('[data-fuente]');
    if (b) {
      var k = b.getAttribute('data-fuente');
      if (k === 'manual' && !(Number(S().negocio.tasa_manual) > 0)) return abrirSheetTasa();
      S().negocio.fuente_tasa = k;
      TC.store.commit('negocio');
      return alCambiarTasa();
    }
    b = e.target.closest('[data-act]');
    if (!b) return;
    var a = b.getAttribute('data-act');
    if (a === 'refrescar-tasa') refrescarTasa(true);
    else if (a === 'editar-tasa') abrirSheetTasa();
  }

  /* ---------- navegación ---------- */

  function refrescarInsignias() {
    var n = TC.fiados.deudores().length;
    var b = $('#badge-fiados');
    if (b) {
      b.hidden = n === 0;
      b.textContent = n;
    }
  }

  function ir(nombre) {
    if (TABS.indexOf(nombre) < 0) nombre = 'cobrar';
    if (nombre === 'caja' && tab !== 'caja') TC.views.caja.reset();
    tab = nombre;
    TC.ui.$$('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === nombre;
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    try {
      if (location.protocol !== 'file:') history.replaceState(null, '', '#' + nombre);
    } catch (e) {}
    var v = $('#vista');
    v.setAttribute('data-vista', nombre);
    TC.views[nombre].montar(v);
    // Animación de entrada solo al cambiar de pestaña (no en cada recarga interna).
    v.classList.remove('entra');
    void v.offsetWidth;
    v.classList.add('entra');
    window.scrollTo(0, 0);
    refrescarInsignias();
  }

  function recargarTodo() {
    aplicarTema();
    TC.ui.actualizarListas();
    renderBar();
    TC.views.caja.reset();
    ir(tab);
  }

  /* ---------- instalación PWA ---------- */

  function instalada() {
    return (root.matchMedia && matchMedia('(display-mode: standalone)').matches) || root.navigator.standalone === true;
  }
  function htmlInstalar() {
    if (instalada()) return '<p class="nota">✅ App instalada en tu pantalla de inicio.</p>';
    if (instalador) return '<button type="button" class="btn pri" data-act="instalar">📲 Instalar CobraYa en mi teléfono</button>';
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    return '<p class="nota">📲 Para instalarla: ' + (ios ? 'en Safari toca Compartir → “Añadir a pantalla de inicio”.' : 'abre el menú ⋮ del navegador → “Instalar app” o “Añadir a pantalla de inicio”.') + '</p>';
  }
  function instalar() {
    if (!instalador) return;
    instalador.prompt();
    instalador.userChoice.then(function () {
      instalador = null;
      if (tab === 'negocio') ir('negocio');
    });
  }

  root.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    instalador = e;
    if (tab === 'negocio') {
      var z = $('#zona-instalar');
      if (z) z.innerHTML = htmlInstalar();
    }
  });

  /* ---------- service worker ---------- */

  function registrarSW() {
    if (!('serviceWorker' in navigator) || (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1')) return;
    var habiaControlador = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(function () {});
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (habiaControlador) U.toast('Nueva versión lista. Se aplicará al reabrir la app.');
      habiaControlador = true;
    });
  }

  /* ---------- términos y datos: aceptación obligatoria (se guarda versión y fecha) ---------- */
  var CFG_APP = window.APP_CONFIG || {};
  var TERMINOS_V = CFG_APP.terminosV || '1.1';
  var KEY_TERMINOS = CFG_APP.terminosKey || 'cobraya-terminos';

  function terminosAceptados() {
    try {
      var t = JSON.parse(localStorage.getItem(KEY_TERMINOS) || 'null');
      return !!t && t.v === TERMINOS_V;
    } catch (e) {
      return false;
    }
  }

  function pedirTerminos() {
    if (terminosAceptados()) {
      if (TC.guia) TC.guia.primeraVez();
      return;
    }
    var ok = false;
    var sh = TC.ui.abrirSheet({
      titulo: 'Antes de empezar',
      cerrable: false,
      html:
        '<p class="texto">Para usar CobraYa necesitas aceptar los términos de uso y la política de privacidad.</p>' +
        '<ul class="nota"><li>Tus ventas, clientes y fiados se guardan <b>solo en tu teléfono</b>.</li><li>No vendemos tus datos ni usamos anuncios.</li><li>Debes descargar un respaldo cada semana: sin respaldo, un cambio de teléfono borra tu información.</li></ul>' +
        '<p><a class="link" href="terminos.html" target="_blank" rel="noopener">Leer términos y privacidad ↗</a></p>' +
        '<label class="check grande"><input type="checkbox" id="chk-terminos"> <span>He leído y acepto los términos de uso y la política de privacidad.</span></label>' +
        '<button type="button" class="btn pri grande" id="btn-terminos" disabled>Aceptar y continuar</button>'
    });
    // No se puede cerrar sin aceptar (ni con la X ni con Escape).
    var realCerrar = sh.cerrar;
    sh.cerrar = function () {
      if (ok) realCerrar();
    };
    var x = sh.fondo.querySelector('[data-cerrar]');
    if (x) x.hidden = true;
    var chk = sh.el.querySelector('#chk-terminos');
    var btn = sh.el.querySelector('#btn-terminos');
    chk.addEventListener('change', function () {
      btn.disabled = !chk.checked;
    });
    btn.addEventListener('click', function () {
      if (!chk.checked) return;
      try {
        localStorage.setItem(KEY_TERMINOS, JSON.stringify({ v: TERMINOS_V, fecha: new Date().toISOString() }));
      } catch (e) {}
      ok = true;
      realCerrar();
      if (TC.guia) TC.guia.primeraVez();
    });
  }

  /* ---------- arranque ---------- */

  function init() {
    TC.store.onError = function () {
      U.toast('No se pudo guardar: el teléfono no tiene espacio. Descarga un respaldo y libera memoria.', 'error');
    };
    TC.store.init();
    TC.store.avisos.forEach(function (a) {
      U.toast(a, 'error');
    });
    aplicarTema();
    TC.ui.actualizarListas();
    renderBar();

    $('#tasa-bar').addEventListener('click', onBarClick);
    $('#tabs').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (b) ir(b.getAttribute('data-tab'));
    });
    var v = $('#vista');
    v.addEventListener('click', function (e) {
      var vista = TC.views[tab];
      if (vista && vista.onClick) vista.onClick(e);
    });
    v.addEventListener('input', function (e) {
      var vista = TC.views[tab];
      if (vista && vista.onInput) vista.onInput(e);
    });
    v.addEventListener('change', function (e) {
      var vista = TC.views[tab];
      if (vista && vista.onChange) vista.onChange(e);
    });

    var inicial = (location.hash || '').replace('#', '');
    ir(TABS.indexOf(inicial) >= 0 ? inicial : 'cobrar');

    root.addEventListener('online', function () {
      refrescarTasa(false);
      renderBar();
    });
    root.addEventListener('offline', renderBar);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') {
        renderBar();
        if (Date.now() - ultimaConsulta > 30 * 60 * 1000) refrescarTasa(false);
      }
    });
    setInterval(renderBar, 60 * 1000);

    refrescarTasa(false);
    registrarSW();
    pedirTerminos();
    if (TC.uso) TC.uso.iniciar();
    if (TC.datos) {
      TC.datos.iniciar();
      if (TC.nube) TC.nube.iniciar();
      setTimeout(TC.datos.primeraVez, 2500);
    }
  }

  TC.app = {
    ir: ir,
    aplicarTema: aplicarTema,
    refrescarInsignias: refrescarInsignias,
    recargarTodo: recargarTodo,
    htmlInstalar: htmlInstalar,
    instalar: instalar,
    renderBar: renderBar
  };

  // Con cuentas configuradas, primero se exige registro/ingreso; si no, la app arranca como siempre.
  function arrancar() {
    if (TC.auth) TC.auth.requerir(function () {
      if (TC.plan) TC.plan.verificar(init);
      else init();
    });
    else init();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
  else arrancar();
})();
