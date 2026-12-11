# Arma demo_app/index.html desde sitio/app/index.html usando las piezas de prueba de la versión anterior
import re, base64, sys
s = open('../sitio/app/index.html').read()
bloque = open('demo_app_datos.js').read()
rpcdemo = open('demo_app_rpc.js').read()
def rep(a,b,n=1):
    global s
    assert s.count(a)==n,(s.count(a),a[:70]); s=s.replace(a,b)
rep('<link rel="manifest" href="manifest.json">','')
rep('<link rel="apple-touch-icon" href="icono2-180.png">','<link rel="apple-touch-icon" href="icono2-192.png">')
# insertar bloque demo antes de la línea VERSION
i = s.index("const VERSION = 'a35';"); j = s.rindex('<script>', 0, i)
s = s[:j+len('<script>')] + '\n' + bloque + s[j+len('<script>'):]
rep("const VERSION = 'a35';","const VERSION = 'a17 · MODO PRUEBA';")
rep("const EXTRAS_SEMANALES_DESDE = '2026-11-30';","const EXTRAS_SEMANALES_DESDE = window.APP_DEMO ? '2026-11-09' : '2026-11-30';")
# rpcDemo antes de la función rpc y desvío
m = re.search(r'async function rpc\(fn, params\)\{\n', s); assert m
s = s[:m.start()] + rpcdemo + '\n' + s[m.start():m.end()] + "  if(window.APP_DEMO){ const j = await rpcDemo(fn, params); return j; }\n" + s[m.end():]
icono = base64.b64encode(open('../sitio/app/icono2-192.png','rb').read()).decode()
rep('<img src="icono2-192.png"', f'<img src="data:image/png;base64,{icono}"')
# simular QR
sim = open('demo_app_qr.js').read()
rep("  promesaUbicacion = pedirUbicacion();\n  try{", sim + "  promesaUbicacion = pedirUbicacion();\n  try{")
rep("if('serviceWorker' in navigator)","if(!window.APP_DEMO && 'serviceWorker' in navigator)")
open('../demo_app/index.html','w').write(s); print('ok demo_app', len(s))
