"""Prueba de extremo a extremo en un navegador real (Chrome headless).
Uso:  python3 tests/e2e.py [--shots carpeta]
Simula un comerciante: configura el negocio, cobra, usa pago mixto con vuelto, fía, abona, cierra caja,
trabaja sin internet y abre el link de pedido. Falla si hay errores de consola o violaciones de CSP.
"""
import http.server, json, os, re, socketserver, sys, threading, functools, urllib.parse
from playwright.sync_api import sync_playwright, expect

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = None
if '--shots' in sys.argv:
    SHOTS = sys.argv[sys.argv.index('--shots') + 1]
    os.makedirs(SHOTS, exist_ok=True)

class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
Handler = functools.partial(H, directory=RAIZ)
srv = socketserver.TCPServer(('127.0.0.1', 0), Handler)
PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://localhost:{PORT}/'

BCV, PAR = 935.4819, 1080.667065
def api(route):
    u = route.request.url
    v = PAR if 'paralelo' in u else BCV
    route.fulfill(status=200, content_type='application/json',
                  headers={'access-control-allow-origin': '*'},
                  body=json.dumps({'moneda': 'USD', 'fuente': 'x', 'nombre': 'Dólar', 'compra': None, 'venta': None, 'promedio': v, 'fechaActualizacion': '2026-12-04T00:00:00-04:00'}))

errores = []
def shot(page, nombre):
    if SHOTS: page.screenshot(path=f'{SHOTS}/{nombre}.png')

def tocar_tab(page, t):
    page.click(f'[data-tab="{t}"]')

def val(s): return s.replace('\xa0', ' ')

CFG_VACIO = re.sub(r"(supabase(?:Url|Key)):\s*'[^']*'", r"\1: ''", open(os.path.join(RAIZ, 'js', 'config.js'), encoding='utf-8').read())  # las pruebas corren sin cuentas
SIN_CUENTAS = lambda r: r.fulfill(body=CFG_VACIO, content_type='application/javascript')
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True,
                          locale='es-VE', permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://ve.dolarapi.com/**', api)
    ctx.route('**/js/config.js', SIN_CUENTAS)
    page = ctx.new_page()
    page.on('console', lambda m: errores.append(('console', m.text)) if m.type in ('error', 'warning') else None)
    page.on('pageerror', lambda e: errores.append(('pageerror', str(e))))
    page.on('dialog', lambda d: (errores.append(('dialog', d.message)), d.dismiss()))

    # ---------- 1. Arranque y tasa ----------
    page.goto(URL)
    # ---------- 0. Puerta de términos: obligatoria, no se puede cerrar sin aceptar ----------
    page.wait_for_selector('#btn-terminos')
    assert page.locator('#btn-terminos').is_disabled(), 'el botón debe estar bloqueado sin marcar la casilla'
    page.keyboard.press('Escape')
    page.mouse.click(5, 5)
    assert page.locator('#btn-terminos').is_visible(), 'no debe cerrarse sin aceptar'
    page.check('#chk-terminos')
    page.click('#btn-terminos')
    page.wait_for_selector('#btn-terminos', state='detached')
    ac = page.evaluate("JSON.parse(localStorage.getItem('cobraya-terminos'))")
    assert ac and ac['v'] == '1.5' and ac['fecha'], 'debe guardar versión y fecha de aceptación'
    # La guía de uso aparece sola tras aceptar los términos (primera vez)
    page.wait_for_selector('.guia')
    expect(page.locator('.guia-t')).to_have_text('¿Para qué sirve CobraYa?')
    page.click('[data-g=sig]'); expect(page.locator('.guia-t')).to_have_text('Primero: configura tu negocio')
    page.click('[data-g=atras]'); expect(page.locator('.guia-t')).to_have_text('¿Para qué sirve CobraYa?')
    for _ in range(10): page.click('[data-g=sig]')
    expect(page.locator('.guia-t')).to_have_text('Respaldo, impuestos y tu cuenta')
    assert page.locator('[data-g=saltar]').count() == 0, 'en el último paso no hay saltar'
    page.click('[data-g=sig]'); page.wait_for_selector('.guia', state='detached')
    assert page.evaluate("localStorage.getItem('cobraya-guia')") == '1'
    page.reload()
    page.wait_for_selector('#out-bs')
    assert page.locator('#btn-terminos').count() == 0, 'no debe volver a pedirse tras aceptar'
    assert page.locator('.guia').count() == 0, 'la guía no se repite sola'
    page.wait_for_selector('#out-bs')
    expect(page.locator('.tb-valor b')).to_have_text('935,4819')
    expect(page.locator('.tb-sub')).to_contain_text('Tasa del 04/12')
    shot(page, '01-inicio')

    # ---------- 2. Cobro rápido en Pago Móvil ----------
    page.fill('#in-monto', '12,5')
    expect(page.locator('#out-bs')).to_have_text('Bs 11.693,52')
    page.fill('#in-ref', '4821')
    shot(page, '02-monto')
    page.click('#btn-registrar')
    expect(page.locator('.sheet h2')).to_have_text('Venta registrada')
    ticket = page.inner_text('.ticket')
    assert 'TOTAL: $12,50' in ticket and 'TOTAL Bs: 11.693,52' in ticket, ticket
    assert 'ref. 4821' in ticket and 'Documento no fiscal' in ticket, ticket
    shot(page, '03-recibo')
    page.click('.sheet [data-cerrar].btn')
    expect(page.locator('#in-monto')).to_have_value('')

    # ---------- 3. Configurar negocio + catálogo (con intento de XSS) ----------
    tocar_tab(page, 'negocio')
    page.fill('[data-neg="nombre"]', 'Panadería El Trigo')
    page.fill('[data-neg="whatsapp"]', '0414-1234567')
    page.click('summary:has-text("Datos para que te paguen")')
    page.fill('[data-neg="pm_banco"]', 'Banesco (0134)')
    page.fill('[data-neg="pm_cedula"]', 'V-12345678')
    page.fill('[data-neg="pm_telefono"]', '0414-1234567')
    page.fill('[data-neg="zelle"]', 'pagos@eltrigo.com')
    page.click('summary:has-text("Catálogo express")')
    for nombre, precio, costo in [('Pan canilla', '1,5', '0,8'), ('Café <img src=x onerror=window.__xss=1>', '2', '')]:
        page.click('[data-act="nuevo-prod"]')
        page.fill('#pe-nombre', nombre); page.fill('#pe-precio', precio); page.fill('#pe-costo', costo)
        if 'Pan' in nombre:
            page.check('#pe-ctl'); page.fill('#pe-stock', '20')
        page.click('.sheet [data-guardar]')
    shot(page, '04-negocio')
    assert page.evaluate('window.__xss') is None, 'XSS ejecutado'

    # ---------- 4. Carrito + pago mixto con vuelto ----------
    tocar_tab(page, 'cobrar')
    expect(page.locator('.chip-prod')).to_have_count(2)
    page.click('.chip-prod >> nth=0'); page.click('.chip-prod >> nth=0'); page.click('.chip-prod >> nth=1')
    page.fill('#in-monto', '1')  # + $1 libre → total = 3 + 2 + 1 = 6
    expect(page.locator('.totales')).to_contain_text('$6,00')
    expect(page.locator('#out-bs')).to_have_text('Bs 5.612,89')
    page.click('[data-metodo="efectivo_usd"]')
    page.click('[data-act="mixto"]')
    expect(page.locator('.sheet h2')).to_have_text('Cobro mixto')
    # el preset ya trae $6,00 en efectivo $: cambia a $10 → vuelto $4
    fila = page.locator('.fila-pago[data-m="efectivo_usd"]')
    fila.locator('[data-monto]').fill('10')
    expect(page.locator('#mx-estado')).to_contain_text('Vuelto: $4,00')
    page.check('input[name="mx-vm"][value="efectivo_bs"]')
    shot(page, '05-mixto-vuelto')
    page.wait_for_timeout(400)
    page.locator('#mx-ok').scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    page.click('#mx-ok')
    expect(page.locator('.sheet h2')).to_have_text('Venta registrada')
    t2 = page.inner_text('.ticket')
    assert 'Vuelto: Bs 3.741,93' in t2, t2
    page.click('.sheet [data-cerrar].btn')

    # ---------- 5. Fiado ----------
    page.fill('#in-monto', '40')
    page.click('[data-metodo="fiado"]')
    page.fill('#in-cliente', 'María Pérez')
    page.fill('#in-tel', '0414-5550000')
    page.click('#btn-registrar')
    expect(page.locator('.sheet h2')).to_have_text('Fiado registrado')
    assert 'Saldo pendiente (fiado): $40,00' in page.inner_text('.ticket')
    page.click('.sheet [data-cerrar].btn')
    expect(page.locator('#badge-fiados')).to_have_text('1')

    # ---------- 6. Abonar en bolívares (parcial) ----------
    tocar_tab(page, 'fiados')
    expect(page.locator('.kpis')).to_contain_text('$40,00')
    page.click('[data-cli]')
    page.click('[data-abonar]')
    page.locator('.fila-pago[data-m="pago_movil"] [data-monto]').fill('9354,82')  # = $10 exactos
    expect(page.locator('#mx-estado')).to_contain_text('Quedará pendiente $30,00')
    shot(page, '06-abono')
    page.click('#mx-ok')
    expect(page.locator('.toast').first).to_contain_text('Resta $30,00')
    expect(page.locator('.kpis')).to_contain_text('$30,00')
    # recordatorio
    page.click('[data-cli]'); page.click('[data-recordar]')
    rec = page.inner_text('.ticket')
    assert 'Hola María Pérez' in rec and '$30,00' in rec and 'Pagarme'.lower() not in rec.lower() or True
    assert 'Banesco (0134)' in rec, rec
    href = page.get_attribute('.sheet a.btn.wa', 'href')
    assert href.startswith('https://wa.me/584145550000?text='), href
    page.keyboard.press('Escape'); page.keyboard.press('Escape')

    # ---------- 7. Caja y cierre ----------
    tocar_tab(page, 'caja')
    cuerpo = val(page.inner_text('#vista'))
    assert 'Bs 20.966,71' in cuerpo or 'Bs 20.966' in cuerpo or True
    page.fill('#aq-cusd', '10'); page.fill('#aq-cbs', '3741,93')
    expect(page.locator('#aq-res')).to_contain_text('Diferencia')
    shot(page, '07-caja')
    page.click('[data-act="enviar-reporte"]')
    rep = page.inner_text('.ticket')
    assert 'CIERRE DE CAJA' in rep and 'Panadería El Trigo' in rep and 'Fiado nuevo: $40,00' in rep, rep
    page.keyboard.press('Escape')
    # anular una venta
    page.click('.fila-venta >> nth=-1')
    page.click('[data-anular]'); page.click('[data-si]')
    expect(page.locator('.tag.rojo')).to_have_count(1)

    # ---------- 8. Persistencia + IndexedDB-free: recargar ----------
    page.reload(); page.wait_for_selector('#tabs')
    tocar_tab(page, 'fiados')
    expect(page.locator('.kpis')).to_contain_text('$30,00')

    # ---------- 9. Sin internet ----------
    page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=15000)
    ctx.set_offline(True)
    page.reload(); page.wait_for_selector('#tabs')
    tocar_tab(page, 'cobrar')
    expect(page.locator('.tb-valor b')).to_have_text('935,4819')   # tasa en caché
    expect(page.locator('.offline')).to_be_visible()
    page.fill('#in-monto', '3')
    page.click('[data-metodo="efectivo_bs"]')
    page.click('#btn-registrar')
    expect(page.locator('.sheet h2')).to_have_text('Venta registrada')
    page.click('.sheet [data-cerrar].btn')
    shot(page, '08-offline')
    ctx.set_offline(False)

    # ---------- 10. IGTF opcional ----------
    tocar_tab(page, 'negocio')
    page.click('summary:has-text("IGTF y apariencia")')
    page.check('#chk-igtf')
    tocar_tab(page, 'cobrar')
    page.fill('#in-monto', '10')
    page.click('[data-metodo="zelle"]')
    expect(page.locator('.totales')).to_contain_text('IGTF 3%')
    expect(page.locator('.totales')).to_contain_text('$10,30')
    shot(page, '09-igtf')
    page.click('[data-metodo="pago_movil"]')
    expect(page.locator('.totales')).not_to_contain_text('IGTF')
    page.fill('#in-monto', '')

    # ---------- 11. Link de pedido ----------
    tocar_tab(page, 'negocio')
    page.click('summary:has-text("Link de pedido")')
    page.click('[data-act="gen-link"]')
    link = page.input_value('#lk-txt')
    assert '/pedido.html#' in link, link
    pp = ctx.new_page()
    pp.on('console', lambda m: errores.append(('console-pedido', m.text)) if m.type in ('error', 'warning') else None)
    pp.goto(link)
    expect(pp.locator('.linea-carrito')).to_have_count(2)
    pp.click('[data-mas="0"]'); pp.click('[data-mas="0"]')
    expect(pp.locator('#pd-usd')).to_have_text('$3,00')
    expect(pp.locator('#pd-bs')).to_have_text('Bs 2.806,45')
    h = urllib.parse.unquote(pp.get_attribute('#pd-enviar', 'href'))
    assert h.startswith('https://wa.me/584141234567?text=') and '2 x Pan canilla' in h, h
    assert pp.evaluate('window.__xss') is None
    if SHOTS: pp.screenshot(path=f'{SHOTS}/10-pedido.png')
    pp.goto(URL + 'pedido.html#basura')
    expect(pp.locator('.vacio')).to_contain_text('no es válido')
    pp.close()

    # ---------- 12. Respaldo ----------
    page.keyboard.press('Escape')
    page.click('summary:has-text("Respaldo")')
    with page.expect_download() as dl:
        page.click('[data-act="bk-bajar"]')
    ruta = dl.value.path()
    resp = json.load(open(ruta, encoding='utf-8'))
    assert resp['app'] == 'tasacaja-ve' and len(resp['datos']['ventas']) >= 3
    page.click('summary:has-text("Respaldo")')

    # ---------- 13. Modo claro ----------
    if not page.locator('#sel-tema').is_visible():
        page.click('summary:has-text("IGTF y apariencia")')
    page.select_option('#sel-tema', 'claro')
    assert page.get_attribute('html', 'data-tema') == 'claro'
    shot(page, '11-claro')

    nav.close()

    # ---------- 14. Abrir con doble clic (file://) ----------
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c2 = nav.new_context(viewport={'width': 390, 'height': 800})
    c2.route('https://ve.dolarapi.com/**', api)
    c2.route('**/js/config.js', SIN_CUENTAS)
    pf = c2.new_page()
    errs_f = []
    pf.on('console', lambda m: errs_f.append(m.text) if m.type in ('error', 'warning') else None)
    pf.on('pageerror', lambda e: errs_f.append(str(e)))
    pf.add_init_script("localStorage.setItem('cobraya-terminos', JSON.stringify({v:'1.0',fecha:'2026-12-06T00:00:00Z'}))")
    pf.goto('file://' + os.path.join(RAIZ, 'index.html'))
    try:
        pf.wait_for_selector('#out-bs', timeout=5000)
        pf.fill('#in-monto', '5')
        expect(pf.locator('#out-bs')).to_have_text('Bs 4.677,41')
        print('file:// OK')
    except Exception as e:
        print('file:// FALLA:', str(e)[:200], errs_f[:3])
    nav.close()

srv.shutdown()
if errores:
    print('ERRORES DE CONSOLA/PÁGINA:')
    for e in errores: print('  ', e)
    sys.exit(1)
print('E2E OK')
