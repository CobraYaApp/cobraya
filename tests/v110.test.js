'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k), key: (i) => Array.from(mem.keys())[i] ?? null, get length() { return mem.size; } };
for (const f of ['util', 'calculadora', 'storage', 'tasa-api', 'caja', 'fiados']) require(path.join(path.join(__dirname, '..', 'js'), f + '.js'));
const TC = globalThis.TC; const C = TC.calc;
function reset() { mem.clear(); TC.store.init(); const d = TC.store.data; Object.assign(d.negocio, { fuente_tasa: 'manual', tasa_manual: 100 }); return d; }

test('vuelto por pago movil: linea en Bs digitales y bolsillo', () => {
  const d = reset();
  const v = TC.caja.registrarVenta({ montoLibre: 16.5, pagos: [{ metodo: 'efectivo_usd', monto: 20 }], vueltoMetodo: 'pago_movil' });
  const l = v.pagos.find((p) => p.tipo === 'vuelto');
  assert.equal(l.metodo, 'pago_movil'); assert.equal(l.monto, -350); assert.equal(l.usd, -3.5);
  const r = TC.caja.resumenDia(v.dia);
  assert.equal(r.bolsillos.bs_digital.monto, -350);
  assert.equal(r.bolsillos.efectivo_usd.monto, 20);
  assert.match(TC.caja.ticketVenta(v), /Vuelto por Pago Móvil/);
  assert.equal(v.numero, 1);
});
test('vuelto como saldo a favor y uso en la siguiente compra; anular revierte', () => {
  const d = reset();
  const cl = TC.caja.upsertCliente('Ana', '');
  const v1 = TC.caja.registrarVenta({ montoLibre: 16.5, clienteId: cl.id, pagos: [{ metodo: 'efectivo_usd', monto: 20 }], vueltoMetodo: 'credito' });
  assert.equal(v1.credito_generado_usd, 3.5); assert.equal(TC.caja.creditoDe(cl.id), 3.5);
  assert.ok(!v1.pagos.some((p) => p.tipo === 'vuelto'));
  assert.match(TC.caja.ticketVenta(v1), /Saldo a favor para tu próxima compra: \$3,50|\$3\.50|3,50/);
  const v2 = TC.caja.registrarVenta({ montoLibre: 10, clienteId: cl.id, creditoUsd: 3.5, pagos: [{ metodo: 'efectivo_usd', monto: 6.5 }] });
  assert.equal(v2.credito_aplicado_usd, 3.5); assert.equal(v2.subtotal_usd, 10); assert.equal(v2.estado, 'pagada');
  assert.equal(TC.caja.creditoDe(cl.id), 0); assert.equal(v2.numero, 2);
  TC.caja.anularVenta(v2.id, 'x'); assert.equal(TC.caja.creditoDe(cl.id), 3.5);
  TC.caja.anularVenta(v1.id, 'x'); assert.equal(TC.caja.creditoDe(cl.id), 0);
});
test('saldo a favor sin cliente falla y no deja venta', () => {
  const d = reset();
  assert.throws(() => TC.caja.registrarVenta({ montoLibre: 5, pagos: [{ metodo: 'efectivo_usd', monto: 8 }], vueltoMetodo: 'credito' }), /cliente/);
  assert.equal(d.ventas.length, 0);
});
test('credito no puede exceder lo disponible', () => {
  const d = reset(); const cl = TC.caja.upsertCliente('Luis', ''); cl.credito_usd = 2;
  const v = TC.caja.registrarVenta({ montoLibre: 10, clienteId: cl.id, creditoUsd: 50, pagos: [{ metodo: 'efectivo_usd', monto: 8 }] });
  assert.equal(v.credito_aplicado_usd, 2); assert.equal(v.estado, 'pagada'); assert.equal(TC.caja.creditoDe(cl.id), 0);
});
test('precio dual: descuento, totales y ganancia', () => {
  const d = reset();
  const v = TC.caja.registrarVenta({ items: [{ nombre: 'A', cant: 2, precio_usd: 10, costo_usd: 6 }], descuentoPct: 25, pagos: [{ metodo: 'efectivo_usd', monto: 15 }] });
  assert.equal(v.descuento_usd, 5); assert.equal(v.subtotal_usd, 15); assert.equal(v.total_bs, 1500); assert.equal(v.estado, 'pagada');
  const r = TC.caja.resumenDia(v.dia);
  assert.equal(r.vendidoUsd, 15); assert.equal(r.descuentosUsd, 5); assert.equal(r.gananciaUsd, 3);
  assert.match(TC.caja.ticketVenta(v), /Descuento por pagar en divisa \(25%\)/);
});
test('numeracion correlativa y robusta', () => {
  const d = reset();
  const a = TC.caja.registrarVenta({ montoLibre: 1, pagos: [{ metodo: 'efectivo_usd', monto: 1 }] });
  d.meta.sec_venta = 0;
  const b = TC.caja.registrarVenta({ montoLibre: 1, pagos: [{ metodo: 'efectivo_usd', monto: 1 }] });
  assert.equal(a.numero, 1); assert.equal(b.numero, 2); assert.equal(C.numComprobante(12), '000012');
});
test('lineaVuelto sigue igual para efectivo', () => {
  assert.equal(C.lineaVuelto(2, 'efectivo_usd', 100).metodo, 'efectivo_usd');
  assert.equal(C.lineaVuelto(2, 'otro', 100).metodo, 'efectivo_bs');
  assert.equal(C.lineaVuelto(0, 'pago_movil', 100), null);
});
