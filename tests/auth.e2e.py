"""E2E de cuentas (Supabase simulado). Uso: python3 tests/auth.e2e.py  (se ejecuta desde la raíz del proyecto)
Sirve para CobraYa y BitácoraPro: detecta la app por js/config.js."""
import json, os, re, subprocess, sys, time, socket
from playwright.sync_api import sync_playwright, expect

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CFG = open(os.path.join(RAIZ, 'js', 'config.js'), encoding='utf-8').read()
CFG_ORIG = CFG
CFG = re.sub(r"(supabase(?:Url|Key)):\s*'[^']*'", r"\1: ''", CFG)
APP = re.search(r"app:\s*'([a-z]+)'", CFG).group(1)
KEY = APP + '-sesion'
READY = '#vista > *'
SB = 'https://testproj.supabase.co'
TRIAL = int(re.search(r"trialDias:\s*(\d+)", CFG).group(1))
TV = re.search(r"terminosV:\s*'([^']+)'", CFG).group(1)
CONFIG_JS = CFG.replace("supabaseUrl: ''", "supabaseUrl: '%s'" % SB).replace("supabaseKey: ''", "supabaseKey: '%s'" % ('k' * 40))
assert SB in CONFIG_JS

s = socket.socket(); s.bind(('127.0.0.1', 0)); PORT = s.getsockname()[1]; s.close()
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1'], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)
URL = 'http://127.0.0.1:%d/index.html' % PORT
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}

llamadas = []
CAIDO = {'v': False}
LIC = {'modo': 'prueba'}
DAT = {'comp': False, 'ofe': False, 'dec': False}
NUBE = {'datos': None}
import datetime
def _iso(dias): return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=dias)).isoformat()
def _lic():
    m = LIC['modo']
    base = {'ahora': _iso(0), 'plan_hasta': None}
    if m == 'prueba': base['prueba_inicio'] = _iso(1)
    elif m == 'ultimo': base['prueba_inicio'] = _iso(TRIAL - 0.6)
    elif m == 'vencida': base['prueba_inicio'] = _iso(TRIAL + 1)
    elif m == 'plan': base['prueba_inicio'] = _iso(TRIAL * 2); base['plan_hasta'] = (datetime.date.today() + datetime.timedelta(days=10)).isoformat()
    return base
def tok(email, meta=None, rt='rt1'):
    return {'access_token': 'at-' + email, 'refresh_token': rt, 'expires_in': 3600, 'token_type': 'bearer',
            'user': {'id': 'u-1', 'email': email, 'user_metadata': meta or {}}}

def supabase(route):
    rq = route.request
    if CAIDO['v']: return route.abort('internetdisconnected')
    if rq.method == 'OPTIONS':
        return route.fulfill(status=204, headers=CORS)
    path = rq.url.replace(SB, '')
    body = json.loads(rq.post_data or '{}') if rq.post_data else {}
    llamadas.append((rq.method, path, body))
    def j(status, obj): return route.fulfill(status=status, headers=CORS, content_type='application/json', body=json.dumps(obj))
    if path.startswith('/rest/v1/rpc/mi_licencia'):
        if LIC['modo'] == 'error': return j(500, {'message': 'boom'})
        return j(200, _lic())
    if path.startswith('/rest/v1/rpc/guardar_respaldo'):
        NUBE['datos'] = body.get('p_datos'); return j(200, {'actualizado': _iso(0), 'bytes': 10})
    if path.startswith('/rest/v1/rpc/obtener_respaldo'):
        return j(200, {'datos': NUBE['datos'], 'actualizado': _iso(0), 'bytes': 10} if NUBE['datos'] else None)
    if path.startswith('/rest/v1/rpc/borrar_respaldo'):
        NUBE['datos'] = None; return j(200, True)
    if path.startswith('/rest/v1/rpc/mi_consentimiento'):
        return j(200, {'compartir_datos': DAT['comp'], 'ofertas': DAT['ofe'], 'decidido': DAT['dec'], 'version': DAT.get('ver', '')})
    if path.startswith('/rest/v1/rpc/fijar_consentimiento'):
        DAT['comp'] = bool(body.get('p_compartir')); DAT['ofe'] = bool(body.get('p_ofertas')) and DAT['comp']; DAT['dec'] = True; DAT['ver'] = body.get('p_version', '')
        return j(200, {'compartir_datos': DAT['comp'], 'ofertas': DAT['ofe'], 'decidido': True})
    if path.startswith('/rest/v1/rpc/enviar_uso'):
        if not DAT['comp'] or DAT.get('ver', '') < '1.5': return j(400, {'message': 'sin consentimiento'})
        return j(200, 1)
    if path.startswith('/rest/v1/rpc/enviar_resumenes'):
        if not DAT['comp']: return j(400, {'message': 'sin consentimiento'})
        return j(200, len(body.get('p_filas') or []))
    if path.startswith('/auth/v1/signup'):
        e = body.get('email')
        if e == 'existe@x.com': return j(422, {'error_code': 'user_already_exists', 'msg': 'User already registered'})
        if e == 'confirma@x.com': return j(200, {'id': 'u-2', 'email': e, 'identities': [{'id': 'i'}]})
        if e == 'oculto@x.com': return j(200, {'id': 'u-3', 'email': e, 'identities': []})
        return j(200, tok(e, body.get('data')))
    if path.startswith('/auth/v1/token?grant_type=password'):
        if body.get('email') == 'ana@x.com' and body.get('password') == 'Clave1234': return j(200, tok('ana@x.com', {'nombre': 'Ana', 'apellido': 'Pérez'}))
        if body.get('email') == 'sinconfirmar@x.com': return j(400, {'error_code': 'email_not_confirmed', 'msg': 'Email not confirmed'})
        return j(400, {'error_code': 'invalid_credentials', 'msg': 'Invalid login credentials'})
    if path.startswith('/auth/v1/token?grant_type=refresh_token'):
        if body.get('refresh_token') == 'revocado': return j(400, {'error_code': 'refresh_token_not_found', 'msg': 'Invalid Refresh Token'})
        return j(200, tok('ana@x.com', {'nombre': 'Ana', 'apellido': 'Pérez'}, 'rt2'))
    if path.startswith('/auth/v1/recover'): return j(200, {})
    if path.startswith('/auth/v1/user'):
        if rq.method == 'PUT': return j(200, {'id': 'u-1', 'email': 'ana@x.com', 'user_metadata': {'nombre': 'Ana', 'apellido': 'Pérez'}})
        return j(200, {'id': 'u-1', 'email': 'ana@x.com', 'user_metadata': {'nombre': 'Ana', 'apellido': 'Pérez'}})
    if path.startswith('/auth/v1/logout'): return route.fulfill(status=204, headers=CORS)
    return j(404, {})

def nuevo(p, ctx=None):
    c = BR.new_context(viewport={'width': 390, 'height': 800}, service_workers='block', locale='es-VE')
    c.route('**/js/config.js', lambda r: r.fulfill(body=CONFIG_JS, content_type='application/javascript'))
    c.route(SB + '/**', supabase)
    c.add_init_script("try{localStorage.setItem('%s-guia','1')}catch(e){}" % APP)  # sin guía de primera vez estorbando
    c.route('https://ve.dolarapi.com/**', lambda r: r.fulfill(headers=CORS, content_type='application/json', body=json.dumps({'promedio': 935.4819, 'fechaActualizacion': '2026-12-04T12:00:00Z'})))
    pg = c.new_page(); errs = []
    pg.on('console', lambda m: (errs.append(m.text), TODOS.append(m.text)) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    return c, pg, errs

def llenar_registro(pg, **o):
    d = dict(nombre='Ana', apellido='Pérez', tel='0414-123 4567', dir='Av. Bolívar 12, Punto Fijo', email='nueva@x.com', clave='Clave1234', clave2='Clave1234', terminos=True)
    d.update(o)
    pg.click('.auth-tabs [data-modo=crear]')
    pg.fill('#au-nombre', d['nombre']); pg.fill('#au-apellido', d['apellido']); pg.fill('#au-tel', d['tel']); pg.fill('#au-dir', d['dir'])
    pg.fill('#au-email', d['email']); pg.fill('#au-clave', d['clave']); pg.fill('#au-clave2', d['clave2'])
    if d['terminos']: pg.check('#au-terminos')
    pg.click('#au-enviar')

def esperar(pg, js, ms=8000):
    # wait_for_function usa eval (lo bloquea la CSP de la app): sondeamos con evaluate.
    t = time.time()
    while time.time() - t < ms / 1000:
        if pg.evaluate(js): return True
        pg.wait_for_timeout(100)
    raise AssertionError('timeout esperando: ' + js)

def err(pg): return pg.inner_text('#au-err')
BR = None
TODOS = []
ok = 0
def chk(nombre, cond):
    global ok
    assert cond, 'FALLA: ' + nombre
    ok += 1

try:
    with sync_playwright() as p:
        b = p.chromium.launch(); BR = b
        # ---------- 1. Primera vez: se ve la pantalla de acceso y la app NO carga ----------
        c, pg, errs = nuevo(p)
        pg.goto(URL); pg.wait_for_selector('.auth')
        chk('pantalla de acceso visible', pg.locator('.auth').is_visible())
        chk('la app no arrancó', pg.locator(READY).count() == 0)
        chk('pestañas Ingresar/Crear', pg.locator('.auth-tabs button').count() == 2)
        # ---------- 2. Validaciones del registro ----------
        pg.click('.auth-tabs [data-modo=crear]')
        for campo in ['au-nombre', 'au-apellido', 'au-tel', 'au-dir', 'au-email', 'au-clave', 'au-clave2', 'au-terminos']:
            chk('campo ' + campo, pg.locator('#' + campo).count() == 1)
        pg.click('#au-enviar'); chk('pide nombre', 'nombre' in err(pg).lower())
        llenar_registro(pg, apellido=''); chk('pide apellido', 'apellido' in err(pg).lower())
        llenar_registro(pg, tel='123'); chk('teléfono inválido', 'teléfono' in err(pg).lower())
        llenar_registro(pg, dir=''); chk('pide dirección', 'dirección' in err(pg).lower())
        llenar_registro(pg, email='malo'); chk('correo inválido', 'correo' in err(pg).lower())
        llenar_registro(pg, clave='corta1', clave2='corta1'); chk('clave corta', '8 caracteres' in err(pg))
        llenar_registro(pg, clave='sololetras', clave2='sololetras'); chk('clave sin números', 'letras y números' in err(pg))
        llenar_registro(pg, clave2='Otra12345'); chk('claves distintas', 'no coinciden' in err(pg))
        llenar_registro(pg, terminos=False); chk('exige términos', 'términos' in err(pg).lower())
        chk('no se llamó a Supabase con datos inválidos', not any(x[1].startswith('/auth/v1/signup') for x in llamadas))
        # mostrar contraseña
        pg.check('#au-ver'); chk('mostrar contraseña', pg.get_attribute('#au-clave', 'type') == 'text')
        pg.uncheck('#au-ver'); chk('ocultar contraseña', pg.get_attribute('#au-clave', 'type') == 'password')
        # ---------- 3. Registro correcto ----------
        llenar_registro(pg)
        pg.wait_for_selector(READY); chk('entra a la app tras registrarse', pg.locator('.auth').count() == 0)
        sg = [x for x in llamadas if x[1].startswith('/auth/v1/signup')][-1][2]
        d = sg['data']
        chk('envía nombre/apellido', d['nombre'] == 'Ana' and d['apellido'] == 'Pérez')
        chk('teléfono normalizado', d['telefono'] == '04141234567')
        chk('envía dirección', d['direccion'].startswith('Av. Bolívar'))
        chk('versión de términos y producto', d['terminos_version'] == TV and d['producto'] == APP)
        chk('contraseña solo en la llamada a Supabase', sg['password'] == 'Clave1234')
        guardado = pg.evaluate("JSON.stringify(Object.assign({}, localStorage))")
        chk('la contraseña NO queda en el teléfono', 'Clave1234' not in guardado)
        chk('sesión guardada', json.loads(pg.evaluate("localStorage.getItem('%s')" % KEY))['user']['email'] == 'nueva@x.com')
        chk('no pide términos otra vez (ya los aceptó al registrarse)', pg.locator('#btn-terminos').count() == 0)
        # ---------- 4. Reabrir: directo a la app, también sin internet ----------
        pg.reload(); pg.wait_for_selector(READY); chk('reabre sin pedir ingreso', pg.locator('.auth').count() == 0)
        # sesión vencida + servicio de cuentas inalcanzable (sin internet): la app debe abrir igual
        pg.evaluate("(k)=>{const s=JSON.parse(localStorage.getItem(k)); s.expires_at=1; localStorage.setItem(k, JSON.stringify(s))}", KEY)
        CAIDO['v'] = True; pg.reload(); pg.wait_for_selector(READY); pg.wait_for_timeout(500)
        chk('abre sin internet con sesión (aunque haya vencido)', pg.locator('.auth').count() == 0 and pg.evaluate("localStorage.getItem('%s')" % KEY) is not None)
        CAIDO['v'] = False
        # ---------- 5. Cerrar sesión ----------
        if APP == 'cobraya':
            pg.click('button[data-tab=negocio]'); pg.click('details[data-sec=cuenta] summary') if pg.locator('details[data-sec=cuenta]').count() else pg.get_by_text('Mi cuenta').click()
        else:
            pg.click('#btn-ajustes')
        chk('muestra la cuenta', pg.locator('#a-salir').count() == 1 and 'nueva@x.com' in pg.inner_text('body'))
        pg.click('#a-salir'); pg.click('[data-si]')
        pg.wait_for_selector('.auth')
        chk('vuelve a la pantalla de acceso', pg.locator(READY).count() == 0 and pg.evaluate("localStorage.getItem('%s')" % KEY) is None)
        chk('llamó a logout', any(x[1].startswith('/auth/v1/logout') for x in llamadas))
        # ---------- 6. Ingreso: errores y éxito ----------
        pg.fill('#au-email', 'ana@x.com'); pg.fill('#au-clave', 'mala'); pg.click('#au-enviar'); esperar(pg, "document.querySelector('#au-err') && !document.querySelector('#au-err').hidden")
        chk('clave incorrecta', 'incorrectos' in err(pg))
        pg.fill('#au-email', 'sinconfirmar@x.com'); pg.fill('#au-clave', 'x'); pg.click('#au-enviar'); esperar(pg, "document.querySelector('#au-err').textContent.includes('confirma')")
        chk('correo sin confirmar', 'confirma' in err(pg))
        pg.fill('#au-email', 'ana@x.com'); pg.fill('#au-clave', 'Clave1234'); pg.click('#au-enviar')
        pg.wait_for_selector(READY); chk('ingresa con credenciales correctas', pg.locator('.auth').count() == 0)
        chk('nombre guardado desde el servidor', json.loads(pg.evaluate("localStorage.getItem('%s')" % KEY))['user']['nombre'] == 'Ana')
        chk('en un teléfono nuevo se piden los términos al ingresar', pg.locator('#btn-terminos').count() == 1 or pg.evaluate("!!localStorage.getItem('%s-terminos')" % APP))
        c.close()
        # ---------- 7. Casos de registro: correo existente / confirmar correo / oculto ----------
        c, pg, errs = nuevo(p); pg.goto(URL); pg.wait_for_selector('.auth')
        llenar_registro(pg, email='existe@x.com'); esperar(pg, "!document.querySelector('#au-err').hidden"); chk('correo ya registrado', 'ya tiene cuenta' in err(pg))
        llenar_registro(pg, email='oculto@x.com'); esperar(pg, "!document.querySelector('#au-err').hidden"); chk('correo ya registrado (respuesta oculta)', 'ya tiene cuenta' in err(pg))
        llenar_registro(pg, email='confirma@x.com'); pg.wait_for_selector('.auth-h')
        chk('pide confirmar el correo', 'Revisa tu correo' in pg.inner_text('.auth-h') and 'confirma@x.com' in pg.inner_text('.auth-in'))
        chk('sin sesión hasta confirmar', pg.evaluate("localStorage.getItem('%s')" % KEY) is None)
        pg.click('button[data-modo=ingresar]'); chk('botón lleva a ingresar con el correo', pg.input_value('#au-email') == 'confirma@x.com')
        # ---------- 8. Olvidé mi contraseña ----------
        pg.click('button[data-modo=olvide]'); pg.fill('#au-email', 'ana@x.com'); pg.click('#au-enviar'); esperar(pg, "document.querySelector('.auth-in').textContent.includes('Si ana@x.com')")
        chk('mensaje de recuperación genérico', 'Si ana@x.com tiene una cuenta' in pg.inner_text('.auth-in'))
        rc = [x for x in llamadas if x[1].startswith('/auth/v1/recover')][-1]
        chk('recover con redirect_to', 'redirect_to=' in rc[1])
        # ---------- 9. Enlace de recuperación (nueva contraseña) ----------
        pg.goto('about:blank'); pg.goto(URL + '#access_token=AT&refresh_token=RT&type=recovery&expires_in=3600'); pg.wait_for_selector('.auth-h')
        chk('pantalla de contraseña nueva', 'contraseña nueva' in pg.inner_text('.auth-h'))
        chk('la URL se limpia (sin tokens)', 'access_token' not in pg.url)
        pg.fill('#au-clave', 'NuevaClave1'); pg.fill('#au-clave2', 'Distinta1'); pg.click('#au-enviar'); chk('claves distintas', 'no coinciden' in err(pg))
        pg.fill('#au-clave2', 'NuevaClave1'); pg.click('#au-enviar'); pg.wait_for_selector(READY)
        chk('entra tras cambiar la contraseña', pg.locator('.auth').count() == 0)
        put = [x for x in llamadas if x[0] == 'PUT'][-1]; chk('PUT con la contraseña nueva', put[2]['password'] == 'NuevaClave1')
        c.close()
        # ---------- 10. Enlace de confirmación de cuenta ----------
        c, pg, errs = nuevo(p); pg.goto(URL + '#access_token=AT2&refresh_token=RT2&type=signup&expires_in=3600'); pg.wait_for_selector(READY)
        chk('confirmar por enlace entra directo', pg.locator('.auth').count() == 0 and pg.evaluate("!!localStorage.getItem('%s')" % KEY))
        c.close()
        # ---------- 11. Enlace vencido ----------
        c, pg, errs = nuevo(p); pg.goto(URL + '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'); pg.wait_for_selector('.auth')
        chk('enlace vencido muestra aviso', 'venció' in err(pg)); c.close()
        # ---------- 12. Sesión revocada: se pide ingresar de nuevo ----------
        c, pg, errs = nuevo(p)
        pg.add_init_script("if(!sessionStorage.getItem('sembrado')){sessionStorage.setItem('sembrado','1');localStorage.setItem('%s', JSON.stringify({access_token:'a',refresh_token:'revocado',expires_at:1,user:{id:'u',email:'ana@x.com',nombre:'Ana',apellido:'P'}}))}" % KEY)
        pg.goto(URL); pg.wait_for_selector('.auth', timeout=8000)
        chk('sesión revocada vuelve al ingreso', pg.evaluate("localStorage.getItem('%s')" % KEY) is None); c.close()
        # ---------- 13. Sesión vencida pero válida: se renueva sola ----------
        c, pg, errs = nuevo(p)
        pg.add_init_script("if(!sessionStorage.getItem('sembrado')){sessionStorage.setItem('sembrado','1');localStorage.setItem('%s', JSON.stringify({access_token:'a',refresh_token:'bueno',expires_at:1,user:{id:'u',email:'ana@x.com',nombre:'Ana',apellido:'P'}}))}" % KEY)
        pg.goto(URL); pg.wait_for_selector(READY); esperar(pg, "JSON.parse(localStorage.getItem('%s')).refresh_token === 'rt2'" % KEY)
        chk('renueva la sesión en segundo plano', True); c.close()
        # ---------- 14. Sin internet al intentar ingresar ----------
        c, pg, errs = nuevo(p); pg.goto(URL); pg.wait_for_selector('.auth'); CAIDO['v'] = True
        pg.fill('#au-email', 'ana@x.com'); pg.fill('#au-clave', 'Clave1234'); pg.click('#au-enviar'); esperar(pg, "!document.querySelector('#au-err').hidden")
        chk('sin internet avisa', 'Sin conexión' in err(pg)); CAIDO['v'] = False; c.close()

        # ---------- 15. Prueba gratis de 30 días y plan ----------
        SEMBRAR = "if(!sessionStorage.getItem('sembrado')){sessionStorage.setItem('sembrado','1');localStorage.setItem('%s', JSON.stringify({access_token:'a',refresh_token:'bueno',expires_at:9999999999,user:{id:'u-1',email:'ana@x.com',nombre:'Ana',apellido:'Pérez'}}));localStorage.setItem('%s-terminos', JSON.stringify({v:'%s',fecha:'x'}));%%s}" % (KEY, APP, TV)
        def con_sesion(extra=''):
            c, pg, errs = nuevo(p); pg.add_init_script(SEMBRAR % extra); return c, pg, errs
        def cache(pg): return pg.evaluate("JSON.parse(localStorage.getItem('%s-licencia')||'null')" % APP)
        def cache_js(modo):
            ini = {'vencida': -(TRIAL + 1), 'ok': -1}[modo]
            return "localStorage.setItem('%s-licencia', JSON.stringify({uid:'u-1',prueba_inicio:new Date(Date.now()+(%d)*864e5).toISOString(),plan_hasta:null,offset:0}))" % (APP, ini)
        # a) prueba vigente: abre sin bloqueo y guarda la respuesta
        LIC['modo'] = 'prueba'; n0 = len(llamadas)
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector(READY)
        esperar(pg, "!!localStorage.getItem('%s-licencia')" % APP)
        chk('prueba vigente: abre sin bloqueo', pg.locator('.auth-plan').count() == 0)
        rp = [x for x in llamadas[n0:] if x[1].startswith('/rest/v1/rpc/mi_licencia')]
        chk('consulta la licencia del producto', rp and rp[0][2] == {'p_producto': APP})
        ca = cache(pg); chk('guarda la licencia para uso sin internet', ca and ca['uid'] == 'u-1' and ca['plan_hasta'] is None)
        if APP == 'cobraya':
            pg.click('[data-tab=negocio]'); pg.click('details[data-sec=plan] summary')
            chk('Mi plan muestra los días que quedan', 'Prueba gratis' in pg.inner_text('details[data-sec=plan]') and 'US$ 5' in pg.inner_text('details[data-sec=plan]'))
        c.close()
        # b) último día: avisa
        LIC['modo'] = 'ultimo'
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector(READY)
        esperar(pg, "document.body.innerText.includes('prueba gratis')")
        chk('último día: avisa que se acaba', pg.locator('.auth-plan').count() == 0); c.close()
        # c) vencida: se bloquea con precio, WhatsApp y respaldo
        LIC['modo'] = 'vencida'
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector('.auth-plan', timeout=8000)
        t = pg.inner_text('.auth-plan')
        chk('vencida: pantalla de plan', 'Tu prueba gratis terminó' in t and 'US$ 5' in t and 'Pago Móvil o Zelle' in t)
        href = pg.get_attribute('#pl-wa', 'href')
        chk('botón de WhatsApp con el número y el correo', href.startswith('https://wa.me/573157876997?text=') and 'ana%40x.com' in href)
        with pg.expect_download() as dl: pg.click('#pl-resp')
        chk('permite descargar el respaldo', 'respaldo' in dl.value.suggested_filename)
        # ya pagué (aún sin pago) y luego con plan
        pg.click('#pl-ver'); esperar(pg, "!document.querySelector('#pl-msg').hidden")
        chk('sin pago: avisa', 'Todavía no vemos tu pago' in pg.inner_text('#pl-msg') and pg.locator('.auth-plan').count() == 1)
        LIC['modo'] = 'plan'; pg.click('#pl-ver'); pg.wait_for_selector('.auth-plan', state='detached')
        chk('con pago: se desbloquea', cache(pg)['plan_hasta'] is not None)
        if APP == 'cobraya':
            pg.click('[data-tab=negocio]'); pg.click('details[data-sec=plan] summary')
            chk('Mi plan muestra plan activo', 'Plan activo' in pg.inner_text('details[data-sec=plan]'))
        c.close()
        # d) cerrar sesión desde el bloqueo
        LIC['modo'] = 'vencida'
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector('.auth-plan'); pg.click('#pl-salir'); pg.wait_for_selector('.auth:not(.auth-plan)')
        chk('cerrar sesión desde el bloqueo', pg.evaluate("localStorage.getItem('%s')" % KEY) is None); c.close()
        # e) sin internet: vencida guardada -> bloquea; vigente guardada -> abre; sin dato guardado -> abre
        LIC['modo'] = 'prueba'
        c, pg, errs = con_sesion(cache_js('vencida')); CAIDO['v'] = True; pg.goto(URL); pg.wait_for_selector('.auth-plan', timeout=8000)
        chk('sin internet y vencida guardada: bloquea', True); c.close()
        c, pg, errs = con_sesion(cache_js('ok')); pg.goto(URL); pg.wait_for_selector(READY)
        chk('sin internet y prueba vigente: abre', pg.locator('.auth-plan').count() == 0); c.close()
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector(READY, timeout=15000)
        chk('sin internet y sin dato guardado: abre', pg.locator('.auth-plan').count() == 0); c.close()
        CAIDO['v'] = False
        # f) el servidor falla (500) sin dato guardado: abre
        LIC['modo'] = 'error'
        c, pg, errs = con_sesion(); pg.goto(URL); pg.wait_for_selector(READY)
        chk('error del servidor sin dato guardado: abre', pg.locator('.auth-plan').count() == 0); c.close()
        # g) otra cuenta en el mismo teléfono no hereda la licencia guardada de otra
        LIC['modo'] = 'prueba'
        c, pg, errs = con_sesion("localStorage.setItem('%s-licencia', JSON.stringify({uid:'otro',prueba_inicio:'2020-01-01T00:00:00Z',plan_hasta:null,offset:0}))" % APP)
        pg.goto(URL); pg.wait_for_selector(READY)
        chk('la licencia guardada de otra cuenta no cuenta', pg.locator('.auth-plan').count() == 0); c.close()
        # ---------- 16. Mis datos (consentimiento + resumen diario) ----------
        SEMILLA = "(function(){var h=new Date(),d=h.getFullYear()+'-'+String(h.getMonth()+1).padStart(2,'0')+'-'+String(h.getDate()).padStart(2,'0');localStorage.setItem('tc1.clientes',JSON.stringify([{id:'c1',nombre:'María Gómez',telefono:'04141234567'}]));localStorage.setItem('tc1.ventas',JSON.stringify([{id:'v1',dia:d,fecha:new Date().toISOString(),subtotal_usd:12.5,estado:'pagada',items:[{nombre:'Secreto'}],pagos:[]},{id:'v2',dia:d,fecha:new Date().toISOString(),subtotal_usd:8,estado:'fiada',fiado_inicial_usd:8,saldo_usd:8,cliente_id:'c1',items:[],pagos:[]},{id:'v3',dia:d,subtotal_usd:99,estado:'anulada',items:[],pagos:[]}]))})()"
        def envios(n0): return [x for x in llamadas[n0:] if x[1].startswith('/rest/v1/rpc/enviar_resumenes')]
        def fijados(n0): return [x[2] for x in llamadas[n0:] if x[1].startswith('/rest/v1/rpc/fijar_consentimiento')]
        DAT.update(comp=False, ofe=False, dec=False); LIC['modo'] = 'prueba'; n0 = len(llamadas)
        c, pg, errs = con_sesion(SEMILLA); pg.goto(URL); pg.wait_for_selector(READY)
        chk('sin permiso no se envía nada', (pg.wait_for_timeout(800) or True) and not envios(n0))
        # pregunta única, neutral
        pg.wait_for_selector('#dat-no', timeout=8000)
        chk('la pregunta tiene Sí y No', pg.locator('#dat-si').count() == 1 and pg.locator('#dat-no').count() == 1)
        pg.click('#dat-no'); esperar(pg, "!document.querySelector('#dat-no')")
        esperar(pg, "true"); pg.wait_for_timeout(500)
        chk('responder No guarda "no compartir"', fijados(n0) and fijados(n0)[-1]['p_compartir'] is False and not envios(n0))
        pg.click('[data-tab=negocio]'); pg.click('details[data-sec=datos] summary')
        chk('la sección Mis datos existe y empieza apagada', pg.locator('#chk-dat-comp').count() == 1 and not pg.is_checked('#chk-dat-comp') and pg.is_disabled('#chk-dat-ofe'))
        # activar compartir -> envía solo totales
        pg.check('#chk-dat-comp'); esperar(pg, "document.getElementById('dat-msg').textContent.indexOf('Listo')===0")
        esperar(pg, "true"); pg.wait_for_timeout(600)
        e = envios(n0)
        chk('al activar se envía el resumen', len(e) == 1 and e[0][2]['p_producto'] == APP)
        txt = json.dumps(e[0][2], ensure_ascii=False)
        chk('el resumen NO lleva nombres, teléfonos ni productos', 'María' not in txt and '0414' not in txt and 'Secreto' not in txt and 'c1' not in txt)
        hoy = e[0][2]['p_filas'][-1]
        chk('totales correctos (anulada excluida)', hoy['ventas_n'] == 2 and hoy['ventas_usd'] == 20.5 and hoy['fiado_nuevo_usd'] == 8 and hoy['fiado_pendiente_usd'] == 8 and hoy['clientes_deuda'] == 1)
        chk('solo campos de totales', set(hoy.keys()) <= {'dia','ventas_n','ventas_usd','fiado_nuevo_usd','abonos_n','abonos_usd','fiado_pendiente_usd','clientes_deuda'})
        # ofertas: segundo permiso aparte
        chk('ofertas ahora se puede marcar', not pg.is_disabled('#chk-dat-ofe') and not pg.is_checked('#chk-dat-ofe'))
        pg.check('#chk-dat-ofe'); pg.wait_for_timeout(600)
        chk('ofertas se guarda aparte', fijados(n0)[-1] == {'p_producto': APP, 'p_compartir': True, 'p_ofertas': True, 'p_version': TV})
        # retirar compartir apaga también ofertas
        pg.uncheck('#chk-dat-comp'); pg.wait_for_timeout(600)
        chk('retirar compartir apaga ofertas y avisa del borrado', fijados(n0)[-1]['p_compartir'] is False and fijados(n0)[-1]['p_ofertas'] is False and not pg.is_checked('#chk-dat-ofe') and 'borró' in pg.inner_text('#dat-msg'))
        # sin internet: el cambio no se guarda y el interruptor vuelve atrás
        CAIDO['v'] = True; pg.check('#chk-dat-comp'); pg.wait_for_timeout(900)
        chk('sin internet no queda activado a medias', not pg.is_checked('#chk-dat-comp') and 'Sin conexión' in pg.inner_text('#dat-msg')); CAIDO['v'] = False
        chk('sin errores de página en Mis datos', not [x for x in errs if 'pageerror' in x.lower()] ); c.close()
        # con permiso del servidor: envía una vez al día (no en cada apertura)
        DAT.update(comp=True, ofe=False, dec=True); n0 = len(llamadas)
        c, pg, errs = con_sesion(SEMILLA); pg.goto(URL); pg.wait_for_selector(READY); esperar(pg, "true"); pg.wait_for_timeout(1200)
        chk('con permiso, envía al abrir', len(envios(n0)) == 1 and pg.locator('#dat-si').count() == 0)
        pg.reload(); pg.wait_for_selector(READY); pg.wait_for_timeout(1200)
        chk('no repite el envío el mismo día', len(envios(n0)) == 1); c.close()
        # si el servidor ya no tiene el permiso, la app deja de enviar
        DAT.update(comp=False, ofe=False, dec=True); n0 = len(llamadas)
        c, pg, errs = con_sesion(SEMILLA + ";localStorage.setItem('%s-datos', JSON.stringify({uid:'u-1',compartir:true,ofertas:false,decidido:true,enviado:''}))" % APP)
        pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_timeout(1200)
        chk('si el permiso fue retirado, no envía', not envios(n0)); c.close()
        # sin sesión configurada no hay nada de esto (cuentas apagadas)
        DAT.update(comp=False, ofe=False, dec=False)
        # ---------- 16b. Uso por función (solo conteos, solo con permiso nuevo) ----------
        if APP == 'cobraya':
            def usos(n0): return [x for x in llamadas[n0:] if x[1].startswith('/rest/v1/rpc/enviar_uso')]
            VISTO = "localStorage.setItem('cobraya-datos-visto','1');"
            # a) permiso viejo (versión 1.4): se pregunta una vez por el cambio y NO se envía uso
            DAT.update(comp=True, ofe=False, dec=True, ver='1.4'); n0 = len(llamadas)
            c, pg, errs = con_sesion(SEMILLA + ';' + VISTO); pg.goto(URL); pg.wait_for_selector(READY)
            pg.wait_for_selector('#dat-act-si', timeout=9000)
            chk('permiso viejo: pregunta por el cambio con Sí y No', pg.locator('#dat-act-no').count() == 1 and 'cuántas veces usas cada función' in pg.inner_text('.sheet'))
            chk('permiso viejo: no envía uso antes de aceptar', not usos(n0))
            pg.click('#dat-act-si'); pg.wait_for_timeout(900)
            chk('aceptar guarda la versión nueva sin cambiar ofertas', fijados(n0)[-1] == {'p_producto': APP, 'p_compartir': True, 'p_ofertas': False, 'p_version': TV})
            esperar(pg, "true"); pg.wait_for_timeout(600)
            chk('al aceptar, envía el uso', len(usos(n0)) >= 1)
            c.close()
            # b) permiso nuevo: cuenta funciones y envía solo nombres de función + conteo (sin datos de nadie)
            DAT.update(comp=True, ofe=False, dec=True, ver=TV); n0 = len(llamadas)
            c, pg, errs = con_sesion(SEMILLA + ';' + VISTO + ";localStorage.removeItem('cobraya-uso')"); pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_timeout(800)
            chk('permiso nuevo: no pregunta de nuevo', pg.locator('#dat-act-si').count() == 0)
            pg.click('[data-tab=caja]'); pg.click('[data-tab=fiados]'); pg.click('[data-tab=cobrar]')
            pg.evaluate("()=>{TC.caja.registrarVenta({items:[],montoLibre:5,concepto:'Secreto privado',clienteNombre:'María Gómez',pagos:[{metodo:'efectivo_usd',monto:5}]});}")
            loc = pg.evaluate("()=>TC.uso.filas()")
            hoy_f = loc[-1]['f']
            chk('cuenta abrir, pestañas y venta', hoy_f.get('abrir') == 1 and hoy_f.get('v_caja') == 1 and hoy_f.get('v_fiados') == 1 and hoy_f.get('v_cobrar') == 1 and hoy_f.get('venta') == 1)
            pg.evaluate("()=>TC.uso.sync(true)"); pg.wait_for_timeout(700)
            u = usos(n0)
            chk('envía el uso con permiso nuevo', len(u) >= 1 and u[-1][2]['p_producto'] == APP)
            txt = json.dumps(u[-1][2], ensure_ascii=False)
            chk('el uso NO lleva nombres, textos ni montos', 'María' not in txt and 'Secreto' not in txt and '0414' not in txt and '"5' not in txt)
            chk('solo nombres de función y conteos', all(isinstance(v, int) for f in u[-1][2]['p_filas'] for v in f['f'].values()) and set(u[-1][2]['p_filas'][-1].keys()) == {'dia', 'f'})
            n1 = len(usos(n0)); pg.evaluate("()=>TC.uso.sync(false)"); pg.wait_for_timeout(400)
            chk('no repite el envío antes de 25 minutos', len(usos(n0)) == n1)
            c.close()
            # c) sin permiso: cuenta en el teléfono pero no envía nada
            DAT.update(comp=False, ofe=False, dec=True, ver=''); n0 = len(llamadas)
            c, pg, errs = con_sesion(SEMILLA + ';' + VISTO); pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_timeout(800)
            pg.evaluate("()=>TC.uso.sync(true)"); pg.wait_for_timeout(500)
            chk('sin permiso: no envía uso', not usos(n0) and pg.evaluate("()=>TC.uso.filas().length") >= 1)
            chk('retirar el permiso no deja el aviso de cambio', pg.locator('#dat-act-si').count() == 0); c.close()
            # d) rechazar el cambio: deja de compartir todo
            DAT.update(comp=True, ofe=False, dec=True, ver='1.4'); n0 = len(llamadas)
            c, pg, errs = con_sesion(SEMILLA + ';' + VISTO); pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_selector('#dat-act-no', timeout=9000)
            pg.click('#dat-act-no'); pg.wait_for_timeout(900)
            chk('rechazar el cambio retira el permiso', fijados(n0)[-1]['p_compartir'] is False and not usos(n0)); c.close()
            DAT.update(comp=False, ofe=False, dec=False, ver='')
        # ---------- 17. Copia en la nube ----------
        NUBE['datos'] = None; n0 = len(llamadas); DAT.update(comp=False, ofe=False, dec=True)
        c, pg, errs = con_sesion(SEMILLA); pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_timeout(800)
        pg.click('[data-tab=negocio]'); pg.click('details[data-sec=nube] summary')
        chk('la sección de nube existe y empieza apagada', pg.locator('#chk-nube-auto').count() == 1 and not pg.is_checked('#chk-nube-auto'))
        chk('sin activar no se sube nada', NUBE['datos'] is None)
        pg.click('[data-n=subir]'); esperar(pg, "document.getElementById('nube-msg').textContent.indexOf('Listo')===0")
        chk('guardar ahora sube el respaldo completo', NUBE['datos'] and NUBE['datos']['app'] == 'tasacaja-ve' and len(NUBE['datos']['datos']['ventas']) == 3)
        pg.check('#chk-nube-auto'); pg.wait_for_timeout(700)
        chk('copia automática se recuerda', pg.evaluate("JSON.parse(localStorage.getItem('%s-nube')).auto" % APP) is True)
        # cambiar datos locales y restaurar desde la nube
        pg.evaluate("()=>{TC.store.data.ventas=[];TC.store.commit('ventas')}")
        pg.click('[data-n=bajar]'); pg.wait_for_selector('[data-si]'); pg.click('[data-si]'); pg.wait_for_timeout(900)
        chk('restaurar recupera las ventas', pg.evaluate("()=>TC.store.data.ventas.length") == 3)
        # sin internet
        CAIDO['v'] = True; pg.click('[data-tab=negocio]'); pg.click('[data-n=subir]'); pg.wait_for_timeout(900)
        chk('sin internet avisa y no rompe', 'Sin conexión' in pg.inner_text('#nube-msg')); CAIDO['v'] = False
        # borrar
        pg.click('[data-n=borrar]'); pg.wait_for_selector('[data-si]'); pg.click('[data-si]'); pg.wait_for_timeout(700)
        chk('borrar elimina la copia y apaga la automática', NUBE['datos'] is None and not pg.is_checked('#chk-nube-auto'))
        c.close()
        # otra cuenta no hereda el interruptor
        c, pg, errs = con_sesion(SEMILLA + ";localStorage.setItem('%s-nube', JSON.stringify({uid:'otro',auto:true,ultimo:'',info:''}))" % APP)
        pg.goto(URL); pg.wait_for_selector(READY); pg.wait_for_timeout(5500)
        chk('el interruptor de otra cuenta no sube nada', NUBE['datos'] is None); c.close()
        LIC['modo'] = 'prueba'
        b.close()
    chk('sin violaciones de CSP', not any('Content Security Policy' in e for e in TODOS))
    print('AUTH E2E OK —', ok, 'comprobaciones —', APP)
finally:
    srv.terminate()
