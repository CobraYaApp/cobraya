"""E2E del panel del dueño (panel.html). Uso: python3 tests/panel.e2e.py"""
import functools, http.server, json, os, socketserver, threading
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(H, directory=RAIZ)); PORT = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = 'http://localhost:%d/panel.html' % PORT
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
llamadas = []; ok = 0; errs = []
def chk(n, c):
    global ok
    assert c, 'FALLA: ' + n
    ok += 1
def serie():
    import datetime
    h = datetime.date.today()
    return [{'dia': (h - datetime.timedelta(days=29 - i)).isoformat(), 'nuevas': 1 if i == 29 else 0, 'activos': i % 4, 'ventas_usd': 10 * (i % 3), 'ventas_n': i % 3} for i in range(30)]
def datos(prod):
    return {'producto': prod, 'generado': '2026-12-08T22:00:00Z', 'hoy': '2026-12-08', 'dias_prueba': 30 if prod == 'cobraya' else 7,
        'cuentas': {'registradas': 4, 'abrieron_app': 3, 'nuevas_hoy': 1, 'nuevas_7d': 4, 'nuevas_30d': 4},
        'activos': {'hoy': 2, 'd7': 3, 'd30': 3, 'semana_anterior': 1, 'volvieron': 2, 'abrieron': 3},
        'estado': {'prueba': 3, 'plan': 0, 'vencida': 0, 'sin_abrir': 1, 'comparten_datos': 2},
        'ventas': {'usd_hoy': 40.5, 'n_hoy': 5, 'usd_7d': 87, 'n_7d': 11, 'usd_30d': 87, 'n_30d': 11, 'abonos_usd_30d': 9.5},
        'serie': serie(),
        'uso': [{'funcion': 'v_cobrar', 'etiqueta': 'Pantalla Cobrar', 'hoy': 4, 'd7': 25, 'd30': 25, 'negocios_7d': 2, 'negocios_30d': 2},
                {'funcion': 'venta', 'etiqueta': 'Venta cobrada', 'hoy': 2, 'd7': 12, 'd30': 30, 'negocios_7d': 2, 'negocios_30d': 2}],
        'alertas': {'sin_entrar': [{'email': 'srsuarez1985@gmail.com', 'nombre': 'Sr Suarez', 'telefono': '584141234567', 'creada': '2026-12-08T23:07:00Z'}],
                    'no_volvieron': [], 'por_vencer': [{'email': 'x@x.com', 'nombre': '', 'telefono': '', 'dias': 3}]},
        'usuarios': [{'email': 'noheliaesther1973@gmail.com', 'nombre': 'Nohelia', 'telefono': '', 'creada': '2026-12-07', 'estado': 'prueba', 'ultimo_dia': '2026-12-08', 'dias_activos_30': 2, 'comparte': True, 'limite_equipos': None, 'ventas_usd_30': 43.5},
                     {'email': 'y@y.com', 'nombre': '<img src=x onerror=alert(1)>', 'telefono': '', 'creada': '2026-12-08', 'estado': 'sin_abrir', 'ultimo_dia': None, 'dias_activos_30': 0, 'comparte': False, 'limite_equipos': None, 'ventas_usd_30': 0}]}
def api(route):
    rq = route.request; path = rq.url.split('.supabase.co')[1]
    if rq.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    body = json.loads(rq.post_data or '{}') if rq.post_data else {}
    llamadas.append((path, body, rq.headers))
    def j(st, o): return route.fulfill(status=st, headers=CORS, content_type='application/json', body=json.dumps(o))
    if path.startswith('/auth/v1/token?grant_type=password'):
        if body.get('password') == 'mala': return j(400, {'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'})
        return j(200, {'access_token': 'at-' + body['email'], 'refresh_token': 'rt', 'expires_in': 3600, 'token_type': 'bearer'})
    if path.startswith('/rest/v1/rpc/panel_admin'):
        if rq.headers.get('authorization') != 'Bearer at-admin@x.com': return j(403, {'code': '42501', 'message': 'no autorizado'})
        return j(200, datos(body['p_producto']))
    return j(404, {})
with sync_playwright() as p:
    nav = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = nav.new_context(viewport={'width': 390, 'height': 800}, locale='es-VE')
    ctx.route('https://*.supabase.co/**', api)
    pg = ctx.new_page()
    pg.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: (errs.append('DIALOGO: ' + d.message), d.dismiss()))
    pg.goto(URL); pg.wait_for_selector('#f-login')
    chk('sin sesión muestra el inicio de sesión', pg.locator('#p-email').count() == 1 and not llamadas)
    pg.fill('#p-email', 'admin@x.com'); pg.fill('#p-pass', 'mala'); pg.click('#p-entrar')
    pg.wait_for_selector('#p-err:not([hidden])')
    chk('contraseña mala: mensaje claro', 'incorrectos' in pg.inner_text('#p-err') and not any('panel_admin' in l[0] for l in llamadas))
    # usuario normal (sin acceso)
    pg.fill('#p-email', 'beto@x.com'); pg.fill('#p-pass', 'ok'); pg.click('#p-entrar')
    pg.wait_for_selector('.err:has-text("no tiene acceso")')
    chk('cuenta sin acceso: no ve datos', pg.locator('.kpi').count() == 0 and 'no tiene acceso' in pg.inner_text('#panel'))
    pg.click('[data-a=salir]'); pg.wait_for_selector('#f-login')
    # administrador
    pg.fill('#p-email', 'admin@x.com'); pg.fill('#p-pass', 'ok'); pg.click('#p-entrar')
    pg.wait_for_selector('.kpi')
    t = pg.inner_text('#panel')
    chk('muestra cuentas, activos y estado', '4' in t and 'registradas' in t and 'Activos' in t and 'volvieron' in t and '67%' in t)
    chk('semana anterior y diferencia', 'semana anterior: 1 (+2)' in t)
    chk('ventas en dólares', 'US$ 40.50' in t and 'US$ 87.00' in t)
    chk('prueba y plan', 'en prueba (30 días)' in t and 'comparten datos' in t)
    chk('gráficos de 30 días', pg.locator('svg.graf').count() == 2 and pg.locator('svg.graf rect').count() == 60)
    chk('funciones más usadas ordenadas', pg.locator('.barras li').first.inner_text().startswith('Pantalla Cobrar') and '2 negocio' in pg.inner_text('.barras'))
    w = pg.evaluate("()=>document.querySelector('.pista i').style.width")
    chk('la barra mayor ocupa el 100% (por CSSOM, sin violar la política)', w == '100%')
    pg.click('[data-u=d30]'); chk('cambia a 30 días y reordena', pg.locator('.barras li').first.inner_text().startswith('Venta cobrada'))
    chk('alerta de quien no ha entrado, con WhatsApp', 'srsuarez1985@gmail.com' in t and pg.locator('a.wa').count() >= 1)
    href = pg.get_attribute('a.wa', 'href')
    chk('el enlace de WhatsApp lleva el teléfono y un mensaje', href.startswith('https://wa.me/584141234567?text=') and 'CobraYa' in href)
    chk('prueba por vencer', 'x@x.com' in t and '3 días' in t)
    chk('tabla de cuentas', 'noheliaesther1973@gmail.com' in t and 'Prueba' in t and 'No abrió' in t)
    chk('texto de usuarios se escapa (sin HTML inyectado)', pg.locator('#panel img').count() == 0 and '<img src=x' in pg.inner_text('#panel'))
    chk('envía el token del usuario y la clave pública', llamadas[-1][2].get('authorization') == 'Bearer at-admin@x.com' and llamadas[-1][2].get('apikey', '').startswith('sb_publishable_'))
    # cambiar de producto
    pg.click('[data-p=bitacorapro]'); pg.wait_for_selector('text=en prueba (7 días)')
    chk('cambia a BitácoraPro y pide ese producto', llamadas[-1][1] == {'p_producto': 'bitacorapro'} and 'en prueba (7 días)' in pg.inner_text('#panel'))
    # sesión persiste en la pestaña y se cierra al salir
    pg.reload(); pg.wait_for_selector('.kpi')
    chk('al recargar la pestaña sigue dentro', pg.locator('#f-login').count() == 0)
    pg.click('[data-a=salir]'); pg.wait_for_selector('#f-login')
    chk('salir borra la sesión', pg.evaluate("()=>sessionStorage.getItem('panel-sesion')") is None and pg.evaluate("()=>localStorage.length") == 0)
    malos = [e for e in errs if 'status of 400' not in e and 'status of 403' not in e]  # 400/403 son los de las pruebas de login malo y sin acceso
    chk('sin errores ni violaciones de CSP ni diálogos: ' + str(malos), not malos)
    nav.close()
print('PANEL E2E OK —', ok, 'comprobaciones')
srv.shutdown()
