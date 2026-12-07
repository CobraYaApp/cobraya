/* Cuentas de usuario con Supabase Auth (API REST, sin librerías externas).
 * Compartido por CobraYa y BitácoraPro. Se configura en js/config.js.
 *
 * Reglas de diseño:
 *  - Offline-first: el registro/ingreso exige internet SOLO la primera vez en cada teléfono. Después la app abre sin conexión.
 *  - La contraseña viaja directo a Supabase por HTTPS; nunca se guarda en el teléfono ni en nuestras tablas.
 *  - Si js/config.js no tiene URL y clave, la app funciona como antes (sin cuentas).
 */
(function () {
  'use strict';
  var root = window;
  var TC = (root.TC = root.TC || {});
  var U = TC.util;
  var CFG = root.APP_CONFIG || {};
  var URL_ = String(CFG.supabaseUrl || '').replace(/\/+$/, '');
  var KEY = String(CFG.supabaseKey || '');
  var SK = (CFG.app || 'app') + '-sesion';
  var overlay = null;
  var alTerminar = null;

  function esc(s) {
    return U.esc(s);
  }
  function configurado() {
    return /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(URL_) && KEY.length > 20;
  }

  /* ---------- sesión local ---------- */

  function sesion() {
    try {
      var s = JSON.parse(localStorage.getItem(SK) || 'null');
      return s && s.refresh_token ? s : null;
    } catch (e) {
      return null;
    }
  }
  function usuarioLite(u) {
    u = u || {};
    var m = u.user_metadata || {};
    return { id: u.id || '', email: u.email || '', nombre: m.nombre || '', apellido: m.apellido || '' };
  }
  function guardar(j) {
    var s = {
      access_token: j.access_token,
      refresh_token: j.refresh_token,
      expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600),
      user: usuarioLite(j.user)
    };
    try {
      localStorage.setItem(SK, JSON.stringify(s));
    } catch (e) {}
    return s;
  }
  function marcarTerminos() {
    try {
      localStorage.setItem(CFG.terminosKey || 'app-terminos', JSON.stringify({ v: CFG.terminosV || '1.0', fecha: new Date().toISOString() }));
    } catch (e) {}
  }

  /* ---------- llamadas a Supabase ---------- */

  function api(metodo, ruta, cuerpo, token) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var t = setTimeout(function () {
      if (ctl) ctl.abort();
    }, 15000);
    var h = { apikey: KEY, 'Content-Type': 'application/json' };
    // Las claves nuevas (sb_publishable_…) no son JWT: solo se envían como apikey. El token del usuario sí va en Authorization.
    if (token) h.Authorization = 'Bearer ' + token;
    else if (KEY.indexOf('eyJ') === 0) h.Authorization = 'Bearer ' + KEY;
    return fetch(URL_ + ruta, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: ctl ? ctl.signal : undefined })
      .then(function (r) {
        clearTimeout(t);
        return r.text().then(function (txt) {
          var j = {};
          try {
            j = txt ? JSON.parse(txt) : {};
          } catch (e) {}
          return { ok: r.ok, status: r.status, j: j };
        });
      })
      .catch(function () {
        clearTimeout(t);
        return { ok: false, status: 0, j: {}, red: true };
      });
  }

  function traducir(r) {
    if (r.red) return 'Sin conexión. Conéctate a internet para crear tu cuenta o ingresar.';
    var j = r.j || {};
    var c = String(j.error_code || '');
    var m = String(j.msg || j.error_description || j.message || '');
    if (c === 'invalid_credentials' || /invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
    if (c === 'email_not_confirmed' || /email not confirmed/i.test(m)) return 'Primero confirma tu correo: te enviamos un enlace. Revisa también la carpeta de spam.';
    if (c === 'user_already_exists' || /already registered/i.test(m)) return 'Ese correo ya tiene cuenta. Toca "Ingresar".';
    if (c === 'weak_password' || /password should be|weak/i.test(m)) return 'La contraseña es muy débil. Usa al menos 8 caracteres con letras y números.';
    if (c === 'over_email_send_rate_limit' || c === 'over_request_rate_limit' || r.status === 429) return 'Demasiados intentos seguidos. Espera unos minutos y vuelve a intentar.';
    if (c === 'signup_disabled') return 'El registro está cerrado por ahora.';
    if (c === 'validation_failed' || /unable to validate email/i.test(m)) return 'Revisa el correo: no parece válido.';
    if (/sending .*email|smtp|confirmation email|recovery email/i.test(m)) return 'No pudimos enviar el correo de confirmación. Intenta de nuevo en unos minutos.' + cod(r);
    return 'No se pudo completar. Intenta de nuevo en un momento.' + cod(r);
  }
  // Código técnico corto para poder diagnosticar (no contiene datos personales).
  function cod(r) {
    var j = r.j || {};
    return ' (código ' + (r.status || 0) + (j.error_code ? ' ' + String(j.error_code).slice(0, 40) : '') + ')';
  }

  function registrar(d) {
    return api('POST', '/auth/v1/signup', {
      email: d.email,
      password: d.clave,
      data: { nombre: d.nombre, apellido: d.apellido, telefono: d.telefono, direccion: d.direccion, terminos_version: CFG.terminosV || '1.0', producto: CFG.app || '' }
    }).then(function (r) {
      if (!r.ok) return { ok: false, error: traducir(r) };
      if (r.j.access_token) {
        guardar(r.j);
        marcarTerminos();
        return { ok: true, sesion: true };
      }
      // Con "confirmar correo" activo y el correo ya registrado, Supabase responde sin identidades (por privacidad).
      if (Array.isArray(r.j.identities) && r.j.identities.length === 0) return { ok: false, error: 'Ese correo ya tiene cuenta. Toca "Ingresar".' };
      marcarTerminos();
      return { ok: true, confirmar: true };
    });
  }

  function ingresar(email, clave) {
    return api('POST', '/auth/v1/token?grant_type=password', { email: email, password: clave }).then(function (r) {
      if (!r.ok || !r.j.access_token) return { ok: false, error: traducir(r) };
      guardar(r.j);
      return { ok: true };
    });
  }

  function recuperar(email) {
    var vuelta = encodeURIComponent(location.origin + location.pathname.replace(/[^/]*$/, ''));
    return api('POST', '/auth/v1/recover?redirect_to=' + vuelta, { email: email }).then(function (r) {
      if (r.red || r.status === 429) return { ok: false, error: traducir(r) };
      return { ok: true }; // respuesta genérica: no revelamos si el correo existe
    });
  }

  function cambiarClave(tokens, clave) {
    return api('PUT', '/auth/v1/user', { password: clave }, tokens.access_token).then(function (r) {
      if (!r.ok) {
        var m = String((r.j && (r.j.msg || r.j.message)) || '');
        if (r.status === 401 || /expired|invalid/i.test(m)) return { ok: false, error: 'El enlace venció. Pide uno nuevo desde "Olvidé mi contraseña".' };
        return { ok: false, error: traducir(r) };
      }
      guardar({ access_token: tokens.access_token, refresh_token: tokens.refresh_token, expires_in: tokens.expires_in, user: r.j });
      return { ok: true };
    });
  }

  // Renueva el acceso en segundo plano. Sin internet no hace nada (la app sigue abriendo).
  function refrescar() {
    var s = sesion();
    if (!s || !configurado()) return;
    if (s.expires_at - Date.now() / 1000 > 300) return;
    api('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token }).then(function (r) {
      if (r.red) return;
      if (r.ok && r.j.access_token) return guardar(r.j);
      if (r.status === 400 || r.status === 401) {
        // Sesión revocada o contraseña cambiada en otro teléfono: pedimos ingresar de nuevo.
        try {
          localStorage.removeItem(SK);
        } catch (e) {}
        location.reload();
      }
    });
  }

  // Entrega un token de acceso vigente (lo renueva si está por vencer). Sin red devuelve el que haya.
  function tokenValido() {
    var s = sesion();
    if (!s || !configurado()) return Promise.resolve(null);
    if (s.expires_at - Date.now() / 1000 > 60) return Promise.resolve(s.access_token);
    return api('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token }).then(function (r) {
      if (r.ok && r.j.access_token) {
        guardar(r.j);
        return r.j.access_token;
      }
      return r.red ? s.access_token : null;
    });
  }

  function salir() {
    var s = sesion();
    var fin = function () {
      try {
        localStorage.removeItem(SK);
      } catch (e) {}
      location.reload();
    };
    if (s && navigator.onLine !== false) api('POST', '/auth/v1/logout', null, s.access_token).then(fin, fin);
    else fin();
  }

  function salirConfirmado() {
    TC.ui
      .confirmar({
        titulo: 'Cerrar sesión',
        mensaje: 'Tendrás que ingresar de nuevo con tu correo y contraseña (necesitas internet). Los datos de tu negocio siguen guardados en este teléfono.',
        ok: 'Cerrar sesión'
      })
      .then(function (si) {
        if (si) salir();
      });
  }

  function htmlCuenta() {
    var s = sesion();
    if (!configurado() || !s) return '';
    var n = [s.user.nombre, s.user.apellido].filter(Boolean).join(' ');
    return '<p class="nota"><b>Cuenta:</b> ' + esc(n || 'Sin nombre') + ' · ' + esc(s.user.email || '') + '</p><button type="button" class="btn sec" data-act="salir" id="a-salir">Cerrar sesión</button>';
  }

  /* ---------- pantalla de acceso ---------- */

  function logoHtml() {
    var l = document.querySelector('.marca-logo, .bp-logo');
    return l ? l.outerHTML.replace(/\s(class)="[^"]*"/, ' class="auth-logo"') : '';
  }
  function val(id) {
    var e = overlay.querySelector('#' + id);
    return e ? String(e.value || '').trim() : '';
  }
  function campo(id, etiqueta, tipo, extra) {
    return '<label class="campo" for="' + id + '"><span>' + etiqueta + '</span><input class="input" id="' + id + '" type="' + tipo + '" ' + (extra || '') + '></label>';
  }
  function verClave() {
    return '<label class="check"><input type="checkbox" id="au-ver"> <span>Mostrar contraseña</span></label>';
  }

  function vista(modo, ctx) {
    ctx = ctx || {};
    var nombre = esc(CFG.nombre || 'Cuenta');
    var cab = '<div class="auth-marca">' + logoHtml() + '<b>' + nombre + '</b></div>';
    var tabs =
      '<div class="seg auth-tabs" role="tablist">' +
      '<button type="button" data-modo="ingresar" class="' + (modo === 'ingresar' ? 'on' : '') + '">Ingresar</button>' +
      '<button type="button" data-modo="crear" class="' + (modo === 'crear' ? 'on' : '') + '">Crear cuenta</button></div>';
    var err = '<p class="auth-err" id="au-err" role="alert"' + (ctx.error ? '' : ' hidden') + '>' + esc(ctx.error || '') + '</p>';
    var email = esc(ctx.email || '');
    if (modo === 'ingresar') {
      return cab + tabs +
        '<form id="au-form" data-modo="ingresar" novalidate>' + (ctx.aviso ? '<p class="auth-ok">' + esc(ctx.aviso) + '</p>' : '') +
        campo('au-email', 'Correo', 'email', 'autocomplete="email" inputmode="email" maxlength="120" value="' + email + '"') +
        campo('au-clave', 'Contraseña', 'password', 'autocomplete="current-password" maxlength="72"') + verClave() + err +
        '<button type="submit" class="btn pri grande" id="au-enviar">Ingresar</button>' +
        '<button type="button" class="link centro" data-modo="olvide">Olvidé mi contraseña</button></form>';
    }
    if (modo === 'crear') {
      return cab + tabs +
        '<form id="au-form" data-modo="crear" novalidate>' +
        '<div class="grid2">' + campo('au-nombre', 'Nombre', 'text', 'autocomplete="given-name" maxlength="60"') + campo('au-apellido', 'Apellido', 'text', 'autocomplete="family-name" maxlength="60"') + '</div>' +
        campo('au-tel', 'Teléfono / WhatsApp', 'tel', 'autocomplete="tel" inputmode="tel" placeholder="584141234567" maxlength="20"') +
        campo('au-dir', 'Dirección', 'text', 'autocomplete="street-address" maxlength="200"') +
        campo('au-email', 'Correo', 'email', 'autocomplete="email" inputmode="email" maxlength="120" value="' + email + '"') +
        campo('au-clave', 'Contraseña (mínimo 8, con letras y números)', 'password', 'autocomplete="new-password" maxlength="72"') +
        campo('au-clave2', 'Repite la contraseña', 'password', 'autocomplete="new-password" maxlength="72"') + verClave() +
        '<label class="check auth-terminos"><input type="checkbox" id="au-terminos"> <span>He leído y acepto los <a href="terminos.html" target="_blank" rel="noopener">Términos de uso y la Política de privacidad</a>, y autorizo el uso de mis datos para crear mi cuenta y contactarme sobre ' + nombre + '.</span></label>' + err +
        '<button type="submit" class="btn pri grande" id="au-enviar">Crear mi cuenta</button></form>';
    }
    if (modo === 'olvide') {
      return cab + '<h2 class="auth-h">Recuperar contraseña</h2><p class="nota">Escribe tu correo y te enviamos un enlace para crear una contraseña nueva.</p>' +
        '<form id="au-form" data-modo="olvide" novalidate>' +
        campo('au-email', 'Correo', 'email', 'autocomplete="email" inputmode="email" maxlength="120" value="' + email + '"') + err +
        '<button type="submit" class="btn pri grande" id="au-enviar">Enviarme el enlace</button>' +
        '<button type="button" class="link centro" data-modo="ingresar">Volver a ingresar</button></form>';
    }
    if (modo === 'nueva-clave') {
      return cab + '<h2 class="auth-h">Crea tu contraseña nueva</h2>' +
        '<form id="au-form" data-modo="nueva-clave" novalidate>' +
        campo('au-clave', 'Contraseña nueva (mínimo 8, con letras y números)', 'password', 'autocomplete="new-password" maxlength="72"') +
        campo('au-clave2', 'Repite la contraseña', 'password', 'autocomplete="new-password" maxlength="72"') + verClave() + err +
        '<button type="submit" class="btn pri grande" id="au-enviar">Guardar y entrar</button></form>';
    }
    // 'revisa': mensaje final
    return cab + '<h2 class="auth-h">' + esc(ctx.titulo || '') + '</h2><p class="texto">' + esc(ctx.texto || '') + '</p>' +
      '<button type="button" class="btn pri grande" data-modo="ingresar" data-email="' + email + '">Ir a ingresar</button>';
  }

  function mostrar(modo, ctx) {
    overlay.innerHTML = '<div class="auth-in">' + vista(modo, ctx) + '</div>';
    var f = overlay.querySelector('input:not([type=checkbox])');
    if (f && !f.value) {
      try {
        f.focus({ preventScroll: true });
      } catch (e) {}
    }
    overlay.scrollTop = 0;
  }

  function error(t) {
    var e = overlay.querySelector('#au-err');
    if (!e) return;
    e.textContent = t || '';
    e.hidden = !t;
  }
  function ocupado(si, txt) {
    var b = overlay.querySelector('#au-enviar');
    if (!b) return;
    if (si) {
      b.setAttribute('data-txt', b.textContent);
      b.textContent = txt || 'Un momento…';
    } else if (b.getAttribute('data-txt')) b.textContent = b.getAttribute('data-txt');
    b.disabled = !!si;
  }
  function claveValida(c, c2) {
    if (c.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
    if (!/[A-Za-z]/.test(c) || !/[0-9]/.test(c)) return 'La contraseña debe tener letras y números.';
    if (c !== c2) return 'Las contraseñas no coinciden.';
    return '';
  }
  function emailValido(e) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
  }
  function entrar() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    document.body.classList.remove('auth-abierto');
    var f = alTerminar;
    alTerminar = null;
    if (f) f();
  }

  function enviar(form, tokens) {
    var modo = form.getAttribute('data-modo');
    error('');
    if (modo === 'ingresar') {
      var e1 = val('au-email').toLowerCase(), c1 = overlay.querySelector('#au-clave').value;
      if (!emailValido(e1)) return error('Escribe tu correo.');
      if (!c1) return error('Escribe tu contraseña.');
      ocupado(true, 'Ingresando…');
      return ingresar(e1, c1).then(function (r) {
        ocupado(false);
        if (r.ok) entrar();
        else error(r.error);
      });
    }
    if (modo === 'crear') {
      var d = {
        nombre: val('au-nombre'),
        apellido: val('au-apellido'),
        telefono: val('au-tel').replace(/[\s\-().]/g, ''),
        direccion: val('au-dir'),
        email: val('au-email').toLowerCase(),
        clave: overlay.querySelector('#au-clave').value
      };
      if (d.nombre.length < 2) return error('Escribe tu nombre.');
      if (d.apellido.length < 2) return error('Escribe tu apellido.');
      if (!/^\+?[0-9]{8,15}$/.test(d.telefono)) return error('Teléfono no válido. Usa solo números con código de país (ej: 584141234567).');
      if (d.direccion.length < 5) return error('Escribe tu dirección.');
      if (!emailValido(d.email)) return error('Correo no válido.');
      var m = claveValida(d.clave, overlay.querySelector('#au-clave2').value);
      if (m) return error(m);
      if (!overlay.querySelector('#au-terminos').checked) return error('Debes aceptar los términos y la política de privacidad para continuar.');
      ocupado(true, 'Creando tu cuenta…');
      return registrar(d).then(function (r) {
        ocupado(false);
        if (!r.ok) return error(r.error);
        if (r.sesion) return entrar();
        mostrar('revisa', { titulo: 'Revisa tu correo', texto: 'Te enviamos un enlace a ' + d.email + ' para confirmar tu cuenta. Ábrelo desde este teléfono y entrarás directo. Si no llega, revisa la carpeta de spam.', email: d.email });
      });
    }
    if (modo === 'olvide') {
      var e3 = val('au-email').toLowerCase();
      if (!emailValido(e3)) return error('Escribe tu correo.');
      ocupado(true, 'Enviando…');
      return recuperar(e3).then(function (r) {
        ocupado(false);
        if (!r.ok) return error(r.error);
        mostrar('revisa', { titulo: 'Revisa tu correo', texto: 'Si ' + e3 + ' tiene una cuenta, te enviamos un enlace para crear una contraseña nueva. Ábrelo desde este teléfono.', email: e3 });
      });
    }
    if (modo === 'nueva-clave') {
      var c4 = overlay.querySelector('#au-clave').value;
      var m4 = claveValida(c4, overlay.querySelector('#au-clave2').value);
      if (m4) return error(m4);
      ocupado(true, 'Guardando…');
      return cambiarClave(tokens, c4).then(function (r) {
        ocupado(false);
        if (r.ok) entrar();
        else error(r.error);
      });
    }
  }

  function pantalla(modo, ctx, tokens) {
    overlay = document.createElement('div');
    overlay.className = 'auth';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Cuenta');
    document.body.appendChild(overlay);
    document.body.classList.add('auth-abierto');
    overlay.addEventListener('click', function (e) {
      var b = e.target.closest('[data-modo]');
      if (b && b.tagName === 'BUTTON' && b.type === 'button') {
        mostrar(b.getAttribute('data-modo'), { email: b.getAttribute('data-email') || val('au-email') });
      }
    });
    overlay.addEventListener('change', function (e) {
      if (e.target.id === 'au-ver') overlay.querySelectorAll('input[type=password],input[data-clave]').forEach(function (i) {
        i.type = e.target.checked ? 'text' : 'password';
        i.setAttribute('data-clave', '1');
      });
    });
    overlay.addEventListener('submit', function (e) {
      e.preventDefault();
      enviar(e.target, tokens);
    });
    mostrar(modo, ctx);
  }

  /* ---------- enlaces del correo (confirmar cuenta / recuperar contraseña) ---------- */

  function leerHash() {
    var h = location.hash || '';
    if (h.indexOf('access_token=') < 0 && h.indexOf('error_description=') < 0) return null;
    var p = new URLSearchParams(h.replace(/^#/, ''));
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch (e) {}
    if (p.get('error_description')) return { error: 'El enlace venció o ya se usó. Pide uno nuevo.' };
    return { access_token: p.get('access_token') || '', refresh_token: p.get('refresh_token') || '', expires_in: Number(p.get('expires_in')) || 3600, tipo: p.get('type') || '' };
  }

  /**
   * Puerta de entrada: ejecuta cb cuando hay sesión. Sin configuración de Supabase, ejecuta cb de inmediato.
   */
  function requerir(cb) {
    if (!configurado()) return cb();
    alTerminar = cb;
    var h = leerHash();
    if (h && h.access_token && h.tipo === 'recovery') return pantalla('nueva-clave', {}, h);
    if (h && h.access_token && h.refresh_token) {
      return api('GET', '/auth/v1/user', null, h.access_token).then(function (r) {
        guardar({ access_token: h.access_token, refresh_token: h.refresh_token, expires_in: h.expires_in, user: r.ok ? r.j : {} });
        if (h.tipo === 'signup') marcarTerminos(); // aceptó la casilla al registrarse
        var f = alTerminar;
        alTerminar = null;
        if (f) f();
      });
    }
    if (sesion()) {
      alTerminar = null;
      cb();
      refrescar();
      return;
    }
    pantalla('ingresar', { error: h && h.error });
  }

  TC.auth = {
    configurado: configurado,
    requerir: requerir,
    sesion: sesion,
    salir: salir,
    salirConfirmado: salirConfirmado,
    tokenValido: tokenValido,
    htmlCuenta: htmlCuenta,
    refrescar: refrescar
  };
})();
