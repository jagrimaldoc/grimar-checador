# Copia build/reglas.js a la app del empleado (entre ===REGLAS GRIMAR=== y ===FIN REGLAS===)
import pathlib
B = pathlib.Path(__file__).parent
r = (B / 'reglas.js').read_text().strip()
p = B.parent / 'sitio' / 'app' / 'index.html'; s = p.read_text()
a = s.index('// ===REGLAS GRIMAR==='); b = s.index('// ===FIN REGLAS===') + len('// ===FIN REGLAS===')
s = s[:a] + r + s[b:]; p.write_text(s); print('ok reglas sincronizadas')
