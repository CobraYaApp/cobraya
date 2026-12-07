# CobraYa — Plano maestro (versión corregida)

Producto de MKDdigital. Problema: el comerciante venezolano cobra en varias monedas y métodos, la tasa cambia a diario y pierde plata en cuentas, vueltos y fiados. Solución: una caja de bolsillo que calcula todo a la tasa correcta, funciona sin internet y no cuesta infraestructura.

## 1. Errores del plano original y cómo se corrigieron

| # | Problema en el plano original | Corrección aplicada |
|---|---|---|
| 1 | Tailwind por CDN: falla offline y rompe la política de seguridad estricta | CSS propio, sin CDN; todo el app cabe en caché del Service Worker |
| 2 | Ejemplo de DolarApi con campos `compra/venta` | La API devuelve `promedio` (compra/venta vienen nulos); se usa `promedio` |
| 3 | IGTF aplicado a todos los cobros en divisas | IGTF **opcional**, apagado por defecto: solo aplica a Sujetos Pasivos Especiales y a los métodos configurados; porcentaje editable |
| 4 | Fiado guardado en Bs (se licúa con la devaluación) | Deuda **anclada en USD**; el abono en Bs se convierte a la tasa del momento y se aplica FIFO |
| 5 | Sin manejo de vuelto ni pago mixto | Motor de pagos: líneas con signo, vuelto en Bs o $, pendiente → fiado, tolerancia $0,01 |
| 6 | Tasa sin validación (un dato erróneo arruina el día) | Salto >25 % exige aceptación manual; aviso de tasa >24 h; tasa Manual |
| 7 | "UptimeRobot mantiene vivo Supabase" | Falso: UptimeRobot pega al sitio, no a la base. Supabase gratis se pausa a ~7 días; se agrega keepalive por GitHub Actions contra Supabase. Render *static* no se duerme |
| 8 | Esquema Supabase sin RLS y con licencias editables por el cliente | RLS en todas las tablas vía `es_dueno()`; `licencias` solo lectura; catálogo público por función segura (sin costos ni stock) |
| 9 | IDs autoincrementales (imposibles de crear offline) | UUID generado en el cliente; `updated_at` por trigger para sincronizar |
| 10 | Pagos sin signo / sin vínculo claro | `pagos` con signo (vuelto negativo) y regla: pertenece a una venta **o** a un abono |
| 11 | Link de pedido con datos sin validar (XSS) | Catálogo en el hash de la URL, validado y escapado; no incluye costos; probado con payload XSS |
| 12 | Cierre de caja y fecha en UTC | Día local del negocio (`dia`), arqueo por bolsillo y reporte de cierre |
| 13 | Sin plan de respaldo de datos | Exportar/importar JSON, rescate de datos corruptos, aviso de uso de almacenamiento |
| 14 | Fases sin criterios de aceptación | Ver sección 6 |

## 2. Arquitectura

- **Cliente**: PWA con scripts clásicos (sin bundler), espacio global `TC`, CSP estricta (`connect-src 'self' https://ve.dolarapi.com`), Service Worker *stale-while-revalidate*.
- **Datos locales**: localStorage por colección (`tc1.*`). Suficiente para miles de ventas; si crece, migrar a IndexedDB en Fase 2.
- **Nube (Fase 2)**: Supabase (Auth + Postgres + RLS). Sincronización por `updated_at`, cola local de cambios, resolución "gana el último".
- **Hosting**: Render Static + GitHub. Costo: $0.

## 3. Reglas de negocio

1. Precios en USD; el Bs se calcula a la tasa elegida al cobrar y se **congela** en la venta.
2. Orden de pago: primero métodos sin IGTF; los sujetos a IGTF se descuentan como bruto/(1+r).
3. Vuelto: línea negativa en el bolsillo correspondiente.
4. Fiado: saldo en USD; abonos FIFO a la tasa del día del abono.
5. Anular venta/abono revierte caja y saldos; queda registro.
6. Tasa: fuente BCV por defecto; paralelo y manual disponibles; cambios bruscos requieren confirmación.

## 4. Nota legal (rol de abogado — verificar con contador/abogado local)

- La app es **control interno**, no facturación fiscal. Quien deba emitir factura debe seguir usando máquina fiscal/imprenta digital autorizada por el SENIAT.
- IGTF: la alícuota y los sujetos obligados los fija la normativa vigente; por eso es configurable y está apagado por defecto. Confirmar con un contador antes de activarlo.
- Datos personales (nombre/teléfono de clientes): se guardan en el dispositivo del comerciante; en Fase 2 incluir aviso de privacidad y consentimiento.
- Términos de uso, política de privacidad y contrato de licencia: redactar antes de cobrar suscripciones. Constituir la empresa (C.A.) con el skill/checklist de constitución cuando se vaya a facturar el servicio.

## 5. Modelo de negocio (rol de CEO)

- Prueba gratis 30 días (ya la crea el esquema) → plan Básico (caja + respaldo) → Pro (multi-dispositivo, reportes).
- Cobro en USD (Zelle/USDT/Pago Móvil). Referencia de precio por validar con 10 comercios piloto, no asumir.
- Canal: WhatsApp y recomendaciones de bodegas, panaderías, ferreterías y farmacias.

## 6. Fases y criterios de aceptación

**Fase 1 — Caja offline (entregada)**: cobra, vuelto, mixto, fiados, cierre; pasa 33 pruebas de lógica y el flujo E2E (incluye offline y XSS). *Pendiente de verificar en producción*: CORS de DolarApi y rendimiento en equipos de gama baja.

**Fase 2 — Cuenta y sincronización**: login, respaldo automático, multi-dispositivo, licencias. Aceptación: dos teléfonos ven las mismas ventas tras sincronizar; sin internet nada se pierde; RLS impide ver datos ajenos (ya probado en el esquema).

**Fase 3 — Crecimiento**: catálogo público por slug, pedidos, reportes, inventario con alertas, fuente alterna de tasa. Aceptación: 10 comercios piloto usando la caja a diario 30 días.

## 7. Riesgos

| Riesgo | Mitigación |
|---|---|
| DolarApi cae o cambia | Caché, tasa Manual, segunda fuente en Fase 2 |
| Pérdida del teléfono | Respaldo JSON hoy; sync en Fase 2 |
| Cambios normativos (IGTF, fiscal) | Parámetros configurables, aviso legal |
| Supabase gratis pausa | Keepalive + plan de pago al llegar a clientes |
| Versión vieja en celulares | Subir `VERSION` en `sw.js` en cada release |

## 8. Lista de salida a producción

- [ ] Subir a GitHub y desplegar en Render con `render.yaml`
- [ ] Verificar tasa real, instalación como app y modo offline en 2 teléfonos
- [ ] Probar un día real con 3 comercios amigos
- [ ] Ejecutar `schema.sql` en Supabase y activar keepalive (Fase 2)
- [ ] Redactar términos y privacidad; consultar contador sobre IGTF
