# CobraYa

Caja para comercios venezolanos: cobra en USD y Bs a la tasa BCV del día, con vuelto, cobro mixto, IGTF opcional, fiados anclados en USD, cierre de caja y tickets por WhatsApp. Funciona sin internet (PWA offline-first). **Sin servidor, sin build, sin dependencias.**

## v1.12.0
- **Pagos por confirmar:** Pago Móvil, Zelle, USDT y Punto con referencia, que se marcan con ✔ al verlos en el banco (en Caja y aviso en Cobrar).
- **Gastos del día** y **ganancia neta**; entran en el reporte de cierre y en el respaldo.
- **Lista de precios del día** en Bs (con precio por divisa) para enviar por WhatsApp, y **aviso cuando la tasa sube o baja 2% o más**.
- **Más vendidos primero** en el catálogo express.

## Qué incluye (v1.0.0)

- Cobrar rápido (monto + método) o con carrito de productos; cobro mixto con vuelto en Bs o $.
- Tasa BCV / Paralelo / Manual desde DolarApi, con caché, aviso de tasa vieja (>24 h) y protección ante saltos raros (>25 %).
- IGTF opcional (apagado por defecto; solo para Sujetos Pasivos Especiales).
- Fiados en USD, abonos en cualquier moneda (FIFO), recordatorio por WhatsApp.
- Caja por bolsillos (Bs digital, efectivo Bs, efectivo $, digital $), arqueo, cierre y reporte por WhatsApp, CSV.
- Link de pedido para clientes (`pedido.html`), respaldo/restauración JSON, modo claro/oscuro.
- `supabase/schema.sql`: esquema listo para la Fase 2 (sincronización). **El código de sincronización aún no está escrito.**

## Probar en tu computador

```bash
python3 -m http.server 8080      # y abre http://localhost:8080
```
También abre con doble clic en `index.html` (la instalación como app y el modo offline requieren http/https).

## Publicar (GitHub + Render, gratis)

1. Sube esta carpeta a un repositorio de GitHub.
2. Render → New → **Blueprint** → elige el repo (usa `render.yaml`, sitio estático).
3. Abre la URL en el celular → menú del navegador → **Instalar app / Agregar a pantalla de inicio**.
4. **Primer despliegue — verificar dos cosas** (no se pudieron probar desde el entorno de desarrollo):
   - Que la barra de tasa muestre BCV real (si sale error de red, DolarApi no permite CORS desde tu dominio: se necesita un proxy o fuente alterna).
   - Que al desconectar internet y recargar la app abra normalmente.
5. **Cada vez que cambies un archivo, sube `VERSION` en `sw.js`** o los celulares seguirán con la versión vieja.

## Supabase (Fase 2)

1. Crea un proyecto en supabase.com → SQL Editor → pega y ejecuta `supabase/schema.sql` (se puede repetir sin riesgo).
2. El plan gratis **pausa el proyecto tras ~7 días de poca actividad**. Agrega en GitHub los secrets `SUPABASE_URL` y `SUPABASE_ANON_KEY`; el workflow `.github/workflows/keepalive.yml` lo despierta cada 3 días. UptimeRobot sobre el sitio de Render **no** evita la pausa de Supabase.
3. Las licencias las asignas tú (SQL Editor); los clientes solo pueden leerlas.

## Novedades v1.10 (vuelto inteligente, precio dual y comprobante)

- **Vuelto inteligente:** botón *El cliente paga con billete y necesita vuelto*. Calcula el vuelto y lo puedes dar en efectivo Bs, efectivo $, **Pago Móvil** (Bs a la tasa del día, descontado de tus Bs digitales en Caja, con mensaje de WhatsApp para pedir los datos) o como **saldo a favor** del cliente para su próxima compra (se aplica desde Cobrar escribiendo su nombre; al anular una venta se revierte).
- **Precio dual:** Mi Negocio → Precio dual. Descuento % cuando el cliente paga en efectivo $, Zelle o USDT; Cobrar muestra los dos precios. El descuento queda en el ticket y baja la ganancia calculada.
- **Comprobante numerado** (N° 000001…): se ve, se envía por WhatsApp, se imprime o se guarda como PDF. Dice expresamente que **no es factura fiscal**.
- Panel: nuevas funciones contadas (vuelto_billete, vuelto_pm, vuelto_credito, usa_credito, precio_dual, comprobante). Para ver sus nombres en el panel, ejecutar `supabase/panel.sql` (solo cambia la función `etiqueta_funcion`).
- Pruebas nuevas: `node --test tests/v110.test.js` y `python3 tests/v110.e2e.py`.

## Panel del dueño y resumen por Telegram (v1.9)
- **Panel:** `https://<tu-sitio>/panel.html`. Entras con la cuenta de administrador (la que esté en la tabla `admins`). Muestra cuentas, activos hoy/7/30 días, retorno, ventas, funciones más usadas, alertas con botón de WhatsApp y la lista de cuentas. Solo lectura. No se guarda en caché ni aparece en buscadores.
- **SQL (Supabase → SQL Editor), en este orden:** `capas.sql`, `licencias.sql`, `panel.sql` (o el archivo único `actualizacion-panel.sql`) y después, opcional, `telegram.sql` (antes cambia `TU_TOKEN` y `TU_CHAT_ID`; los pasos están al inicio del archivo). Todos son seguros de repetir.
- **Qué se mide:** (1) fecha en que cada cuenta abre la app (para el servicio, sin permiso aparte, está en los términos 3 b1); (2) con el permiso «Mis datos» versión 1.5: totales diarios y cuántas veces se usa cada función. Nunca nombres, teléfonos, productos ni montos por venta. Retirar el permiso borra lo enviado.
- **Dar acceso a otro administrador:** `insert into admins (user_id) select id from auth.users where email = 'otro@correo.com' on conflict do nothing;`

## Pruebas

```bash
node --test tests/logica.test.js        # 33 pruebas de cálculo (tasas, IGTF, vuelto, fiados, caja)
python3 tests/e2e.py --shots ./capturas  # navegador real (Playwright): flujo completo, offline, file://, XSS, CSP
```

## Límites conocidos

- No emite facturas ni notas fiscales: es control interno, no sustituye la máquina fiscal ni la providencia del SENIAT.
- Los datos viven en el teléfono (localStorage). Haz respaldo desde *Mi Negocio → Respaldo* hasta que exista la sincronización.
- Si DolarApi cambia su formato o cae, usa la tasa Manual.

## Landing de ventas
Edita `js/ventas.js` y cambia `58XXXXXXXXXX` por tu WhatsApp; la landing queda en `/ventas.html`.


## v1.11.0 · Aurora
Diseño más moderno: acento violeta→cian para funciones inteligentes (vuelto, precio dual), fondo con brillos, tarjetas de vidrio, navegación flotante, barra de cobro fija con total en $ y Bs, hojas con asa, y 'Combinar con otros métodos' plegado en el cobro con vuelto. Sin cambios de datos.

### v1.11.1
Seguridad: cabeceras en render.yaml (HSTS, X-Frame-Options, Referrer-Policy, Permissions-Policy, COOP, CSP con frame-ancestors). Fluidez: respuesta táctil sin retraso, sin desenfoque en equipos modestos, animación solo al cambiar de pestaña.

## v1.13.0 — Escáner de código de barras
- Cada producto puede tener un código de barras (campo opcional, con botón 📷 Escanear).
- Chip "📷 Escanear código" en Cobrar: la cámara lee el código y agrega el producto al carrito; si el código no existe, ofrece crearlo (nombre + precio).
- Funciona con lectores USB/Bluetooth (teclado) y con escritura manual si el teléfono no soporta BarcodeDetector.
- render.yaml: Permissions-Policy `camera=(self)`.
