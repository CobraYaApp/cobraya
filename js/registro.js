/* CobraYa — registro de interesados (landing). Sin librerías externas.
 * Dos modos:
 *  1) Con Supabase configurado (SUPABASE_URL + SUPABASE_KEY públicos/anon): guarda el registro en la tabla "leads".
 *  2) Sin configurar: abre WhatsApp con los datos ya escritos hacia el número del negocio.
 * En ambos casos el usuario debe aceptar el tratamiento de sus datos. */
(function () {
  'use strict';
  var SUPABASE_URL = 'https://gfquninofkgzofyqjsgx.supabase.co'; // Ej: https://abcd1234.supabase.co  (déjalo vacío para usar solo WhatsApp)
  var SUPABASE_KEY = 'sb_publishable_90U1LHG04umILAUi-YxtHQ_H7tXWGp7'; // clave "anon public" (segura de publicar: la tabla solo permite insertar)
  var PRODUCTO = 'cobraya';
  var TERMINOS_V = '1.3'; // súbela cuando cambies terminos.html de forma importante

  var f = document.getElementById('f-registro');
  if (!f) return;
  var msg = document.getElementById('r-msg');
  var ok = document.getElementById('r-ok');
  var btn = document.getElementById('r-enviar');
  var wa = document.getElementById('r-wa');

  function numeroWa() {
    var a = document.querySelector('a[data-wa]');
    var m = a && /wa\.me\/(\d+)/.exec(a.href || '');
    return m ? m[1] : '';
  }
  function val(id) {
    return String(document.getElementById(id).value || '').trim();
  }
  function error(t) {
    msg.textContent = t;
    msg.hidden = !t;
  }
  function textoWa(d) {
    return 'Hola, quiero probar CobraYa 30 días.\nNombre: ' + d.nombre + '\nNegocio: ' + d.negocio + (d.tipo ? ' (' + d.tipo + ')' : '') + '\nTeléfono: ' + d.telefono + '\nCorreo: ' + d.email;
  }
  function mostrarListo(d, guardado) {
    f.hidden = true;
    ok.hidden = false;
    document.getElementById('r-ok-txt').textContent = guardado
      ? '¡Listo, ' + d.nombre + '! Quedaste registrado. Te escribiremos por WhatsApp o correo para activar tu prueba de 30 días.'
      : 'Casi listo, ' + d.nombre + '. Toca el botón para enviarnos tus datos por WhatsApp y activar tu prueba de 30 días.';
    var n = numeroWa();
    wa.href = 'https://wa.me/' + n + '?text=' + encodeURIComponent(textoWa(d));
    wa.target = '_blank';
    wa.rel = 'noopener noreferrer';
    wa.textContent = guardado ? '💬 Escribirnos por WhatsApp' : '💬 Enviar mis datos por WhatsApp';
    try { localStorage.setItem('cobraya-registrado', '1'); } catch (e) {}
  }

  f.addEventListener('submit', function (ev) {
    ev.preventDefault();
    error('');
    var d = {
      nombre: val('r-nombre'),
      negocio: val('r-negocio'),
      tipo: val('r-tipo'),
      telefono: val('r-tel').replace(/[\s\-().]/g, ''),
      email: val('r-email').toLowerCase()
    };
    if (d.nombre.length < 2) return error('Escribe tu nombre.');
    if (d.negocio.length < 2) return error('Escribe el nombre de tu negocio.');
    if (!/^\+?[0-9]{8,15}$/.test(d.telefono)) return error('Teléfono no válido. Usa solo números, con código de país (ej: 584141234567).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(d.email)) return error('Correo no válido.');
    if (!document.getElementById('r-ok-acepto').checked) return error('Debes aceptar los términos y la política de privacidad para continuar.');

    if (!SUPABASE_URL || !SUPABASE_KEY) return mostrarListo(d, false);

    btn.disabled = true;
    btn.textContent = 'Enviando…';
    fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/leads', {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ nombre: d.nombre, negocio: d.negocio, tipo: d.tipo || null, telefono: d.telefono, email: d.email, producto: PRODUCTO, consentimiento: true, terminos_version: TERMINOS_V })
    })
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        mostrarListo(d, true);
      })
      .catch(function () {
        // Sin internet o servicio caído: no perdemos al interesado, lo enviamos por WhatsApp.
        mostrarListo(d, false);
      })
      .then(function () {
        btn.disabled = false;
        btn.textContent = 'Quiero mi prueba gratis';
      });
  });
})();
