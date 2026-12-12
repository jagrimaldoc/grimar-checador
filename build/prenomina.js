// ===================== Prenómina para Aspel (reglas oficiales) =====================
// El checador ya no calcula pagos: junta lo que hay que capturar en Aspel. Aspel calcula y timbra.

// Días de descanso obligatorio (art. 74 LFT)
function festivosOficiales(anio){
  anio = Number(anio); if(!isFinite(anio) || anio < 2000 || anio > 2200) return {};
  const lunesN = (mes, n)=>{ const d = new Date(anio, mes, 1); while(d.getDay()!==1) d.setDate(d.getDate()+1); d.setDate(d.getDate()+7*(n-1)); return toISODate(d); };
  const f = {};
  f[anio+'-01-01'] = 'Año Nuevo';
  f[lunesN(1,1)] = 'Día de la Constitución';
  f[lunesN(2,3)] = 'Natalicio de Benito Juárez';
  f[anio+'-05-01'] = 'Día del Trabajo';
  f[anio+'-09-16'] = 'Día de la Independencia';
  f[lunesN(10,3)] = 'Revolución Mexicana';
  if((anio - 2024) % 6 === 0) f[anio+'-10-01'] = 'Transmisión del Poder Ejecutivo';
  f[anio+'-12-25'] = 'Navidad';
  return f;
}
function festivoDe(fecha){ if(!fecha) return null; return festivosOficiales(Number(fecha.slice(0,4)))[fecha] || null; }
function sumarDiasISO(f, n){ const d = new Date(f+'T00:00:00'); d.setDate(d.getDate()+n); return toISODate(d); }
const DIAS_CORTOS = ['dom','lun','mar','mié','jue','vie','sáb'];
function diaSemanaTxt(f){ return DIAS_CORTOS[new Date(f+'T00:00:00').getDay()] + ' ' + fmtDateShort(f); }

function prenominaTrabajador(t, lunesISO){
  const domISO = sumarDiasISO(lunesISO, 6), hoy = toISODate(new Date());
  const asis = state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.fecha>=lunesISO && a.fecha<=domISO);
  const movs = state.data.movimientos.filter(m=> m.trabajadorId===t.id && m.fecha>=lunesISO && m.fecha<=domISO);
  const inc = id=> state.data.incidencias.find(i=> i.id===id);
  const trab = asis.filter(a=> a.tipo==='trabajado');
  const incid = {};
  asis.filter(a=> a.tipo==='incidencia').forEach(a=>{ const i = inc(a.incidenciaId); const n = i ? i.nombre : 'Incidencia';
    incid[n] = incid[n] || { dias:0, pagable: !!(i && i.pagable), fechas:[] }; incid[n].dias++; incid[n].fechas.push(a.fecha); });
  const esVac = n=> normalizarTxt(n).startsWith('VACACIONES');
  // 25-dic y 1-ene son festivos: no se cuentan como vacaciones aunque caigan en el cierre de fin de año
  const vacaciones = Object.keys(incid).filter(esVac).reduce((s,n)=> s + incid[n].fechas.filter(f=> !festivoDe(f)).length, 0);
  const hayFalta = Object.keys(incid).some(n=> !incid[n].pagable);
  const horas = calculoSemanalGR(asis, lunesISO, true);
  const domingos = trab.filter(a=> new Date(a.fecha+'T00:00:00').getDay()===0).map(a=> a.fecha);
  const festTrab = trab.filter(a=> festivoDe(a.fecha)).map(a=> ({ fecha:a.fecha, nombre:festivoDe(a.fecha) }));
  const festSemana = []; for(let i=0;i<7;i++){ const f = sumarDiasISO(lunesISO,i); if(festivoDe(f)) festSemana.push({ fecha:f, nombre:festivoDe(f) }); }
  const bonos = [], deducciones = [];
  movs.forEach(m=>{ const c = state.data.conceptos.find(x=> x.id===m.conceptoId); if(!c) return;
    if(c.tipo==='bono') bonos.push({ nombre:c.nombre, monto:Number(m.monto||0), cancelado: !!(c.cancelaConFalta && hayFalta) });
    else deducciones.push({ nombre:c.nombre, monto:Number(m.monto||0) }); });
  const sinRegistro = [];
  for(let i=0;i<6;i++){ const f = sumarDiasISO(lunesISO,i);
    if(f >= hoy || (t.fechaIngreso && f < t.fechaIngreso) || (t.fechaBaja && f > t.fechaBaja) || descansoDe(f)) continue;   // hoy todavía no cuenta como falta
    if(!asis.some(a=> a.fecha===f) && !consultaDia(t.id, f)) sinRegistro.push(f); }
  const consultas = [], anticipadas = [];
  for(let i=0;i<7;i++){ const f = sumarDiasISO(lunesISO,i); const c = consultaDia(t.id, f); if(c) consultas.push({ fecha:f, constancia:c.constancia });
    if(entradaAnticipada(t.id, f)) anticipadas.push(f); }
  const comidaSin = trab.filter(comidaSinRegistrar).map(a=> a.fecha);
  const excesoComida = trab.filter(a=> excesoComidaDia(a) > 0).map(a=> ({ fecha:a.fecha, min: excesoComidaDia(a) }));
  const retardos = trab.filter(a=> esRetardo(a)).map(a=> ({ fecha:a.fecha, min:esRetardo(a), hora:a.horaEntrada }));
  const sinSalida = trab.filter(a=> a.horaEntrada && !a.horaSalida).map(a=> a.fecha);
  const extrasDias = trab.filter(a=> extraDia(a) > 0).map(a=> ({ fecha:a.fecha, h:extraDia(a) }));
  return { t, lunesISO, domISO, extrasDias, diasTrabajados: trab.length, incid, vacaciones, horas, domingos, festTrab, festSemana, bonos, deducciones, sinRegistro, sinSalida, hayFalta,
           consultas, anticipadas, comidaSin, retardos, excesoComida };
}

function anilloHoras(h, j){
  const R = 30, C = 2*Math.PI*R, pct = j ? Math.min(1, h/j) : 0;
  const m = Math.round(h*60), txt = Math.floor(m/60) + ':' + String(m%60).padStart(2,'0');
  return `<div style="position:relative; width:76px; height:76px; flex:none;">
    <svg viewBox="0 0 76 76" style="width:76px; height:76px; transform:rotate(-90deg); filter:drop-shadow(0 0 6px rgba(74,127,181,.5));"><circle cx="38" cy="38" r="${R}" style="fill:#101a3a; stroke:#2a3346; stroke-width:7;"/><circle cx="38" cy="38" r="${R}" style="fill:none; stroke:#4a8fe0; stroke-width:7; stroke-linecap:round; ${pct?'':'stroke-opacity:0;'}" stroke-dasharray="${(C*pct).toFixed(1)} ${C.toFixed(1)}"/></svg>
    <div style="position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; line-height:1.05;"><b style="font-size:15px;">${txt}</b><span style="font-size:10px; color:var(--text2);">de ${j} h</span></div></div>`;
}
// Bonos de la semana: PUNTUALIDAD (se pierde con retardo o falta) y ASISTENCIA (se pierde solo con falta).
// Si todavía existe el bono anterior "Puntualidad y asistencia" (sin correr el script v13), se pierde con cualquiera.
const esBonoP = c=> c.tipo==='bono' && /puntual/i.test(c.nombre||'') && !/asistencia/i.test(c.nombre||'');
const esBonoA = c=> c.tipo==='bono' && /asistencia/i.test(c.nombre||'') && !/puntual/i.test(c.nombre||'');
const esBonoPA = c=> c.tipo==='bono' && /puntual/i.test(c.nombre||'') && /asistencia/i.test(c.nombre||'');
function montoConcepto(c, t){ return Number((c.porRango && c.montosPorRango && c.montosPorRango[t.rango] != null) ? c.montosPorRango[t.rango] : (c.montoDefault || 0)); }
// Premios de la semana: reglas en RG.premios (reglas.js, iguales en la app del empleado)
function diasParaPremios(t, lunesISO, p){
  const hoy = toISODate(new Date()), dias = [];
  for(let i=0;i<7;i++){ const f = sumarDiasISO(lunesISO, i);
    if((t.fechaIngreso && f < t.fechaIngreso) || (t.fechaBaja && f > t.fechaBaja)) continue;
    const a = state.data.asistencia.find(x=> x.trabajadorId===t.id && x.fecha===f);
    const inc = a && a.tipo==='incidencia' ? (state.data.incidencias.find(x=> x.id===a.incidenciaId)||{}).nombre : null;
    dias.push({ fecha:f, trabajado: !!(a && a.tipo==='trabajado'), cat: inc ? RG.cat(inc) : null, festivo: !!festivoDe(f),
      sinRegistro: p.sinRegistro.includes(f), retardo: !!esRetardo(a), consulta: consultaDia(t.id, f) });
  }
  return dias;
}
function bonosSemana(t, lunesISO, p){
  const r = RG.premios(diasParaPremios(t, lunesISO, p)); if(!r) return [];
  const C = state.data.conceptos, cP = C.find(esBonoP), cA = C.find(esBonoA), out = [];
  const txt = l=> l.map(x=> x.txt + (x.fecha ? ' ' + diaSemanaTxt(x.fecha) : '')).filter((v,i,arr)=> arr.indexOf(v)===i);
  if(cP){ const m = txt(r.puntualidad.motivos); out.push({ nombre:'Bono de puntualidad', monto: montoConcepto(cP, t), aplica: r.puntualidad.aplica, motivos: m,
    aviso: r.ret.length===1 && r.puntualidad.aplica ? '1 retardo (' + diaSemanaTxt(r.ret[0].fecha) + '): con otro se pierde' : '' }); }
  if(cA){ out.push({ nombre:'Bono de asistencia', monto: montoConcepto(cA, t), aplica: r.asistencia.aplica, motivos: txt(r.asistencia.motivos) }); }
  return out.filter(b=> b.monto > 0);
}
function x_tope(p){ return Math.round((p.horas.topeDobles||540)/60); }
function renderPrenomina(){
  if(!state.cierreFecha || isNaN(new Date(state.cierreFecha+'T00:00:00'))) state.cierreFecha = toISODate(new Date());
  const { lunesISO, sabadoISO } = semanaDe(state.cierreFecha);
  const domISO = sumarDiasISO(lunesISO, 6);
  const esActual = lunesISO === semanaDe(toISODate(new Date())).lunesISO;
  const activos = state.data.trabajadores.filter(t=> (!t.fechaBaja || t.fechaBaja >= lunesISO) && (!t.fechaIngreso || t.fechaIngreso <= domISO));
  const fila = (a, b, color)=> `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 0; font-size:13px;"><span>${a}</span><strong style="${color?'color:'+color+';':''}">${b}</strong></div>`;
  const cards = activos.map(t=>{
    const p = prenominaTrabajador(t, lunesISO);
    const avisos = [];
    if(p.sinRegistro.length) avisos.push('Días sin registro: ' + p.sinRegistro.map(diaSemanaTxt).join(', '));
    if(p.sinSalida.length) avisos.push('Sin checada de salida: ' + p.sinSalida.map(diaSemanaTxt).join(', '));
    if(p.horas.faltan > 0) avisos.push('Faltaron ' + hmm(p.horas.faltan) + ' h para la jornada (solo aviso)');
    if(p.comidaSin.length) avisos.push('Comida sin registrar (se restó 1 h): ' + p.comidaSin.map(diaSemanaTxt).join(', '));
    if(p.excesoComida.length) avisos.push('Exceso de comida (para revisión): ' + p.excesoComida.map(x=> diaSemanaTxt(x.fecha) + ' +' + x.min + ' min').join(', '));
    if(p.horas.largos && p.horas.largos.length) avisos.push('Más de 12 h en un día (límite legal, art. 68 LFT): ' + p.horas.largos.map(diaSemanaTxt).join(', '));
    if(p.horas.excedeTriples) avisos.push('Más de 4 h triples en la semana: rebasa el límite legal de tiempo extra (art. 68 LFT)');
    return `<div class="card" style="margin-bottom:14px;">
      <div style="display:flex; align-items:center; gap:14px; margin-bottom:10px;">
        ${anilloHoras(p.horas.trabajadas, p.horas.jornadaEfectiva)}
        <div style="flex:1; min-width:0;"><div style="display:flex; align-items:center; gap:8px;">${avatar(t.nombre, 30, t.foto)}<strong style="font-size:17px;">${escHtml(t.nombre)}</strong></div>
          <div style="font-size:12px; color:var(--text3);">Salario diario ${fmt(t.sueldoDiario)}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
            <span class="md-pill ok" style="margin:0; padding:3px 8px;">${p.diasTrabajados} ${p.diasTrabajados===1?'día':'días'}</span>
            ${p.horas.extra ? `<span class="md-pill inc" style="margin:0; padding:3px 8px;">${hmm(p.horas.extra)} h extra</span>` : ''}
            ${Object.keys(p.incid).filter(esFaltaNombre).length ? `<span class="md-pill mal" style="margin:0; padding:3px 8px;">${Object.keys(p.incid).filter(esFaltaNombre).reduce((s,n)=>s+p.incid[n].dias,0)} falta(s)</span>` : ''}
          </div></div></div>
      ${fila('Días trabajados', p.diasTrabajados)}
      ${p.retardos.length ? fila('<span style="color:#fb923c;">Retardos</span>', p.retardos.length + ' (' + p.retardos.map(r=> diaSemanaTxt(r.fecha) + ' ' + r.min + ' min').join(', ') + ')', '#fb923c') : ''}
      ${p.consultas.map(c=> fila('Consulta IMSS ' + (c.constancia ? 'con constancia' : '<b style="color:#fb923c;">sin constancia</b>'), diaSemanaTxt(c.fecha) + (c.constancia ? ' · día pagado' : ' · solo horas'))).join('')}
      ${p.anticipadas.length ? fila('Entrada anticipada autorizada', p.anticipadas.map(diaSemanaTxt).join(', '), 'var(--text2)') : ''}
      ${Object.keys(p.incid).map(n=> fila((esFaltaNombre(n) ? `<strong style="color:var(--danger);">${escHtml(n)}</strong>` : escHtml(n)) + (p.incid[n].pagable ? '' : ' <span style="color:var(--text3);">(sin goce)</span>'), p.incid[n].dias + (p.incid[n].dias===1?' día':' días'), esFaltaNombre(n) ? 'var(--danger)' : '')).join('')}
      ${p.vacaciones ? fila('↳ Prima vacacional 25%', 'sobre ' + p.vacaciones + (p.vacaciones===1?' día':' días'), 'var(--text2)') : ''}
      ${fila('Horas trabajadas', hmm(p.horas.trabajadas) + ' de ' + p.horas.jornadaEfectiva + ' h')}
      ${p.horas.dobles ? fila('Horas extra dobles', hmm(p.horas.dobles) + ' h (' + (Math.round(p.horas.dobles*100)/100) + ' h en decimal)') : ''}
      ${p.horas.triples ? fila('Horas extra triples', hmm(p.horas.triples) + ' h (' + (Math.round(p.horas.triples*100)/100) + ' h en decimal)') : ''}
      ${p.horas.porDia && p.horas.porDia.length ? `<div style="font-size:12px; color:var(--text2); margin:-2px 0 4px;">Extra por día: ${p.horas.porDia.map(x=> diaSemanaTxt(x.fecha) + ' ' + x.min + ' min' + (x.triples ? ' (' + x.dobles + ' dobles + ' + x.triples + ' triples)' : '')).join(' · ')}<br>Extra = cada minuto después de la salida programada. Dobles: hasta 4 h por día, en máximo 4 días y ${x_tope(p)} h a la semana; lo demás, triples.</div>` : ''}
      ${p.domingos.length ? fila('Domingo trabajado (prima dominical 25%)', p.domingos.length) : ''}
      ${p.festTrab.map(f=> fila('Festivo trabajado: ' + escHtml(f.nombre) + ' (pago triple)', fmtDateShort(f.fecha))).join('')}
      ${p.festSemana.filter(f=> !p.festTrab.some(x=>x.fecha===f.fecha)).map(f=> fila('Descanso obligatorio: ' + escHtml(f.nombre), fmtDateShort(f.fecha), 'var(--text2)')).join('')}
      ${bonosSemana(t, lunesISO, p).map(b=> fila(escHtml(b.nombre), b.aplica ? fmt(b.monto) : 'No aplica', b.aplica ? 'var(--success)' : 'var(--danger)')
          + (b.aplica ? (b.aviso ? `<div style="font-size:12px; color:#f59e0b; margin:-2px 0 4px;">⚠ ${escHtml(b.aviso)}</div>` : '') : `<div style="font-size:12px; color:var(--danger); margin:-2px 0 4px;">Se pierde por: ${escHtml(b.motivos.join(' y '))}</div>`)).join('')}

      ${avisos.length ? `<div style="margin-top:6px; font-size:12px; color:#f59e0b;">${avisos.map(x=> '⚠ ' + escHtml(x)).join('<br>')}</div>` : ''}
      ${htmlImportes(t, p, lunesISO)}
      <button class="btn" style="width:100%; margin-top:10px;" onclick="abrirReciboAspel('${t.id}','${lunesISO}')">📋 Recibo para Aspel</button>
    </div>`;
  }).join('');
  return `
    <div class="card" style="margin-bottom:16px; padding:12px;">
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
        <button class="md-flecha" onclick="moverSemanaCierre(-1)" aria-label="Semana anterior"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
        <div style="text-align:center; flex:1;">
          <div style="font-weight:700; font-size:16px;">Prenómina · semana ${numeroSemana(lunesISO)}${esActual ? ' (actual)' : ''}</div>
          <div style="font-size:13px; color:var(--text2);">${fmtDateShort(lunesISO)} — ${fmtDateShort(domISO)} · se paga el sábado ${fmtDateShort(sabadoISO)}</div>
        </div>
        <button class="md-flecha" onclick="moverSemanaCierre(1)" aria-label="Semana siguiente"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
      </div>
      ${esActual ? '' : `<button class="btn-ghost" style="width:100%; margin-top:10px;" onclick="irSemanaActual()">Ir a la semana actual</button>`}
      <p style="font-size:12px; color:var(--text3); margin:10px 0 0;">Datos e importes estimados para capturar en Aspel. Aspel hace el cálculo oficial y timbra el recibo. Prima de riesgo de trabajo: <b>${primaRiesgoTrabajo()} %</b> <a href="#" onclick="cambiarPrimaRT(); return false;" style="color:var(--accent);">cambiar</a></p>
    </div>
    ${cards || '<div class="card" style="text-align:center; color:var(--text3); padding:32px;">No hay trabajadores en esta semana.</div>'}
    ${activos.length ? `<button class="btn" style="width:100%; margin-bottom:16px;" onclick="descargarPrenominaPDF('${lunesISO}')">Descargar prenómina (PDF)</button>` : ''}
    ${seccionRecibosTimbrados(lunesISO, sabadoISO)}
    <button class="btn-ghost" style="width:100%; margin-top:6px;" onclick="abrirRegistroJornada()">Registro de jornada (para inspección)</button>
  `;
}

function descargarPrenominaPDF(lunesISO){
  const domISO = sumarDiasISO(lunesISO, 6);
  const activos = state.data.trabajadores.filter(t=> (!t.fechaBaja || t.fechaBaja >= lunesISO) && (!t.fechaIngreso || t.fechaIngreso <= domISO));
  const L = []; const l = (text, size, bold, color)=> L.push({ runs:[{ font: bold ? 'F2' : 'F1', size: size||11, text, color }] });
  const esp = ()=> l(' ', 6);
  l('PRENÓMINA SEMANA ' + numeroSemana(lunesISO) + ' · del ' + fmtDateShort(lunesISO) + ' al ' + fmtDateShort(domISO) + ' de ' + domISO.slice(0,4), 14, true);
  l('Datos para capturar en Aspel. Generado ' + new Date().toLocaleString('es-MX'), 9);
  activos.forEach(t=>{
    const p = prenominaTrabajador(t, lunesISO);
    esp(); l(t.nombre.toUpperCase(), 13, true);
    l('RFC: ' + (t.rfc||'—') + '    CURP: ' + (t.curp||'—') + '    NSS: ' + (t.nss||'—') + '    Salario diario: ' + fmt(t.sueldoDiario), 9);
    l('Días trabajados: ' + p.diasTrabajados + '    Retardos: ' + p.retardos.length + (p.retardos.length ? ' (' + p.retardos.map(r=> fmtDateShort(r.fecha) + ' ' + r.min + ' min').join(', ') + ')' : ''), 11);
    p.consultas.forEach(c=> l('Consulta IMSS ' + (c.constancia ? 'con constancia (día pagado)' : 'SIN constancia (solo horas trabajadas)') + ': ' + fmtDateShort(c.fecha), 11));
    if(p.anticipadas.length) l('Entrada anticipada autorizada: ' + p.anticipadas.map(fmtDateShort).join(', '), 10);
    Object.keys(p.incid).forEach(n=> l(n + (p.incid[n].pagable ? '' : ' (sin goce)') + ': ' + p.incid[n].dias + ' día(s) — ' + p.incid[n].fechas.map(fmtDateShort).join(', '), 11));
    if(p.vacaciones) l('Prima vacacional 25% sobre ' + p.vacaciones + ' día(s) de vacaciones', 11);
    l('Horas trabajadas: ' + hmm(p.horas.trabajadas) + ' de ' + p.horas.jornadaEfectiva + ' h' + (p.horas.faltan ? '   (faltaron ' + hmm(p.horas.faltan) + ' h, solo aviso)' : ''), 11);
    if(p.horas.dobles) l('Tiempo extra DOBLE: ' + Math.round(p.horas.dobles*60) + ' min = ' + hmm(p.horas.dobles) + ' h (' + (Math.round(p.horas.dobles*100)/100) + ' h en decimal)', 11, true);
    if(p.horas.triples) l('Tiempo extra TRIPLE: ' + Math.round(p.horas.triples*60) + ' min = ' + hmm(p.horas.triples) + ' h (' + (Math.round(p.horas.triples*100)/100) + ' h en decimal)', 11, true);
    if(p.horas.porDia && p.horas.porDia.length) l('Extra por día: ' + p.horas.porDia.map(x=> diaSemanaTxt(x.fecha) + ' ' + x.min + ' min' + (x.triples ? ' (' + x.dobles + ' dobles + ' + x.triples + ' triples)' : '')).join(', '), 9);
    if(p.comidaSin.length) l('Atención: comida sin registrar (se restó 1 h): ' + p.comidaSin.map(fmtDateShort).join(', '), 10, false, [0.85,0.45,0.05]);
    if(p.excesoComida.length) l('Exceso de comida (para revisión): ' + p.excesoComida.map(x=> fmtDateShort(x.fecha) + ' +' + x.min + ' min').join(', '), 10, false, [0.85,0.45,0.05]);
    if(p.horas.largos && p.horas.largos.length) l('Atención: más de 12 h en el día (art. 68 LFT): ' + p.horas.largos.map(fmtDateShort).join(', '), 10, false, [0.8,0.15,0.2]);
    if(p.domingos.length) l('Domingos trabajados (prima dominical 25%): ' + p.domingos.map(fmtDateShort).join(', '), 11, true);
    p.festTrab.forEach(f=> l('Festivo trabajado (pago triple): ' + f.nombre + ' ' + fmtDateShort(f.fecha), 11, true));
    bonosSemana(t, lunesISO, p).forEach(b=> l(b.nombre + ': ' + (b.aplica ? fmt(b.monto) : 'NO APLICA — ' + b.motivos.join(' y ')), 11, true, b.aplica ? null : [0.8,0.15,0.2]));

    if(p.sinRegistro.length) l('Atención: días sin registro: ' + p.sinRegistro.map(fmtDateShort).join(', '), 10, false, [0.85,0.45,0.05]);
    if(p.sinSalida.length) l('Atención: sin checada de salida: ' + p.sinSalida.map(fmtDateShort).join(', '), 10, false, [0.85,0.45,0.05]);
    lineasPDFImportes(t, p, lunesISO, l);
    esp(); lineasPDFAspel(t, lunesISO, l);
  });
  esp(); l('Importes ESTIMADOS (tarifa ISR semanal 2026, subsidio para el empleo, cuotas IMSS 2026, ISN Veracruz 3%). El cálculo oficial es el de Aspel.', 8);
  const bytes = construirPDFBytes('Prenómina', L);
  descargarBytesPDF(bytes, 'prenomina_' + lunesISO + '.pdf', null);
}

// ---------- Registro electrónico de jornada (checadas, correcciones y horas) ----------
function abrirRegistroJornada(){
  const hoy = new Date(); const ini = toISODate(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Registro de jornada</p>
    <p style="font-size:12px; color:var(--text3); margin:0 0 10px;">PDF con cada checada (hora, si fue dentro del taller), las correcciones con su motivo y las horas por día. Es el registro que se puede mostrar en una inspección.</p>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div><span class="label">Trabajador</span><select id="rj-t"><option value="">Todos</option>${state.data.trabajadores.map(t=> `<option value="${t.id}">${escHtml(t.nombre)}</option>`).join('')}</select></div>
      <div><span class="label">Desde</span><input id="rj-desde" type="date" value="${ini}"></div>
      <div><span class="label">Hasta</span><input id="rj-hasta" type="date" value="${toISODate(hoy)}"></div>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:14px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" id="rj-btn" onclick="descargarRegistroJornada()">Descargar PDF</button>
    </div>`);
}
async function descargarRegistroJornada(){
  const tid = document.getElementById('rj-t').value, desde = document.getElementById('rj-desde').value, hasta = document.getElementById('rj-hasta').value;
  if(!desde || !hasta || hasta < desde){ showToast('Revisa las fechas.', true); return; }
  const btn = document.getElementById('rj-btn'); btn.disabled = true; btn.textContent = 'Preparando…';
  const d = new Date(desde+'T00:00:00'), h = new Date(hasta+'T00:00:00'); h.setDate(h.getDate()+1);
  let ch;
  try{ ch = await traerTabla('gr_checadas', '&momento=gte.'+encodeURIComponent(d.toISOString())+'&momento=lt.'+encodeURIComponent(h.toISOString()) + (tid ? '&trabajador_id=eq.'+encodeURIComponent(tid) : '')); }
  catch(e){ errorNube(e); btn.disabled = false; btn.textContent = 'Descargar PDF'; return; }
  const trabs = state.data.trabajadores.filter(t=> !tid || t.id===tid);
  const TXT = { entrada:'Entrada', salida_comida:'Sale a comer', regreso_comida:'Regresa', salida:'Salida' };
  const L = []; const l = (text, size, bold, color)=> L.push({ runs:[{ font: bold ? 'F2' : 'F1', size: size||10, text, color }] });
  l('REGISTRO ELECTRÓNICO DE JORNADA · del ' + fmtDateShort(desde) + ' al ' + fmtDateShort(hasta) + ' de ' + hasta.slice(0,4), 13, true);
  l('Patrón: GRIMAR Autocristales. Checadas por app con QR del taller y ubicación. Las correcciones conservan la checada original.', 8);
  l('Generado ' + new Date().toLocaleString('es-MX') + ' por ' + ((nube.sesion && nube.sesion.email) || 'administrador'), 8);
  trabs.forEach(t=>{
    l(' ', 6); l(t.nombre.toUpperCase() + (t.nss ? '   NSS ' + t.nss : '') + (t.curp ? '   CURP ' + t.curp : ''), 12, true);
    const suyas = ch.filter(c=> c.trabajador_id===t.id).sort((a,b)=> a.momento.localeCompare(b.momento));
    let hay = false;
    for(let f = desde; f <= hasta; f = sumarDiasISO(f,1)){
      const delDia = suyas.filter(c=> toISODate(new Date(c.momento))===f);
      const a = state.data.asistencia.find(x=> x.trabajadorId===t.id && x.fecha===f);
      if(!delDia.length && !a) continue;
      hay = true;
      const validas = delDia.filter(c=> !c.anulada).map(c=> TXT[c.tipo] + ' ' + hora12(c.momento) + (c.fuera_de_rango ? ' (fuera del taller)' : '') + (c.origen==='correccion' ? ' (corregida)' : '')).join('  ·  ');
      let res = '';
      if(a && a.tipo==='incidencia'){ const i = state.data.incidencias.find(x=> x.id===a.incidenciaId); res = '  [' + (i ? i.nombre : 'Incidencia') + ']'; }
      else if(a && a.tipo==='trabajado') res = '  = ' + hmm(horasDia(a)) + ' h';
      l(diaSemanaTxt(f) + ':  ' + (validas || '—') + res, 9);
      delDia.filter(c=> c.origen==='correccion' || c.anulada).forEach(c=>{
        l('      ' + (c.anulada ? 'Anulada: ' + TXT[c.tipo] + ' ' + hora12(c.momento) + ' — motivo: ' + (c.anulada_motivo||'') : 'Corrección: ' + TXT[c.tipo] + ' ' + hora12(c.momento) + ' — motivo: ' + (c.motivo||'') + ' — por ' + (c.registrado_por||'')), 8, false, [0.45,0.45,0.45]);
      });
    }
    if(!hay) l('Sin registros en el periodo.', 9);
  });
  descargarBytesPDF(construirPDFBytes('Registro de jornada', L), 'registro_jornada_' + desde + '_' + hasta + '.pdf', null);
  closeModal();
}

// ---------- Empezar de cero (al dar de alta en el IMSS) ----------
// Dos pasos separados: (1) descargar respaldo, (2) borrar. Así la descarga del teléfono no interrumpe el borrado.
function abrirEmpezarDeCero(){
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0 0 6px;">Empezar de cero</p>
    <p style="font-size:13px; margin:0 0 8px;">Úsalo el día que des de alta a tus trabajadores en el IMSS. Se borran <strong>todos</strong> los trabajadores (${state.data.trabajadores.length} ahora), sus checadas, días, recibos y usuarios de la app del empleado.</p>
    <p style="font-size:13px; margin:0 0 14px;">Se conservan: QR del taller, ubicación, horarios, tolerancia, bonos, incidencias y la bitácora.</p>
    <div class="card" style="padding:12px 14px; margin-bottom:10px;">
      <b style="font-size:14px;">Paso 1 · Respaldo</b>
      <p style="font-size:12px; color:var(--text2); margin:4px 0 8px;">Descarga un archivo con todo lo que hay ahora, por si lo necesitas.</p>
      <button class="btn-ghost" style="width:100%;" id="edc-resp" onclick="respaldoEmpezarDeCero()">Descargar respaldo</button>
    </div>
    <div class="card" style="padding:12px 14px;">
      <b style="font-size:14px;">Paso 2 · Borrar</b>
      <div style="margin-top:6px;"><span class="label">Para confirmar escribe: EMPEZAR DE CERO</span><input id="edc-txt" autocomplete="off" autocapitalize="characters"></div>
      <button class="btn-danger" style="width:100%; margin-top:10px;" id="edc-btn" onclick="empezarDeCero()">Borrar todo y empezar de cero</button>
      <p id="edc-estado" style="font-size:13px; margin:8px 0 0;"></p>
    </div>
    <div style="display:flex; justify-content:flex-end; margin-top:12px;"><button class="btn-ghost" onclick="closeModal()">Cerrar</button></div>`);
}
async function respaldoEmpezarDeCero(){
  const b = document.getElementById('edc-resp'); b.disabled = true; b.textContent = 'Preparando…';
  try{
    const respaldo = { fecha: new Date().toISOString(), datos: state.data,
      checadas: await traerTabla('gr_checadas'), recibos: await traerTabla('gr_recibos', '', 'periodo_fin') };
    await descargarBlobGenerico(new Blob([JSON.stringify(respaldo)], { type:'application/json' }), 'respaldo_checador_' + toISODate(new Date()) + '.json');
    b.textContent = '✓ Respaldo descargado';
  }catch(e){ b.disabled = false; b.textContent = 'Descargar respaldo'; errorNube(e); }
}
async function empezarDeCero(){
  const txt = (document.getElementById('edc-txt').value||'').trim().toUpperCase();
  if(txt !== 'EMPEZAR DE CERO'){ showToast('Escribe EMPEZAR DE CERO para confirmar.', true); return; }
  const btn = document.getElementById('edc-btn'), est = document.getElementById('edc-estado');
  btn.disabled = true; btn.textContent = 'Borrando…'; est.textContent = '';
  try{
    if(nube.pendiente) await subirCambios();
    const r = await rpc('gr_admin_empezar_de_cero', { p_confirmacion: 'EMPEZAR DE CERO' });
    if(!r || !r.ok) throw new Error((r && r.error) || 'No se pudo borrar.');
    nube.pendiente = false;
    try{ localStorage.removeItem(KEY); }catch(e){}
    await cargarDeNube();
    state.inicioCargado = false; state.horariosCargados = false; state.recibos = undefined; state.chkRecientes = [];
    const quedan = state.data.trabajadores.length;
    if(quedan){ est.innerHTML = `<span style="color:var(--danger);">Se borró en la nube, pero este equipo todavía muestra ${quedan} trabajador(es). Cierra la app en tus otros equipos y vuelve a intentarlo.</span>`;
      btn.disabled = false; btn.textContent = 'Borrar todo y empezar de cero'; return; }
    closeModal(); render(); showToast('Listo: se borraron ' + (r.trabajadores_borrados||0) + ' trabajador(es). Da de alta a tus trabajadores.');
  }catch(e){ btn.disabled = false; btn.textContent = 'Borrar todo y empezar de cero'; est.innerHTML = '<span style="color:var(--danger);">No se pudo: ' + escHtml(e.message||String(e)) + '</span>'; }
}

// ======================================================================
// IMPORTES ESTIMADOS DE NÓMINA SEMANAL (percepciones, ISR, IMSS, costo patronal)
// Es una ESTIMACIÓN para revisar contra Aspel; Aspel calcula y timbra el recibo oficial.
// Parámetros 2026: UMA (INEGI, DOF 09-ene-2026, vigente desde 1-feb), salario mínimo (CONASAMI),
// tarifa semanal Anexo 8 RMF 2026, subsidio para el empleo (DOF 31-dic-2025), cuotas LSS 2026, ISN Veracruz 3 %.
// ======================================================================
const NOMINA_PARAM = {
  2026: {
    uma: fecha=> fecha < '2026-02-01' ? 113.14 : 117.31,
    sm: 315.04,
    subsidioPct: fecha=> fecha < '2026-02-01' ? 0.1559 : 0.1502,
    subsidioTopeMensual: 11492.66,
    isrSemanal: [ // límite inferior, cuota fija, % excedente
      [0.01, 0, 1.92], [194.47, 3.71, 6.40], [1650.68, 96.95, 10.88], [2900.88, 232.96, 16.00], [3372.12, 308.35, 17.92],
      [4037.33, 427.56, 21.36], [8142.76, 1304.45, 23.52], [12834.09, 2407.86, 30.00], [24502.46, 5908.35, 32.00],
      [32669.92, 8521.94, 34.00], [98009.67, 30737.49, 35.00] ],
    ceav: [ [1.50, 3.676], [2.00, 4.851], [2.50, 5.556], [3.00, 6.026], [3.50, 6.361], [4.00, 6.613], [Infinity, 7.513] ],
    ceavSM: 3.150,
    isn: 3.0
  }
};
function paramNomina(fecha){
  const anio = Number(String(fecha).slice(0,4));
  const p = NOMINA_PARAM[anio] || NOMINA_PARAM[Math.max(...Object.keys(NOMINA_PARAM).map(Number))];
  return { p, anio, desactualizado: !NOMINA_PARAM[anio] };
}
const r2 = n=> Math.round((n + Number.EPSILON) * 100) / 100;
function isrTarifa(base, tabla){
  if(base <= 0) return 0;
  let fila = tabla[0]; for(const f of tabla) if(base >= f[0]) fila = f;
  return fila[1] + (base - fila[0]) * fila[2] / 100;
}
function primaRiesgoTrabajo(){ const v = parseFloat(cfgVal('prima_rt', '')); return isNaN(v) ? 2.59840 : v; }
function importesNomina(t, p, lunesISO){
  const domISO = sumarDiasISO(lunesISO, 6);
  const { p: P, desactualizado } = paramNomina(domISO);
  const UMA = P.uma(domISO), SM = P.sm, SD = Number(t.sueldoDiario || 0);
  const hora = SD / 8, alMinimo = SD <= SM + 0.001;
  // Se calcula CONFORME A LO TRABAJADO hasta hoy (no la semana completa)
  const hoyISO = toISODate(new Date());
  const asisT = state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.fecha>=lunesISO && a.fecha<=domISO);
  const incPag = id=> { const i = state.data.incidencias.find(x=> x.id===id); return !!(i && i.pagable); };
  // Lunes a sábado: día completo, nada, o solo las horas (consulta IMSS sin constancia). Domingo: 1/6 menos por cada falta injustificada.
  const diasLS = []; let diasAlta = 0, noPag = 0;
  for(let i=0;i<7;i++){ const f = sumarDiasISO(lunesISO, i);
    if((t.fechaIngreso && f < t.fechaIngreso) || (t.fechaBaja && f > t.fechaBaja) || f > hoyISO) continue;
    const a = asisT.find(x=> x.fecha===f), cq = consultaDia(t.id, f);
    if(f < hoyISO || (a && i < 6) || i === 6) diasAlta++;
    if(i === 6) continue;
    if(f === hoyISO && !a && !cq) continue;          // hoy todavía no cuenta
    if(descansoDe(f)){ diasLS.push({ fecha:f, pago:'completo' }); continue; }    // festivo: se paga (si lo trabajó, además doble)
    if(a && a.tipo==='trabajado'){
      if(cq && !cq.constancia) diasLS.push({ fecha:f, pago:'horas', horas: horasDia(a) });
      else diasLS.push({ fecha:f, pago:'completo' });
    } else if(a && a.tipo==='incidencia'){
      const i0 = state.data.incidencias.find(x=> x.id===a.incidenciaId) || {};
      if(i0.pagable) diasLS.push({ fecha:f, pago:'completo' });
      else { diasLS.push({ fecha:f, pago:'cero', falta: RG.cat(i0.nombre)==='falta' }); noPag++; }
    } else if(cq){ diasLS.push({ fecha:f, pago: cq.constancia ? 'completo' : 'cero' }); if(!cq.constancia) noPag++; }
    else { diasLS.push({ fecha:f, pago:'cero', falta:true }); noPag++; }            // día pasado sin registro = falta
  }
  const SU = RG.sueldo(SD, diasLS);
  const pagables = SU.completos;
  const incap = Object.keys(p.incid).filter(n=> /incapacidad/i.test(n)).reduce((s,n)=> s + p.incid[n].dias, 0);
  const diasPagados = SU.completos + SU.sextos/6 + (SU.horasParciales ? SU.parcial / SD : 0);
  const L = []; const per = (concepto, detalle, importe, gravado)=> { if(importe > 0) L.push({ concepto, detalle, importe: r2(importe), gravado: r2(gravado) }); };
  per('Sueldo', pagables + (pagables===1 ? ' día' : ' días') + ' × ' + fmt(SD), SD * pagables, SD * pagables);
  per('Consulta IMSS sin constancia (solo horas)', hmm(SU.horasParciales) + ' h × ' + fmt(hora), SU.parcial, SU.parcial);
  per('Séptimo día (domingo)', SU.sextos + '/6 de ' + fmt(SD) + (SU.faltas ? ' (' + SU.faltas + ' falta' + (SU.faltas===1?'':'s') + ' injustificada' + (SU.faltas===1?'':'s') + ')' : ''), SU.septimo, SU.septimo);
  // Tiempo extra y días de descanso trabajados: exentos al 50 % hasta 5 UMA por semana (art. 93-I LISR); al salario mínimo, exentos
  const dobles = (p.horas.dobles || 0) * hora * 2, triples = (p.horas.triples || 0) * hora * 3;
  const domTrab = p.domingos.length * SD * 2, festTrab = p.festTrab.length * SD * 2;
  let exentoTE = alMinimo ? dobles + domTrab + festTrab : Math.min((dobles + domTrab + festTrab) / 2, 5 * UMA);
  const baseTE = dobles + domTrab + festTrab;
  const partTE = v=> baseTE ? v - exentoTE * (v / baseTE) : 0;
  per('Horas extra dobles', hmm(p.horas.dobles) + ' h (' + r2(p.horas.dobles) + ' h) × ' + fmt(hora*2), dobles, partTE(dobles));
  per('Horas extra triples', hmm(p.horas.triples) + ' h (' + r2(p.horas.triples) + ' h) × ' + fmt(hora*3), triples, triples);
  per('Domingo trabajado (pago doble)', p.domingos.length + ' día(s)', domTrab, partTE(domTrab));
  per('Festivo trabajado (pago doble adicional)', p.festTrab.length + ' día(s)', festTrab, partTE(festTrab));
  const primaDom = p.domingos.length * SD * 0.25;
  per('Prima dominical 25 %', p.domingos.length + ' domingo(s)', primaDom, Math.max(0, primaDom - p.domingos.length * UMA));
  const primaVac = p.vacaciones * SD * 0.25;
  per('Prima vacacional 25 %', p.vacaciones + ' día(s) de vacaciones', primaVac, Math.max(0, primaVac - 15 * UMA));
  bonosSemana(t, lunesISO, p).forEach(b=> { if(b.aplica) per(b.nombre, '', b.monto, b.monto); });
  const percepciones = r2(L.reduce((s,x)=> s + x.importe, 0));
  const gravado = r2(L.reduce((s,x)=> s + x.gravado, 0));
  // ISR semanal (art. 96 LISR, Anexo 8) menos subsidio para el empleo; al salario mínimo no se retiene
  let isr = 0, subsidio = 0;
  if(!alMinimo && gravado > 0){
    isr = isrTarifa(gravado, P.isrSemanal);
    if(gravado * 30.4 / 7 <= P.subsidioTopeMensual) subsidio = Math.min(isr, P.subsidioPct(domISO) * UMA * 30.4 / 30.4 * 7);
  }
  // Seguro Social: SBC = salario diario × factor de integración (aguinaldo 15 días + prima vacacional 25 %)
  const vac = calcularVacaciones(t.id, domISO);
  const diasVac = tablaVacaciones(Math.max(1, (vac.aniosCompletos || 0) + 1));
  const factor = 1 + (15 + diasVac * 0.25) / 365;
  const SBC = RG.sbc(SD, diasVac, UMA);   // incluye la comida (× 1.0833)
  const diasCot = Math.max(0, diasAlta - noPag);
  const exc = Math.max(0, SBC - 3 * UMA);
  const ob = {
    'Enfermedad y maternidad (excedente 0.40 %)': exc * 0.0040 * diasCot,
    'Prestaciones en dinero 0.25 %': SBC * 0.0025 * diasCot,
    'Gastos médicos pensionados 0.375 %': SBC * 0.00375 * diasCot,
    'Invalidez y vida 0.625 %': SBC * 0.00625 * diasCot,
    'Cesantía y vejez 1.125 %': SBC * 0.01125 * diasCot
  };
  const imssObreroCalc = r2(Object.values(ob).reduce((s,v)=> s+v, 0));
  const imssObrero = alMinimo ? 0 : imssObreroCalc;   // al salario mínimo la cubre el patrón (art. 36 LSS)
  const vecesUMA = SBC / UMA;
  const ceavPct = SBC <= SM + 0.001 ? P.ceavSM : (P.ceav.find(f=> vecesUMA <= f[0]) || P.ceav[P.ceav.length-1])[1];
  const pa = {
    'Enfermedad y maternidad cuota fija 20.40 % UMA': UMA * 0.2040 * diasCot,
    'Enfermedad y maternidad excedente 1.10 %': exc * 0.0110 * diasCot,
    'Prestaciones en dinero 0.70 %': SBC * 0.0070 * diasCot,
    'Gastos médicos pensionados 1.05 %': SBC * 0.0105 * diasCot,
    ['Riesgo de trabajo ' + primaRiesgoTrabajo() + ' %']: SBC * primaRiesgoTrabajo() / 100 * diasCot,
    'Invalidez y vida 1.75 %': SBC * 0.0175 * diasCot,
    'Guarderías y prestaciones sociales 1 %': SBC * 0.01 * diasCot,
    'Retiro 2 %': SBC * 0.02 * diasCot,
    ['Cesantía y vejez ' + ceavPct + ' %']: SBC * ceavPct / 100 * diasCot,
    'INFONAVIT 5 %': SBC * 0.05 * diasCot
  };
  if(alMinimo && imssObreroCalc) pa['Cuota obrera que cubre el patrón (salario mínimo)'] = imssObreroCalc;
  const isn = percepciones * P.isn / 100;
  const isrNeto = r2(Math.max(0, isr - subsidio));
  const neto = r2(percepciones - isrNeto - imssObrero);
  const patronal = r2(Object.values(pa).reduce((s,v)=> s+v, 0));
  return { L, percepciones, gravado, isr: r2(isr), subsidio: r2(subsidio), isrNeto, imssObrero, ob, pa, patronal, isn: r2(isn),
    costoTotal: r2(percepciones + patronal + isn), neto, SBC: r2(SBC), factor, diasCot, diasPagados: r2(diasPagados), noPag, incap, alMinimo, UMA, desactualizado };
}
function htmlImportes(t, p, lunesISO){
  const n = importesNomina(t, p, lunesISO);
  const f = (a, b, est)=> `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 0; font-size:13px; ${est||''}"><span>${a}</span><span style="white-space:nowrap;">${b}</span></div>`;
  return `<details style="margin-top:10px; border-top:1px solid var(--line); padding-top:8px;" open>
    <summary style="cursor:pointer; font-weight:700; font-size:14px; list-style:none;">💵 Importes estimados de la semana</summary>
    <div style="font-size:11px; color:var(--text3); text-transform:uppercase; letter-spacing:.06em; margin:8px 0 2px;">Percepciones</div>
    ${n.L.map(x=> f(escHtml(x.concepto) + (x.detalle ? `<br><span style="font-size:11px; color:var(--text3);">${escHtml(x.detalle)}</span>` : ''), fmt(x.importe))).join('') || f('Sin percepciones', fmt(0))}
    ${f('<b>Total de percepciones</b>', '<b>' + fmt(n.percepciones) + '</b>', 'border-top:1px solid var(--line); margin-top:4px; padding-top:6px;')}
    <div style="font-size:11px; color:var(--text3); text-transform:uppercase; letter-spacing:.06em; margin:10px 0 2px;">Deducciones del trabajador</div>
    ${f('ISR' + (n.alMinimo ? ' <span style="font-size:11px; color:var(--text3);">(salario mínimo: no se retiene)</span>' : `<br><span style="font-size:11px; color:var(--text3);">Base gravada ${fmt(n.gravado)} · ISR ${fmt(n.isr)} − subsidio ${fmt(n.subsidio)}</span>`), fmt(n.isrNeto))}
    ${f('IMSS (cuota obrera)' + (n.alMinimo ? ' <span style="font-size:11px; color:var(--text3);">(la paga el patrón)</span>' : `<br><span style="font-size:11px; color:var(--text3);">SBC ${fmt(n.SBC)} × ${n.diasCot} días</span>`), fmt(n.imssObrero))}
    ${f('INFONAVIT (crédito del trabajador)', '<span style="color:var(--text3);">solo si tiene crédito</span>')}
    ${f('<b>Neto estimado a pagar</b>', '<b style="color:var(--success); font-size:15px;">' + fmt(n.neto) + '</b>', 'border-top:1px solid var(--line); margin-top:4px; padding-top:6px;')}
    <div style="font-size:11px; color:var(--text3); text-transform:uppercase; letter-spacing:.06em; margin:10px 0 2px;">Lo que paga usted además (costo patronal)</div>
    ${f('IMSS, retiro, cesantía e INFONAVIT', fmt(n.patronal))}
    ${f('Impuesto sobre nómina Veracruz 3 %', fmt(n.isn))}
    ${f('<b>Costo total del trabajador esta semana</b>', '<b>' + fmt(n.costoTotal) + '</b>', 'border-top:1px solid var(--line); margin-top:4px; padding-top:6px;')}
    <p style="font-size:11px; color:var(--text3); margin:6px 0 0;">Estimación con UMA ${fmt(n.UMA)}, tarifa ISR semanal 2026 y cuotas IMSS 2026. El recibo oficial lo calcula y timbra Aspel; si hay diferencia, vale el de Aspel.${n.desactualizado ? ' <b style="color:#f59e0b;">Faltan los valores del año nuevo: se usaron los de 2026.</b>' : ''}</p>
  </details>`;
}
function lineasPDFImportes(t, p, lunesISO, l){
  const n = importesNomina(t, p, lunesISO);
  l('IMPORTES ESTIMADOS', 10, true);
  n.L.forEach(x=> l('  ' + x.concepto + (x.detalle ? ' (' + x.detalle + ')' : '') + ': ' + fmt(x.importe), 10));
  l('  Total de percepciones: ' + fmt(n.percepciones) + '    (gravado ISR: ' + fmt(n.gravado) + ')', 10, true);
  l('  ISR: ' + (n.alMinimo ? '$0.00 (salario mínimo)' : fmt(n.isr) + ' − subsidio ' + fmt(n.subsidio) + ' = ' + fmt(n.isrNeto)) + '    IMSS obrero: ' + fmt(n.imssObrero) + ' (SBC ' + fmt(n.SBC) + ' × ' + n.diasCot + ' días)', 10);
  l('  Neto estimado a pagar: ' + fmt(n.neto), 11, true);
  l('  Costo patronal: IMSS/RCV/INFONAVIT ' + fmt(n.patronal) + ' + ISN 3% ' + fmt(n.isn) + ' = costo total ' + fmt(n.costoTotal), 9);
}
function cambiarPrimaRT(){
  showModal(`<p style="font-weight:700; font-size:16px; margin:0 0 8px;">Prima de riesgo de trabajo</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px;">Viene en su tarjeta de registro patronal del IMSS (clase de riesgo). Si no la conoce, pregúntele a su contador.</p>
    <input id="prt" type="number" step="0.00001" value="${primaRiesgoTrabajo()}">
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:14px;"><button class="btn-ghost" onclick="closeModal()">Cancelar</button>
    <button class="btn" onclick="guardarPrimaRT()">Guardar</button></div>`);
}
async function guardarPrimaRT(){
  const v = parseFloat(document.getElementById('prt').value);
  if(isNaN(v) || v <= 0 || v > 15){ showToast('Escribe la prima como porcentaje, por ejemplo 2.59840', true); return; }
  try{ await guardarConfig({ prima_rt: v }); }catch(e){ errorNube(e); return; }
  if(state.chkConfig) state.chkConfig.prima_rt = String(v);
  closeModal(); render(); showToast('Prima de riesgo de trabajo guardada.');
}


// ======================================================================
// RECIBO PARA ASPEL (complemento de nómina 1.2): mismos campos que se capturan en Aspel
// ======================================================================
function cuotasIMSS(SBC, UMA, SM, P, dias){
  const exc = Math.max(0, SBC - 3 * UMA);
  const obrera = (exc * 0.0040 + SBC * (0.0025 + 0.00375 + 0.00625 + 0.01125)) * dias;
  const vecesUMA = SBC / UMA;
  const ceavPct = SBC <= SM + 0.001 ? P.ceavSM : (P.ceav.find(f=> vecesUMA <= f[0]) || P.ceav[P.ceav.length-1])[1];
  const patronal = (UMA * 0.2040 + exc * 0.0110 + SBC * (0.0070 + 0.0105 + primaRiesgoTrabajo()/100 + 0.0175 + 0.01 + 0.02 + ceavPct/100 + 0.05)) * dias;
  return { obrera: r2(obrera), patronal: r2(patronal) };
}
function reciboAspel(t, lunesISO){
  const domISO = sumarDiasISO(lunesISO, 6), sabISO = sumarDiasISO(lunesISO, 5);
  const { p: P, desactualizado } = paramNomina(domISO);
  const UMA = P.uma(domISO), SM = P.sm, SD = Number(t.sueldoDiario || 0), hora = SD / 8, alMinimo = SD <= SM + 0.001;
  const p = prenominaTrabajador(t, lunesISO);
  const hoyISO = toISODate(new Date());
  const asisT = state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.fecha>=lunesISO && a.fecha<=domISO);
  // Días de lunes a sábado; los que todavía no pasan se toman como trabajados completos, salvo incidencia registrada
  const diasLS = [], proyectados = [];
  let faltas = 0, incap = 0, sinGoce = 0;
  for(let i=0;i<6;i++){ const f = sumarDiasISO(lunesISO, i);
    if((t.fechaIngreso && f < t.fechaIngreso) || (t.fechaBaja && f > t.fechaBaja)) continue;
    const a = asisT.find(x=> x.fecha===f), cq = consultaDia(t.id, f);
    const salio = a && a.tipo==='trabajado' && a.horaSalida;
    if(descansoDe(f)){ diasLS.push({ pago:'completo' }); continue; }
    if(a && a.tipo==='incidencia'){
      const i0 = state.data.incidencias.find(x=> x.id===a.incidenciaId) || {}, c = RG.cat(i0.nombre);
      if(i0.pagable) diasLS.push({ pago:'completo' });
      else { const fa = c==='falta'; diasLS.push({ pago:'cero', falta: fa }); if(fa) faltas++; else if(c==='incapacidad') incap++; else sinGoce++; }
      continue;
    }
    if(a && a.tipo==='trabajado'){
      if(cq && !cq.constancia) diasLS.push({ pago:'horas', horas: horasDia(a) }); else diasLS.push({ pago:'completo' });
      if(!salio && f >= hoyISO) proyectados.push(f);
      continue;
    }
    if(cq){ diasLS.push({ pago: cq.constancia ? 'completo' : 'cero' }); if(!cq.constancia) sinGoce++; continue; }
    if(f > hoyISO || (f === hoyISO)){ diasLS.push({ pago:'completo' }); proyectados.push(f); continue; }   // todavía no pasa
    diasLS.push({ pago:'cero', falta:true }); faltas++;                                                   // día pasado sin registro = falta
  }
  const SU = RG.sueldo(SD, diasLS);
  const numDias = Math.round((SU.sueldoDias + SU.septimo) / SD * 1000) / 1000;
  const percep = []; const fila = (tipo, concepto, gravado, exento)=> { if(r2(gravado + exento) > 0) percep.push({ tipo, clave: tipo, concepto, gravado: r2(gravado), exento: r2(exento) }); };
  fila('001', 'Sueldo', SD * numDias, 0);
  bonosSemana(t, lunesISO, p).forEach(b=> { if(b.aplica) fila(/puntual/i.test(b.nombre) ? '010' : '049', /puntual/i.test(b.nombre) ? 'Premio de puntualidad' : 'Premio de asistencia', b.monto, 0); });
  // Horas extra: minutos exactos; exento 50 % de las dobles hasta 5 UMA por semana (art. 93-I LISR); triples gravadas
  const pd = (p.horas.porDia || []);
  const minD = pd.reduce((s,x)=> s + x.dobles, 0), minT = pd.reduce((s,x)=> s + x.triples, 0);
  const impD = r2(minD * hora * 2 / 60), impT = r2(minT * hora * 3 / 60);
  const exeD = r2(alMinimo ? impD : Math.min(impD / 2, 5 * UMA));
  fila('019', 'Horas extra', impD + impT - exeD, exeD);
  const horasExtra = [];
  if(minD) horasExtra.push({ dias: pd.filter(x=> x.dobles > 0).length, tipo:'01', nombre:'Dobles', horas: Math.ceil(minD / 60), minutos: minD, importe: impD });
  if(minT) horasExtra.push({ dias: pd.filter(x=> x.triples > 0).length, tipo:'02', nombre:'Triples', horas: Math.ceil(minT / 60), minutos: minT, importe: impT });
  if(p.vacaciones){ const pv = p.vacaciones * SD * 0.25, ex = Math.min(pv, 15 * UMA); fila('021', 'Prima vacacional', pv - ex, ex); }
  const totG = r2(percep.reduce((s,x)=> s + x.gravado, 0)), totE = r2(percep.reduce((s,x)=> s + x.exento, 0)), totS = r2(totG + totE);
  // Deducciones
  const vac = calcularVacaciones(t.id, domISO);
  const diasVac = tablaVacaciones(Math.max(1, (vac.aniosCompletos || 0) + 1));
  const SBC = RG.sbc(SD, diasVac, UMA);
  const cu = cuotasIMSS(SBC, UMA, SM, P, 7);
  const imssRevisar = faltas > 0 || incap > 0 || sinGoce > 0;
  const imss = alMinimo ? 0 : cu.obrera;
  let isrAntes = 0, subsidio = 0;
  if(!alMinimo && totG > 0){
    isrAntes = r2(isrTarifa(totG, P.isrSemanal));
    if(totG * 30.4 / 7 <= P.subsidioTopeMensual) subsidio = r2(P.subsidioPct(domISO) * UMA * 7);
  }
  const isr = r2(Math.max(0, isrAntes - subsidio));
  const deduc = [];
  if(imss > 0) deduc.push({ tipo:'001', clave:'001', concepto:'Seguridad social', importe: imss });
  if(isr > 0) deduc.push({ tipo:'002', clave:'002', concepto:'ISR', importe: isr });
  const totOtras = r2(deduc.filter(d=> d.tipo!=='002').reduce((s,d)=> s + d.importe, 0));
  const otrosPagos = [{ tipo:'002', clave:'002', concepto:'Subsidio para el empleo', importe: 0, causado: subsidio }];
  const totDed = r2(totOtras + isr), totOtros = 0;
  const neto = r2(totS - totDed + totOtros);
  // Antigüedad en semanas completas (contando ambos días)
  const dIng = t.fechaIngreso ? Math.round((new Date(domISO+'T00:00:00') - new Date(t.fechaIngreso+'T00:00:00')) / 864e5) + 1 : 0;
  const antig = 'P' + Math.max(0, Math.floor(dIng / 7)) + 'W';
  // Incidencias y alertas de la semana
  const inc = [];
  if(faltas) inc.push(faltas + ' falta(s) injustificada(s)');
  if(p.retardos.length) inc.push(p.retardos.length + ' retardo(s): ' + p.retardos.map(r=> diaSemanaTxt(r.fecha) + ' ' + r.min + ' min').join(', '));
  Object.keys(p.incid).forEach(n=> { if(RG.cat(n)!=='falta') inc.push(n + ': ' + p.incid[n].dias + ' día(s)'); });
  p.consultas.forEach(c=> inc.push('Consulta IMSS ' + (c.constancia ? 'con' : 'sin') + ' constancia: ' + diaSemanaTxt(c.fecha)));
  p.excesoComida.forEach(x=> inc.push('Exceso de comida ' + diaSemanaTxt(x.fecha) + ' +' + x.min + ' min'));
  if(p.horas.largos && p.horas.largos.length) inc.push('ALERTA más de 12 h: ' + p.horas.largos.map(diaSemanaTxt).join(', '));
  if(imssRevisar) inc.push('IMSS POR REVISAR (faltas, incapacidad o permiso sin goce en la semana)');
  if(proyectados.length) inc.push('Días tomados como trabajados completos (aún sin salida): ' + proyectados.map(diaSemanaTxt).join(', '));
  if(p.domingos.length || p.festTrab.length) inc.push('Domingo o festivo trabajado: capturarlo aparte en Aspel (pago doble y prima dominical)');
  if(desactualizado) inc.push('Faltan los valores fiscales del año: se usaron los de 2026');
  return { t, lunesISO, domISO, sabISO, numDias, antig, SBC, percep, totS, totG, totE, horasExtra, pd, deduc, totOtras, isrAntes, subsidio, isr,
           otrosPagos, totDed, totOtros, neto, inc, imssRevisar, patronal: cu.patronal, isn: r2(totS * P.isn / 100), UMA, alMinimo, proyectados };
}
function numEmpleado(t){
  if(t.numEmpleado) return t.numEmpleado;
  const orden = state.data.trabajadores.slice().sort((a,b)=> (a.fechaIngreso||'').localeCompare(b.fechaIngreso||'') || a.nombre.localeCompare(b.nombre));
  return String(orden.indexOf(t) + 1).padStart(3, '0');
}
function textoReciboAspel(r){
  const t = r.t, n = x=> x.toFixed(2), L = [];
  L.push(t.nombre.toUpperCase() + '  ·  No. empleado ' + numEmpleado(t) + '  ·  RFC ' + (t.rfc || '—'));
  L.push('1. ENCABEZADO');
  L.push('FechaPago: ' + r.sabISO + '   FechaInicialPago: ' + r.lunesISO + '   FechaFinalPago: ' + r.domISO);
  L.push('NumDiasPagados: ' + r.numDias.toFixed(3) + '   Antigüedad: ' + r.antig + '   SBC: ' + n(r.SBC) + '   Salario diario: ' + n(Number(t.sueldoDiario)));
  L.push('2. PERCEPCIONES (Tipo | Clave | Concepto | Gravado | Exento)');
  r.percep.forEach(x=> L.push(x.tipo + ' | ' + x.clave + ' | ' + x.concepto + ' | ' + n(x.gravado) + ' | ' + n(x.exento)));
  L.push('TotalSueldos: ' + n(r.totS) + '   TotalGravado: ' + n(r.totG) + '   TotalExento: ' + n(r.totE));
  if(r.horasExtra.length){
    L.push('3. HORAS EXTRA (Dias | TipoHoras | HorasExtra | ImportePagado)');
    r.horasExtra.forEach(h=> L.push(h.dias + ' | ' + h.tipo + ' ' + h.nombre + ' | ' + h.horas + ' | ' + n(h.importe) + '   (' + h.minutos + ' min)'));
    L.push('Minutos por día: ' + r.pd.map(x=> diaSemanaTxt(x.fecha) + ' ' + x.min + (x.triples ? ' (' + x.dobles + 'D+' + x.triples + 'T)' : '')).join(', '));
  }
  L.push('4. DEDUCCIONES (Tipo | Clave | Concepto | Importe)');
  r.deduc.forEach(d=> L.push(d.tipo + ' | ' + d.clave + ' | ' + d.concepto + ' | ' + n(d.importe)));
  L.push('ISR antes del subsidio: ' + n(r.isrAntes) + '   Subsidio: ' + n(r.subsidio) + '   ISR a retener: ' + n(r.isr));
  L.push('TotalOtrasDeducciones: ' + n(r.totOtras) + '   TotalImpuestosRetenidos: ' + n(r.isr));
  L.push('Crédito Infonavit (010): solo con aviso de retención.');
  L.push('5. OTROS PAGOS (Tipo | Clave | Concepto | Importe | SubsidioCausado)');
  r.otrosPagos.forEach(o=> L.push(o.tipo + ' | ' + o.clave + ' | ' + o.concepto + ' | ' + n(o.importe) + ' | ' + n(o.causado)));
  L.push('6. TOTALES  Percepciones: ' + n(r.totS) + '   Deducciones: ' + n(r.totDed) + '   Otros pagos: ' + n(r.totOtros) + '   NETO: ' + n(r.neto));
  L.push('7. INCIDENCIAS: ' + (r.inc.length ? r.inc.join(' · ') : 'ninguna'));
  L.push('Costo patronal (informativo): IMSS/RCV/Infonavit ' + n(r.patronal) + ' + ISN 3% ' + n(r.isn) + '. Importes estimados; revisar antes de timbrar.');
  return L.join('\n');
}
function abrirReciboAspel(tid, lunesISO){
  const t = state.data.trabajadores.find(x=> x.id===tid); if(!t) return;
  const r = reciboAspel(t, lunesISO), n = x=> fmt(x);
  const tabla = (cab, filas)=> `<table style="width:100%; border-collapse:collapse; font-size:12.5px; margin:4px 0 8px;"><tr>${cab.map(c=> `<th style="text-align:left; color:var(--text3); font-weight:600; padding:3px 4px; border-bottom:1px solid var(--line);">${c}</th>`).join('')}</tr>${filas.map(f=> `<tr>${f.map((c,i)=> `<td style="padding:3px 4px; ${i>=cab.length-2 && typeof c==='string' && c.startsWith('$') ? 'text-align:right;' : ''}">${c}</td>`).join('')}</tr>`).join('')}</table>`;
  const tit = x=> `<div style="font-weight:700; font-size:13px; margin:12px 0 2px; color:var(--accent);">${x}</div>`;
  const kv = (k, v)=> `<div style="display:flex; justify-content:space-between; font-size:13px; padding:2px 0;"><span style="color:var(--text2);">${k}</span><b>${v}</b></div>`;
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0;">${escHtml(t.nombre)}</p>
    <p style="font-size:12.5px; color:var(--text2); margin:2px 0 6px;">No. empleado ${numEmpleado(t)} · RFC ${escHtml(t.rfc || '—')}</p>
    ${tit('1. Encabezado')}
    ${kv('FechaPago', r.sabISO)}${kv('FechaInicialPago', r.lunesISO)}${kv('FechaFinalPago', r.domISO)}
    ${kv('NumDiasPagados', r.numDias.toFixed(3))}${kv('Antigüedad', r.antig)}${kv('SBC', n(r.SBC))}
    ${tit('2. Percepciones')}
    ${tabla(['Tipo','Clave','Concepto','Gravado','Exento'], r.percep.map(x=> [x.tipo, x.clave, x.concepto, n(x.gravado), n(x.exento)]))}
    ${kv('TotalSueldos', n(r.totS))}${kv('TotalGravado', n(r.totG))}${kv('TotalExento', n(r.totE))}
    ${r.horasExtra.length ? tit('3. Horas extra') + tabla(['Días','TipoHoras','HorasExtra','Importe'], r.horasExtra.map(h=> [h.dias, h.tipo + ' ' + h.nombre, h.horas + ' <span style="color:var(--text3);">(' + h.minutos + ' min)</span>', n(h.importe)]))
        + `<div style="font-size:12px; color:var(--text2);">Minutos por día: ${r.pd.map(x=> diaSemanaTxt(x.fecha) + ' ' + x.min + (x.triples ? ' (' + x.dobles + 'D+' + x.triples + 'T)' : '')).join(' · ')}</div>` : ''}
    ${tit('4. Deducciones')}
    ${r.deduc.length ? tabla(['Tipo','Clave','Concepto','Importe'], r.deduc.map(d=> [d.tipo, d.clave, d.concepto, n(d.importe)])) : '<div style="font-size:13px; color:var(--text3);">Sin deducciones</div>'}
    <div style="font-size:12px; color:var(--text2);">ISR antes del subsidio ${n(r.isrAntes)} − subsidio ${n(r.subsidio)} = ISR a retener ${n(r.isr)}</div>
    ${kv('TotalOtrasDeducciones', n(r.totOtras))}${kv('TotalImpuestosRetenidos', n(r.isr))}
    <div style="font-size:12px; color:var(--text3);">Crédito Infonavit (010): solo cuando exista aviso de retención.</div>
    ${tit('5. Otros pagos')}
    ${tabla(['Tipo','Clave','Concepto','Importe','Causado'], r.otrosPagos.map(o=> [o.tipo, o.clave, o.concepto, n(o.importe), n(o.causado)]))}
    ${tit('6. Totales')}
    ${kv('Percepciones', n(r.totS))}${kv('Deducciones', n(r.totDed))}${kv('Otros pagos', n(r.totOtros))}
    <div style="display:flex; justify-content:space-between; font-size:16px; padding:6px 0; border-top:1px solid var(--line); margin-top:4px;"><b>NETO</b><b style="color:var(--success);">${n(r.neto)}</b></div>
    ${tit('7. Incidencias y alertas')}
    <div style="font-size:12.5px; ${r.imssRevisar ? 'color:#f59e0b;' : ''}">${r.inc.length ? r.inc.map(x=> '• ' + escHtml(x)).join('<br>') : 'Ninguna'}</div>
    <p style="font-size:11.5px; color:var(--text3); margin:10px 0 0;">Costo patronal (informativo): IMSS/RCV/Infonavit ${n(r.patronal)} + ISN 3 % ${n(r.isn)}. Importes estimados; revisar antes de timbrar. Vale el cálculo de Aspel.</p>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:14px;">
      <button class="btn-ghost" onclick="closeModal()">Cerrar</button>
      <button class="btn" onclick="copiarReciboAspel('${tid}','${lunesISO}')">Copiar todo</button>
    </div>`);
}
async function copiarReciboAspel(tid, lunesISO){
  const t = state.data.trabajadores.find(x=> x.id===tid); if(!t) return;
  const txt = textoReciboAspel(reciboAspel(t, lunesISO));
  try{ await navigator.clipboard.writeText(txt); showToast('Copiado. Péguelo donde lo necesite.'); }
  catch(e){ showToast('No se pudo copiar en este equipo.', true); }
}
function lineasPDFAspel(t, lunesISO, l){
  const r = reciboAspel(t, lunesISO);
  l('RECIBO PARA ASPEL', 11, true);
  textoReciboAspel(r).split('\n').slice(1).forEach(x=> l('  ' + x, 9, /^\d\. /.test(x)));
  l(' ', 6);
  l('Recibí la cantidad de $' + r.neto.toFixed(2) + ' por concepto de mi salario de la semana del ' + fmtDateShort(r.lunesISO) + ' al ' + fmtDateShort(r.domISO) + '.', 10);
  l(' ', 14);
  l('Nombre: ' + t.nombre + '          Firma: ______________________          Fecha: ____________', 10);
}
