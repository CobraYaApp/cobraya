/* CobraYa — util.js
 * Utilidades puras (números, fechas, teléfonos) y ayudas de DOM. Sin dependencias.
 * Se carga como script clásico (no módulo) para que funcione también abriendo index.html con doble clic.
 */
(function () {
  'use strict';
  var root = typeof globalThis !== 'undefined' ? globalThis : self;
  var TC = (root.TC = root.TC || {});

  /* ---------- Números ---------- */

  // Redondeo contable a 2 decimales (mitad hacia afuera, tolera 1.005 → 1.01).
  function round2(x) {
    var n = Number(x);
    if (!isFinite(n)) return 0;
    var r = (n < 0 ? -1 : 1) * Math.round(Math.abs(n) * 100 + 1e-7) / 100;
    return r === 0 ? 0 : r;
  }

  // Formato venezolano determinista: 1.234,56
  function fmt(n, d) {
    d = d == null ? 2 : d;
    n = Number(n);
    if (!isFinite(n)) n = 0;
    var neg = n < 0;
    var s = Math.abs(n).toFixed(d);
    var parts = s.split('.');
    var ent = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    var out = ent + (d > 0 ? ',' + parts[1] : '');
    if (neg && Number(s) !== 0) out = '-' + out;
    return out;
  }
  function usd(n) {
    var s = fmt(n, 2);
    return s[0] === '-' ? '-$' + s.slice(1) : '$' + s;
  }
  function bs(n) {
    return 'Bs ' + fmt(n, 2);
  }

  // Convierte texto de un input a número. Acepta coma o punto decimal.
  //  "12,5"→12.5  "1.234,56"→1234.56  "1,234.56"→1234.56  "1.234"→1234 (miles)  "0.125"→0.125
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v == null ? '' : v).replace(/\s/g, '').replace(/[^\d.,\-]/g, '');
    if (!s) return 0;
    var neg = s.charAt(0) === '-';
    s = s.replace(/-/g, '');
    var lc = s.lastIndexOf(','),
      ld = s.lastIndexOf('.');
    var dec = -1;
    if (lc >= 0 && ld >= 0) {
      dec = Math.max(lc, ld);
    } else if (lc >= 0 || ld >= 0) {
      var p = Math.max(lc, ld),
        sep = s.charAt(p);
      var count = s.split(sep).length - 1;
      var tail = s.length - p - 1;
      if (count > 1) dec = -1;
      else if (tail === 3 && p > 0 && s.slice(0, p) !== '0') dec = -1;
      else dec = p;
    }
    var out =
      dec >= 0
        ? s.slice(0, dec).replace(/[.,]/g, '') + '.' + s.slice(dec + 1).replace(/[.,]/g, '')
        : s.replace(/[.,]/g, '');
    var n = parseFloat(out);
    if (!isFinite(n)) return 0;
    return neg ? -n : n;
  }

  /* ---------- Fechas ---------- */

  function pad(n) {
    return (n < 10 ? '0' : '') + n;
  }
  // Día calendario LOCAL del comerciante (YYYY-MM-DD). La caja se agrupa por este valor.
  function diaKey(d) {
    d = d ? new Date(d) : new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function fmtDia(key) {
    var p = String(key).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(key);
  }
  function fmtDiaCorto(key) {
    var p = String(key).split('-');
    return p.length === 3 ? p[2] + '/' + p[1] : String(key);
  }
  function fmtHora(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var h = d.getHours(),
      ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return h + ':' + pad(d.getMinutes()) + ' ' + ap;
  }
  function fmtFechaHora(iso) {
    return fmtDia(diaKey(iso)) + ' ' + fmtHora(iso);
  }
  function sumarDias(key, n) {
    var p = key.split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]) + n, 12, 0, 0);
    return diaKey(d);
  }
  function hace(ts, ahora) {
    var s = Math.max(0, Math.round(((ahora || Date.now()) - ts) / 1000));
    if (s < 60) return 'hace instantes';
    var m = Math.round(s / 60);
    if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60);
    if (h < 48) return 'hace ' + h + ' h';
    return 'hace ' + Math.round(h / 24) + ' días';
  }

  /* ---------- Identificadores / texto ---------- */

  function uid() {
    var c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    var b = new Uint8Array(16);
    if (c && c.getRandomValues) c.getRandomValues(b);
    else for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map
      .call(b, function (x) {
        return (x < 16 ? '0' : '') + x.toString(16);
      })
      .join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ---------- Teléfono / WhatsApp ---------- */

  // Normaliza a formato internacional sin "+". 0414-1234567 → 584141234567
  function normTel(raw, cc) {
    var d = String(raw || '').replace(/\D/g, '');
    if (!d) return '';
    cc = String(cc || '58').replace(/\D/g, '') || '58';
    if (d.indexOf('00') === 0) d = d.slice(2);
    if (d.indexOf(cc) === 0 && d.length >= cc.length + 10) return d;
    if (d.charAt(0) === '0') d = d.slice(1);
    if (d.length === 10) return cc + d;
    return d;
  }
  function waLink(tel, texto) {
    return 'https://wa.me/' + (tel || '') + '?text=' + encodeURIComponent(texto || '');
  }

  /* ---------- Base64 URL con UTF-8 (link de pedido) ---------- */

  function b64urlEncode(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(b64) {
    var s = String(b64).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ---------- DOM ---------- */

  function copiarTexto(texto) {
    function viejo() {
      try {
        var ta = document.createElement('textarea');
        ta.value = texto;
        ta.setAttribute('readonly', '');
        ta.className = 'fuera-de-pantalla';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, texto.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch (e) {
        return false;
      }
    }
    if (root.navigator && navigator.clipboard && root.isSecureContext) {
      return navigator.clipboard.writeText(texto).then(
        function () {
          return true;
        },
        function () {
          return viejo();
        }
      );
    }
    return Promise.resolve(viejo());
  }

  function toast(msg, tipo) {
    var cont = document.getElementById('toast-root');
    if (!cont) return;
    var el = document.createElement('div');
    el.className = 'toast ' + (tipo || '');
    el.textContent = msg;
    cont.appendChild(el);
    setTimeout(function () {
      el.classList.add('saliendo');
    }, 2600);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 3000);
  }

  function descargar(nombre, mime, contenido) {
    var blob = new Blob([contenido], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    a.className = 'fuera-de-pantalla';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  TC.util = {
    round2: round2,
    fmt: fmt,
    usd: usd,
    bs: bs,
    parseNum: parseNum,
    diaKey: diaKey,
    fmtDia: fmtDia,
    fmtDiaCorto: fmtDiaCorto,
    fmtHora: fmtHora,
    fmtFechaHora: fmtFechaHora,
    sumarDias: sumarDias,
    hace: hace,
    uid: uid,
    esc: esc,
    normTel: normTel,
    waLink: waLink,
    b64urlEncode: b64urlEncode,
    b64urlDecode: b64urlDecode,
    copiarTexto: copiarTexto,
    toast: toast,
    descargar: descargar
  };
})();
