/* Uso de la app (opcional): cuántas veces se usa cada función, por día.
 * Qué sale del teléfono, y SOLO si el usuario aceptó "Mis datos" en su versión nueva: por día, un conteo como "cobrar: 12, fiado: 3".
 * Qué NO sale nunca: nombres, teléfonos, productos, notas ni montos. Solo un nombre de función y cuántas veces.
 * Sin permiso, los conteos se quedan en el teléfono y se borran solos a los 14 días. Sin internet o sin cuenta, no se envía nada.
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var CFG = root.APP_CONFIG || {};
  var APP = CFG.app || 'app';
  var KU = APP + '-uso';
  var DIAS = 14;
  var PAUSA = 25 * 60 * 1000; // no se envía más de una vez cada 25 minutos
  var enCurso = false;
  var listo = false;

  function leer() {
    try {
      var o = JSON.parse(localStorage.getItem(KU) || 'null');
      return o && typeof o === 'object' && o.d ? o : { d: {}, ts: 0 };
    } catch (e) {
      return { d: {}, ts: 0 };
    }
  }
  function guardar(o) {
    try {
      localStorage.setItem(KU, JSON.stringify(o));
    } catch (e) {}
  }
  function limpiar(o) {
    var corte = U.diaKey(new Date(Date.now() - (DIAS - 1) * 864e5));
    Object.keys(o.d).forEach(function (k) {
      if (k < corte) delete o.d[k];
    });
  }

  /* ---------- contar ---------- */
  function contar(fn) {
    try {
      if (!/^[a-z_]{1,24}$/.test(fn)) return;
      var o = leer();
      var h = U.diaKey();
      var dia = o.d[h] || (o.d[h] = {});
      dia[fn] = Math.min(100000, (dia[fn] || 0) + 1);
      limpiar(o);
      guardar(o);
    } catch (e) {}
  }

  /* ---------- envío (solo con permiso en versión >= 1.5) ---------- */
  function versionOk(v) {
    var m = /^(\d+)\.(\d+)$/.exec(String(v || ''));
    return !!m && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 5));
  }
  function permitido() {
    if (!TC.datos || !TC.auth || !TC.auth.configurado() || !TC.auth.sesion()) return false;
    var c = TC.datos.leer();
    return !!(c && c.compartir && versionOk(c.version));
  }
  function filas() {
    var o = leer();
    return Object.keys(o.d)
      .sort()
      .map(function (k) {
        return { dia: k, f: o.d[k] };
      });
  }
  function sync(forzar) {
    if (enCurso || !permitido()) return Promise.resolve({ omitido: true });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve({ red: true });
    var o = leer();
    if (!forzar && Date.now() - (o.ts || 0) < PAUSA) return Promise.resolve({ omitido: true });
    var f = filas();
    if (!f.length) return Promise.resolve({ omitido: true });
    enCurso = true;
    return TC.datos
      .rpc('enviar_uso', { p_producto: APP, p_filas: f })
      .then(function (r) {
        enCurso = false;
        if (r.ok) {
          var o2 = leer();
          o2.ts = Date.now();
          guardar(o2);
        }
        return r;
      })
      .catch(function () {
        enCurso = false;
        return { error: true };
      });
  }

  /* ---------- enganches: se cuenta sin tocar la lógica de la app ---------- */
  function envolver(obj, nombre, fn) {
    if (!obj || typeof obj[nombre] !== 'function' || obj[nombre].__uso) return;
    var orig = obj[nombre];
    var w = function () {
      var r = orig.apply(this, arguments);
      try {
        fn(r);
      } catch (e) {}
      return r;
    };
    w.__uso = true;
    obj[nombre] = w;
  }
  var TABS = { cobrar: 'v_cobrar', caja: 'v_caja', fiados: 'v_fiados', negocio: 'v_negocio' };
  var XS = { 'pedir-pago': 'pedir_pago', cajero: 'cajero', stock: 'stock', promesa: 'promesa', billete: 'vuelto_billete', comprobante: 'comprobante' };

  function alClick(e) {
    var t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    var b = t.closest('[data-tab]');
    if (b && TABS[b.getAttribute('data-tab')]) return contar(TABS[b.getAttribute('data-tab')]);
    b = t.closest('[data-x]');
    if (b && XS[b.getAttribute('data-x')]) return contar(XS[b.getAttribute('data-x')]);
    if (t.closest('a[href^="https://wa.me"], a[href^="https://api.whatsapp.com"]')) return contar('whatsapp');
    if (t.closest('[data-n="subir"]')) return contar('respaldo_nube');
    if (t.closest('#tasa-bar')) return contar('tasa');
  }

  function iniciar() {
    if (listo) return;
    listo = true;
    envolver(TC.caja, 'registrarVenta', function (v) {
      contar(v && v.estado === 'fiada' ? 'venta_fiada' : 'venta');
      if (v && v.descuento_usd > 0) contar('precio_dual');
      if (v && v.credito_generado_usd > 0) contar('vuelto_credito');
      if (v && v.credito_aplicado_usd > 0) contar('usa_credito');
      if (v && (v.pagos || []).some(function (p) { return p.tipo === 'vuelto' && p.metodo === 'pago_movil'; })) contar('vuelto_pm');
    });
    envolver(TC.caja, 'anularVenta', function () {
      contar('anulacion');
    });
    envolver(TC.caja, 'guardarCierre', function () {
      contar('cierre_caja');
    });
    envolver(TC.fiados, 'abonar', function () {
      contar('abono');
    });
    envolver(TC.fiados, 'recordatorio', function () {
      contar('recordatorio');
    });
    envolver(TC.guia, 'abrir', function () {
      contar('guia');
    });
    document.addEventListener('click', alClick);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') sync(false);
    });
    contar('abrir');
  }

  TC.uso = { iniciar: iniciar, contar: contar, sync: sync, leer: leer, filas: filas, versionOk: versionOk };
})();
