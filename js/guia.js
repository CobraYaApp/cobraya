/* Guía de uso: "¿Para qué sirve CobraYa?" + recorrido corto. Se muestra sola la primera vez y siempre se puede abrir de nuevo. */
(function () {
  'use strict';
  var TC = (window.TC = window.TC || {});
  var KEY = ((window.APP_CONFIG && window.APP_CONFIG.app) || 'cobraya') + '-guia';

  var PASOS = [
    { ico: '💡', t: '¿Para qué sirve CobraYa?', h:
      '<p>CobraYa te ayuda a <b>cobrar en dólares y en bolívares sin calculadora</b>, llevar la <b>caja del día</b> y anotar a quién le <b>fiaste</b>.</p>' +
      '<ul><li>Pones el precio en $ y te dice cuántos Bs cobrar con la tasa del día.</li><li>Sabes cuánto dinero debe haber en tu caja al cerrar.</li><li>No pierdes deudas: cada cliente tiene su saldo y su recordatorio.</li><li>Tus clientes pueden hacerte pedidos por WhatsApp con un link.</li></ul>' +
      '<p class="nota">Todo se guarda en tu teléfono y funciona sin internet (solo la tasa necesita conexión para actualizarse).</p>' },
    { ico: '🏪', t: 'Primero: configura tu negocio', h:
      '<p>Abajo, en <b>Mi Negocio</b>:</p>' +
      '<ol><li><b>Datos del negocio:</b> el nombre aparece en cada ticket.</li><li><b>Datos para que te paguen:</b> tu Pago Móvil (banco, teléfono, cédula). Salen en el ticket para que el cliente te pague.</li><li><b>Catálogo express:</b> tus productos con precio en $ (lo ves en el paso 6).</li></ol>' +
      '<p class="nota">Cada sección de Mi Negocio se abre tocando su título.</p>' },
    { ico: '💱', t: 'La tasa del día', h:
      '<p>La barra de arriba muestra cuántos <b>Bs vale $1</b>. Toca el botón para elegir de dónde sale:</p>' +
      '<ul><li><b>BCV:</b> la tasa oficial.</li><li><b>Paralelo:</b> la tasa del mercado.</li><li><b>Manual:</b> tú escribes la que quieras.</li></ul>' +
      '<p>El botón <b>↻</b> la actualiza (necesita internet). Si no hay conexión, usa la última guardada. Si la tasa cambia mucho de golpe, la app te avisa y te pide confirmar antes de usarla.</p>' },
    { ico: '⚡', t: 'Cobrar', h:
      '<p>Es la pantalla principal.</p>' +
      '<ol><li>Escribe el <b>monto en dólares</b> o toca productos de tu catálogo.</li><li>Mira el total en <b>Bs</b>.</li><li>Elige cómo paga: <b>Pago Móvil, Efectivo $, Efectivo Bs, Zelle, USDT o Punto</b>. Si pagan por Pago Móvil, Zelle, USDT o Punto, puedes anotar el <b>número de referencia</b> del comprobante (es opcional): te sirve para comprobar el pago en tu banco y sale en el ticket.</li><li><b>Copiar ticket</b> para mandárselo al cliente por WhatsApp.</li><li><b>Registrar en Caja</b> para guardar la venta.</li></ol>' +
      '<p class="nota">Los tickets son comprobantes internos, no facturas fiscales.</p>' },
    { ico: '🔀', t: 'Pago mixto, vuelto y fiado', h:
      '<p>Toca <b>Pago mixto · vuelto · abono inicial de fiado</b> cuando:</p>' +
      '<ul><li>El cliente paga <b>una parte en una forma y otra parte en otra</b> (por ejemplo, la mitad en $ y la mitad en Bs).</li><li>Necesita <b>vuelto</b>: con el botón <b>El cliente paga con billete</b> escribes cuánto te dio y la app calcula el vuelto. Lo puedes dar en <b>Efectivo Bs, Efectivo $</b>, por <b>Pago Móvil</b> (a la tasa del día, y te ayuda a pedirle sus datos por WhatsApp) o dejarlo como <b>saldo a favor</b> para su próxima compra.</li><li>Se lleva el pedido <b>fiado</b>: eliges el <b>cliente</b> y lo que no paga queda como deuda. Si deja un adelanto, se registra como abono inicial.</li></ul>' },
    { ico: '🏷️', t: 'Precio dual y comprobante', h:
      '<p><b>Precio dual</b> (Mi Negocio → Precio dual): si das descuento por pagar en divisa, actívalo y escribe el porcentaje. Al cobrar verás los dos precios, y el descuento se aplica solo cuando pagan en efectivo $, Zelle o USDT.</p>' +
      '<p><b>Comprobante:</b> después de cada venta, toca <b>Comprobante</b> para verlo numerado, enviarlo, imprimirlo o guardarlo como PDF.</p>' +
      '<p class="nota">El comprobante <b>no es una factura fiscal</b>. Para facturar según el SENIAT consulta con tu contador.</p>' },
    { ico: '📦', t: 'Catálogo y link de pedido', h:
      '<p><b>Catálogo express</b> (Mi Negocio): tus productos con precio en $. Al cobrar, los tocas y la app suma sola.</p>' +
      '<p><b>Link de pedido</b> (Mi Negocio): genera un link con tu catálogo.</p>' +
      '<ol><li>Toca <b>Generar mi link</b> y cópialo.</li><li>Pégalo en tu estado de WhatsApp, Instagram o un chat.</li><li>El cliente elige cantidades, ve el total en $ y Bs y te envía el pedido a tu WhatsApp.</li></ol>' +
      '<p class="nota">El link es una foto de tu catálogo de hoy: si cambias precios, genera uno nuevo.</p>' },
    { ico: '📊', t: 'Caja', h:
      '<p>Aquí ves todo lo que vendiste en el día.</p>' +
      '<ul><li><b>Dinero real por bolsillo:</b> cuánto entró en cada forma de pago.</li><li><b>Arqueo de efectivo:</b> cuentas lo que tienes y la app te dice si cuadra.</li><li><b>Guardar cierre:</b> deja registrado el día. <b>Cerrar y enviar</b> manda el reporte por WhatsApp.</li><li>Con las flechas ves días anteriores. Si te equivocas, puedes <b>anular</b> una venta.</li></ul>' },
    { ico: '📒', t: 'Fiados', h:
      '<p>Para los clientes que te deben.</p>' +
      '<ul><li><b>+ cliente</b> para crear uno nuevo. Las deudas se crean al cobrar con Pago mixto (paso 5).</li><li>Aquí ves <b>clientes con saldo</b> y sus <b>deudas abiertas</b>.</li><li>Cuando pague, registra un <b>abono</b>: el saldo baja solo. Puedes anular un abono si fue un error.</li><li>Manda un <b>recordatorio de pago</b> por WhatsApp con un toque.</li></ul>' +
      '<p class="nota">Si la deuda es en dólares, también la ves en Bs con la tasa de hoy.</p>' },
    { ico: '✨', t: 'Más herramientas', h:
      '<ul><li><b>📲 Pedir pago por WhatsApp</b> (arriba en Cobrar): escribes el monto y le mandas al cliente el total en $ y Bs con tus datos de pago.</li><li><b>📅 Fecha prometida</b> (en Fiados, dentro de cada cliente): te avisamos el día que prometió pagar y cuando se vence.</li><li><b>⚠️ Stock bajo:</b> en el catálogo pon cuántas unidades tienes y cuándo avisarte.</li><li><b>📈 Mi negocio en números</b> (Mi Negocio): ventas, ganancia real y lo que más vendes en 7 o 30 días.</li><li><b>👥 Cajeros:</b> si varias personas cobran, agrégalas y verás cuánto vendió cada una.</li><li><b>☁️ Copia en la nube:</b> guarda tus datos en tu cuenta y recupéralos si cambias de teléfono.</li></ul>' },
    { ico: '🛡️', t: 'Respaldo, impuestos y tu cuenta', h:
      '<ul><li><b>Respaldo:</b> tus ventas viven solo en tu teléfono. En Mi Negocio → Respaldo descarga uno <b>cada semana</b>. Sirve para recuperar todo si cambias de teléfono. También puedes sacar tus ventas a Excel (CSV).</li><li><b>IGTF:</b> déjalo apagado, salvo que el SENIAT te haya notificado como Sujeto Pasivo Especial. Consulta con tu contador.</li><li><b>Instalar:</b> usa “Instalar CobraYa” para tenerla como app en tu pantalla de inicio.</li><li><b>Mi plan:</b> tienes 7 días de prueba gratis y después el plan cuesta US$ 5 al mes. En Mi Negocio → Mi plan ves cuántos días te quedan y cómo activarlo.</li><li><b>Mi cuenta:</b> aquí cierras sesión.</li></ul>' +
      '<p class="nota">Puedes volver a esta guía en <b>Mi Negocio → Guía de uso</b>. Para practicar, usa “Ver con datos de ejemplo” en Cobrar.</p>' }
  ];

  function marcar() {
    try {
      localStorage.setItem(KEY, '1');
    } catch (e) {}
  }
  function vista() {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch (e) {
      return true;
    }
  }

  function abrir(inicio) {
    var i = inicio || 0;
    var sh = TC.ui.abrirSheet({ titulo: 'Guía de uso', html: '<div class="guia"></div>', onCerrar: marcar });
    var cont = sh.el.querySelector('.guia');
    function pintar() {
      var p = PASOS[i];
      var puntos = PASOS.map(function (_, k) {
        return '<i class="' + (k === i ? 'on' : '') + '"></i>';
      }).join('');
      cont.innerHTML =
        '<div class="guia-ico" aria-hidden="true">' + p.ico + '</div><h3 class="guia-t">' + p.t + '</h3><div class="guia-c">' + p.h + '</div>' +
        '<div class="guia-pts" aria-hidden="true">' + puntos + '</div>' +
        '<div class="acciones">' + (i > 0 ? '<button type="button" class="btn sec" data-g="atras">Atrás</button>' : '') +
        '<button type="button" class="btn pri" data-g="sig">' + (i < PASOS.length - 1 ? 'Siguiente' : 'Empezar') + '</button></div>' +
        (i < PASOS.length - 1 ? '<button type="button" class="link centro" data-g="saltar">Saltar guía</button>' : '');
    }
    cont.addEventListener('click', function (e) {
      var b = e.target.closest('[data-g]');
      if (!b) return;
      var a = b.getAttribute('data-g');
      if (a === 'atras' && i > 0) i--;
      else if (a === 'sig' && i < PASOS.length - 1) i++;
      else if (a === 'sig' || a === 'saltar') return sh.cerrar();
      pintar();
      sh.el.scrollTop = 0;
    });
    pintar();
    return sh;
  }

  TC.guia = {
    abrir: abrir,
    primeraVez: function () {
      if (!vista()) abrir(0);
    }
  };
})();
