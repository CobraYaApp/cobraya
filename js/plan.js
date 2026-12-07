/* Prueba gratis + plan de pago (compartido por CobraYa y BitácoraPro).
 * La fecha de inicio de la prueba y el plan pagado viven en el servidor (función mi_licencia en Supabase):
 * la app solo pregunta y guarda la respuesta para poder abrir sin internet. Sin cuentas configuradas, no hay límite.
 * Fail-open a propósito: si el servidor no responde y no hay respuesta guardada, la app abre (no dejamos a nadie sin su caja por una caída).
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var CFG = root.APP_CONFIG || {};
  var APP = CFG.app || 'app';
  var NOMBRE = CFG.nombre || 'la app';
  var DIAS = Number(CFG.trialDias) || 30;
  var PRECIO = Number(CFG.precio) || 5;
  var WA = String(CFG.whatsapp || '').replace(/\D/g, '');
  var KC = APP + '-licencia';
  var KT = APP + '-aviso-plan';
  var overlay = null;
  var avisado = false;

  function esc(s) {
    return U.esc(s);
  }
  function activo() {
    return !!(TC.auth && TC.auth.configurado() && TC.auth.sesion());
  }

  /* ---------- respuesta guardada ---------- */
  function leer() {
    try {
      var c = JSON.parse(localStorage.getItem(KC) || 'null');
      var s = TC.auth.sesion();
      return c && s && c.uid === s.user.id ? c : null;
    } catch (e) {
      return null;
    }
  }
  function guardar(j) {
    var s = TC.auth.sesion();
    var srv = Date.parse(j.ahora);
    try {
      localStorage.setItem(KC, JSON.stringify({ uid: s.user.id, prueba_inicio: j.prueba_inicio, plan_hasta: j.plan_hasta || null, offset: isNaN(srv) ? 0 : srv - Date.now() }));
    } catch (e) {}
  }

  /* ---------- estado ---------- */
  function estado(c) {
    if (!c) return { tipo: 'desconocido' };
    var n = Date.now() + (c.offset || 0);
    if (c.plan_hasta) {
      var fin = Date.parse(c.plan_hasta + 'T23:59:59-04:00');
      if (fin >= n) return { tipo: 'plan', hasta: c.plan_hasta, dias: Math.ceil((fin - n) / 864e5) };
    }
    var fp = Date.parse(c.prueba_inicio) + DIAS * 864e5;
    if (fp > n) return { tipo: 'prueba', dias: Math.ceil((fp - n) / 864e5) };
    return { tipo: 'vencida' };
  }
  function permitido(e) {
    return e.tipo === 'plan' || e.tipo === 'prueba';
  }

  /* ---------- consulta al servidor ---------- */
  function pedir() {
    return TC.auth.tokenValido().then(function (tk) {
      if (!tk) return { red: true };
      var ctl = typeof AbortController === 'function' ? new AbortController() : null;
      var t = setTimeout(function () {
        if (ctl) ctl.abort();
      }, 8000);
      return fetch(String(CFG.supabaseUrl).replace(/\/+$/, '') + '/rest/v1/rpc/mi_licencia', {
        method: 'POST',
        headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_producto: APP }),
        signal: ctl ? ctl.signal : undefined
      })
        .then(function (r) {
          clearTimeout(t);
          return r.json().then(
            function (j) {
              return r.ok && j && j.prueba_inicio ? { ok: true, j: j } : { error: true, status: r.status };
            },
            function () {
              return { error: true, status: r.status };
            }
          );
        })
        .catch(function () {
          clearTimeout(t);
          return { red: true };
        });
    });
  }
  function refrescar() {
    return pedir().then(function (r) {
      if (r.ok) guardar(r.j);
      return r;
    });
  }

  /* ---------- pantallas ---------- */
  function quitar() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    if (!document.querySelector('.auth')) document.body.classList.remove('auth-abierto');
  }
  function crear(label) {
    quitar();
    overlay = document.createElement('div');
    overlay.className = 'auth auth-plan';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', label);
    document.body.appendChild(overlay);
    document.body.classList.add('auth-abierto');
    return overlay;
  }
  function logo() {
    var l = document.querySelector('.marca-logo, .bp-logo');
    return l ? l.outerHTML.replace(/\s(class)="[^"]*"/, ' class="auth-logo"') : '';
  }
  function linkWA() {
    var s = TC.auth.sesion();
    var u = (s && s.user) || {};
    var txt = 'Hola, quiero activar mi plan de ' + NOMBRE + ' (US$ ' + PRECIO + ' al mes).\nNombre: ' + ((u.nombre || '') + ' ' + (u.apellido || '')).trim() + '\nCorreo: ' + (u.email || '');
    return 'https://wa.me/' + WA + '?text=' + encodeURIComponent(txt);
  }
  function btnWA(cls) {
    return WA.length >= 8 && WA.indexOf('XXXX') < 0
      ? '<a class="btn ' + cls + '" id="pl-wa" href="' + esc(linkWA()) + '" target="_blank" rel="noopener">Activar mi plan por WhatsApp</a>'
      : '<p class="nota">Escríbenos por WhatsApp para activar tu plan.</p>';
  }

  function bloquear() {
    if (overlay && overlay.getAttribute('aria-label') === 'Plan') return;
    var o = crear('Plan');
    o.innerHTML =
      '<div class="auth-in"><div class="auth-marca">' + logo() + '<b>' + esc(NOMBRE) + '</b></div>' +
      '<h2 class="auth-h">Tu prueba gratis terminó</h2>' +
      '<p class="pl-precio"><b>US$ ' + PRECIO + '</b> al mes</p>' +
      '<p>Para seguir usando ' + esc(NOMBRE) + ' activa tu plan. Pagas por <b>Pago Móvil o Zelle</b> y lo activamos en minutos.</p>' +
      '<p class="nota">Tus datos siguen guardados en tu teléfono. Si quieres, descarga un respaldo ahora.</p>' +
      btnWA('pri grande') +
      '<button type="button" class="btn sec grande" data-p="ver" id="pl-ver">Ya pagué, verificar</button>' +
      '<p class="auth-err" id="pl-msg" hidden></p>' +
      '<button type="button" class="btn sec" data-p="resp" id="pl-resp">⬇️ Descargar mi respaldo</button>' +
      '<button type="button" class="link centro" data-p="salir" id="pl-salir">Cerrar sesión</button></div>';
    o.addEventListener('click', function (e) {
      var b = e.target.closest('[data-p]');
      if (!b) return;
      var a = b.getAttribute('data-p');
      var msg = o.querySelector('#pl-msg');
      if (a === 'salir') TC.auth.salir();
      else if (a === 'resp') {
        try {
          U.descargar(APP + '-respaldo-' + U.diaKey() + '.json', 'application/json', JSON.stringify(TC.store.exportar()));
        } catch (x) {}
      } else if (a === 'ver') {
        b.disabled = true;
        b.textContent = 'Verificando…';
        msg.hidden = true;
        refrescar().then(function (r) {
          b.disabled = false;
          b.textContent = 'Ya pagué, verificar';
          if (r.ok && permitido(estado(leer()))) {
            quitar();
            if (U.toast) U.toast('Plan activo. ¡Gracias!');
            return;
          }
          msg.textContent = r.ok ? 'Todavía no vemos tu pago. Si ya pagaste, escríbenos por WhatsApp con tu comprobante.' : 'No pudimos conectar. Revisa tu internet e intenta de nuevo.';
          msg.hidden = false;
        });
      }
    });
  }

  function verificando() {
    var o = crear('Verificando');
    o.innerHTML = '<div class="auth-in"><div class="auth-marca">' + logo() + '<b>' + esc(NOMBRE) + '</b></div><p class="auth-h">Verificando tu plan…</p></div>';
  }

  function avisoPrueba(e) {
    if (avisado || e.tipo !== 'prueba' || e.dias > 2) return;
    avisado = true;
    var hoy = U.diaKey();
    try {
      if (localStorage.getItem(KT) === hoy) return;
      localStorage.setItem(KT, hoy);
    } catch (x) {}
    if (U.toast) U.toast(e.dias <= 1 ? 'Tu prueba gratis termina hoy o mañana. Activa tu plan para no perder el acceso.' : 'Te quedan ' + e.dias + ' días de prueba gratis.');
  }

  /* ---------- puerta de entrada ---------- */
  function revisar() {
    var e = estado(leer());
    if (!permitido(e) && e.tipo === 'vencida') bloquear();
    else avisoPrueba(e);
  }

  function verificar(cb) {
    if (!activo()) return cb();
    var c = leer();
    var e = estado(c);
    if (permitido(e)) {
      cb();
      refrescar().then(function () {
        if (activo()) revisar();
      });
      return;
    }
    verificando();
    refrescar().then(function (r) {
      quitar();
      cb();
      if (r.ok) revisar();
      else if (c && e.tipo === 'vencida') bloquear(); // no se pudo comprobar y la prueba ya había vencido
    });
  }

  /* ---------- sección "Mi plan" ---------- */
  function htmlPlan() {
    if (!activo()) return '';
    var e = estado(leer());
    var t;
    if (e.tipo === 'plan') {
      var p = e.hasta.split('-');
      t = '<p><b>Plan activo</b> hasta el ' + p[2] + '/' + p[1] + '/' + p[0] + ' (' + e.dias + (e.dias === 1 ? ' día' : ' días') + ').</p>';
    } else if (e.tipo === 'prueba') t = '<p><b>Prueba gratis:</b> te ' + (e.dias === 1 ? 'queda 1 día' : 'quedan ' + e.dias + ' días') + ' (de ' + DIAS + '). Después, US$ ' + PRECIO + ' al mes.</p>';
    else if (e.tipo === 'vencida') t = '<p><b>Tu prueba terminó.</b> Plan: US$ ' + PRECIO + ' al mes.</p>';
    else t = '<p><b>Verificando tu plan…</b> Conéctate a internet para ver tu estado.</p>';
    return t + (e.tipo === 'plan' ? '' : btnWA('pri')) + '<button type="button" class="btn sec" data-act="plan-ver">Actualizar estado</button>';
  }

  TC.plan = { verificar: verificar, htmlPlan: htmlPlan, refrescar: refrescar, estado: function () { return estado(leer()); }, revisar: revisar };
})();
