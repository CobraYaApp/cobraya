/* CobraYa — nube.js: copia de seguridad del propio usuario en la nube (opcional, apagada por defecto).
 * Sube el mismo respaldo que se descarga a mano. Solo el dueño de la cuenta puede leerla o borrarla desde la app.
 * Restaurar REEMPLAZA los datos de este teléfono: siempre se pide confirmación.
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var CFG = root.APP_CONFIG || {};
  var APP = CFG.app || 'app';
  var KL = APP + '-nube';
  var MAX = 2900000;
  var ocupado = false;

  function activo() {
    return !!(TC.auth && TC.auth.configurado() && TC.auth.sesion());
  }
  function leer() {
    try {
      var c = JSON.parse(localStorage.getItem(KL) || 'null');
      var s = TC.auth && TC.auth.sesion();
      return c && s && c.uid === s.user.id ? c : { uid: s ? s.user.id : '', auto: false, ultimo: '', info: '' };
    } catch (e) {
      return { uid: '', auto: false, ultimo: '', info: '' };
    }
  }
  function guardar(c) {
    try {
      localStorage.setItem(KL, JSON.stringify(c));
    } catch (e) {}
  }
  function rpc(nombre, cuerpo) {
    return TC.auth.tokenValido().then(function (tk) {
      if (!tk) return { red: true };
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (ctl) ctl.abort();
      }, 25000);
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
  function cuando(iso) {
    return iso ? U.fmtFechaHora(iso) : '';
  }

  function subir() {
    if (ocupado || !activo()) return Promise.resolve({ omitido: true });
    var obj = TC.store.exportar();
    var n = JSON.stringify(obj).length;
    if (n > MAX) return Promise.resolve({ grande: true });
    ocupado = true;
    return rpc('guardar_respaldo', { p_producto: APP, p_datos: obj }).then(function (r) {
      ocupado = false;
      if (r.ok) {
        var c = leer();
        c.ultimo = U.diaKey();
        c.info = (r.j && r.j.actualizado) || new Date().toISOString();
        guardar(c);
      }
      return r;
    });
  }
  function iniciar() {
    if (!activo()) return;
    var c = leer();
    if (c.auto && c.ultimo !== U.diaKey()) setTimeout(subir, 4000);
  }

  function htmlNube() {
    if (!activo()) return '';
    var c = leer();
    return (
      '<p class="nota">Guarda una copia de tus datos en tu cuenta para que <b>no los pierdas si se daña o cambias de teléfono</b>. Es opcional. Incluye ventas, clientes, fiados y productos, y solo se puede recuperar entrando con tu cuenta.</p>' +
      '<label class="check grande"><input type="checkbox" id="chk-nube-auto"' + (c.auto ? ' checked' : '') + '> <span>Copia automática una vez al día</span></label>' +
      '<div class="grid2"><button type="button" class="btn sec" data-n="subir">☁️ Guardar copia ahora</button><button type="button" class="btn sec" data-n="bajar">📥 Restaurar desde la nube</button></div>' +
      '<p class="nota" id="nube-info">' + (c.info ? 'Última copia: ' + esc(cuando(c.info)) : 'Aún no hay copia guardada desde este teléfono.') + '</p>' +
      '<button type="button" class="link" data-n="borrar">Borrar mi copia de la nube</button>' +
      '<div class="msg" id="nube-msg" role="status" aria-live="polite"></div>'
    );
  }
  function esc(s) {
    return U.esc(s);
  }
  function aviso(t, mal) {
    var m = document.getElementById('nube-msg');
    if (m) {
      m.textContent = t;
      m.className = 'msg' + (mal ? ' mal' : '');
    }
  }
  function errTxt(r) {
    return r.red ? 'Sin conexión. Inténtalo con internet.' : r.grande ? 'Tus datos son demasiado grandes para la nube. Usa el respaldo en archivo.' : 'No se pudo. Inténtalo de nuevo.';
  }
  function refrescarInfo() {
    var i = document.getElementById('nube-info');
    var c = leer();
    if (i) i.textContent = c.info ? 'Última copia: ' + cuando(c.info) : 'Aún no hay copia guardada desde este teléfono.';
  }

  function restaurar() {
    aviso('Buscando tu copia…');
    rpc('obtener_respaldo', { p_producto: APP }).then(function (r) {
      if (!r.ok) return aviso(errTxt(r), true);
      if (!r.j || !r.j.datos) return aviso('No hay ninguna copia guardada en tu cuenta.', true);
      aviso('');
      TC.ui
        .confirmar({
          titulo: 'Restaurar desde la nube',
          mensaje: 'Copia del ' + cuando(r.j.actualizado) + '. Los datos de ESTE teléfono serán reemplazados por esa copia. Si tienes ventas nuevas que no están en la copia, se perderán.',
          ok: 'Sí, restaurar',
          peligro: true
        })
        .then(function (si) {
          if (!si) return;
          var res = TC.store.importar(r.j.datos);
          if (!res.ok) return aviso(res.error || 'La copia no es válida.', true);
          U.toast('Datos restaurados ✔');
          TC.app.recargarTodo();
        });
    });
  }

  function alClick(e, cont) {
    var b = e.target.closest && e.target.closest('[data-n]');
    if (!b || !cont.contains(b)) return false;
    var a = b.getAttribute('data-n');
    if (a === 'subir') {
      aviso('Guardando…');
      subir().then(function (r) {
        if (r.ok) {
          aviso('Listo. Tu copia quedó guardada.');
          refrescarInfo();
        } else aviso(errTxt(r), true);
      });
    } else if (a === 'bajar') restaurar();
    else if (a === 'borrar')
      TC.ui.confirmar({ titulo: 'Borrar copia de la nube', mensaje: 'Se elimina la copia guardada en tu cuenta. Tus datos en este teléfono no se tocan.', ok: 'Borrar copia', peligro: true }).then(function (si) {
        if (!si) return;
        rpc('borrar_respaldo', { p_producto: APP }).then(function (r) {
          if (r.ok) {
            var c = leer();
            c.ultimo = '';
            c.info = '';
            c.auto = false;
            guardar(c);
            var ch = document.getElementById('chk-nube-auto');
            if (ch) ch.checked = false;
            refrescarInfo();
            aviso('Copia borrada.');
          } else aviso(errTxt(r), true);
        });
      });
    return true;
  }
  function alCambiar(e) {
    if (!e.target || e.target.id !== 'chk-nube-auto') return false;
    var c = leer();
    c.auto = e.target.checked;
    guardar(c);
    if (c.auto) {
      aviso('Guardando la primera copia…');
      subir().then(function (r) {
        if (r.ok) {
          aviso('Listo. Se guardará una copia cada día.');
          refrescarInfo();
        } else {
          c.auto = false;
          guardar(c);
          e.target.checked = false;
          aviso(errTxt(r), true);
        }
      });
    } else aviso('Copia automática apagada. Tu copia anterior sigue guardada hasta que la borres.');
    return true;
  }

  TC.nube = { htmlNube: htmlNube, alClick: alClick, alCambiar: alCambiar, subir: subir, iniciar: iniciar };
})();
