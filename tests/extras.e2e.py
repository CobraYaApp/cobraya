"""E2E de las funciones extra v1.8 (pedir pago, cajeros, stock bajo, fecha prometida, números). Uso: python3 tests/extras.e2e.py"""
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
def api(r): r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=json.dumps({'promedio': 935.4819, 'fechaActualizacion': '2026-12-04T00:00:00-04:00'}))
errs = []; ok = 0
def chk(n, c):
    global ok
    assert c, 'FALLA: ' + n
    ok += 1
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 800}, locale='es-VE', permissions=['clipboard-read', 'clipboard-write'])
    ctx.route('https://ve.dolarapi.com/**', api)
    ctx.route('**/js/config.js', lambda r: r.fulfill(body=CFG_VACIO, content_type='application/javascript'))
    ctx.add_init_script("try{localStorage.setItem('cobraya-terminos',JSON.stringify({v:'%s',fecha:'x'}));localStorage.setItem('cobraya-guia','1')}catch(e){}" % TV)
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(600)
    # ---- pedir pago ----
    pg.click('[data-x=pedir-pago]'); pg.wait_for_selector('#pp-monto')
    chk('sin monto no arma mensaje', 'Escribe el monto' in pg.inner_text('#pp-vista'))
    pg.fill('#pp-monto', '12,50'); pg.fill('#pp-tel', '0414-1234567')
    v = pg.inner_text('#pp-vista')
    chk('el mensaje trae $ y Bs', '12,50' in v and 'Bs' in v)
    href = pg.get_attribute('.sheet a', 'href')
    chk('el enlace abre WhatsApp al número', href.startswith('https://wa.me/58414') and '12%2C50' in href)
    pg.click('.sheet [data-cerrar]')
    # ---- datos de ejemplo vía API interna ----
    pg.evaluate("""()=>{var S=TC.store.data;
      S.productos.push({id:'p1',nombre:'Pan',precio_usd:2,costo_usd:1,controla_stock:true,stock:1,activo:true});
      S.productos.push({id:'p2',nombre:'Queso',precio_usd:5,controla_stock:true,stock:50,stock_min:10,activo:true});
      TC.store.commit('productos');
      TC.caja.upsertCliente('María Gómez','0414-7654321');}""")
    pg.reload(); pg.wait_for_selector('#vista > *'); pg.wait_for_timeout(500)
    chk('aviso de stock bajo solo del que se acaba', 'Pan' in pg.inner_text('[data-x=stock]') and 'Queso' not in pg.inner_text('[data-x=stock]'))
    pg.click('[data-x=stock]'); chk('lista de stock bajo', 'Quedan' in pg.inner_text('.sheet')); pg.click('.sheet [data-cerrar]')
    # ---- cajeros ----
    chk('sin cajeros no hay selector', pg.locator('[data-x=cajero]').count() == 0)
    pg.click('[data-tab=negocio]'); pg.click('details[data-sec=cajeros] summary'); pg.click('[data-x=caj-nuevo]')
    pg.fill('#nc-nom', 'Pedro'); pg.fill('#nc-pin', '12'); pg.click('.sheet [data-g]')
    chk('PIN inválido se rechaza', pg.locator('#nc-pin').count() == 1); pg.fill('#nc-pin', '1234'); pg.click('.sheet [data-g]')
    pg.wait_for_selector('details[data-sec=cajeros] >> text=Pedro')
    pg.click('[data-tab=cobrar]'); pg.wait_for_selector('[data-x=cajero]')
    chk('ahora hay selector y cobra el dueño', 'Dueño' in pg.inner_text('[data-x=cajero]'))
    pg.click('[data-x=cajero]'); pg.click('[data-xc]:has-text("Pedro")'); pg.fill('#xc-pin-in', '0000'); pg.click('#xc-ok')
    chk('PIN incorrecto no entra', pg.locator('#xc-pin-in').count() == 1)
    pg.fill('#xc-pin-in', '1234'); pg.click('#xc-ok'); pg.wait_for_selector('[data-x=cajero]:has-text("Pedro")')
    chk('con el PIN correcto cobra Pedro', True)
    pg.evaluate("()=>TC.caja.registrarVenta({items:[{producto_id:null,nombre:'Pan',cant:2,precio_usd:2,costo_usd:1}],pagos:[{metodo:'efectivo_usd',monto:4}]})")
    pg.evaluate("()=>TC.caja.registrarVenta({items:[],montoLibre:10,clienteId:TC.store.data.clientes[0].id,pagos:[]})")
    ult = pg.evaluate("()=>TC.store.data.ventas.map(v=>v.cajero_nombre)")
    chk('la venta guarda quién cobró', ult == ['Pedro', 'Pedro'])
    # ---- fecha prometida ----
    pg.click('[data-tab=fiados]'); pg.wait_for_selector('.fila-venta')
    chk('sin fecha no hay aviso', pg.locator('.aviso-fiado').count() == 0)
    pg.click('.fila-venta'); pg.click('[data-x=promesa]'); pg.wait_for_selector('#pr-f')
    pg.evaluate("()=>{var d=new Date(Date.now()-2*864e5),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');TC.store.data.clientes[0].promesa=k;TC.store.commit('clientes')}")
    pg.click('.sheet [data-q]'); pg.wait_for_timeout(300)
    chk('quitar fecha la borra', pg.evaluate("()=>TC.store.data.clientes[0].promesa") is None)
    pg.evaluate("()=>{var d=new Date(Date.now()-2*864e5),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');TC.store.data.clientes[0].promesa=k;TC.store.commit('clientes')}")
    pg.keyboard.press('Escape'); pg.wait_for_timeout(200)
    if pg.locator('.sheet-fondo').count(): pg.click('.sheet-fondo [data-cerrar]')
    pg.click('[data-tab=cobrar]'); pg.click('[data-tab=fiados]'); pg.wait_for_selector('.aviso-fiado')
    chk('promesa vencida: aviso y etiqueta', 'vencida' in pg.inner_text('.aviso-fiado') and 'vencido hace 2 días' in pg.inner_text('.fila-venta'))
    pg.evaluate("()=>{var d=new Date(),k=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');TC.store.data.clientes[0].promesa=k;TC.store.commit('clientes')}")
    chk('el recordatorio menciona la fecha de hoy', 'Quedamos en que pagabas' in pg.evaluate("()=>TC.fiados.recordatorio(TC.store.data.clientes[0].id).texto"))
    # ---- números ----
    pg.click('[data-tab=negocio]'); pg.click('details[data-sec=numeros] summary')
    t = pg.inner_text('details[data-sec=numeros]')
    chk('números: ventas, ganancia y top', '2 ventas' in t and 'Ganancia real' in t and 'Pan' in t)
    chk('números: por cajero', 'Pedro' in t)
    pg.click('[data-x=rango][data-d="30"]'); chk('cambia a 30 días', 'pri' in pg.get_attribute('[data-x=rango][data-d="30"]', 'class'))
    chk('sin cuentas no hay sección de nube', pg.locator('details[data-sec=nube]').count() == 0)
    bad = [e for e in errs if 'favicon' not in e]
    chk('sin errores de consola ni CSP', not bad)
    print('EXTRAS E2E OK —', ok, 'comprobaciones'); 
    if bad: print(bad)
    nav.close()
