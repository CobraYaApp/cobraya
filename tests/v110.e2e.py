"""E2E v1.10: vuelto inteligente, saldo a favor, precio dual y comprobante. Uso: python3 tests/v110.e2e.py"""
import functools, http.server, json, os, re, socketserver, threading
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(H, directory=RAIZ)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://localhost:%d/' % PORT
CFG = open(os.path.join(RAIZ, 'js', 'config.js'), encoding='utf-8').read()
TV = re.search(r"terminosV:\s*'([^']+)'", CFG).group(1)
CFG_VACIO = re.sub(r"(supabase(?:Url|Key)):\s*'[^']*'", r"\1: ''", CFG)
def api(r): r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=json.dumps({'promedio': 100, 'fechaActualizacion': '2026-12-09T00:00:00-04:00'}))
errs = []; ok = 0
def chk(n, c):
    global ok
    assert c, 'FALLA: ' + n
    ok += 1
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 900}, locale='es-VE', permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://ve.dolarapi.com/**', api)
    ctx.route('**/js/config.js', lambda r: r.fulfill(body=CFG_VACIO, content_type='application/javascript'))
    ctx.add_init_script("try{localStorage.setItem('cobraya-terminos',JSON.stringify({v:'%s',fecha:'x'}));localStorage.setItem('cobraya-guia','1')}catch(e){}" % TV)
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(600)
    pg.evaluate("()=>{var n=TC.store.data.negocio;n.fuente_tasa='manual';n.tasa_manual=100;n.nombre='Bodega Luz';n.rif='J-1234';TC.store.commit('negocio')}")
    pg.reload(); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(500)

    # ---- vuelto con billete -> Pago Móvil ----
    pg.fill('#in-monto', '16,50')
    pg.click('[data-act=billete]'); pg.wait_for_selector('.fila-pago[data-m=efectivo_usd] [data-monto]')
    pg.fill('.fila-pago[data-m=efectivo_usd] [data-monto]', '20')
    chk('muestra el vuelto', 'Vuelto' in pg.inner_text('#mx-estado'))
    chk('opciones de vuelto con montos', '350' in pg.inner_text('#mx-v-pm') and pg.locator('input[name=mx-vm]').count() == 4)
    pg.check('input[name=mx-vm][value=pago_movil]'); pg.click('#mx-ok')
    pg.wait_for_selector('.aviso-vuelto')
    chk('aviso para enviar el Pago Móvil', 'Pago Móvil' in pg.inner_text('.aviso-vuelto') and '350' in pg.inner_text('.aviso-vuelto'))
    chk('ticket con N° y vuelto PM', 'Comprobante N° 000001' in pg.inner_text('.ticket') and 'Vuelto por Pago Móvil' in pg.inner_text('.ticket'))
    pg.click('[data-comprobante]'); pg.wait_for_selector('#comp-doc')
    t = pg.inner_text('#comp-doc')
    chk('comprobante numerado y no fiscal', 'N° 000001' in t and 'Bodega Luz' in t and 'J-1234' in t and 'No es una factura fiscal' in t)
    pg.click('.sheet [data-cerrar] >> nth=-1'); pg.click('.sheet [data-cerrar] >> nth=-1') if pg.locator('.sheet').count() else None
    pg.wait_for_timeout(200)

    # ---- vuelto como saldo a favor ----
    pg.fill('#in-monto', '16,50'); pg.click('[data-act=billete]'); pg.wait_for_selector('.fila-pago[data-m=efectivo_usd] [data-monto]')
    pg.fill('.fila-pago[data-m=efectivo_usd] [data-monto]', '20'); pg.check('input[name=mx-vm][value=credito]')
    chk('pide el cliente', pg.is_visible('#mx-cli'))
    pg.click('#mx-ok'); pg.wait_for_selector('.toast, .sheet')
    chk('sin nombre no registra', pg.evaluate("()=>TC.store.data.ventas.length") == 1)
    pg.fill('#mx-cli', 'Ana'); pg.click('#mx-ok'); pg.wait_for_selector('.aviso-vuelto')
    chk('queda saldo a favor', pg.evaluate("()=>TC.store.data.clientes[0].credito_usd") == 3.5 and 'saldo a favor' in pg.inner_text('.aviso-vuelto'))
    pg.click('.sheet [data-cerrar] >> nth=-1'); pg.wait_for_timeout(200)

    # ---- usar saldo a favor ----
    pg.fill('#in-cliente', 'Ana'); pg.fill('#in-monto', '10')
    pg.wait_for_selector('#chk-credito'); pg.click('#chk-credito')
    chk('descuenta el saldo', '-$3,50' in pg.inner_text('#totales') or '-$3.50' in pg.inner_text('#totales'))
    chk('Bs del total bajan', 'Bs 650' in pg.inner_text('#out-bs'))
    pg.click('[data-metodo=efectivo_usd]'); pg.click('#btn-registrar'); pg.wait_for_selector('.recibo-ok')
    v = pg.evaluate("()=>{var x=TC.store.data.ventas;return x[x.length-1]}")
    chk('venta con crédito aplicado', v['credito_aplicado_usd'] == 3.5 and v['numero'] == 3)
    chk('crédito consumido', pg.evaluate("()=>TC.store.data.clientes[0].credito_usd") == 0)
    pg.click('.sheet [data-cerrar] >> nth=-1'); pg.wait_for_timeout(200)

    # ---- precio dual ----
    pg.click('[data-tab=negocio]'); pg.click('details[data-sec=dual] summary'); pg.check('#chk-dual')
    pg.fill('#in-dual-pct', '20')
    chk('guarda config dual', pg.evaluate("()=>[TC.store.data.negocio.dual_activo,TC.store.data.negocio.dual_pct]") == [True, 20])
    pg.click('[data-tab=cobrar]'); pg.fill('#in-monto', '10')
    chk('muestra los dos precios', '$8,00' in pg.inner_text('.dual-box') and '$10,00' in pg.inner_text('.dual-box'))
    pg.click('[data-metodo=pago_movil]')
    chk('en Bs total a precio lleno', 'Bs 1.000' in pg.inner_text('#out-bs') or 'Bs 1000' in pg.inner_text('#out-bs'))
    pg.click('[data-metodo=zelle]')
    chk('en divisa baja 20%', 'Bs 800' in pg.inner_text('#out-bs') and 'Descuento por pagar en divisa' in pg.inner_text('#totales'))
    pg.click('#btn-registrar'); pg.wait_for_selector('.recibo-ok')
    v = pg.evaluate("()=>{var x=TC.store.data.ventas;return x[x.length-1]}")
    chk('venta guarda descuento', v['descuento_usd'] == 2 and v['subtotal_usd'] == 8 and v['estado'] == 'pagada')
    chk('ticket cuenta el descuento', 'Descuento por pagar en divisa (20%)' in pg.inner_text('.ticket'))
    pg.click('.sheet [data-cerrar] >> nth=-1'); pg.wait_for_timeout(200)

    # ---- mixto con casilla dual ----
    pg.fill('#in-monto', '10'); pg.click('[data-act=mixto]'); pg.wait_for_selector('#mx-dual')
    chk('casilla dual marcada (método divisa)', pg.is_checked('#mx-dual') and '$8,00' in pg.inner_text('#mx-tot-usd'))
    pg.uncheck('#mx-dual'); chk('desmarcar vuelve al precio lleno', '$10,00' in pg.inner_text('#mx-tot-usd'))
    pg.click('.sheet [data-cerrar]'); pg.wait_for_timeout(200)

    # ---- anular revierte; cuadre de caja ----
    pg.click('[data-tab=caja]'); pg.wait_for_selector('[data-venta]')
    chk('caja carga', pg.locator('[data-venta]').count() == 4)
    pg.locator('[data-venta]').first.click(); pg.wait_for_selector('[data-comprobante]')
    pg.click('[data-comprobante]'); pg.wait_for_selector('#comp-doc')
    chk('comprobante desde caja', 'Descuento por pagar en divisa' in pg.inner_text('#comp-doc'))
    chk('uso contado', pg.evaluate("()=>{var u=TC.uso.leer?TC.uso.leer():null;return JSON.stringify(u)||''}").count('precio_dual') >= 1)

    malos = [e for e in errs if 'Failed to load resource' not in e]
    chk('sin errores de consola: %s' % malos, not malos)
    print('OK v1.10 e2e:', ok, 'comprobaciones')
    nav.close()
