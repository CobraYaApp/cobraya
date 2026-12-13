"""E2E v1.12: pagos por confirmar, gastos, lista de precios y aviso de tasa. Uso: python3 tests/v112.e2e.py"""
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
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 900}, locale='es-VE', permissions=['clipboard-read', 'clipboard-write', 'camera'])
    ctx.route('https://ve.dolarapi.com/**', api)
    ctx.route('**/js/config.js', lambda r: r.fulfill(body=CFG_VACIO, content_type='application/javascript'))
    ctx.add_init_script("window.BarcodeDetector=class{constructor(){} detect(){var c=window.__cod||'';window.__cod='';return Promise.resolve(c?[{rawValue:c}]:[])}}")
    ctx.add_init_script("try{localStorage.setItem('cobraya-terminos',JSON.stringify({v:'%s',fecha:'x'}));localStorage.setItem('cobraya-guia','1')}catch(e){}" % TV)
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(600)
    pg.evaluate("()=>{var d=TC.store.data;var n=d.negocio;n.fuente_tasa='manual';n.tasa_manual=100;n.nombre='Bodega Luz';n.dual_activo=true;n.dual_pct=10;d.productos.push({id:'p1',nombre:'Harina',precio_usd:3,costo_usd:2,activo:true},{id:'p2',nombre:'Azúcar',precio_usd:2,costo_usd:1,activo:true});TC.store.commit('negocio','productos')}")
    pg.reload(); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(500)
    # el más vendido sube al principio
    pg.evaluate("()=>{TC.caja.registrarVenta({items:[{producto_id:'p2',nombre:'Azúcar',cant:3,precio_usd:2,costo_usd:1}],pagos:[{metodo:'pago_movil',monto:600,ref:'4821'}]})}")
    pg.click('[data-tab=caja]'); pg.wait_for_selector('#mej-pend')
    chk('aparece por confirmar con la referencia', 'ref 4821' in pg.inner_text('#mej-pend') and 'P. Móvil' in pg.inner_text('#mej-pend'))
    pg.click('[data-act=mej-confirmar]'); pg.wait_for_timeout(300)
    chk('al confirmar desaparece', pg.locator('#mej-pend').count() == 0)
    # gasto
    pg.click('[data-act=mej-gasto]'); pg.fill('#g-con', 'Transporte'); pg.fill('#g-monto', '1'); pg.click('#g-ok'); pg.wait_for_timeout(300)
    chk('gasto listado y ganancia neta', 'Transporte' in pg.inner_text('#mej-gastos') and 'Ganancia neta' in pg.inner_text('#mej-gastos'))
    pg.click('[data-act=mej-gasto]'); pg.click('#g-ok'); chk('pide el concepto', 'gastaste' in pg.inner_text('#g-msg')); pg.keyboard.press('Escape')
    pg.click('[data-act=enviar-reporte]'); pg.wait_for_selector('.ticket'); chk('el cierre incluye el gasto', 'Gastos' in pg.inner_text('.ticket')); pg.keyboard.press('Escape')
    # catálogo y lista de precios
    pg.click('[data-tab=cobrar]'); pg.wait_for_selector('#chips-prod')
    chk('más vendido primero', 'Azúcar' in pg.locator('#chips-prod .chip-prod').first.inner_text())
    pg.click('[data-x=mej-lista]'); pg.wait_for_selector('.sheet')
    t = pg.inner_text('.sheet'); chk('lista con Bs y divisa', 'Harina' in t and '300' in t and 'divisa' in t)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    # aviso de salto de tasa
    pg.evaluate("()=>{localStorage.setItem('cobraya-tasa-ref',JSON.stringify({fuente:'manual',dia:'2026-01-01',valor:90,prev:0,visto:''}));TC.store.data.negocio.tasa_manual=100;TC.store.commit('negocio')}")
    pg.click('[data-tab=caja]'); pg.click('[data-tab=cobrar]'); pg.wait_for_selector('[data-x=mej-tasa]')
    chk('avisa que la tasa subió', 'subió' in pg.inner_text('[data-x=mej-tasa]'))
    pg.click('[data-x=mej-tasa]'); pg.wait_for_selector('.sheet'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    chk('el aviso se descarta', pg.locator('[data-x=mej-tasa]').count() == 0)
    # ---- código de barras ----
    pg.evaluate("()=>{TC.store.data.productos.find(p=>p.id==='p1').codigo='7591';TC.store.commit('productos')}")
    pg.click('[data-tab=caja]'); pg.click('[data-tab=cobrar]'); pg.wait_for_selector('[data-x=mej-escanear]')
    pg.click('[data-x=mej-escanear]'); pg.wait_for_selector('#esc-video')
    pg.evaluate("()=>{window.__cod='7591'}"); pg.wait_for_function("()=>document.querySelector('#esc-estado').textContent.indexOf('Harina')>=0", timeout=6000) if False else None
    for _ in range(40):
        if 'Harina' in pg.inner_text('#esc-estado'): break
        pg.wait_for_timeout(150)
    chk('escanear agrega el producto al carrito', 'Harina' in pg.inner_text('#esc-estado'))
    pg.evaluate("()=>{window.__cod='0000555'}")
    pg.wait_for_selector('#esc-crear', timeout=6000)
    chk('código desconocido ofrece crear', 'no registrado' in pg.inner_text('#esc-estado'))
    pg.fill('#esc-n', 'Cocoa'); pg.fill('#esc-p', '2,5'); pg.click('#esc-crear'); pg.wait_for_timeout(300)
    chk('producto creado con código', pg.evaluate("()=>!!TC.mej.productoPorCodigo('0000555')"))
    pg.fill('#esc-manual', '7591'); pg.press('#esc-manual', 'Enter'); pg.wait_for_timeout(200)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    chk('el carrito tiene los productos escaneados', pg.evaluate("()=>TC.views.cobrar&&JSON.parse(localStorage.getItem('tc1.draft')||'{}')&&true") and 'Harina' in pg.inner_text('#sec-carrito') and 'Cocoa' in pg.inner_text('#sec-carrito'))
    # lector físico: teclas rápidas + Enter
    pg.evaluate("()=>{document.activeElement&&document.activeElement.blur()}")
    for ch in '0000555': pg.keyboard.press(ch)
    pg.keyboard.press('Enter'); pg.wait_for_timeout(300)
    chk('lector físico agrega producto', pg.evaluate("()=>document.querySelector('#sec-carrito').innerText.indexOf('Cocoa')>=0"))
    # asignar código desde Mi Negocio
    pg.click('[data-tab=negocio]'); pg.wait_for_selector('details.sec'); 
    pg.evaluate("()=>document.querySelectorAll('details.sec').forEach(d=>d.open=true)")
    pg.click('[data-prod-edit] >> nth=0'); pg.wait_for_selector('#pe-codigo')
    chk('campo de código en el producto', pg.locator('[data-escanear]').count() == 1)
    pg.click('[data-escanear]'); pg.wait_for_selector('#esc-video'); pg.evaluate("()=>{window.__cod='12345678'}")
    for _ in range(40):
        if pg.locator('#esc-video').count() == 0: break
        pg.wait_for_timeout(150)
    chk('asignar devuelve el código al producto', pg.input_value('#pe-codigo') == '12345678')
    bad = [e for e in errs if 'dolarapi' not in e and 'Failed to load resource' not in e]
    print('errores:', bad); assert not bad
    nav.close()
print('V112 E2E OK —', ok, 'comprobaciones')
