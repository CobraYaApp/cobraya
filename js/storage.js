/* CobraYa — storage.js
 * Capa local-first: todo se guarda primero en localStorage (síncrono, a prueba de cortes de luz/internet).
 * Una clave por colección para escribir poco en cada operación.
 * La sincronización con Supabase (Fase 2) leerá/escribirá estas mismas colecciones; ver supabase/schema.sql.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;

  var PFX = 'tc1.';
  var VERSION_DATOS = 1;
  var COLECCIONES = ['meta', 'negocio', 'tasas', 'clientes', 'productos', 'ventas', 'abonos', 'cierres', 'gastos'];

  function defaults() {
    return {
      meta: { v: VERSION_DATOS, device_id: U.uid(), creado: new Date().toISOString() },
      negocio: {
        nombre: 'Mi Negocio',
        rif: '',
        whatsapp: '',
        pais_cc: '58',
        pm_banco: '',
        pm_cedula: '',
        pm_telefono: '',
        zelle: '',
        binance: '',
        otros_pago: '',
        pie_ticket: '¡Gracias por su compra!',
        fuente_tasa: 'bcv', // 'bcv' | 'paralelo' | 'manual'
        tasa_manual: 0,
        igtf_activo: false, // solo si el SENIAT te notificó como Sujeto Pasivo Especial
        igtf_pct: 3,
        igtf_metodos: ['efectivo_usd', 'zelle', 'usdt'],
        dual_activo: false, // precio dual: descuento si el cliente paga en divisa (efectivo $, Zelle, USDT)
        dual_pct: 10,
        tema: 'oscuro'
      },
      tasas: { bcv: null, paralelo: null }, // {valor, fecha_api, obtenido, pendiente?}
      clientes: [],
      productos: [],
      ventas: [],
      abonos: [],
      cierres: [],
      gastos: []
    };
  }

  var S = null;
  var avisos = [];
  var onError = null;

  function leer(k, def) {
    var raw = null;
    try {
      raw = localStorage.getItem(PFX + k);
      if (raw == null) return def;
      return JSON.parse(raw);
    } catch (e) {
      // Dato corrupto: se conserva copia para recuperación y se arranca con valores por defecto.
      try {
        localStorage.setItem(PFX + 'corrupto.' + k + '.' + Date.now(), raw);
      } catch (e2) {}
      avisos.push('Se encontró información dañada en "' + k + '". Se guardó una copia de rescate.');
      return def;
    }
  }

  function escribir(k) {
    try {
      localStorage.setItem(PFX + k, JSON.stringify(S[k]));
      return true;
    } catch (e) {
      if (onError) onError(e);
      return false;
    }
  }

  function init() {
    var d = defaults();
    S = {};
    COLECCIONES.forEach(function (k) {
      var v = leer(k, d[k]);
      // Fusiona objetos con defaults para tolerar versiones anteriores sin campos nuevos.
      if (k === 'negocio' || k === 'meta' || k === 'tasas') v = Object.assign({}, d[k], v);
      if (['clientes', 'productos', 'ventas', 'abonos', 'cierres', 'gastos'].indexOf(k) >= 0 && !Array.isArray(v)) v = [];
      S[k] = v;
    });
    S.draft = leer('draft', null);
    if (!S.meta.device_id) S.meta.device_id = U.uid();
    S.meta.v = VERSION_DATOS;
    COLECCIONES.forEach(escribir);
    // Pide al navegador que no borre los datos si hay poco espacio.
    try {
      if (root.navigator && navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (e) {}
    return S;
  }

  function commit() {
    var ok = true;
    for (var i = 0; i < arguments.length; i++) {
      var k = arguments[i];
      if (k === 'draft') {
        try {
          if (S.draft == null) localStorage.removeItem(PFX + 'draft');
          else localStorage.setItem(PFX + 'draft', JSON.stringify(S.draft));
        } catch (e) {
          ok = false;
        }
      } else if (!escribir(k)) ok = false;
    }
    return ok;
  }

  /* ---------- Respaldo ---------- */

  function exportar() {
    var datos = {};
    COLECCIONES.forEach(function (k) {
      datos[k] = S[k];
    });
    return { app: 'tasacaja-ve', version: VERSION_DATOS, exportado: new Date().toISOString(), datos: datos };
  }

  function importar(obj) {
    if (!obj || obj.app !== 'tasacaja-ve' || !obj.datos) return { ok: false, error: 'Este archivo no es un respaldo de CobraYa.' };
    if (obj.version > VERSION_DATOS) return { ok: false, error: 'El respaldo es de una versión más nueva. Actualiza la app.' };
    var d = defaults();
    var nuevo = {};
    for (var i = 0; i < COLECCIONES.length; i++) {
      var k = COLECCIONES[i];
      var v = obj.datos[k];
      if (['clientes', 'productos', 'ventas', 'abonos', 'cierres', 'gastos'].indexOf(k) >= 0) {
        if (v != null && !Array.isArray(v)) return { ok: false, error: 'Respaldo inválido (' + k + ').' };
        nuevo[k] = v || [];
      } else {
        if (v != null && typeof v !== 'object') return { ok: false, error: 'Respaldo inválido (' + k + ').' };
        nuevo[k] = Object.assign({}, d[k], v || {});
      }
    }
    var viejo = S;
    S = nuevo;
    S.draft = null;
    var ok = COLECCIONES.every(escribir) && commit('draft');
    if (!ok) {
      S = viejo;
      return { ok: false, error: 'No hay espacio suficiente para restaurar el respaldo.' };
    }
    return { ok: true };
  }

  function borrarTodo() {
    var borrar = [];
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(PFX) === 0) borrar.push(k);
    }
    borrar.forEach(function (k) {
      localStorage.removeItem(k);
    });
    init();
  }

  function usoBytes() {
    var t = 0;
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i);
      if (k && k.indexOf(PFX) === 0) t += (k.length + (localStorage.getItem(k) || '').length) * 2;
    }
    return t;
  }

  TC.store = {
    init: init,
    commit: commit,
    exportar: exportar,
    importar: importar,
    borrarTodo: borrarTodo,
    usoBytes: usoBytes,
    get data() {
      return S;
    },
    get avisos() {
      return avisos;
    },
    set onError(fn) {
      onError = fn;
    },
    defaults: defaults
  };
})();
