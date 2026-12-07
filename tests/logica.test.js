/* Pruebas de la lógica de negocio (sin navegador). Ejecutar:  node --test tests/ */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// localStorage simulado
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => void mem.set(k, String(v)),
  removeItem: (k) => void mem.delete(k),
  key: (i) => Array.from(mem.keys())[i] ?? null,
  get length() {
    return mem.size;
  }
};
for (const f of ['util', 'calculadora', 'storage', 'tasa-api', 'caja', 'fiados']) require(path.join('..', 'js', f + '.js'));
const TC = globalThis.TC;
const { U } = { U: TC.util };
const C = TC.calc;

function reset(neg = {}) {
  mem.clear();
  TC.store.init();
  const d = TC.store.data;
  Object.assign(d.negocio, { fuente_tasa: 'manual', tasa_manual: 100 }, neg);
  d.clientes.length = 0;
  return d;
}
const igtfOn = { igtf_activo: true, igtf_pct: 3, igtf_metodos: ['efectivo_usd', 'zelle', 'usdt'] };
const cercano = (a, b, eps = 0.011) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

/* ---------------- util ---------------- */
test('parseNum entiende coma y punto', () => {
  const p = U.parseNum;
  assert.equal(p('12,5'), 12.5);
  assert.equal(p('12.5'), 12.5);
  assert.equal(p('1.234,56'), 1234.56);
  assert.equal(p('1,234.56'), 1234.56);
  assert.equal(p('1.234'), 1234);
  assert.equal(p('0.125'), 0.125);
  assert.equal(p(',5'), 0.5);
  assert.equal(p(''), 0);
  assert.equal(p('abc'), 0);
  assert.equal(p('1.234.567'), 1234567);
  assert.equal(p('Bs 9.354,82'), 9354.82);
});
test('round2 y fmt', () => {
  assert.equal(U.round2(1.005), 1.01);
  assert.equal(U.round2(2.675), 2.68);
  assert.equal(U.round2(-1.005), -1.01);
  assert.equal(U.round2(0.1 + 0.2), 0.3);
  assert.equal(U.fmt(1234.5), '1.234,50');
  assert.equal(U.fmt(0), '0,00');
  assert.equal(U.fmt(-0.001), '0,00');
  assert.equal(U.usd(-5), '-$5,00');
  assert.equal(U.fmt(935.4819, 4), '935,4819');
});
test('teléfonos y escape', () => {
  assert.equal(U.normTel('0414-123 4567'), '584141234567');
  assert.equal(U.normTel('+58 414 1234567'), '584141234567');
  assert.equal(U.normTel('584141234567'), '584141234567');
  assert.equal(U.normTel('4141234567'), '584141234567');
  assert.equal(U.normTel('573001234567'), '573001234567');
  assert.equal(U.normTel(''), '');
  assert.equal(U.esc('<img src=x onerror=1>"\''), '&lt;img src=x onerror=1&gt;&quot;&#39;');
});
test('base64url UTF-8 ida y vuelta', () => {
  const s = JSON.stringify({ n: 'Panadería Ñandú 🥖', p: [['Pan', 1.5]] });
  assert.equal(U.b64urlDecode(U.b64urlEncode(s)), s);
});
test('sumarDias / diaKey', () => {
  assert.equal(U.sumarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(U.sumarDias('2026-03-01', -1), '2026-02-28');
});

/* ---------------- motor de cobro ---------------- */
const SIN = { activo: false, pct: 0, metodos: [] };
const CON = { activo: true, pct: 3, metodos: ['efectivo_usd', 'zelle', 'usdt'] };

test('pago exacto en Bs: sin pendiente ni vuelto', () => {
  const r = C.resolver(10, [{ metodo: 'pago_movil', monto: 1000 }], 100, SIN);
  assert.equal(r.pendienteUsd, 0);
  assert.equal(r.vueltoUsd, 0);
  assert.equal(r.igtfUsd, 0);
});
test('pago parcial genera pendiente en USD', () => {
  const r = C.resolver(10, [{ metodo: 'pago_movil', monto: 400 }], 100, SIN);
  assert.equal(r.pendienteUsd, 6);
  assert.equal(r.cubiertoUsd, 4);
});
test('sobrepago en efectivo genera vuelto', () => {
  const r = C.resolver(12.5, [{ metodo: 'efectivo_usd', monto: 20 }], 100, SIN);
  assert.equal(r.vueltoUsd, 7.5);
  assert.equal(r.pendienteUsd, 0);
});
test('IGTF desactivado por defecto: Zelle no suma impuesto', () => {
  const r = C.resolver(10, [{ metodo: 'zelle', monto: 10 }], 100, SIN);
  assert.equal(r.igtfUsd, 0);
  assert.equal(r.pendienteUsd, 0);
});
test('IGTF 3% sobre pago en divisas', () => {
  let r = C.resolver(10, [{ metodo: 'efectivo_usd', monto: 10.3 }], 100, CON);
  assert.equal(r.igtfUsd, 0.3);
  assert.equal(r.pendienteUsd, 0);
  assert.equal(r.vueltoUsd, 0);
  r = C.resolver(10, [{ metodo: 'efectivo_usd', monto: 10 }], 100, CON);
  assert.ok(r.pendienteUsd > 0 && r.pendienteUsd <= 0.31);
  r = C.resolver(10, [{ metodo: 'efectivo_usd', monto: 20 }], 100, CON);
  assert.equal(r.igtfUsd, 0.3);
  assert.equal(r.vueltoUsd, 9.7);
});
test('IGTF solo sobre la parte pagada en divisas (pago mixto)', () => {
  // $10: 4$ en Pago Móvil (Bs 400) + resto en efectivo $
  const sug = C.sugerir('efectivo_usd', 10, [{ metodo: 'pago_movil', monto: 400 }], 100, CON);
  assert.equal(sug, 6.18); // 6 × 1.03
  const r = C.resolver(10, [{ metodo: 'pago_movil', monto: 400 }, { metodo: 'efectivo_usd', monto: sug }], 100, CON);
  assert.equal(r.igtfUsd, 0.18);
  assert.equal(r.pendienteUsd, 0);
  assert.equal(r.vueltoUsd, 0);
});
test('IGTF no se cobra si los Bs ya cubren todo', () => {
  const r = C.resolver(10, [{ metodo: 'pago_movil', monto: 1000 }, { metodo: 'zelle', monto: 5 }], 100, CON);
  assert.equal(r.igtfUsd, 0);
  assert.equal(r.vueltoUsd, 5);
});
test('PROPIEDAD: el monto sugerido siempre cierra la venta exacta', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
  for (let i = 0; i < 3000; i++) {
    const sub = Math.round((0.5 + rnd() * 400) * 100) / 100;
    const tasa = Math.round((30 + rnd() * 1500) * 10000) / 10000;
    const cfg = rnd() < 0.5 ? SIN : CON;
    const m1 = C.ORDEN_METODOS[Math.floor(rnd() * 6)];
    const m2 = C.ORDEN_METODOS[Math.floor(rnd() * 6)];
    // primer pago parcial aleatorio
    const mon1 = C.METODOS[m1].moneda === 'USD' ? sub * rnd() * 0.9 : sub * rnd() * 0.9 * tasa;
    const p1 = [{ metodo: m1, monto: Math.round(mon1 * 100) / 100 }];
    const sug = C.sugerir(m2, sub, p1, tasa, cfg);
    const r = C.resolver(sub, p1.concat([{ metodo: m2, monto: sug }]), tasa, cfg);
    assert.equal(r.pendienteUsd, 0, `pendiente ${r.pendienteUsd} sub=${sub} tasa=${tasa} ${m1}/${m2}`);
    assert.ok(r.vueltoUsd <= 0.02, `vuelto ${r.vueltoUsd}`);
  }
});

/* ---------------- venta, caja, fiados ---------------- */
test('venta pagada en Bs registra tasa, total y pago', () => {
  reset();
  const v = TC.caja.registrarVenta({ montoLibre: 12.5, concepto: 'Corte', pagos: [{ metodo: 'pago_movil', monto: 1250, ref: '4821' }] });
  assert.equal(v.estado, 'pagada');
  assert.equal(v.total_bs, 1250);
  assert.equal(v.tasa, 100);
  assert.equal(v.pagos[0].ref, '4821');
  assert.equal(TC.store.data.ventas.length, 1);
});
test('exige monto, método y tasa', () => {
  reset();
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 0, pagos: [] }), /monto/i);
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 5, pagos: [] }), /cómo pagó/i);
  reset({ tasa_manual: 0 });
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 5, pagos: [{ metodo: 'zelle', monto: 5 }] }), /tasa/i);
});
test('vuelto en Bs queda como salida de efectivo Bs en la caja', () => {
  reset();
  TC.caja.registrarVenta({ montoLibre: 12.5, pagos: [{ metodo: 'efectivo_usd', monto: 20 }], vueltoMetodo: 'efectivo_bs' });
  const r = TC.caja.resumenDia(U.diaKey());
  assert.equal(r.bolsillos.efectivo_usd.monto, 20);
  assert.equal(r.bolsillos.efectivo_bs.monto, -750);
  assert.equal(r.cobradoUsd, 12.5);
});
test('fiado: exige cliente, ancla deuda en USD y abono en Bs usa la tasa del momento', () => {
  const d = reset();
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 50, pagos: [] }), /cliente/i);
  const cli = TC.caja.upsertCliente('María Pérez', '0414-1234567');
  const v = TC.caja.registrarVenta({ montoLibre: 50, concepto: 'Mercado', clienteId: cli.id, pagos: [{ metodo: 'efectivo_usd', monto: 10 }] });
  assert.equal(v.estado, 'fiada');
  assert.equal(v.saldo_usd, 40);
  assert.equal(TC.fiados.saldoCliente(cli.id), 40);
  d.negocio.tasa_manual = 200; // la tasa sube; la deuda en $ no cambia
  assert.equal(TC.fiados.saldoCliente(cli.id), 40);
  const ab = TC.fiados.abonar({ clienteId: cli.id, pagos: [{ metodo: 'pago_movil', monto: 2000 }] }); // 2000/200 = $10
  assert.equal(ab.aplicado_usd, 10);
  assert.equal(TC.fiados.saldoCliente(cli.id), 30);
  assert.equal(TC.caja.resumenDia(U.diaKey()).abonadoUsd, 10);
});
test('abonos se aplican a la deuda más antigua primero y saldan al llegar a 0', () => {
  reset();
  const cli = TC.caja.upsertCliente('Juan');
  const a = TC.caja.registrarVenta({ montoLibre: 10, clienteId: cli.id, pagos: [] });
  a.fecha = '2026-01-01T10:00:00.000Z';
  a.dia = '2026-01-01';
  const b = TC.caja.registrarVenta({ montoLibre: 20, clienteId: cli.id, pagos: [] });
  TC.fiados.abonar({ clienteId: cli.id, pagos: [{ metodo: 'efectivo_usd', monto: 15 }] });
  assert.equal(a.saldo_usd, 0);
  assert.equal(a.estado, 'pagada');
  assert.equal(b.saldo_usd, 15);
  TC.fiados.abonar({ clienteId: cli.id, pagos: [{ metodo: 'efectivo_usd', monto: 15 }] });
  assert.equal(TC.fiados.saldoCliente(cli.id), 0);
  assert.equal(TC.fiados.deudores().length, 0);
});
test('abono mayor a la deuda devuelve vuelto', () => {
  reset();
  const cli = TC.caja.upsertCliente('Ana');
  TC.caja.registrarVenta({ montoLibre: 8, clienteId: cli.id, pagos: [] });
  const ab = TC.fiados.abonar({ clienteId: cli.id, pagos: [{ metodo: 'efectivo_usd', monto: 10 }], vueltoMetodo: 'efectivo_usd' });
  assert.equal(ab.aplicado_usd, 8);
  assert.equal(ab.pagos.find((p) => p.tipo === 'vuelto').monto, -2);
  assert.equal(TC.caja.resumenDia(U.diaKey()).bolsillos.efectivo_usd.monto, 8);
});
test('anular abono restituye la deuda; anular venta con abonos se bloquea', () => {
  reset();
  const cli = TC.caja.upsertCliente('Luis');
  const v = TC.caja.registrarVenta({ montoLibre: 30, clienteId: cli.id, pagos: [] });
  const ab = TC.fiados.abonar({ clienteId: cli.id, pagos: [{ metodo: 'efectivo_usd', monto: 30 }] });
  assert.equal(v.estado, 'pagada');
  assert.throws(() => TC.caja.anularVenta(v.id, 'error'), /abonos/i);
  TC.fiados.anularAbono(ab.id);
  assert.equal(v.estado, 'fiada');
  assert.equal(v.saldo_usd, 30);
  assert.equal(TC.caja.resumenDia(U.diaKey()).abonadoUsd, 0);
  TC.caja.anularVenta(v.id, 'cliente canceló');
  assert.equal(TC.fiados.saldoCliente(cli.id), 0);
});
test('anular venta saca el dinero de la caja y devuelve el stock', () => {
  const d = reset();
  d.productos.push({ id: 'p1', nombre: 'Pan', precio_usd: 2, costo_usd: 1, stock: 10, controla_stock: true, activo: true });
  const v = TC.caja.registrarVenta({ items: [{ producto_id: 'p1', nombre: 'Pan', cant: 3, precio_usd: 2, costo_usd: 1 }], pagos: [{ metodo: 'efectivo_usd', monto: 6 }] });
  assert.equal(d.productos[0].stock, 7);
  assert.equal(TC.caja.resumenDia(U.diaKey()).bolsillos.efectivo_usd.monto, 6);
  TC.caja.anularVenta(v.id, 'devolución');
  assert.equal(d.productos[0].stock, 10);
  assert.equal(TC.caja.resumenDia(U.diaKey()).bolsillos.efectivo_usd.monto, 0);
});
test('ganancia estimada solo cuenta productos con costo', () => {
  const d = reset();
  TC.caja.registrarVenta({ items: [{ producto_id: null, nombre: 'Pan', cant: 4, precio_usd: 2, costo_usd: 1.2 }], montoLibre: 2, pagos: [{ metodo: 'efectivo_usd', monto: 10 }] });
  const r = TC.caja.resumenDia(U.diaKey());
  assert.equal(r.vendidoUsd, 10);
  assert.equal(r.gananciaUsd, 3.2);
  assert.equal(r.coberturaCosto, 80);
});
test('IGTF activo: se registra aparte y cuenta en el reporte', () => {
  reset(igtfOn);
  const sug = C.sugerir('efectivo_usd', 10, [], 100, C.cfgIgtf(TC.store.data.negocio));
  assert.equal(sug, 10.3);
  const v = TC.caja.registrarVenta({ montoLibre: 10, pagos: [{ metodo: 'efectivo_usd', monto: sug }] });
  assert.equal(v.igtf_usd, 0.3);
  assert.equal(v.total_bs, 1030);
  const r = TC.caja.resumenDia(U.diaKey());
  assert.equal(r.igtfUsd, 0.3);
  assert.equal(r.vendidoUsd, 10);
  assert.equal(r.cobradoUsd, 10.3);
});
test('arqueo: esperado = fondo + movimientos de efectivo', () => {
  reset();
  TC.caja.registrarVenta({ montoLibre: 10, pagos: [{ metodo: 'efectivo_bs', monto: 1000 }] });
  TC.caja.registrarVenta({ montoLibre: 5, pagos: [{ metodo: 'efectivo_usd', monto: 5 }] });
  const c = TC.caja.guardarCierre({ dia: U.diaKey(), fondo_bs: 500, fondo_usd: 20, contado_bs: 1490, contado_usd: 25 });
  assert.equal(c.esperado_bs, 1500);
  assert.equal(c.esperado_usd, 25);
  assert.equal(c.dif_bs, -10);
  assert.equal(c.dif_usd, 0);
  assert.equal(TC.store.data.cierres.length, 1);
  TC.caja.guardarCierre({ dia: U.diaKey(), fondo_bs: 0, fondo_usd: 0 });
  assert.equal(TC.store.data.cierres.length, 1); // reemplaza, no duplica
  assert.match(TC.caja.reporteTexto(U.diaKey()), /CIERRE DE CAJA/);
});
test('ticket y recordatorio incluyen tasa, totales y datos de pago', () => {
  const d = reset({ nombre: 'Café Ñ', pm_banco: 'Banesco (0134)', pm_cedula: 'V-123', pm_telefono: '0414-1', zelle: 'a@b.com' });
  const t = C.ticketTexto({ neg: d.negocio, items: [{ nombre: 'Café', cant: 2, precio_usd: 1.5 }], subtotalUsd: 3, igtfUsd: 0, tasa: 935.4819, etiquetaTasa: 'BCV', modo: 'cotizacion' });
  assert.match(t, /CAFÉ Ñ/);
  assert.match(t, /TOTAL: \$3,00/);
  assert.match(t, /TOTAL Bs: 2\.806,45/);
  assert.match(t, /Pago Móvil:\* Banesco \(0134\) · V-123 · 0414-1/);
  assert.match(t, /Zelle:\* a@b\.com/);
  assert.match(t, /Documento no fiscal/);
});
test('CSV neutraliza fórmulas', () => {
  reset();
  TC.caja.registrarVenta({ montoLibre: 5, clienteNombre: '=2+2', pagos: [{ metodo: 'efectivo_usd', monto: 5 }] });
  const csv = TC.caja.csvVentas();
  assert.ok(csv.includes('"\'=2+2"'));
  assert.ok(csv.startsWith('﻿'));
});

/* ---------------- tasas ---------------- */
test('extraer toma promedio y descarta basura', () => {
  const x = TC.tasa.extraer;
  assert.equal(x({ promedio: 935.4819, compra: null, venta: null }), 935.4819);
  assert.equal(x({ venta: 40 }), 40);
  assert.equal(x({ promedio: 0 }), 0);
  assert.equal(x({ promedio: 'abc' }), 0);
  assert.equal(x(null), 0);
});
test('salto sospechoso: >25% frente a tasa reciente', () => {
  const prev = { valor: 100, obtenido: Date.now() };
  assert.equal(TC.tasa.saltoSospechoso(110, prev), false);
  assert.equal(TC.tasa.saltoSospechoso(140, prev), true);
  assert.equal(TC.tasa.saltoSospechoso(10, prev), true);
  assert.equal(TC.tasa.saltoSospechoso(500, { valor: 100, obtenido: Date.now() - 30 * 864e5 }), false);
  assert.equal(TC.tasa.saltoSospechoso(500, null), false);
});
test('refrescar guarda caché, sobrevive a fallos y retiene tasas sospechosas', async () => {
  const d = reset({ fuente_tasa: 'bcv' });
  let modo = 'ok';
  globalThis.fetch = async (url) => {
    if (modo === 'caido') throw new Error('sin red');
    const valor = url.includes('paralelo') ? 1080.667065 : modo === 'salto' ? 5000 : 935.4819;
    return { ok: true, json: async () => ({ promedio: valor, fechaActualizacion: '2026-12-04T00:00:00-04:00' }) };
  };
  let r = await TC.tasa.refrescar();
  assert.deepEqual(r.ok.sort(), ['bcv', 'paralelo']);
  assert.equal(TC.tasa.actual().valor, 935.4819);
  assert.equal(TC.tasa.fechaVigencia(d.tasas.bcv.fecha_api), '04/12');
  modo = 'caido';
  r = await TC.tasa.refrescar();
  assert.equal(r.error.length, 2);
  assert.equal(TC.tasa.actual().valor, 935.4819); // sigue la caché
  modo = 'salto';
  r = await TC.tasa.refrescar();
  assert.deepEqual(r.sospechosa, ['bcv']);
  assert.equal(TC.tasa.actual().valor, 935.4819);
  assert.equal(TC.tasa.actual().pendiente.valor, 5000);
  TC.tasa.aceptarPendiente('bcv');
  assert.equal(TC.tasa.actual().valor, 5000);
});
test('sin tasa disponible la tasa actual es 0 y la venta se bloquea', () => {
  reset({ fuente_tasa: 'bcv' });
  assert.equal(TC.tasa.actual().valor, 0);
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 5, pagos: [{ metodo: 'zelle', monto: 5 }] }), /tasa/i);
});

/* ---------------- almacenamiento ---------------- */
test('respaldo: exportar → borrar → importar restaura todo', () => {
  reset();
  const cli = TC.caja.upsertCliente('Pedro', '0412');
  TC.caja.registrarVenta({ montoLibre: 5, clienteId: cli.id, pagos: [] });
  const copia = JSON.parse(JSON.stringify(TC.store.exportar()));
  TC.store.borrarTodo();
  assert.equal(TC.store.data.ventas.length, 0);
  const r = TC.store.importar(copia);
  assert.ok(r.ok);
  assert.equal(TC.store.data.ventas.length, 1);
  assert.equal(TC.store.data.clientes[0].nombre, 'Pedro');
  // y sobrevive a recargar (lee de localStorage)
  TC.store.init();
  assert.equal(TC.store.data.ventas.length, 1);
});
test('importar rechaza archivos ajenos o corruptos', () => {
  reset();
  assert.equal(TC.store.importar({ app: 'otra' }).ok, false);
  assert.equal(TC.store.importar({ app: 'tasacaja-ve', version: 1, datos: { ventas: 'x' } }).ok, false);
  assert.equal(TC.store.importar(null).ok, false);
});
test('dato corrupto en disco: se rescata copia y la app arranca', () => {
  reset();
  mem.set('tc1.ventas', '{roto');
  TC.store.init();
  assert.equal(TC.store.data.ventas.length, 0);
  assert.ok(Array.from(mem.keys()).some((k) => k.startsWith('tc1.corrupto.ventas')));
  assert.ok(TC.store.avisos.length > 0);
});
