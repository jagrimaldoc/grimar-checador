#!/usr/bin/env python3
"""Arma el programa del administrador (GRIMAR Personal) a partir de la app v42."""
import pathlib, sys
B = pathlib.Path(__file__).parent
s = (B / 'v42.html').read_text()
VERSION = sys.argv[1] if len(sys.argv) > 1 else 'p1'

def rep(a, b, n=1):
    global s
    c = s.count(a)
    assert c == n, (c, a[:90])
    s = s.replace(a, b)

# ---- vacaciones: solicitadas y a cuenta del patrón descuentan del saldo
rep("return inc && normalizarNombre(inc.nombre)==='vacaciones';", "return inc && normalizarNombre(inc.nombre).startsWith('vacaciones');")
# ---- el alta de trabajador con datos fiscales vive en shell.js
rep('function abrirNuevoTrabajador(){', 'function abrirNuevoTrabajadorV42(){')
rep('function agregarTrabajador(){', 'function agregarTrabajadorV42(){')

# ---- título y ancho para PC
rep('<title>Sueldos GRIMAR</title>', '<title>Checador GRIMAR</title>')
rep('<link rel="icon" href="icon-192.png">', '')
rep('<link rel="apple-touch-icon" href="icon-180.png">', '<link rel="apple-touch-icon" href="icono2-180.png"><link rel="icon" href="favicon2.png">')
rep('<div id="app" style="max-width:920px; margin:0 auto; padding:16px 16px 60px;"></div>',
    '<div id="app" style="max-width:1180px; margin:0 auto; padding:16px 24px 60px;"></div>')

# ---- módulos nuevos justo después de uid()
mods = (B / 'qrlib.js').read_text() + '\n' + (B / 'reglas.js').read_text() + '\n' + (B / 'nube.js').read_text() + '\n' + (B / 'personal.js').read_text() + '\n' + (B / 'recibos.js').read_text() + '\n' + (B / 'prenomina.js').read_text()
rep("function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }",
    "function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }\n" + mods)

# ---- saveData ahora sube a la nube (definido en nube.js)
rep("function saveData(){ localStorage.setItem(KEY, JSON.stringify(state.data)); }", "")
rep("const APP_VERSION = 'v42';", "const APP_VERSION = '" + VERSION + "';")
rep("""  bdPendientes: []
};
saveData();
""", """  bdPendientes: []
};
""")

# ---- encabezado: nombre, estado de la nube y pestaña Checadas
rep('<h1 class="font-head" style="font-size:40px; font-weight:600; margin:0; color:var(--text);">Sueldos GRIMAR</h1>',
    '<h1 class="font-head" style="font-size:40px; font-weight:600; margin:0; color:var(--text);">GRIMAR Personal</h1>')
rep('<p style="font-size:12px; color:var(--text3); margin:2px 0 0;">Control de asistencia y nómina</p>',
    '<p style="font-size:12px; color:var(--text3); margin:2px 0 0;">Asistencia, vacaciones y nómina · <span id="estado-nube">${textoEstadoNube()}</span></p>')
rep("""        <div class="tab ${state.tab==='asistencia'?'active':''}" style="flex:1; text-align:center;" onclick="setTab('asistencia')">Registrar dia</div>""",
    """        <div class="tab ${state.tab==='asistencia'?'active':''}" style="flex:1; text-align:center;" onclick="setTab('asistencia')">Registrar dia</div>
        <div class="tab ${state.tab==='checadas'?'active':''}" style="flex:1; text-align:center;" onclick="setTab('checadas')">Checadas</div>""")
rep("""  if(state.tab==='cierre') c.innerHTML = renderCierre();""",
    """  if(state.tab==='cierre') c.innerHTML = renderCierre();
  if(state.tab==='checadas') c.innerHTML = renderChecadas();""")

# ---- "Registrar día" pasa a ser "Hoy" (las horas llegan del checador)
rep("    return renderListaAsistenciaTrabajadores();", "    return renderHoy();")
rep('onclick="setTab(\'asistencia\')">Registrar dia</div>', 'onclick="setTab(\'asistencia\')">Hoy</div>')
rep('‹ Volver al registro del dia</button>', '‹ Volver a Hoy</button>')

# ---- v4: recibos timbrados en Reportes y datos fiscales en la ficha
rep("""    <button class="btn-ghost" style="width:100%; margin-top:6px;" onclick="abrirHistorialAnual()">Historial anual</button>
  `;
}""", """    ${seccionRecibosTimbrados(lunesISO, sabadoISO)}
    <button class="btn-ghost" style="width:100%; margin-top:6px;" onclick="abrirHistorialAnual()">Historial anual</button>
  `;
}""")
rep("""      <div><span class="label">Rango (para bonos que varian por rango)</span>
        <select id="e-t-rango">${opcionesRango(t.rango)}</select>
      </div>
    </div>
    <button class="btn" style="margin-top:10px; width:100%;" onclick="guardarEdicionTrabajador('${id}')">Guardar cambios</button>""",
"""      <div><span class="label">Rango (para bonos que varian por rango)</span>
        <select id="e-t-rango">${opcionesRango(t.rango)}</select>
      </div>
      <div><span class="label">RFC</span><input id="e-t-rfc" value="${t.rfc||''}" style="text-transform:uppercase;" placeholder="Para reconocer sus recibos timbrados"></div>
      <div><span class="label">CURP</span><input id="e-t-curp" value="${t.curp||''}" style="text-transform:uppercase;"></div>
      <div><span class="label">Número de seguridad social (IMSS)</span><input id="e-t-nss" value="${t.nss||''}" inputmode="numeric"></div>
    </div>
    <button class="btn" style="margin-top:10px; width:100%;" onclick="guardarEdicionTrabajador('${id}')">Guardar cambios</button>""")
rep("""  t.rango = rango;
  saveData(); render();
  showToast('Trabajador actualizado.');""", """  t.rango = rango;
  const fis = k=> { const el = document.getElementById('e-t-'+k); return el ? (el.value.trim().toUpperCase() || null) : t[k]; };
  t.rfc = fis('rfc'); t.curp = fis('curp'); t.nss = fis('nss');
  saveData(); render();
  showToast('Trabajador actualizado.');""")

# ---- foto del trabajador en su ficha
rep("""    <p style="font-weight:600; font-size:16px; margin:0 0 12px;">${t.nombre}</p>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div><span class="label">Nombre</span><input id="e-t-nombre\"""", """    <div style="display:flex; align-items:center; gap:14px; margin:0 0 14px;">
      <div id="e-t-foto-prev">${avatar(t.nombre, 84, t.foto)}</div>
      <div style="flex:1; min-width:0;">
        <p style="font-weight:700; font-size:17px; margin:0 0 8px;">${t.nombre}</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button class="btn-ghost" style="padding:7px 12px;" onclick="document.getElementById('e-t-foto-in').click()">${t.foto ? 'Cambiar foto' : 'Agregar foto'}</button>
          ${t.foto ? `<button class="btn-ghost" style="padding:7px 12px; color:var(--danger);" onclick="quitarFotoTrabajador('${id}')">Quitar</button>` : ''}
        </div>
        <input id="e-t-foto-in" type="file" accept="image/*" style="display:none" onchange="cargarFotoTrabajador('${id}', this.files[0]); this.value='';">
      </div>
    </div>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div><span class="label">Nombre</span><input id="e-t-nombre\"""")

# ---- sin préstamos
rep("""
    <div style="border-top:1px solid var(--line); margin-top:14px; padding-top:12px;">
      <p style="font-size:13px; margin:0 0 8px;">Saldo de prestamo: <strong style="color:${saldo>0?'var(--danger)':'var(--success)'};">${fmt(saldo)}</strong></p>
      <button class="btn-ghost" style="width:100%;" onclick="abrirPrestamos('${id}')">Ver / registrar prestamos</button>
    </div>
""", "\n")

# ---- sin captura manual de horas: el "Editar" de la app anterior se reemplaza (personal.js)
rep("function abrirEditarAsistencia(id, vista){", "function abrirEditarAsistenciaAnterior(id, vista){")

# ---- horas extra por semana (dobles hasta 9, triples después) + aviso de horas faltantes
rep("""  const horasExtra = trabajados.reduce((s,a)=> s + (a.horasExtra||0), 0);
  const valorHora = t ? t.sueldoDiario/8 : 0;
  const pagoHorasExtra = horasExtra * valorHora * 2;

  let diasIncidenciaPagada""", """  let horasExtra = trabajados.reduce((s,a)=> s + (a.horasExtra||0), 0);
  const valorHora = t ? t.sueldoDiario/8 : 0;
  let pagoHorasExtra = horasExtra * valorHora * 2;
  const sem = calculoSemanalGR(asis, lunesISO);
  let horasDobles = horasExtra, horasTriples = 0;
  if(sem){ horasExtra = sem.extra; horasDobles = sem.dobles; horasTriples = sem.triples; pagoHorasExtra = sem.dobles*valorHora*2 + sem.triples*valorHora*3; }

  let diasIncidenciaPagada""")
rep("""  return { diasTrabajados, diasIncidenciaPagada, diasIncidenciaNoPagada, diasContados, horasExtra, pagoHorasExtra, bonos, descuentos, bonosCancelados, hayFaltaSemana, sueldoBase, total, asis, movs, valorHora, incidenciasResumen };
}

function generarReciboHTML""", """  return { diasTrabajados, diasIncidenciaPagada, diasIncidenciaNoPagada, diasContados, horasExtra, pagoHorasExtra, bonos, descuentos, bonosCancelados, hayFaltaSemana, sueldoBase, total, asis, movs, valorHora, incidenciasResumen,
           modoSemanal: !!sem, horasDobles, horasTriples, horasTrabajadas: sem ? sem.trabajadas : null, jornada: sem ? sem.jornadaEfectiva : null, horasFaltan: sem ? sem.faltan : 0 };
}

function generarReciboHTML""")
s_count = None

# textos de horas extra en pantallas y PDF
for viejo in ["<span>Horas extra doble (${calc.horasExtra} h)</span>", "<td>Horas extra doble (${calc.horasExtra} h)</td>"]:
    rep(viejo, viejo.replace("Horas extra doble (${calc.horasExtra} h)", "${lineaExtras(calc)}"))
rep("text:'Horas extra doble ('+calc.horasExtra+'h):  '+fmt(calc.pagoHorasExtra)}]});", "text:lineaExtras(calc)+':  '+fmt(calc.pagoHorasExtra)}]});\n  if(calc.modoSemanal) lineas.push({runs:[{font:'F1', size:12, text:'Horas trabajadas en la semana: '+calc.horasTrabajadas+' h (jornada '+calc.jornada+' h)'}]});")

rep('<span class="badge" style="padding:8px 12px; font-size:13px;">H. extra <strong style="color:var(--text); font-size:15px; margin-left:4px;">${calc.horasExtra} h</strong></span>',
    '${calc.modoSemanal ? `<span class="badge" style="padding:8px 12px; font-size:13px;">Horas <strong style="color:var(--text); font-size:15px; margin-left:4px;">${calc.horasTrabajadas} de ${calc.jornada}</strong></span>` : \'\'}<span class="badge" style="padding:8px 12px; font-size:13px;">H. extra <strong style="color:var(--text); font-size:15px; margin-left:4px;">${calc.horasExtra} h</strong>${calc.horasTriples ? ` <span style="color:var(--lila);">(${calc.horasTriples} triples)</span>` : \'\'}</span>${calc.horasFaltan>0 ? `<span class="badge" style="padding:8px 12px; font-size:13px; color:var(--warn); border-color:var(--warn);">⚠ Faltaron ${calc.horasFaltan} h</span>` : \'\'}')
rep("    const extra = a.tipo==='trabajado' ? (a.horasExtra||0)+' h' : '—';\n    const monto = montoDia(t, a);",
    "    const extra = textoHorasDia(a, calc);\n    const monto = (calc.modoSemanal && a.tipo==='trabajado') ? t.sueldoDiario : montoDia(t, a);")
rep("    const extra = a.tipo==='trabajado' ? (a.horasExtra||0)+' h' : '—';\n    return `<tr><td>${fmtDateShort(a.fecha)}</td><td>${etiqueta}</td><td>${horario}</td><td>${extra}</td></tr>`;",
    "    const extra = textoHorasDia(a, calc);\n    return `<tr><td>${fmtDateShort(a.fecha)}</td><td>${etiqueta}</td><td>${horario}</td><td>${extra}</td></tr>`;")
rep("<th>Horario</th><th>Extra</th><th>Monto</th>", "<th>Horario</th><th>${calc.modoSemanal ? 'Horas' : 'Extra'}</th><th>Monto</th>")
rep("<th>Horario</th><th>Extra</th></tr>", "<th>Horario</th><th>${calc.modoSemanal ? 'Horas' : 'Extra'}</th></tr>")
rep("    const extra = a.tipo==='trabajado' && a.horasExtra ? '  '+a.horasExtra+'h extra' : '';",
    "    const extra = calc.modoSemanal ? (a.tipo==='trabajado' && a.horaSalida ? '  '+horasDia(a)+' h' : '') : (a.tipo==='trabajado' && a.horasExtra ? '  '+a.horasExtra+'h extra' : '');")

# ---- configuración: checador, bitácora, sesión
rep("""    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:0 0 8px;">Bonos e incidencias</p>""",
    """    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:0 0 8px;">Checador y app de trabajadores</p>
    <div style="display:flex; flex-direction:column; gap:10px; margin-bottom:18px;">
      <button class="btn-ghost" style="width:100%; text-align:left; padding:14px 16px;" onclick="closeModal(); abrirChecador();">📲 Usuarios, QR y ubicación del taller</button>
      <button class="btn-ghost" style="width:100%; text-align:left; padding:14px 16px;" onclick="closeModal(); abrirBitacora();">📋 Bitácora de cambios</button>
    </div>
    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:0 0 8px;">Bonos e incidencias</p>""")
rep("""    <p style="font-size:11px; color:var(--text3); text-align:center; margin:14px 0 0;">Versión instalada: ${APP_VERSION}</p>""",
    """    <p style="font-size:11px; color:var(--text3); text-align:center; margin:14px 0 0;">Versión instalada: ${APP_VERSION} · ${nube.sesion ? escHtml(nube.sesion.email) : ''} · <a href="#" onclick="event.preventDefault(); cerrarSesionAdmin();">Cerrar sesión</a></p>""")

# ---- arranque: pedir acceso y cargar de la nube
rep("""render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  });
}""", """if(DEMO) arrancarDemo();
else { nube.sesion = leerSesion(); if(nube.sesion) arrancarConSesion(); else pantallaLogin(''); }
// Las checadas de los trabajadores llegan solas: se vuelve a leer cada minuto y al regresar a la ventana
setInterval(()=> refrescarDeNube(false), 60000);
window.addEventListener('focus', ()=> refrescarDeNube(false));
window.addEventListener('online', ()=>{ if(nube.pendiente) subirCambios(); });""")

# ---- interfaz nueva (encabezado morado + menú inferior)
import re as _re
s = _re.sub(r"\nfunction render\(\)\{\n  const app = document.getElementById\('app'\);.*?\nfunction setTab\(t\)\{ state.tab = t; render\(\); \}\n", "\n", s, count=1, flags=_re.S)
assert 'function setTab(t){ state.tab = t; render(); }' not in s
rep("function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }",
    "function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }\n" + (B / 'shell.js').read_text())
rep('</style>\n</head>', (B / 'shell.css').read_text() + '</style>\n</head>')
rep('<meta name="theme-color" content="#0e1014">', '<meta name="theme-color" content="#0e141d">')

rep("  tab: 'asistencia',", "  tab: 'inicio',")

# ---- instalable como app (sin barra de Chrome)
s = s.replace('<link rel="manifest" href="manifest.json">', '<link rel="manifest" href="manifest.json"><meta name="mobile-web-app-capable" content="yes">', 1)
s = s.replace("window.addEventListener('online', ()=>{ if(nube.pendiente) subirCambios(); });", "window.addEventListener('online', ()=>{ if(nube.pendiente) subirCambios(); });\nif(!DEMO && 'serviceWorker' in navigator) window.addEventListener('load', ()=> navigator.serviceWorker.register('sw.js', { scope:'/' }).catch(()=>{}));", 1)

out = B.parent / 'sitio' / 'index.html'
DEMO_JS = B / 'demo_datos.js'
if len(sys.argv) > 2 and sys.argv[2] == 'demo':
    s = s.replace('<script>', '<script>' + DEMO_JS.read_text() + '</script>\n<script>', 1)
    out = B.parent / 'demo' / 'index.html'
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(s)
print('ok', out, len(s))
