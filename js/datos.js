/* Mis datos (opcional): resumen diario con TOTALES, solo si el usuario lo autoriza.
 * Qué sale del teléfono (y solo con permiso): por día, cantidad de ventas, total vendido en US$, fiado nuevo, abonos y deuda pendiente.
 * Qué NO sale nunca: nombres, teléfonos ni cédulas de clientes, productos, notas, ni el detalle de cada venta.
 * Dos permisos separados y revocables: (1) compartir el resumen, (2) que aliados financieros puedan contactarlo.
 * Retirar el permiso borra del servidor lo ya enviado. Sin internet o sin cuenta, la app funciona igual (no se envía nada).
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var CFG = root.APP_CONFIG || {};
  var APP = CFG.app || 'app';
  var VER = String(CFG.terminosV || '');
  var KL = APP + '-datos';
  var KVISTO = APP + '-datos-visto';
  var MAX_DIAS = 60;
  var enCurso = false;

  function esc(s) {
    return U.esc(s);
  }
  function activo() {
    return !!(TC.auth && TC.auth.configurado() && TC.auth.sesion());
  }
  function r2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  /* ---------- estado local (espejo de lo que dice el servidor) ---------- */
  function leer() {
    try {
      var c = JSON.parse(localStorage.getItem(KL) || 'null');
      var s = TC.auth && TC.auth.sesion();
      return c && s && c.uid === s.user.id ? c : { uid: s ? s.user.id : '', compartir: false, ofertas: false, decidido: false, enviado: '', version: '' };
    } catch (e) {
      return { uid: '', compartir: false, ofertas: false, decidido: false, enviado: '', version: '' };
    }
  }
  function guardar(c) {
    try {
      localStorage.setItem(KL, JSON.stringify(c));
    } catch (e) {}
  }

  /* ---------- cálculo: SOLO totales por día ---------- */
  function calcular() {
    var D = TC.store.data;
    var hoy = U.diaKey();
    var corte = U.diaKey(new Date(Date.now() - (MAX_DIAS - 1) * 864e5));
    var por = {};
    function fila(d) {
      return por[d] || (por[d] = { dia: d, ventas_n: 0, ventas_usd: 0, fiado_nuevo_usd: 0, abonos_n: 0, abonos_usd: 0 });
    }
    (D.ventas || []).forEach(function (v) {
      if (!v || v.estado === 'anulada' || !v.dia || v.dia < corte) return;
      var f = fila(v.dia);
      f.ventas_n += 1;
      f.ventas_usd += Number(v.subtotal_usd) || 0;
      if (v.estado === 'fiada') f.fiado_nuevo_usd += Number(v.fiado_inicial_usd) || 0;
    });
    (D.abonos || []).forEach(function (a) {
      if (!a || a.estado === 'anulado' || !a.dia || a.dia < corte) return;
      var f = fila(a.dia);
      f.abonos_n += 1;
      f.abonos_usd += Number(a.aplicado_usd) || 0;
    });
    var t = fila(hoy);
    var deu = TC.fiados.deudores();
    t.fiado_pendiente_usd = r2(
      deu.reduce(function (a, d) {
        return a + d.saldoUsd;
      }, 0)
    );
    t.clientes_deuda = deu.length;
    return Object.keys(por)
      .sort()
      .map(function (k) {
        var f = por[k];
        f.ventas_usd = r2(f.ventas_usd);
        f.fiado_nuevo_usd = r2(f.fiado_nuevo_usd);
        f.abonos_usd = r2(f.abonos_usd);
        return f;
      })
      .slice(-MAX_DIAS);
  }

  /* ---------- llamadas al servidor ---------- */
  function rpc(nombre, cuerpo) {
    return TC.auth.tokenValido().then(function (tk) {
      if (!tk) return { red: true };
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (ctl) ctl.abort();
      }, 10000);
      return fetch(String(CFG.supabaseUrl).replace(/\/+$/, '') + '/rest/v1/rpc/' + nombre, {
        method: 'POST',
        headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: ctl ? ctl.signal : undefined
      })
        .then(function (r) {
          clearTimeout(t);
          return r.json().then(
            function (j) {
              return r.ok ? { ok: true, j: j } : { error: true, status: r.status };
            },
            function () {
              return r.ok ? { ok: true, j: null } : { error: true, status: r.status };
            }
          );
        })
        .catch(function () {
          clearTimeout(t);
          return { red: true };
        });
    });
  }

  function fijar(compartir, ofertas) {
    if (!activo()) return Promise.resolve({ red: true });
    return rpc('fijar_consentimiento', { p_producto: APP, p_compartir: !!compartir, p_ofertas: !!ofertas && !!compartir, p_version: VER }).then(function (r) {
      if (r.ok) {
        var c = leer();
        c.compartir = !!compartir;
        c.ofertas = !!ofertas && !!compartir;
        c.decidido = true;
        c.version = VER;
        if (!compartir) c.enviado = '';
        guardar(c);
        if (compartir) {
          sync(true);
          if (TC.uso) TC.uso.sync(true);
        }
      }
      return r;
    });
  }

  // Envía el resumen (como máximo una vez al día y solo con permiso). Silencioso: nunca molesta ni bloquea.
  function sync(forzar) {
    if (enCurso || !activo()) return Promise.resolve({ omitido: true });
    var c = leer();
    if (!c.compartir) return Promise.resolve({ omitido: true });
    var hoy = U.diaKey();
    if (!forzar && c.enviado === hoy) return Promise.resolve({ omitido: true });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve({ red: true });
    enCurso = true;
    var filas;
    try {
      filas = calcular();
    } catch (e) {
      enCurso = false;
      return Promise.resolve({ error: true });
    }
    return rpc('enviar_resumenes', { p_producto: APP, p_filas: filas }).then(function (r) {
      enCurso = false;
      if (r.ok) {
        var c2 = leer();
        c2.enviado = hoy;
        guardar(c2);
      }
      return r;
    });
  }

  // Al abrir la app: confirma con el servidor lo que el usuario tiene decidido y envía el resumen del día.
  function iniciar() {
    if (!activo()) return;
    rpc('mi_consentimiento', { p_producto: APP }).then(function (r) {
      if (!r.ok || !r.j) return;
      var c = leer();
      c.compartir = !!r.j.compartir_datos;
      c.ofertas = !!r.j.ofertas;
      c.decidido = !!r.j.decidido;
      c.version = String(r.j.version || '');
      if (!c.compartir) c.enviado = '';
      guardar(c);
      if (c.compartir) {
        sync(false);
        if (TC.uso) TC.uso.sync(false);
      }
    });
  }

  /* ---------- pantalla en Mi Negocio ---------- */
  function htmlDatos() {
    if (!activo()) return '';
    var c = leer();
    return (
      '<p class="nota">Es <b>opcional</b>. Si quieres, CobraYa puede enviar un resumen diario con <b>solo totales</b> (cuántas ventas, cuánto vendiste en US$, fiado y abonos) y <b>cuántas veces usas cada función</b> (por ejemplo, cuántas veces cobras), para mejorar la app. ' +
      '<b>Nunca</b> se envían nombres ni teléfonos de tus clientes, ni tus productos. Sirve para que, con el tiempo, puedas acceder a ofertas y servicios financieros hechos para tu negocio.</p>' +
      '<label class="check grande"><input type="checkbox" id="chk-dat-comp"' + (c.compartir ? ' checked' : '') + '> <span>Compartir mi resumen diario</span></label>' +
      '<label class="check grande"><input type="checkbox" id="chk-dat-ofe"' + (c.ofertas ? ' checked' : '') + (c.compartir ? '' : ' disabled') + '> <span>Permitir que aliados financieros (bancos, microcréditos, seguros) me contacten con ofertas</span></label>' +
      '<p class="nota">Puedes cambiar de opinión cuando quieras. Al quitar el primer permiso, <b>se borra</b> lo ya enviado. No manejamos tu dinero ni vendemos tus datos.</p>' +
      '<div class="msg" id="dat-msg" role="status" aria-live="polite"></div>'
    );
  }
  function aviso(txt, mal) {
    var m = document.getElementById('dat-msg');
    if (m) {
      m.textContent = txt;
      m.className = 'msg' + (mal ? ' mal' : '');
    }
  }
  function alCambiar(e, cont) {
    var id = e.target && e.target.id;
    if (id !== 'chk-dat-comp' && id !== 'chk-dat-ofe') return false;
    var comp = cont.querySelector('#chk-dat-comp');
    var ofe = cont.querySelector('#chk-dat-ofe');
    if (id === 'chk-dat-comp' && !comp.checked) ofe.checked = false;
    ofe.disabled = !comp.checked;
    aviso('Guardando…');
    fijar(comp.checked, ofe.checked).then(function (r) {
      if (r.ok) aviso(comp.checked ? 'Listo. Tu resumen se enviará una vez al día.' : 'Listo. No se comparte nada y lo enviado se borró.');
      else {
        var c = leer();
        comp.checked = c.compartir;
        ofe.checked = c.ofertas;
        ofe.disabled = !c.compartir;
        aviso(r.red ? 'Sin conexión: no se guardó el cambio. Inténtalo con internet.' : 'No se pudo guardar. Inténtalo de nuevo.', true);
      }
    });
    return true;
  }

  /* ---------- aviso de cambio: ahora también se cuenta el uso de funciones (neutral) ---------- */
  function versionOk(v) {
    return !!TC.uso && TC.uso.versionOk(v);
  }
  function actualizar() {
    var KV = KVISTO + '-' + VER;
    try {
      if (localStorage.getItem(KV)) return false;
    } catch (e) {
      return false;
    }
    var c = leer();
    if (!c.decidido || !c.compartir || versionOk(c.version)) return false;
    if (document.querySelector('.sheet-fondo, .auth')) return false;
    var sh = TC.ui.abrirSheet({
      titulo: 'Cambio en "Mis datos"',
      cerrable: false,
      html:
        '<p class="texto">Tú ya compartes un resumen de totales. Ahora, además, CobraYa contaría <b>cuántas veces usas cada función</b> (por ejemplo, cuántas veces cobras o abres Fiados) para saber qué mejorar.</p>' +
        '<p class="nota">Solo se envía el nombre de la función y cuántas veces. <b>Nunca</b> nombres, teléfonos, productos ni montos. Puedes quitarlo cuando quieras en <b>Mi Negocio → Mis datos</b>. Si prefieres no aceptar este cambio, dejaremos de recibir tu resumen y <b>se borra lo ya enviado</b>.</p>' +
        '<div class="grid2"><button type="button" class="btn sec grande" id="dat-act-no">No compartir nada</button><button type="button" class="btn sec grande" id="dat-act-si">Aceptar el cambio</button></div>'
    });
    var x = sh.fondo && sh.fondo.querySelector('[data-cerrar]');
    if (x) x.hidden = true;
    function fin(acepta) {
      try {
        localStorage.setItem(KV, '1');
      } catch (e) {}
      sh.cerrar();
      fijar(acepta, acepta ? c.ofertas : false);
    }
    sh.el.querySelector('#dat-act-no').addEventListener('click', function () {
      fin(false);
    });
    sh.el.querySelector('#dat-act-si').addEventListener('click', function () {
      fin(true);
    });
    return true;
  }

  /* ---------- pregunta única (neutral: Sí y No pesan igual) ---------- */
  function primeraVez() {
    if (!activo()) return;
    if (actualizar()) return;
    try {
      if (localStorage.getItem(KVISTO) || !localStorage.getItem(APP + '-guia')) return;
    } catch (e) {
      return;
    }
    var c = leer();
    if (c.decidido) return;
    if (document.querySelector('.sheet-fondo, .auth')) return; // no encimar otra pantalla: se pregunta en la próxima apertura
    var sh = TC.ui.abrirSheet({
      titulo: '¿Compartir un resumen de tu negocio?',
      cerrable: false,
      html:
        '<p class="texto">CobraYa puede enviar cada día un resumen con <b>solo totales</b>: cuántas ventas hiciste, cuánto vendiste en US$, y fiados y abonos. También cuenta <b>cuántas veces usas cada función</b>, para mejorar la app.</p>' +
        '<p class="nota">No enviamos nombres ni teléfonos de tus clientes ni tus productos. Sirve para que, con el tiempo, puedas recibir ofertas financieras hechas para ti. Es opcional, y lo cambias o lo quitas cuando quieras en <b>Mi Negocio → Mis datos</b>.</p>' +
        '<div class="grid2"><button type="button" class="btn sec grande" id="dat-no">No, gracias</button><button type="button" class="btn sec grande" id="dat-si">Sí, compartir</button></div>'
    });
    function cerrar(v) {
      try {
        localStorage.setItem(KVISTO, '1');
      } catch (e) {}
      sh.cerrar();
      if (v) fijar(true, false);
      else fijar(false, false);
    }
    var realCerrar = sh.cerrar;
    var x = sh.fondo && sh.fondo.querySelector('[data-cerrar]');
    if (x) x.hidden = true;
    sh.el.querySelector('#dat-no').addEventListener('click', function () {
      cerrar(false);
    });
    sh.el.querySelector('#dat-si').addEventListener('click', function () {
      cerrar(true);
    });
    void realCerrar;
  }

  TC.datos = { rpc: rpc, actualizar: actualizar, calcular: calcular, htmlDatos: htmlDatos, alCambiar: alCambiar, fijar: fijar, sync: sync, iniciar: iniciar, primeraVez: primeraVez, leer: leer };
})();
