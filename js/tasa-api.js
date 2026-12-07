/* CobraYa — tasa-api.js
 * Tasas BCV (oficial) y paralelo desde DolarApi Venezuela, con:
 *  - caché local de la última tasa válida (funciona sin internet),
 *  - validación anti-glitch (rechaza saltos absurdos y pide confirmación),
 *  - tasa manual de emergencia.
 * Las funciones de red no tocan el almacenamiento, así pedido.html puede reutilizarlas.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;

  var FUENTES = {
    bcv: { etiqueta: 'BCV', url: 'https://ve.dolarapi.com/v1/dolares/oficial' },
    paralelo: { etiqueta: 'Paralelo', url: 'https://ve.dolarapi.com/v1/dolares/paralelo' }
  };
  var MAX_SALTO = 0.25; // >25% de cambio frente a una tasa de menos de 7 días se trata como sospechosa
  var VENTANA_VALIDACION_MS = 7 * 24 * 3600 * 1000;
  var OBSOLETA_MS = 24 * 3600 * 1000;
  var enCurso = null;

  function extraer(json) {
    if (!json) return 0;
    var v = json.promedio != null ? json.promedio : json.venta != null ? json.venta : json.compra;
    v = Number(v);
    return isFinite(v) && v > 0 ? v : 0;
  }

  function fetchRemoto(clave, timeoutMs) {
    var f = FUENTES[clave];
    if (!f) return Promise.reject(new Error('Fuente desconocida'));
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var t = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 8000) : null;
    return fetch(f.url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        var valor = extraer(j);
        if (!valor) throw new Error('Respuesta sin tasa válida');
        return { valor: valor, fecha_api: j.fechaActualizacion || null };
      })
      .then(
        function (x) {
          if (t) clearTimeout(t);
          return x;
        },
        function (e) {
          if (t) clearTimeout(t);
          throw e;
        }
      );
  }

  function saltoSospechoso(nuevo, previo) {
    if (!previo || !(previo.valor > 0)) return false;
    if (Date.now() - previo.obtenido > VENTANA_VALIDACION_MS) return false;
    var r = nuevo / previo.valor;
    return r < 1 - MAX_SALTO || r > 1 + MAX_SALTO;
  }

  // Descarga ambas tasas y actualiza la caché. Nunca lanza: devuelve el resultado por fuente.
  function refrescar() {
    if (enCurso) return enCurso;
    var S = TC.store.data;
    var claves = Object.keys(FUENTES);
    enCurso = Promise.all(
      claves.map(function (c) {
        return fetchRemoto(c).then(
          function (x) {
            return { clave: c, ok: true, x: x };
          },
          function (e) {
            return { clave: c, ok: false, error: e && e.message ? e.message : String(e) };
          }
        );
      })
    ).then(function (res) {
      var out = { ok: [], error: [], sospechosa: [] };
      res.forEach(function (r) {
        if (!r.ok) {
          out.error.push(r.clave);
          return;
        }
        var previo = S.tasas[r.clave];
        var nuevo = { valor: r.x.valor, fecha_api: r.x.fecha_api, obtenido: Date.now() };
        if (saltoSospechoso(r.x.valor, previo)) {
          S.tasas[r.clave] = Object.assign({}, previo, { pendiente: nuevo });
          out.sospechosa.push(r.clave);
        } else {
          S.tasas[r.clave] = nuevo;
          out.ok.push(r.clave);
        }
      });
      TC.store.commit('tasas');
      enCurso = null;
      return out;
    });
    enCurso.then(null, function () {
      enCurso = null;
    });
    return enCurso;
  }

  function aceptarPendiente(clave) {
    var t = TC.store.data.tasas[clave];
    if (t && t.pendiente) {
      TC.store.data.tasas[clave] = t.pendiente;
      TC.store.commit('tasas');
      return true;
    }
    return false;
  }

  // Tasa vigente según la fuente elegida por el comerciante.
  function actual() {
    var S = TC.store.data;
    var f = S.negocio.fuente_tasa;
    if (f === 'manual') {
      var m = Number(S.negocio.tasa_manual) || 0;
      return { fuente: 'manual', etiqueta: 'Manual', valor: m, fecha_api: null, obtenido: null, obsoleta: false, pendiente: null };
    }
    var t = S.tasas[f];
    if (!t || !(t.valor > 0)) {
      return { fuente: f, etiqueta: FUENTES[f] ? FUENTES[f].etiqueta : f, valor: 0, fecha_api: null, obtenido: null, obsoleta: true, pendiente: null };
    }
    return {
      fuente: f,
      etiqueta: FUENTES[f].etiqueta,
      valor: t.valor,
      fecha_api: t.fecha_api,
      obtenido: t.obtenido,
      obsoleta: Date.now() - t.obtenido > OBSOLETA_MS,
      pendiente: t.pendiente || null
    };
  }

  function fechaVigencia(fechaApi) {
    if (!fechaApi) return '';
    var d = new Date(fechaApi);
    if (isNaN(d)) return '';
    // La API trae medianoche con offset -04:00; se muestra el día calendario de Venezuela.
    var m = String(fechaApi).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? m[3] + '/' + m[2] : U.fmtDiaCorto(U.diaKey(d));
  }

  TC.tasa = {
    FUENTES: FUENTES,
    extraer: extraer,
    fetchRemoto: fetchRemoto,
    saltoSospechoso: saltoSospechoso,
    refrescar: refrescar,
    aceptarPendiente: aceptarPendiente,
    actual: actual,
    fechaVigencia: fechaVigencia
  };
})();
