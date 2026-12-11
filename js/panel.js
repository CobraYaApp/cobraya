/* Panel del dueño (solo lectura). Entras con tu cuenta; el servidor (función panel_admin) comprueba que seas administrador:
 * si no lo eres, no devuelve nada. Esta página no guarda nada en tu teléfono salvo la sesión mientras la pestaña está abierta.
 * No usa librerías ni anuncios. Los gráficos son SVG.
 */
(function () {
  'use strict';
  var CFG = window.APP_CONFIG || {};
  var URLB = String(CFG.supabaseUrl || '').replace(/\/+$/, '');
  var KEY = CFG.supabaseKey || '';
  var KS = 'panel-sesion';
  var raiz = document.getElementById('panel');
  var estado = { producto: 'cobraya', datos: null, uso: 'd7', cargando: false, msg: '' };

  var NOMBRES = { cobraya: 'CobraYa', bitacorapro: 'BitácoraPro' };

  /* ---------- utilidades ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function n0(x) {
    return String(Math.round(Number(x) || 0));
  }
  function usd(x) {
    return 'US$ ' + (Number(x) || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fechaCorta(iso) {
    if (!iso) return '—';
    var p = String(iso).slice(0, 10).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : '—';
  }
  function pct(a, b) {
    return b > 0 ? Math.round((a / b) * 100) + '%' : '—';
  }

  /* ---------- sesión ---------- */
  function leerSes() {
    try {
      return JSON.parse(sessionStorage.getItem(KS) || 'null');
    } catch (e) {
      return null;
    }
  }
  function guardarSes(j) {
    try {
      sessionStorage.setItem(KS, JSON.stringify({ at: j.access_token, rt: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 }));
    } catch (e) {}
  }
  function salir() {
    try {
      sessionStorage.removeItem(KS);
    } catch (e) {}
    estado.datos = null;
    pintar();
  }
  function auth(grant, cuerpo) {
    return fetch(URLB + '/auth/v1/token?grant_type=' + grant, {
      method: 'POST',
      headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo)
    }).then(function (r) {
      return r.json().then(
        function (j) {
          return { ok: r.ok, j: j };
        },
        function () {
          return { ok: false, j: {} };
        }
      );
    });
  }
  function token() {
    var s = leerSes();
    if (!s) return Promise.resolve(null);
    if (s.exp - 60000 > Date.now()) return Promise.resolve(s.at);
    return auth('refresh_token', { refresh_token: s.rt }).then(function (r) {
      if (r.ok && r.j.access_token) {
        guardarSes(r.j);
        return r.j.access_token;
      }
      return null;
    });
  }

  /* ---------- datos ---------- */
  function cargar() {
    estado.cargando = true;
    estado.msg = '';
    pintar();
    return token()
      .then(function (tk) {
        if (!tk) {
          salir();
          return null;
        }
        return fetch(URLB + '/rest/v1/rpc/panel_admin', {
          method: 'POST',
          headers: { apikey: KEY, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_producto: estado.producto })
        }).then(function (r) {
          return r.json().then(
            function (j) {
              return { status: r.status, ok: r.ok, j: j };
            },
            function () {
              return { status: r.status, ok: false, j: null };
            }
          );
        });
      })
      .then(function (r) {
        estado.cargando = false;
        if (!r) return;
        if (r.ok && r.j && r.j.cuentas) estado.datos = r.j;
        else {
          estado.datos = null;
          estado.msg = r.status === 403 || r.status === 401 ? 'Esta cuenta no tiene acceso al panel. Entra con la cuenta de administrador.' : 'No se pudo cargar. Revisa tu internet e inténtalo de nuevo.';
        }
        pintar();
      })
      .catch(function () {
        estado.cargando = false;
        estado.msg = 'No se pudo conectar. Revisa tu internet e inténtalo de nuevo.';
        pintar();
      });
  }

  /* ---------- piezas visuales ---------- */
  function tarjeta(valor, texto, extra) {
    return '<div class="kpi"><b>' + esc(valor) + '</b><span>' + esc(texto) + '</span>' + (extra ? '<small>' + esc(extra) + '</small>' : '') + '</div>';
  }
  function barras(serie, campo, clase, fmt) {
    var w = 300;
    var h = 70;
    var max = 0;
    serie.forEach(function (p) {
      max = Math.max(max, Number(p[campo]) || 0);
    });
    var bw = w / serie.length;
    var r = '<svg class="graf ' + clase + '" viewBox="0 0 ' + w + ' ' + (h + 14) + '" role="img" aria-label="Últimos 30 días">';
    serie.forEach(function (p, i) {
      var v = Number(p[campo]) || 0;
      var alto = max > 0 ? Math.max(v > 0 ? 2 : 0, (v / max) * h) : 0;
      r += '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (h - alto).toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + alto.toFixed(1) + '" rx="1"><title>' + esc(fechaCorta(p.dia) + ': ' + fmt(v)) + '</title></rect>';
    });
    r += '<text x="0" y="' + (h + 11) + '">' + esc(fechaCorta(serie[0].dia)) + '</text><text x="' + w + '" y="' + (h + 11) + '" text-anchor="end">' + esc(fechaCorta(serie[serie.length - 1].dia)) + '</text></svg>';
    return r;
  }
  function wa(tel, txt) {
    var t = String(tel || '').replace(/\D/g, '');
    return t.length >= 8 ? '<a class="wa" target="_blank" rel="noopener" href="https://wa.me/' + t + '?text=' + encodeURIComponent(txt) + '">WhatsApp</a>' : '<span class="sin">sin teléfono</span>';
  }
  function lista(titulo, items, texto, vacio) {
    var h = '<section class="card"><h2>' + esc(titulo) + '</h2>';
    if (!items.length) return h + '<p class="vacio">' + esc(vacio) + '</p></section>';
    h += '<ul class="lista">';
    items.forEach(function (u) {
      h += '<li><div><b>' + esc(u.nombre || u.email) + '</b><small>' + esc(u.nombre ? u.email : '') + (u.extra ? ' · ' + esc(u.extra) : '') + '</small></div>' + wa(u.telefono, texto(u)) + '</li>';
    });
    return h + '</ul></section>';
  }
  var ESTADOS = { prueba: 'Prueba', plan: 'Plan', vencida: 'Vencida', sin_abrir: 'No abrió' };

  /* ---------- pantallas ---------- */
  function pintarLogin() {
    raiz.innerHTML =
      '<section class="card login"><h1>Panel del dueño</h1><p class="sub">Entra con tu cuenta de administrador.</p>' +
      '<form id="f-login" autocomplete="on"><label>Correo<input id="p-email" type="email" autocomplete="username" required></label>' +
      '<label>Contraseña<input id="p-pass" type="password" autocomplete="current-password" required></label>' +
      '<button type="submit" class="btn" id="p-entrar">Entrar</button></form>' +
      '<p class="err" id="p-err" role="alert"' + (estado.msg ? '' : ' hidden') + '>' + esc(estado.msg) + '</p></section>';
    document.getElementById('f-login').addEventListener('submit', function (e) {
      e.preventDefault();
      var b = document.getElementById('p-entrar');
      var er = document.getElementById('p-err');
      b.disabled = true;
      b.textContent = 'Entrando…';
      er.hidden = true;
      auth('password', { email: document.getElementById('p-email').value.trim(), password: document.getElementById('p-pass').value })
        .then(function (r) {
          if (r.ok && r.j.access_token) {
            guardarSes(r.j);
            estado.msg = '';
            return cargar();
          }
          b.disabled = false;
          b.textContent = 'Entrar';
          er.textContent = r.j && r.j.error_code === 'email_not_confirmed' ? 'Esa cuenta no ha confirmado su correo.' : 'Correo o contraseña incorrectos.';
          er.hidden = false;
        })
        .catch(function () {
          b.disabled = false;
          b.textContent = 'Entrar';
          er.textContent = 'No se pudo conectar. Revisa tu internet.';
          er.hidden = false;
        });
    });
  }

  function pintarPanel() {
    var d = estado.datos;
    var h = '<header class="top"><h1>Panel ' + esc(NOMBRES[estado.producto]) + '</h1><div class="acc"><button type="button" class="chip" data-a="recargar">↻ Actualizar</button><button type="button" class="chip" data-a="salir">Salir</button></div></header>';
    h += '<div class="tabs" role="tablist">' + ['cobraya', 'bitacorapro'].map(function (p) {
      return '<button type="button" role="tab" class="tab' + (p === estado.producto ? ' on' : '') + '" data-p="' + p + '" aria-selected="' + (p === estado.producto) + '">' + NOMBRES[p] + '</button>';
    }).join('') + '</div>';
    if (estado.msg) h += '<p class="err" role="alert">' + esc(estado.msg) + '</p>';
    if (estado.cargando && !d) h += '<p class="cargando">Cargando…</p>';
    if (!d) {
      raiz.innerHTML = h;
      return;
    }
    var c = d.cuentas;
    var a = d.activos;
    var e = d.estado;
    var v = d.ventas;
    h += '<p class="sub">Actualizado ' + esc(new Date(d.generado).toLocaleString('es-VE')) + (estado.cargando ? ' · actualizando…' : '') + '</p>';

    h += '<section class="card"><h2>👥 Cuentas</h2><div class="grid">' +
      tarjeta(n0(c.registradas), 'registradas', n0(c.abrieron_app) + ' ya abrieron la app') +
      tarjeta('+' + n0(c.nuevas_hoy), 'nuevas hoy') + tarjeta('+' + n0(c.nuevas_7d), 'en 7 días') + tarjeta('+' + n0(c.nuevas_30d), 'en 30 días') + '</div></section>';

    var dif = Number(a.d7) - Number(a.semana_anterior);
    h += '<section class="card"><h2>🟢 Activos (abrieron la app)</h2><div class="grid">' +
      tarjeta(n0(a.hoy), 'hoy') + tarjeta(n0(a.d7), 'en 7 días', 'semana anterior: ' + n0(a.semana_anterior) + (dif ? ' (' + (dif > 0 ? '+' : '') + dif + ')' : '')) + tarjeta(n0(a.d30), 'en 30 días') +
      tarjeta(pct(a.volvieron, a.abrieron), 'volvieron', n0(a.volvieron) + ' de ' + n0(a.abrieron) + ' usaron 2+ días') + '</div>' +
      '<h3>Activos por día (30 días)</h3>' + barras(d.serie, 'activos', 'g-verde', n0) + '</section>';

    h += '<section class="card"><h2>⏳ Prueba y plan</h2><div class="grid">' +
      tarjeta(n0(e.prueba), 'en prueba (' + n0(d.dias_prueba) + ' días)') + tarjeta(n0(e.plan), 'con plan') + tarjeta(n0(e.vencida), 'vencidas') + tarjeta(n0(e.comparten_datos), 'comparten datos') + '</div></section>';

    h += '<section class="card"><h2>💵 Ventas (solo quienes comparten datos)</h2><div class="grid">' +
      tarjeta(usd(v.usd_hoy), 'hoy', n0(v.n_hoy) + ' ventas') + tarjeta(usd(v.usd_7d), '7 días', n0(v.n_7d) + ' ventas') + tarjeta(usd(v.usd_30d), '30 días', n0(v.n_30d) + ' ventas') + tarjeta(usd(v.abonos_usd_30d), 'abonos 30 días') + '</div>' +
      '<h3>Ventas por día (US$)</h3>' + barras(d.serie, 'ventas_usd', 'g-ambar', usd) + '</section>';

    var campo = estado.uso;
    var uso = d.uso.slice().sort(function (x, y) {
      return (Number(y[campo]) || 0) - (Number(x[campo]) || 0);
    });
    var tope = uso.length ? Number(uso[0][campo]) || 0 : 0;
    h += '<section class="card"><h2>🔝 Funciones más usadas</h2><div class="tabs mini">' +
      [['hoy', 'Hoy'], ['d7', '7 días'], ['d30', '30 días']].map(function (o) {
        return '<button type="button" class="tab' + (campo === o[0] ? ' on' : '') + '" data-u="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div>';
    if (!uso.length) h += '<p class="vacio">Todavía no hay conteos de uso. Llegan cuando los usuarios aceptan «Mis datos» en la versión nueva.</p>';
    else {
      h += '<ul class="barras">';
      uso.forEach(function (u) {
        var val = Number(u[campo]) || 0;
        if (!val) return;
        var neg = campo === 'hoy' ? '' : ' · ' + n0(campo === 'd7' ? u.negocios_7d : u.negocios_30d) + ' negocio(s)';
        h += '<li><div class="fila"><span>' + esc(u.etiqueta || u.funcion) + '</span><b>' + n0(val) + '</b></div><div class="pista"><i data-w="' + (tope ? Math.max(3, Math.round((val / tope) * 100)) : 0) + '"></i></div><small>' + esc(neg.replace(/^ · /, '')) + '</small></li>';
      });
      h += '</ul>';
    }
    h += '</section>';

    var al = d.alertas;
    h += lista('⚠️ Se registraron y no han entrado', al.sin_entrar.map(function (u) { return { nombre: u.nombre, email: u.email, telefono: u.telefono, extra: 'creada ' + fechaCorta(u.creada) }; }), function (u) {
      return 'Hola' + (u.nombre ? ' ' + u.nombre.split(' ')[0] : '') + ', soy de CobraYa. Vi que creaste tu cuenta pero no alcanzaste a entrar. ¿Te ayudo a empezar? Son 2 minutos.';
    }, 'Nadie pendiente. 👍');
    h += lista('🔁 Entraron una sola vez (hace 2+ días)', al.no_volvieron.map(function (u) { return { nombre: u.nombre, email: u.email, telefono: u.telefono, extra: 'creada ' + fechaCorta(u.creada) }; }), function (u) {
      return 'Hola' + (u.nombre ? ' ' + u.nombre.split(' ')[0] : '') + ', soy de CobraYa. ¿Pudiste probarla? Cuéntame qué te pareció o qué te faltó, para mejorarla.';
    }, 'Nadie en esta situación.');
    h += lista('⏰ Prueba por vencer (5 días)', al.por_vencer.map(function (u) { return { nombre: u.nombre, email: u.email, telefono: u.telefono, extra: u.dias + (u.dias === 1 ? ' día' : ' días') }; }), function (u) {
      return 'Hola' + (u.nombre ? ' ' + u.nombre.split(' ')[0] : '') + ', tu prueba gratis de CobraYa termina pronto. ¿Quieres activar tu plan? Te explico cómo.';
    }, 'Ninguna prueba vence en los próximos 5 días.');

    h += '<section class="card"><h2>📋 Cuentas (' + d.usuarios.length + ')</h2><div class="tabla-w"><table><thead><tr><th>Cuenta</th><th>Estado</th><th>Último uso</th><th>Días 30</th><th>US$ 30</th></tr></thead><tbody>';
    d.usuarios.forEach(function (u) {
      h += '<tr><td><b>' + esc(u.nombre || u.email) + '</b><small>' + esc(u.nombre ? u.email : '') + (u.comparte ? ' · comparte' : '') + '</small></td><td>' + esc(ESTADOS[u.estado] || u.estado) + '</td><td>' + esc(fechaCorta(u.ultimo_dia)) + '</td><td>' + n0(u.dias_activos_30) + '</td><td>' + n0(u.ventas_usd_30) + '</td></tr>';
    });
    h += '</tbody></table></div></section>';
    h += '<p class="pie">Solo tú ves esto. Los conteos de uso y las ventas son de quienes aceptaron «Mis datos». «Activos» cuenta a quien abrió la app (todas las cuentas).</p>';
    raiz.innerHTML = h;
    // anchos de las barras (por CSSOM: la política de seguridad no permite estilos escritos en el HTML)
    Array.prototype.forEach.call(raiz.querySelectorAll('i[data-w]'), function (el) {
      el.style.width = el.getAttribute('data-w') + '%';
    });
  }

  function pintar() {
    if (!leerSes()) return pintarLogin();
    pintarPanel();
  }

  raiz.addEventListener('click', function (e) {
    var b = e.target.closest('[data-a],[data-p],[data-u]');
    if (!b) return;
    if (b.getAttribute('data-a') === 'salir') return salir();
    if (b.getAttribute('data-a') === 'recargar') return cargar();
    if (b.getAttribute('data-p')) {
      estado.producto = b.getAttribute('data-p');
      estado.datos = null;
      return cargar();
    }
    if (b.getAttribute('data-u')) {
      estado.uso = b.getAttribute('data-u');
      pintar();
    }
  });

  if (!URLB || !KEY) {
    raiz.innerHTML = '<p class="err">Falta configurar la conexión (js/config.js).</p>';
  } else if (leerSes()) {
    cargar();
  } else {
    pintar();
  }
})();
