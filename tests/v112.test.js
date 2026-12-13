'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => void mem.set(k, String(v)), removeItem: (k) => void mem.delete(k), key: (i) => Array.from(mem.keys())[i] ?? null, get length() { return mem.size; } };
for (const f of ['util', 'calculadora', 'storage', 'tasa-api', 'caja', 'fiados', 'mejoras']) require(path.join(__dirname, '..', 'js', f + '.js'));
const TC = globalThis.TC;
function reset(tasa = 100) { mem.clear(); TC.store.init(); const d = TC.store.data; Object.assign(d.negocio, { fuente_tasa: 'manual', tasa_manual: tasa }); return d; }

test('pagos por confirmar: pago movil y zelle si, efectivo no; confirmar lo quita', () => {
  const d = reset();
  const v = TC.caja.registrarVenta({ montoLibre: 10, pagos: [{ metodo: 'pago_movil', monto: 1000, ref: '4821' }] });
  TC.caja.registrarVenta({ montoLibre: 5, pagos: [{ metodo: 'efectivo_usd', monto: 5 }] });
  TC.caja.registrarVenta({ montoLibre: 8, pagos: [{ metodo: 'zelle', monto: 8, ref: 'Z1' }] });
  let p = TC.mej.pendientesConfirmar(7);
  assert.equal(p.length, 2);
  const pm = p.find((x) => x.metodo === 'pago_movil');
  assert.equal(pm.ref, '4821'); assert.equal(pm.numero, v.numero);
  assert.ok(TC.mej.confirmarPago(pm.kind, pm.id, pm.pagoId));
  p = TC.mej.pendientesConfirmar(7);
  assert.equal(p.length, 1); assert.equal(p[0].metodo, 'zelle');
});
test('venta anulada no aparece por confirmar; el vuelto no cuenta', () => {
  const d = reset();
  const v = TC.caja.registrarVenta({ montoLibre: 16.5, pagos: [{ metodo: 'pago_movil', monto: 2000, ref: '1' }], vueltoMetodo: 'pago_movil' });
  assert.equal(TC.mej.pendientesConfirmar(7).length, 1);
  TC.caja.anularVenta(v.id, 'x');
  assert.equal(TC.mej.pendientesConfirmar(7).length, 0);
});
test('gastos: en dolares y en bolivares, total, anular y neto', () => {
  const d = reset(100);
  d.productos.push({ id: 'p1', nombre: 'Harina', precio_usd: 10, costo_usd: 6, activo: true });
  TC.caja.registrarVenta({ items: [{ producto_id: 'p1', nombre: 'Harina', cant: 2, precio_usd: 10, costo_usd: 6 }], pagos: [{ metodo: 'efectivo_usd', monto: 20 }] });
  const g1 = TC.mej.registrarGasto({ concepto: 'Transporte', monto: 2, moneda: 'USD' });
  const g2 = TC.mej.registrarGasto({ concepto: 'Luz', monto: 300, moneda: 'VES' });
  assert.equal(g2.monto_usd, 3);
  const dia = g1.dia;
  assert.equal(TC.mej.totalGastosUsd(dia), 5);
  const n = TC.mej.netoDia(dia);
  assert.equal(n.gastosUsd, 5);
  assert.equal(n.netoUsd, Math.round((n.gananciaUsd - 5) * 100) / 100);
  TC.mej.anularGasto(g1.id);
  assert.equal(TC.mej.totalGastosUsd(dia), 3);
  assert.throws(() => TC.mej.registrarGasto({ concepto: '', monto: 1 }), /gastaste/);
  assert.throws(() => TC.mej.registrarGasto({ concepto: 'x', monto: 0 }), /monto/);
});
test('gastos viajan en el respaldo y se restauran', () => {
  const d = reset();
  TC.mej.registrarGasto({ concepto: 'Bolsas', monto: 1.5, moneda: 'USD' });
  const copia = JSON.parse(JSON.stringify(TC.store.exportar()));
  reset();
  assert.equal(TC.store.data.gastos.length, 0);
  assert.ok(TC.store.importar(copia).ok);
  assert.equal(TC.store.data.gastos.length, 1);
});
test('reporte de cierre incluye gastos y pagos por confirmar', () => {
  const d = reset();
  d.productos.push({ id: 'p1', nombre: 'Harina', precio_usd: 10, costo_usd: 6, activo: true });
  TC.caja.registrarVenta({ items: [{ producto_id: 'p1', nombre: 'Harina', cant: 1, precio_usd: 10, costo_usd: 6 }], pagos: [{ metodo: 'pago_movil', monto: 1000, ref: '9' }] });
  const g = TC.mej.registrarGasto({ concepto: 'Bolsas', monto: 1, moneda: 'USD' });
  const t = TC.caja.reporteTexto(g.dia, null);
  assert.match(t, /Gastos: \$1,00|Gastos: \$1\.00|Gastos: .*1/);
  assert.match(t, /Ganancia neta/);
  assert.match(t, /por confirmar/);
});
test('lista de precios en Bs y precio por divisa con descuento', () => {
  const d = reset(100);
  Object.assign(d.negocio, { dual_activo: true, dual_pct: 10 });
  d.productos.push({ id: 'a', nombre: 'Pan', precio_usd: 2, activo: true }, { id: 'b', nombre: 'Azúcar', precio_usd: 3.5, activo: true }, { id: 'c', nombre: 'Viejo', precio_usd: 1, activo: false });
  const l = TC.mej.listaPrecios();
  assert.deepEqual(l.filas.map((f) => f.nombre), ['Azúcar', 'Pan']);
  assert.equal(l.filas[0].bs, 350); assert.equal(l.filas[1].usdDivisa, 1.8);
  const t = TC.mej.textoLista();
  assert.match(t, /Pan/); assert.match(t, /divisa/);
});
test('aviso de salto de tasa: solo desde 2 por ciento y contra el dia anterior', () => {
  const d = reset(100);
  const dia1 = new Date('2026-12-10T15:00:00Z').getTime();
  assert.equal(TC.mej.variacionTasa(dia1), null); // primer dia: sin referencia
  d.negocio.tasa_manual = 101;
  const dia2 = new Date('2026-12-11T15:00:00Z').getTime();
  assert.equal(TC.mej.variacionTasa(dia2), null); // 1%: no avisa
  d.negocio.tasa_manual = 106;
  const dia3 = new Date('2026-12-12T15:00:00Z').getTime();
  const v = TC.mej.variacionTasa(dia3); // 101 -> 106 = +4,95%
  assert.ok(v && v.pct >= 4.9 && v.pct <= 5.0, JSON.stringify(v));
  d.negocio.tasa_manual = 90;
  const dia4 = new Date('2026-12-13T15:00:00Z').getTime();
  const b = TC.mej.variacionTasa(dia4);
  assert.ok(b && b.pct < 0, JSON.stringify(b));
});
test('mas vendidos primero en el catalogo express', () => {
  const d = reset();
  d.productos.push({ id: 'a', nombre: 'A', precio_usd: 1, activo: true }, { id: 'b', nombre: 'B', precio_usd: 1, activo: true }, { id: 'c', nombre: 'C', precio_usd: 1, activo: true });
  TC.caja.registrarVenta({ items: [{ producto_id: 'c', nombre: 'C', cant: 3, precio_usd: 1 }], pagos: [{ metodo: 'efectivo_usd', monto: 3 }] });
  TC.caja.registrarVenta({ items: [{ producto_id: 'b', nombre: 'B', cant: 1, precio_usd: 1 }], pagos: [{ metodo: 'efectivo_usd', monto: 1 }] });
  assert.deepEqual(TC.mej.ordenarProductos(d.productos).map((p) => p.id), ['c', 'b', 'a']);
});
test('codigo de barras: buscar, duplicado y crear producto con codigo', () => {
  const d = reset();
  d.productos.push({ id: 'a', nombre: 'Pan', precio_usd: 2, activo: true, codigo: '7591234567890' }, { id: 'b', nombre: 'Viejo', precio_usd: 1, activo: false, codigo: '111' });
  assert.equal(TC.mej.productoPorCodigo(' 7591 2345 67890\n').id, 'a');
  assert.equal(TC.mej.productoPorCodigo('111'), null); // inactivo
  assert.equal(TC.mej.productoPorCodigo(''), null);
  assert.equal(TC.mej.codigoEnUso('7591234567890', 'a'), null);
  assert.equal(TC.mej.codigoEnUso('7591234567890', 'zz').id, 'a');
  const n = TC.mej.crearProductoConCodigo({ codigo: '999', nombre: 'Café', precio_usd: 4.5 });
  assert.equal(n.codigo, '999'); assert.equal(TC.mej.productoPorCodigo('999').id, n.id);
  assert.throws(() => TC.mej.crearProductoConCodigo({ codigo: '999', nombre: 'Otro', precio_usd: 1 }), /ya está/);
  assert.throws(() => TC.mej.crearProductoConCodigo({ codigo: '5', nombre: '', precio_usd: 1 }), /nombre/);
  assert.throws(() => TC.mej.crearProductoConCodigo({ codigo: '5', nombre: 'x', precio_usd: 0 }), /precio/);
});
