// =====================================================================
// ---------- INTERFAZ NUEVA: encabezado morado + menú inferior ----------
// Inicio · Equipo · Asistencia · Reportes · Menú
// =====================================================================
const SECCIONES = [
  { id:'inicio',     titulo:'Inicio',     icono:'<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>' },
  { id:'equipo',     titulo:'Equipo',     icono:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="7" r="2.8"/><path d="M17.5 13.2c2.4.4 3.8 2.1 4.2 4.8"/>' },
  { id:'asistencia', titulo:'Asistencia', icono:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>' },
  { id:'reportes',   titulo:'Reportes',   icono:'<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8.5 13h7M8.5 17h7M8.5 9h3"/>' },
  { id:'menu',       titulo:'Menú',       icono:'<path d="M4 6h16M4 12h16M4 18h16"/>' }
];
const svgIcono = (path, tam)=> `<svg width="${tam||24}" height="${tam||24}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

// La pestaña vieja "cierre" ahora es "reportes"; "trabajadores" es "equipo"
function seccionActual(){
  const t = state.tab;
  if(t==='cierre') return 'reportes';
  if(t==='trabajadores') return 'equipo';
  if(t==='checadas') return 'asistencia';
  return SECCIONES.some(s=>s.id===t) ? t : 'inicio';
}

function render(){
  const app = document.getElementById('app');
  const sec = seccionActual();
  const info = SECCIONES.find(s=>s.id===sec);
  app.innerHTML = `
    <main class="gp-main" id="tab-content"></main>
    <nav class="gp-nav">
      ${SECCIONES.map(s=>`<button class="${s.id===sec?'on':''}" onclick="setTab('${s.id}')">${svgIcono(s.icono, 26)}<span>${s.titulo}</span></button>`).join('')}
    </nav>`;
  const c = document.getElementById('tab-content');
  if(sec==='inicio') c.innerHTML = renderInicio();
  if(sec==='equipo') c.innerHTML = renderEquipo();
  if(sec==='asistencia'){
    c.innerHTML = renderAsistenciaSeccion();
    if(document.getElementById('a-tipo')){ actualizarTipoAsistencia(); pintarBDPendientes(); }
  }
  if(sec==='reportes') c.innerHTML = renderPrenomina();
  if(sec==='menu') c.innerHTML = renderMenu();
}
function setTab(t){
  state.tab = t; window.scrollTo(0,0); render();
  // si los datos tienen más de 30 segundos, se vuelven a leer (checadas nuevas)
  if(!DEMO && nube.ultimaCarga && Date.now() - nube.ultimaCarga.getTime() > 30000) refrescarDeNube(false);
}

// ---------- utilidades de la interfaz ----------
function iniciales(nombre){ return String(nombre||'').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0].toUpperCase()).join(''); }
function avatar(nombre, tam, foto){
  const st = tam ? `width:${tam}px;height:${tam}px;font-size:${Math.round(tam*0.36)}px;` : '';
  if(foto) return `<span class="gp-avatar gp-avatar-foto" style="${st} background-image:url('${foto}');"></span>`;
  return `<span class="gp-avatar" style="${st}">${escHtml(iniciales(nombre))}</span>`;
}
// Foto del trabajador: el patrón la acomoda (mover y acercar) y se guarda de 256 px
let recorte = null;
function cargarFotoTrabajador(id, archivo){
  const t = state.data.trabajadores.find(x=> x.id===id); if(!t || !archivo) return;
  if(!/^image\//.test(archivo.type)){ showToast('Elige una imagen.', true); return; }
  const lector = new FileReader();
  lector.onload = ()=>{
    const img = new Image();
    img.onload = ()=> abrirRecorteFoto(id, img);
    img.onerror = ()=> showToast('No se pudo leer la imagen.', true);
    img.src = lector.result;
  };
  lector.readAsDataURL(archivo);
}
function abrirRecorteFoto(id, img){
  const V = 260;                                   // tamaño del círculo en pantalla
  const base = Math.max(V / img.width, V / img.height);
  recorte = { id, img, V, base, zoom:1, x:0, y:0, punteros:new Map(), dist0:0, zoom0:1 };
  showModal(`
    <p style="font-weight:700; font-size:16px; margin:0 0 4px;">Acomoda la foto</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 14px;">Arrastra la foto con el dedo para centrar la cara y usa la barra (o dos dedos) para acercar o alejar.</p>
    <div id="rc-marco" style="position:relative; width:${V}px; height:${V}px; margin:0 auto; border-radius:50%; overflow:hidden; touch-action:none; cursor:grab; background:#000; box-shadow:0 0 0 3px rgba(74,143,224,.7), 0 0 24px rgba(74,143,224,.4);">
      <img id="rc-img" src="${img.src}" draggable="false" style="position:absolute; left:50%; top:50%; max-width:none; user-select:none; pointer-events:none; transform-origin:center;">
    </div>
    <div style="display:flex; align-items:center; gap:10px; margin:18px 4px 6px;">
      <span style="font-size:20px; color:var(--text2);">−</span>
      <input id="rc-zoom" type="range" min="1" max="4" step="0.01" value="1" style="flex:1;" oninput="recorte.zoom=Number(this.value); pintarRecorte()">
      <span style="font-size:20px; color:var(--text2);">+</span>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:12px;">
      <button class="btn-ghost" onclick="abrirDetalleTrabajador('${id}')">Cancelar</button>
      <button class="btn" onclick="guardarRecorteFoto()">Guardar foto</button>
    </div>`);
  const m = document.getElementById('rc-marco');
  m.addEventListener('pointerdown', e=>{ m.setPointerCapture(e.pointerId); recorte.punteros.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if(recorte.punteros.size===2){ const [a,b] = [...recorte.punteros.values()]; recorte.dist0 = Math.hypot(a.x-b.x, a.y-b.y); recorte.zoom0 = recorte.zoom; } });
  m.addEventListener('pointermove', e=>{
    const p = recorte.punteros.get(e.pointerId); if(!p) return;
    if(recorte.punteros.size===1){ recorte.x += e.clientX - p.x; recorte.y += e.clientY - p.y; }
    p.x = e.clientX; p.y = e.clientY;
    if(recorte.punteros.size===2 && recorte.dist0){ const [a,b] = [...recorte.punteros.values()];
      recorte.zoom = Math.min(4, Math.max(1, recorte.zoom0 * Math.hypot(a.x-b.x, a.y-b.y) / recorte.dist0));
      const z = document.getElementById('rc-zoom'); if(z) z.value = recorte.zoom; }
    pintarRecorte();
  });
  const soltar = e=>{ recorte.punteros.delete(e.pointerId); if(recorte.punteros.size<2) recorte.dist0 = 0; };
  m.addEventListener('pointerup', soltar); m.addEventListener('pointercancel', soltar);
  m.addEventListener('wheel', e=>{ e.preventDefault(); recorte.zoom = Math.min(4, Math.max(1, recorte.zoom * (e.deltaY < 0 ? 1.08 : 0.93))); document.getElementById('rc-zoom').value = recorte.zoom; pintarRecorte(); }, { passive:false });
  pintarRecorte();
}
function pintarRecorte(){
  const r = recorte; if(!r) return;
  const esc = r.base * r.zoom, w = r.img.width * esc, h = r.img.height * esc;
  const mx = Math.max(0, (w - r.V)/2), my = Math.max(0, (h - r.V)/2);   // que la foto siempre cubra el círculo
  r.x = Math.min(mx, Math.max(-mx, r.x)); r.y = Math.min(my, Math.max(-my, r.y));
  const el = document.getElementById('rc-img'); if(!el) return;
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.transform = `translate(calc(-50% + ${r.x}px), calc(-50% + ${r.y}px))`;
}
function guardarRecorteFoto(){
  const r = recorte; if(!r) return;
  const t = state.data.trabajadores.find(x=> x.id===r.id); if(!t) return;
  const S = 256, k = S / r.V, esc = r.base * r.zoom;
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
  const w = r.img.width * esc * k, h = r.img.height * esc * k;
  g.drawImage(r.img, S/2 - w/2 + r.x*k, S/2 - h/2 + r.y*k, w, h);
  t.foto = c.toDataURL('image/jpeg', 0.85); saveData(); recorte = null;
  showToast('Foto guardada.'); render(); abrirDetalleTrabajador(t.id);
}
function quitarFotoTrabajador(id){
  const t = state.data.trabajadores.find(x=> x.id===id); if(!t) return;
  t.foto = null; saveData();
  const p = document.getElementById('e-t-foto-prev'); if(p) p.innerHTML = avatar(t.nombre, 84, null);
  showToast('Foto quitada.'); render();
}
function nombreAdmin(){ if(state.cfgLocal && state.cfgLocal.admin_nombre) return state.cfgLocal.admin_nombre; try{ return localStorage.getItem('gr_admin_nombre') || 'Jorge'; }catch(e){ return 'Jorge'; } }
function cfgVal(k, def){ return (state.chkConfig && state.chkConfig[k]) || def; }
async function cargarConfigSiFalta(){
  if(state.chkConfig) return;
  try{ const rows = await traerTabla('gr_config', '', 'clave'); state.chkConfig = {}; rows.forEach(r=> state.chkConfig[r.clave] = r.valor); }
  catch(e){ state.chkConfig = {}; }
}

const FRASES = [
  'El trabajo bien hecho se nota en cada detalle.',
  'Llegar a tiempo es la primera forma de cumplir.',
  'Un buen equipo se construye todos los días.',
  'La constancia vale más que la prisa.',
  'Cada parabrisas bien instalado es una recomendación.',
  'Cuidar a la gente es cuidar el negocio.',
  'El orden de hoy es la tranquilidad de mañana.'
];
function fraseDelDia(){ const d = new Date(); const n = Math.floor((d - new Date(d.getFullYear(),0,0)) / 864e5); return FRASES[n % FRASES.length]; }

// ---------- Puntualidad (últimos 30 días) ----------
function minutos(hhmm){ if(!hhmm) return null; const [h,m] = hhmm.split(':').map(Number); return h*60 + (m||0); }
function rankingPuntualidad(dias){
  const hoy = toISODate(new Date());
  const desde = (()=>{ const d = new Date(); d.setDate(d.getDate()-(dias||30)); return toISODate(d); })();
  const limite = minutos(cfgVal('hora_entrada','09:00')) + Number(cfgVal('tolerancia_min','15'));
  return state.data.trabajadores.filter(t=> activoEnFecha(t, hoy)).map(t=>{
    const regs = state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.tipo==='trabajado' && a.horaEntrada && a.fecha>=desde && a.fecha<=hoy);
    const puntuales = regs.filter(a=> minutos(a.horaEntrada) <= limite).length;
    return { t, total: regs.length, puntuales, pct: regs.length ? Math.round(puntuales*100/regs.length) : null };
  }).filter(x=> x.total>0).sort((a,b)=> b.pct - a.pct || b.total - a.total);
}

// ---------- Alertas (última semana) ----------
function alertasRecientes(){
  const hoy = toISODate(new Date());
  const desde = (()=>{ const d = new Date(); d.setDate(d.getDate()-7); return toISODate(d); })();
  const al = [];
  state.data.asistencia.filter(a=> a.fecha>=desde && a.fecha<hoy && a.tipo==='trabajado' && a.horaEntrada && !a.horaSalida).forEach(a=>{
    const t = state.data.trabajadores.find(x=>x.id===a.trabajadorId);
    if(t) al.push({ fecha:a.fecha, color:'var(--danger)', ico:'⏱', txt:`${t.nombre.split(' ')[0]} no checó salida`, ir:`state.rapidoFecha='${a.fecha}'; state.subAsis='hoy'; setTab('asistencia')` });
  });
  (state.chkRecientes||[]).filter(c=> !c.anulada && c.fuera_de_rango).forEach(c=>{
    const t = state.data.trabajadores.find(x=>x.id===c.trabajador_id); const f = toISODate(new Date(c.momento));
    if(t) al.push({ fecha:f, color:'var(--warn)', ico:'📍', txt:`${t.nombre.split(' ')[0]} checó ${c.tipo} ${c.distancia_m!=null ? 'a '+c.distancia_m+' m del taller' : 'sin GPS'}`, ir:`state.subAsis='checadas'; state.chkSemana=toISODate(mondayOf('${f}')); setTab('asistencia')` });
  });
  state.data.asistencia.filter(a=> a.fecha>=desde && a.fecha<=hoy && a.tipo==='incidencia').forEach(a=>{
    const t = state.data.trabajadores.find(x=>x.id===a.trabajadorId); const inc = state.data.incidencias.find(i=>i.id===a.incidenciaId);
    if(t && inc && !inc.pagable) al.push({ fecha:a.fecha, color:'var(--warn)', ico:'⚠', txt:`${t.nombre.split(' ')[0]}: ${inc.nombre}`, ir:`state.rapidoFecha='${a.fecha}'; state.subAsis='hoy'; setTab('asistencia')` });
  });
  return al.sort((a,b)=> b.fecha.localeCompare(a.fecha));
}
async function cargarDatosInicio(){
  await cargarConfigSiFalta();
  if(!state.horariosCargados){ try{ await cargarHorarios(); }catch(e){} }
  const d = new Date(); d.setDate(d.getDate()-8);
  try{ state.chkRecientes = await traerTabla('gr_checadas', '&momento=gte.'+encodeURIComponent(d.toISOString())); }catch(e){ state.chkRecientes = []; }
  state.inicioCargado = true;
  if(seccionActual()==='inicio') render();
}

// ---------- Comida en grupo: el patrón registra la salida y el regreso de comer de varios a la vez ----------
// Día de hoy: el registro guardado o, si todavía no llega, lo que dicen las checadas de hoy
function diaHoyDe(tid, hoy){
  const r = state.data.asistencia.find(a=> a.trabajadorId===tid && a.fecha===hoy);
  if(r && !(r.tipo==='incidencia' && ultimaChecadaHoy(tid))) return r;
  const l = (state.chkRecientes||[]).filter(c=> c.trabajador_id===tid && !c.anulada && toISODate(new Date(c.momento))===hoy).sort((a,b)=> a.momento.localeCompare(b.momento));
  const ent = l.find(c=> c.tipo==='entrada'); if(!ent) return r || null;
  const hhmm = m=> { const d = new Date(m); return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0'); };
  const u = l[l.length-1];
  return { trabajadorId:tid, fecha:hoy, tipo:'trabajado', horaEntrada: hhmm(ent.momento), horaSalida: u.tipo==='salida' ? hhmm(u.momento) : null };
}
function ultimaChecadaHoy(tid){
  const hoy = toISODate(new Date());
  const l = (state.chkRecientes||[]).filter(c=> c.trabajador_id===tid && !c.anulada && toISODate(new Date(c.momento))===hoy).sort((a,b)=> a.momento.localeCompare(b.momento));
  return l[l.length-1] || null;
}
function gruposComida(){
  const hoy = toISODate(new Date());
  const activos = state.data.trabajadores.filter(t=> !t.fechaBaja || t.fechaBaja >= hoy);
  const trabajando = [], comiendo = [];
  activos.forEach(t=>{ const u = ultimaChecadaHoy(t.id); if(!u) return;
    // Solo hay una comida por día: quien ya salió a comer hoy no vuelve a aparecer para salir
    const yaComio = (state.chkRecientes||[]).some(c=> c.trabajador_id===t.id && !c.anulada && c.tipo==='salida_comida' && toISODate(new Date(c.momento))===hoy);
    if(u.tipo==='salida_comida') comiendo.push(t); else if(u.tipo==='entrada' && !yaComio) trabajando.push(t); });
  return { trabajando, comiendo };
}
function abrirComidaGrupo(){
  const { trabajando, comiendo } = gruposComida();
  const ahora = new Date(), hh = String(ahora.getHours()).padStart(2,'0') + ':' + String(ahora.getMinutes()).padStart(2,'0');
  const lista = (ts, cls)=> ts.map(t=> `<label style="display:flex; align-items:center; gap:10px; padding:8px 0; border-top:1px solid var(--line);">
      <input type="checkbox" class="${cls}" value="${t.id}" checked style="width:20px; height:20px;">${avatar(t.nombre, 34, t.foto)}<span style="font-size:15px;">${escHtml(t.nombre)}</span></label>`).join('');
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0 0 4px;">Comida en grupo</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px;">Registra en un solo paso la comida de los que andan juntos. Queda como registrada por usted, con el motivo, y cada trabajador lo ve en su app.</p>
    <div style="display:flex; gap:10px; margin-bottom:12px;">
      <div style="flex:1;"><span class="label">Hora</span><input id="cg-hora" type="time" value="${hh}"></div>
      <div style="flex:2;"><span class="label">Motivo</span><input id="cg-motivo" value="Comida en grupo"></div>
    </div>
    ${comiendo.length ? `<p class="gp-sub" style="margin:6px 0 2px;">En comida (${comiendo.length})</p>${lista(comiendo,'cg-reg')}
      <button class="btn" style="width:100%; margin:10px 0 14px; background:#15803d;" onclick="guardarComidaGrupo('regreso_comida','cg-reg')">${icoA('regreso',18)} Registrar regreso de comer</button>` : ''}
    ${trabajando.length ? `<p class="gp-sub" style="margin:6px 0 2px;">Trabajando (${trabajando.length})</p>${lista(trabajando,'cg-sal')}
      <button class="btn" style="width:100%; margin:10px 0 6px;" onclick="guardarComidaGrupo('salida_comida','cg-sal')">${icoA('comida',18)} Registrar salida a comer</button>` : ''}
    ${!trabajando.length && !comiendo.length ? '<p style="color:var(--text3);">Nadie ha checado entrada hoy todavía.</p>' : ''}
    <div style="display:flex; justify-content:flex-end; margin-top:8px;"><button class="btn-ghost" onclick="closeModal()">Cerrar</button></div>`);
}
async function guardarComidaGrupo(tipo, cls){
  const ids = Array.from(document.querySelectorAll('.'+cls+':checked')).map(x=> x.value);
  if(!ids.length){ showToast('Selecciona al menos a un trabajador.', true); return; }
  const hora = document.getElementById('cg-hora').value, motivo = (document.getElementById('cg-motivo').value||'').trim();
  if(!hora){ showToast('Pon la hora.', true); return; }
  if(!motivo){ showToast('Escribe el motivo.', true); return; }
  const momento = new Date(toISODate(new Date()) + 'T' + hora + ':00');
  if(momento.getTime() > Date.now() + 60000){ showToast('No se puede registrar una hora que todavía no pasa.', true); return; }
  let bien = 0; const errores = [];
  for(const id of ids){
    try{ const r = await rpc('gr_admin_corregir_checada', { p_checada_id:null, p_trabajador_id:id, p_tipo:tipo, p_momento:momento.toISOString(), p_motivo:motivo });
      if(r && r.ok) bien++; else errores.push((state.data.trabajadores.find(t=>t.id===id)||{}).nombre + ': ' + ((r && r.error) || 'error')); }
    catch(e){ errores.push(e.message); }
  }
  closeModal();
  showToast(errores.length ? errores[0] : (tipo==='salida_comida' ? `Salida a comer registrada (${bien}).` : `Regreso de comer registrado (${bien}).`), !!errores.length);
  await refrescarDeNube(true); state.inicioCargado = false; await cargarDatosInicio();
}

// ---------- INICIO ----------
function renderInicio(){
  if(!state.inicioCargado) setTimeout(cargarDatosInicio, 0);
  const hoy = toISODate(new Date());
  const fechaTxt = new Date().toLocaleDateString('es-MX',{ weekday:'long', day:'numeric', month:'long', year:'numeric' });
  const activos = state.data.trabajadores.filter(t=> activoEnFecha(t, hoy));
  let enTaller = 0, salieron = 0, incid = 0, sinChecar = 0;
  const descHoy = descansoDe(hoy);
  activos.forEach(t=>{
    const r = diaHoyDe(t.id, hoy);
    if(!r){ if(!descHoy) sinChecar++; } else if(r.tipo==='incidencia') incid++; else if(r.horaSalida) salieron++; else enTaller++;
  });
  // Ya checaron todos (o tienen incidencia): "Hoy entran" ya no hace falta en la pantalla
  const todosChecaron = !descHoy && activos.length > 0 && sinChecar === 0;
  const alertas = alertasRecientes();
  const limite = minutos(horaEntradaDia(hoy)) + Number(cfgVal('tolerancia_min','15'));
  const manana = (()=>{ const d = new Date(); d.setDate(d.getDate()+1); return toISODate(d); })();
  const descMan = descansoDe(manana);
  const filasDia = activos.map(t=>{
    const r = diaHoyDe(t.id, hoy);
    let det, chip;
    if(!r && descHoy){ det = descHoy.tipo==='domingo' ? 'Domingo: descanso' : descHoy.texto; chip = `<span class="gp-chip" style="color:var(--success); border-color:var(--success);">Descanso</span>`; }
    else if(!r){ det = 'Todavía no checa'; chip = `<span class="gp-chip" style="color:var(--text3); border-color:var(--line);">Pendiente</span>`; }
    else if(r.tipo==='incidencia'){ det = etiquetaTipoDia(r); { const k = claseIncidencia(det), c = COLOR_INC[k]; chip = `<span class="gp-chip" style="color:${c}; border-color:${c}; font-weight:700;">${k==='mal' ? 'Falta' : k==='azul' ? 'Vacaciones' : k==='mor' ? 'Incapacidad' : k==='nar' ? 'Sin goce' : 'Con goce'}</span>`; det = `<b style="color:${c};">${escHtml(det)}</b>`; } }
    else {
      const tarde = !!esRetardo(r);
      det = `Entrada ${horaBonita(r.horaEntrada)}${r.horaSalida ? ' · Salida '+horaBonita(r.horaSalida) : ''}`;
      const com = !r.horaSalida && enComida(t.id, hoy);
      if(com) det += ` · comida ${hora12(com.momento)}`;
      chip = r.horaSalida ? `<span class="gp-chip" style="color:var(--text2); border-color:var(--line);">Salió</span>`
           : com ? `<span class="gp-chip" style="color:#2dd4bf; border-color:#2dd4bf;">En comida</span>`
           : `<span class="gp-chip" style="color:var(--success); border-color:var(--success);">En el taller</span>`;
      if(tarde){ const mt = minutos(r.horaEntrada) - minutos(horaEntradaDia(hoy));
        chip = `<span class="gp-chip" style="color:#fb923c; border-color:#fb923c; font-weight:700; margin-right:4px;">Retardo ${mt} min</span>` + chip;
        det = det.replace('Entrada ' + horaBonita(r.horaEntrada), `<b style="color:#fb923c;">Entrada ${horaBonita(r.horaEntrada)}</b>`); }
    }
    return `
    <div class="gp-rank gp-rank-card" onclick="state.subAsis='hoy'; state.rapidoFecha='${hoy}'; setTab('asistencia')" style="cursor:pointer;">
      ${avatar(t.nombre, 46, t.foto)}
      <div style="flex:1; min-width:0;">
        <div class="gp-rank-nombre">${escHtml(t.nombre)}</div>
        <div style="font-size:13px; color:var(--text2);">${det}<span data-extra-tid="${t.id}">${r && r.tipo==='trabajado' ? textoExtraFila(t) : ''}</span></div>
        ${lineaRetardosSemana(t)}
      </div>
      <div style="display:flex; flex-direction:column; gap:4px; align-items:flex-end;">${chip}</div>
    </div>`;
  }).join('');
  const nAl = alertas.length;
  return `
    <div class="gp-saludo gp-saludo-logo">
      <img src="data:image/jpeg;base64,${LOGO_JPEG_B64}" alt="GRIMAR Autocristales">
      <div>
        <h2>Hola, ${escHtml(nombreAdmin())}</h2>
        <p class="gp-frase-hola">${fraseDelDia()}</p>
      </div>
    </div>

    <div class="card gp-card gp-fecha-horas">
      <div class="gp-fecha">${svgIcono('<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 22)}<span>${fechaTxt.charAt(0).toUpperCase()+fechaTxt.slice(1)}</span></div>
      <div class="gp-sep"></div>
      <div class="gp-horas">
      ${todosChecaron ? '' : `      <div ${descHoy ? '' : `onclick="abrirHoraEntradaDia('${hoy}')" style="cursor:pointer;"`}><span>${descHoy ? 'Hoy' : 'Hoy entran'}</span><b>${descHoy ? 'Descansan' : horaBonita(horaEntradaDia(hoy))}</b>${descHoy && descHoy.tipo==='festivo' ? `<em style="font-style:normal;">${escHtml(descHoy.nombre)}</em>` : ''}${descHoy ? '' : '<em>Cambiar ›</em>'}</div>
      <div class="gp-horas-sep"></div>`}
      <div ${descMan ? '' : `onclick="abrirHoraEntradaDia('${manana}')" style="cursor:pointer;"`}><span>${descMan ? 'Mañana' : 'Mañana entran'}</span><b>${descMan ? 'Descansan' : horaBonita(horaEntradaDia(manana))}</b>${descMan && descMan.tipo==='festivo' ? `<em style="font-style:normal;">${escHtml(descMan.nombre)}</em>` : ''}${descMan ? '' : '<em>Cambiar ›</em>'}</div>
      </div>
    </div>


    ${htmlAvisosInicio()}
    <div id="gp-extra-vivo">${htmlExtraVivo()}</div>
    <p class="gp-sub">Registro del día</p>
    <div class="gp-resumen">
      ${(()=>{ const tot = activos.length, pres = enTaller + salieron, R = 46, C = 2*Math.PI*R, pct = tot ? pres/tot : 0;
        return `<div class="gp-anillo"><svg viewBox="0 0 110 110"><circle cx="55" cy="55" r="${R}" class="fondo"/><circle cx="55" cy="55" r="${R}" class="avance" style="${pct?'':'stroke-opacity:0'}" stroke-dasharray="${(C*pct).toFixed(1)} ${C.toFixed(1)}"/></svg>
          <div class="gp-anillo-c"><b>${pres}</b><span>de ${tot}</span></div><div class="gp-anillo-e">${descHoy ? 'día de descanso' : 'checaron hoy'}</div></div>`; })()}
      <div class="gp-stats">
        <div><b style="color:var(--success);">${Math.max(0, enTaller - gruposComida().comiendo.length)}</b><span>en el taller</span></div>
        <div><b>${salieron}</b><span>salieron</span></div>
        <div><b style="color:var(--warn);">${incid}</b><span>incidencias</span></div>
        ${(()=>{ const g = gruposComida(), n = g.comiendo.length, activo = !descHoy && (g.trabajando.length || n);
          return `<div class="gp-comida${n ? ' comiendo' : ''}${activo ? ' activo' : ''}" ${activo ? 'onclick="abrirComidaGrupo()"' : ''}>
            <b>${n}</b><span>${n ? 'en comida · regreso ›' : (activo ? 'salida a comer ›' : 'en comida')}</span></div>`; })()}
      </div>
    </div>
    <div class="gp-personas-hoy">${filasDia || '<div class="card gp-card"><p style="color:var(--text3); margin:0;">No hay trabajadores activos.</p></div>'}</div>
`;
}

// ---------- EQUIPO ----------
function renderEquipo(){
  const hoy = toISODate(new Date());
  const lista = state.data.trabajadores;
  const activos = lista.filter(t=> activoEnFecha(t, hoy)), baja = lista.filter(t=> !activoEnFecha(t, hoy));
  const fila = t=>{
    const r = diaHoyDe(t.id, hoy);
    let punto = '<span class="gp-punto" style="background:var(--text3)"></span>';
    if(r && r.tipo==='trabajado') punto = `<span class="gp-punto" style="background:${r.horaSalida?'var(--text2)':'var(--success)'}"></span>`;
    else if(r) punto = '<span class="gp-punto" style="background:var(--warn)"></span>';
    const vac = calcularVacaciones(t.id), saldo = saldoTotalTrabajador(t.id);
    return `
      <div class="gp-persona" onclick="abrirDetalleTrabajador('${t.id}')">
        ${avatar(t.nombre, 48, t.foto)}
        <div style="flex:1; min-width:0;">
          <div class="gp-persona-n">${escHtml(t.nombre)} ${activoEnFecha(t,hoy) ? punto : ''}</div>
          <div class="gp-persona-d">${t.rango ? nombreRango(t.rango)+' · ' : ''}${fmt(t.sueldoDiario)}/día${vac.tieneFecha && vac.aniosCompletos>=1 ? ' · '+vac.diasDisponibles+' días vac.' : ''}${t.fechaBaja ? ' · Baja '+fmtDateShort(t.fechaBaja) : ''}</div>
        </div>

        <span style="color:var(--text3); font-size:20px;">›</span>
      </div>`;
  };
  return `
    <div class="gp-equipo">${activos.map(fila).join('') || '<div class="card gp-card"><p style="color:var(--text3); margin:0;">Sin trabajadores.</p></div>'}</div>
    ${baja.length ? `<p class="gp-sub">Dados de baja (${baja.length})</p><div class="gp-equipo" style="opacity:.75;">${baja.map(fila).join('')}</div>` : ''}
    <p style="font-size:12px; color:var(--text3); margin:10px 2px;">● verde: en el taller · gris: ya salió · naranja: incidencia hoy</p>`;
}

// ---------- ASISTENCIA (Hoy | Checadas) ----------
function renderAsistenciaSeccion(){
  if(state.asistenciaView==='detalle' && state.selTrabAsistencia) return renderAsistencia();
  const sub = state.subAsis || 'hoy';
  return `
    <div class="gp-seg">
      <button class="${sub==='hoy'?'on':''}" onclick="state.subAsis='hoy'; render()">Por día</button>
      <button class="${sub==='checadas'?'on':''}" onclick="state.subAsis='checadas'; render()">Checadas de la semana</button>
    </div>
    ${sub==='hoy' ? renderHoy() : renderChecadas()}`;
}

// ---------- MENÚ ----------
const ICOS_ADMIN = {
  persona:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0M19 3v4M17 5h4"/>',
  calendario:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  qr:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v7M14 20h3"/>',
  reloj:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  dinero:'<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 10v4M18 10v4"/>',
  lista:'<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  carpeta:'<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  bitacora:'<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  bajar:'<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
  subir:'<path d="M12 20V8M7 13l5-5 5 5M5 4h14"/>',
  importar:'<path d="M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5M12 3v12M8 11l4 4 4-4"/>',
  limpiar:'<path d="M3 21h18M6 17l9-9 3 3-9 9H6z"/><path d="M14 5l2-2 4 4-2 2"/>',
  lapiz:'<path d="M4 20h4l10-10-4-4L4 16v4z"/><path d="M14 6l4 4"/>',
  salir:'<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9"/>',
  alerta:'<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>',
  regreso:'<path d="M4 12h12M11 7l5 5-5 5M20 4v16"/>',
  comida:'<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 2-2 6 0 8v10"/>',
  ubic:'<path d="M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>'
};
function icoA(n, sz){ return `<svg viewBox="0 0 24 24" style="width:${sz||20}px; height:${sz||20}px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round;">${ICOS_ADMIN[n]||''}</svg>`; }
function renderMenu(){
  const item = (ico, txt, accion, sub)=> `<button class="gp-item" onclick="${accion}"><span class="gp-item-ico">${ico}</span><span style="flex:1; text-align:left;">${txt}${sub?`<small>${sub}</small>`:''}</span><span style="color:var(--text3);">›</span></button>`;
  return `
    <p class="gp-sub" style="margin-top:4px;">Equipo</p>
    <div class="card gp-card gp-lista">
      ${item(icoA('persona'),'Agregar trabajador','abrirNuevoTrabajador()')}
      ${item(icoA('qr'),'Usuarios de la app, QR y ubicación','abrirChecador()','Accesos de los trabajadores y QR del taller')}
      ${item(icoA('reloj'),'Horario normal, tolerancia y comida','abrirHorario()', 'Entrada '+horaBonita(cfgVal('hora_entrada','09:00'))+' · tolerancia '+cfgVal('tolerancia_min','15')+' min · comida '+cfgVal('comida_min','30')+' min')}
    </div>
    <p class="gp-sub">Nómina</p>
    <div class="card gp-card gp-lista">
      ${item(icoA('dinero'),'Bonos de puntualidad y asistencia','abrirBonoPuntualidad()','Puntualidad: 2 retardos · Los dos: falta, vacaciones solicitadas o permisos')}
      ${item(icoA('lista'),'Tipos de incidencia','abrirListaIncidencias()')}
    </div>
    <p class="gp-sub">Datos</p>
    <div class="card gp-card gp-lista">
      ${item(icoA('carpeta'),'Registro de jornada (PDF)','abrirRegistroJornada()','Checadas, correcciones y horas por trabajador')}
      ${item(icoA('bitacora'),'Bitácora de cambios','abrirBitacora()','Evidencia para el registro electrónico 2027')}
      ${item(icoA('bajar'),'Exportar todo (respaldo)','exportarTodo()')}
      ${item(icoA('subir'),'Restaurar respaldo',"document.getElementById('restore-file-input').click()")}
      ${item(icoA('importar'),'Importar datos',"document.getElementById('import-file-input').click()")}
      ${item(icoA('limpiar'),'Empezar de cero','abrirEmpezarDeCero()','Usar el día del alta en el IMSS')}
    </div>
    <input type="file" id="import-file-input" accept=".json" style="display:none;" onchange="leerArchivoImportacion(this)">
    <input type="file" id="restore-file-input" accept=".json" style="display:none;" onchange="leerArchivoRespaldo(this)">
    <div class="card gp-card gp-lista">
      ${item(icoA('lapiz'),'Mi nombre','abrirMiNombre()', 'Aparece en el saludo de Inicio')}
      ${item(icoA('salir'),'Cerrar sesión','cerrarSesionAdmin()')}
    </div>
    <p style="font-size:11px; color:var(--text3); text-align:center; margin:16px 0 0;">${nube.sesion ? escHtml(nube.sesion.email)+' · ' : ''}Versión ${APP_VERSION} · <span id="estado-nube">${textoEstadoNube()}</span></p>`;
}
async function abrirHorario(){
  await cargarConfigSiFalta();
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Horario normal, tolerancia y comida</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px;">Si alguien entra después de la hora más la tolerancia, en Inicio aparece con <strong>Retardo</strong>.</p>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div><span class="label">Hora de entrada normal</span><input id="hz-ent" type="time" value="${cfgVal('hora_entrada','09:00')}"></div>
      <div><span class="label">Tolerancia (minutos)</span><input id="hz-tol" type="number" min="0" value="${cfgVal('tolerancia_min','15')}"></div>
      <div style="grid-column:1/-1;"><span class="label">Comida de lunes a viernes (minutos que se restan si no se registra)</span><input id="hz-com" type="number" min="0" value="${cfgVal('comida_min','60')}"></div>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarHorario()">Guardar</button>
    </div>`);
}
async function guardarHorario(){
  const ent = document.getElementById('hz-ent').value || '09:00';
  const tol = Math.max(0, parseInt(document.getElementById('hz-tol').value)||0);
  const com = Math.max(0, parseInt(document.getElementById('hz-com').value)||0);
  state.chkConfig = Object.assign(state.chkConfig||{}, { hora_entrada:ent, tolerancia_min:String(tol), comida_min:String(com) });
  try{ if(!DEMO) await guardarConfig({ hora_entrada:ent, tolerancia_min:tol, comida_min:com }); }catch(e){ errorNube(e); return; }
  closeModal(); render(); showToast('Horario guardado.');
}
function abrirMiNombre(){
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 12px;">Mi nombre</p>
    <input id="mn-nom" value="${escHtml(nombreAdmin())}">
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarMiNombre()">Guardar</button>
    </div>`);
}
async function guardarMiNombre(){
  const n = document.getElementById('mn-nom').value.trim() || 'Jorge';
  state.cfgLocal = Object.assign(state.cfgLocal||{}, { admin_nombre:n });
  try{ localStorage.setItem('gr_admin_nombre', n); }catch(e){}
  closeModal(); setTab('inicio');
}

// ---------- Bono de puntualidad y asistencia (único bono) ----------
function conceptoBono(nombre, prueba){
  let c = state.data.conceptos.find(prueba);
  if(!c){ c = { id: uid(), nombre, tipo:'bono', cancelaConFalta:true, montoDefault:null, porCantidad:false, porRango:true, montosPorRango: {} }; state.data.conceptos.push(c); }
  return c;
}
function abrirBonoPuntualidad(){
  const C = state.data.conceptos, viejo = C.find(esBonoPA);
  const mP = (C.find(esBonoP) || {}).montosPorRango || null, mA = (C.find(esBonoA) || {}).montosPorRango || null;
  // Si aún existe el bono anterior junto, se propone: puntualidad $100 y asistencia = lo demás
  const vP = r=> mP ? (mP[r] ?? '') : 100;
  const vA = r=> mA ? (mA[r] ?? '') : (viejo && viejo.montosPorRango && viejo.montosPorRango[r] != null ? Math.max(0, Number(viejo.montosPorRango[r]) - 100) : '');
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0 0 6px;">Bonos de puntualidad y asistencia</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 6px;"><b>Puntualidad:</b> se permite 1 retardo a la semana; se pierde al 2° retardo o con una falta. Retardo = llegar después de la tolerancia (${cfgVal('tolerancia_min','15')} min).</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 14px;"><b>Los dos se pierden</b> si en la semana hay falta injustificada, vacaciones solicitadas, permiso con o sin goce o suspensión. No cuentan: vacaciones a cuenta del patrón, festivos, incapacidades y paternidad. Sin días trabajados no hay premios.</p>
    <div style="display:grid; grid-template-columns:1fr 110px 110px; gap:8px 10px; align-items:center;">
      <span></span><b style="font-size:13px; text-align:right;">Puntualidad</b><b style="font-size:13px; text-align:right;">Asistencia</b>
      ${RANGOS.map(r=>`<span style="font-size:15px;">${r.nombre}</span>
        <input id="bp-${r.id}" type="number" inputmode="decimal" step="0.01" min="0" value="${vP(r.id)}" placeholder="0.00" style="text-align:right;">
        <input id="ba-${r.id}" type="number" inputmode="decimal" step="0.01" min="0" value="${vA(r.id)}" placeholder="0.00" style="text-align:right;">`).join('')}
    </div>
    <p style="font-size:12px; color:var(--text3); margin:10px 0 16px;">Monto por semana según el rango del trabajador. Deje en 0 el que no aplique.</p>
    <div style="display:flex; gap:8px; justify-content:flex-end;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarBonoPuntualidad()">Guardar</button>
    </div>`);
}
function guardarBonoPuntualidad(){
  const C = state.data.conceptos, viejo = C.find(esBonoPA);
  const cP = conceptoBono('Bono de puntualidad', esBonoP);
  const cA = viejo && !C.find(esBonoA) ? viejo : conceptoBono('Bono de asistencia', esBonoA);
  cA.nombre = 'Bono de asistencia';
  [cP, cA].forEach(c=>{ c.porRango = true; c.cancelaConFalta = true; c.montosPorRango = c.montosPorRango || {}; });
  RANGOS.forEach(r=>{
    cP.montosPorRango[r.id] = Math.max(0, parseFloat(document.getElementById('bp-'+r.id).value) || 0);
    cA.montosPorRango[r.id] = Math.max(0, parseFloat(document.getElementById('ba-'+r.id).value) || 0);
  });
  saveData(); closeModal(); render();
  showToast('Bonos de puntualidad y asistencia guardados.');
}


// ---------- Nuevo trabajador con datos fiscales y del IMSS ----------
function abrirNuevoTrabajador(){
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0 0 12px;">Nuevo trabajador</p>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div><span class="label">Nombre completo</span><input id="t-nombre" placeholder="Nombre(s) y apellidos"></div>
      <div><span class="label">Sueldo diario</span><input id="t-sueldo" type="number" inputmode="decimal" step="0.01" placeholder="0.00"></div>
      <div><span class="label">Fecha de ingreso (la del alta en el IMSS)</span><input id="t-ingreso" type="date"></div>
      <div><span class="label">Rango</span><select id="t-rango">${opcionesRango('')}</select></div>
      <p style="font-size:12px; color:var(--text2); text-transform:uppercase; letter-spacing:.06em; margin:8px 0 0;">Datos fiscales y del IMSS</p>
      <div><span class="label">RFC (13 caracteres)</span><input id="t-rfc" maxlength="13" autocapitalize="characters" placeholder="XXXX000000XXX"></div>
      <div><span class="label">CURP (18 caracteres)</span><input id="t-curp" maxlength="18" autocapitalize="characters" placeholder="XXXX000000XXXXXX00"></div>
      <div><span class="label">Número de seguridad social (11 dígitos)</span><input id="t-nss" maxlength="11" inputmode="numeric" placeholder="00000000000"></div>
      <p style="font-size:12px; color:var(--text3); margin:0;">Con el RFC la app reconoce sus recibos timbrados de Aspel. Puedes dejarlos en blanco y llenarlos después.</p>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="agregarTrabajador()">Agregar</button>
    </div>
  `);
}
function agregarTrabajador(){
  const v = id=> (document.getElementById(id).value || '').trim();
  const nombre = v('t-nombre'), sueldo = parseFloat(v('t-sueldo'));
  const fechaIngreso = v('t-ingreso') || null, rango = v('t-rango') || null;
  const rfc = v('t-rfc').toUpperCase() || null, curp = v('t-curp').toUpperCase() || null, nss = v('t-nss').replace(/\D/g,'') || null;
  if(!nombre || !sueldo){ showToast('Escribe el nombre y el sueldo diario.', true); return; }
  if(rfc && !/^[A-ZÑ&]{4}\d{6}[A-Z0-9]{3}$/.test(rfc)){ showToast('El RFC debe tener 13 caracteres (4 letras, 6 números de la fecha y 3 de homoclave).', true); return; }
  if(curp && !/^[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d$/.test(curp)){ showToast('La CURP debe tener 18 caracteres. Revísala.', true); return; }
  if(nss && nss.length !== 11){ showToast('El número de seguridad social debe tener 11 dígitos.', true); return; }
  const numEmpleado = String(state.data.trabajadores.reduce((m,x)=> Math.max(m, parseInt(x.numEmpleado||'0',10)||0), 0) + 1).padStart(3,'0');
  state.data.trabajadores.push({ id: uid(), nombre, sueldoDiario: sueldo, fechaIngreso, rango, rfc, curp, nss, numEmpleado });
  saveData(); closeModal(); render();
  showToast('Trabajador agregado.');
}

// ---------- Contador de tiempo extra EN VIVO (para decidir si conviene seguir trabajando) ----------
function extraEnVivo(t){
  const hoy = toISODate(new Date());
  const jd = jornadaDia(hoy); if(jd == null) return null;               // día de descanso: no aplica
  const l = (state.chkRecientes||[]).filter(c=> c.trabajador_id===t.id && !c.anulada && toISODate(new Date(c.momento))===hoy).sort((a,b)=> a.momento.localeCompare(b.momento));
  const ent = l.find(c=> c.tipo==='entrada'); if(!ent) return null;
  const sal = [...l].reverse().find(c=> c.tipo==='salida' && c.momento > ent.momento);
  const ahora = new Date(), anticip = entradaAnticipada(t.id, hoy), hEd = horaEntradaDia(hoy) || '09:00';
  const hEms = new Date(hoy + 'T' + hEd + ':00').getTime(), entMs = new Date(ent.momento).getTime();
  const ini = anticip ? entMs : Math.max(entMs, hEms);
  const fin = sal ? new Date(sal.momento).getTime() : ahora.getTime();
  let comida = 0, marco = false, desde = null, comiendo = false;
  l.forEach(c=>{ const m = new Date(c.momento).getTime(); if(m <= ini || m > fin) return;
    if(c.tipo==='salida_comida'){ desde = m; marco = true; }
    else if((c.tipo==='regreso_comida' || c.tipo==='entrada') && desde){ comida += m - desde; desde = null; } });
  if(desde && !sal){ comida += fin - desde; comiendo = true; }
  let span = (fin - ini) / 60000; if(span <= 0) span = 0;
  const sab = new Date(hoy+'T00:00:00').getDay()===6;
  const comidaMin = sab ? comida/60000 : Math.max(60, comida/60000);
  const trab = span - comidaMin;
  // Tiempo extra: solo contra la hora de salida programada; se paga cada minuto después de la salida programada (RG.extraDia)
  let progMs = hEms + (jd*60 + (sab ? 0 : 60)) * 60000;
  if(anticip && entMs < hEms) progMs -= (hEms - entMs);
  const tol = Number(cfgVal('tolerancia_salida_min', String(RG.TOL_SALIDA))), pasado = Math.floor((fin - progMs) / 60000);
  const extra = (!comiendo && pasado > tol) ? pasado - tol : 0;
  const iniciaExtra = new Date(progMs);
  // Costo: dobles hasta 4 h por día, en máximo 4 días y hasta el tope de la semana; después triples
  const lunes = lunesDeISO(hoy), previos = [];
  for(let i=0;i<6;i++){ const f = sumarDiasISO(lunes, i); if(f >= hoy) break;
    const a = state.data.asistencia.find(x=> x.trabajadorId===t.id && x.fecha===f && x.tipo==='trabajado'); previos.push({ fecha:f, min: minExtraDia(a) }); }
  const hora = Number(t.sueldoDiario||0) / 8, ex = Math.max(0, extra), anio = RG.anioSemana(lunes);
  const antes = RG.repartirExtras(previos, anio), con = RG.repartirExtras(previos.concat([{ fecha:hoy, min:ex }]), anio);
  const dob = con.dobles - antes.dobles, tri = con.triples - antes.triples;
  const costo = dob/60*hora*2 + tri/60*hora*3;
  const sig = RG.repartirExtras(previos.concat([{ fecha:hoy, min:ex + 1 }]), anio);
  const costoHora = hora * (sig.triples > con.triples ? 3 : 2);
  const total = trab / 60;
  return { extra: ex, enExtra: extra > 0 && !sal && !comiendo, enTolerancia: !sal && !comiendo && pasado > 0 && pasado <= tol, termino: !!sal, comiendo, iniciaExtra, costo, costoHora, triplesAhora: costoHora > hora*2.5, cercaDe12: total >= 11.5 };
}
function lunesDeISO(f){ const d = new Date(f + 'T00:00:00'), w = d.getDay(); d.setDate(d.getDate() + (w===0 ? -6 : 1-w)); return toISODate(d); }
function textoExtraFila(t){
  const x = extraEnVivo(t); if(!x) return '';
  if(x.extra > 0) return ` · <b style="color:#f59e0b;">⏱ Extra ${hmm(x.extra/60)} · ${fmt(x.costo)}</b>${x.enExtra ? ' <span style="color:#f59e0b;">(corriendo)</span>' : ''}`;
  if(!x.termino) return ` · <span style="color:var(--text3);">extra desde ${x.iniciaExtra.toLocaleTimeString('es-MX',{hour:'numeric', minute:'2-digit'})}</span>`;
  return '';
}
function htmlExtraVivo(){
  const hoy = toISODate(new Date());
  const todos = state.data.trabajadores.filter(t=> activoEnFecha(t, hoy)).map(t=> ({ t, x: extraEnVivo(t) }));
  const enExtra = todos.filter(o=> o.x && o.x.enExtra), enTol = todos.filter(o=> o.x && o.x.enTolerancia);
  const tolTxt = enTol.length ? `<div class="card gp-card" style="padding:10px 14px; font-size:13.5px; color:var(--text2);">⏱ ${enTol.map(o=> '<b>' + escHtml(o.t.nombre) + '</b>').join(', ')} ya pasó de su hora de salida (${o_hora(enTol[0].x.iniciaExtra)}). El tiempo extra se paga a partir de las ${o_hora(new Date(enTol[0].x.iniciaExtra.getTime() + Number(cfgVal('tolerancia_salida_min', String(RG.TOL_SALIDA)))*60000))}.</div>` : '';
  if(!enExtra.length) return tolTxt;
  const total = enExtra.reduce((s,o)=> s + o.x.costo, 0), porHora = enExtra.reduce((s,o)=> s + o.x.costoHora, 0);
  return `<div class="card gp-card" style="border-color:#f59e0b; background:rgba(245,158,11,.08);">
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:6px;"><span style="font-size:22px;">⏱</span><b style="font-size:16px; color:#f59e0b;">Tiempo extra en curso</b></div>
    ${enExtra.map(o=> `<div style="display:flex; justify-content:space-between; font-size:14px; padding:3px 0;"><span>${escHtml(o.t.nombre)}${o.x.triplesAhora ? ' <b style="color:#f87171;">· ya en triples</b>' : ''}${o.x.cercaDe12 ? ' <b style="color:#f87171;">· cerca de 12 h</b>' : ''}</span><span><b>${hmm(o.x.extra/60)}</b> · ${fmt(o.x.costo)}</span></div>`).join('')}
    <div style="border-top:1px solid rgba(245,158,11,.35); margin-top:6px; padding-top:6px; display:flex; justify-content:space-between; font-size:14px;"><span>Llevan</span><b>${fmt(total)}</b></div>
    <div style="font-size:13px; color:var(--text2); margin-top:4px;">Seguir trabajando le cuesta <b style="color:#f59e0b;">${fmt(porHora)} por hora</b> (${fmt(porHora/60)} por minuto).</div>
  </div>` + tolTxt;
}
function o_hora(d){ return d.toLocaleTimeString('es-MX', { hour:'numeric', minute:'2-digit' }); }
setInterval(()=>{ try{
  const box = document.getElementById('gp-extra-vivo'); if(!box) return;
  box.innerHTML = htmlExtraVivo();
  document.querySelectorAll('[data-extra-tid]').forEach(el=>{ const t = state.data.trabajadores.find(x=> x.id===el.dataset.extraTid); if(t) el.innerHTML = textoExtraFila(t); });
}catch(e){} }, 30000);

// Retardos de la semana (cualquier día) en la ficha del empleado en Inicio; sin retardos no se muestra nada
function retardosSemana(t){
  const hoy = toISODate(new Date()), lunes = lunesDeISO(hoy), tol = Number(cfgVal('tolerancia_min','15'));
  return state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.fecha>=lunes && a.fecha<=hoy && esRetardo(a)).sort((x,y)=> x.fecha.localeCompare(y.fecha));
}
function lineaRetardosSemana(t){
  const r = retardosSemana(t); if(!r.length) return '';
  const lista = r.map(a=> diaSemanaTxt(a.fecha) + ' ' + horaBonita(a.horaEntrada)).join(', ');
  return `<div style="font-size:12.5px; color:#fb923c; font-weight:700; margin-top:3px;">⏰ ${r.length===1 ? '1 retardo' : r.length + ' retardos'} esta semana: ${lista}${r.length >= 2 ? ' · pierde bono de puntualidad' : ''}</div>`;
}

// ---------- Avisos en Inicio (solo aparecen si hay algo que atender) ----------
function avisosPatron(){
  const hoy = toISODate(new Date()), out = [];
  const activos = state.data.trabajadores.filter(t=> activoEnFecha(t, hoy));
  activos.forEach(t=>{
    // Aniversario: suben los días de vacaciones y el SBC (aviso de modificación en IDSE dentro de 5 días hábiles, art. 34 LSS)
    if(t.fechaIngreso){
      const ing = new Date(t.fechaIngreso+'T00:00:00'), h = new Date(hoy+'T00:00:00');
      let anios = h.getFullYear() - ing.getFullYear(); let aniv = new Date(h.getFullYear(), ing.getMonth(), ing.getDate());
      if(aniv < h){ const dias = Math.round((h - aniv)/864e5); if(dias > 7){ aniv = new Date(h.getFullYear()+1, ing.getMonth(), ing.getDate()); anios++; } }
      const falta = Math.round((aniv - h)/864e5);
      if(anios >= 1 && falta <= 15 && falta >= -7){
        const antes = RG.diasVacaciones(anios), despues = RG.diasVacaciones(anios + 1);
        const fa = d=> (1 + (15 + d*0.25)/365);
        out.push({ c:'#60a5fa', t: `🎉 <b>${escHtml(t.nombre)}</b> cumple ${anios} año${anios===1?'':'s'} el ${fmtDateShort(toISODate(aniv))}: le tocan ${antes} días de vacaciones y su SBC pasa de ${fmt(Number(t.sueldoDiario)*fa(antes))} a ${fmt(Number(t.sueldoDiario)*fa(despues))} (factor ${fa(despues).toFixed(4)}). Presente la modificación de salario en IDSE dentro de los 5 días hábiles siguientes.` });
      }
    }
    // Más de 3 faltas injustificadas en 30 días (art. 47, fr. X LFT)
    let faltas = 0;
    for(let i=1;i<=30;i++){ const d = new Date(hoy+'T00:00:00'); d.setDate(d.getDate()-i); const f = toISODate(d);
      if((t.fechaIngreso && f < t.fechaIngreso) || descansoDe(f)) continue;
      const a = state.data.asistencia.find(x=> x.trabajadorId===t.id && x.fecha===f);
      if(a && a.tipo==='incidencia'){ const n = (state.data.incidencias.find(x=> x.id===a.incidenciaId)||{}).nombre; if(RG.cat(n)==='falta') faltas++; }
      else if(!a && !consultaDia(t.id, f)) faltas++; }
    if(faltas > 3) out.push({ c:'#f87171', t: `⚠ <b>${escHtml(t.nombre)}</b> tiene ${faltas} faltas injustificadas en los últimos 30 días. Puede ser causa de rescisión (art. 47, fr. X LFT): revise el caso con su abogado antes de actuar; tiene 1 mes desde la 4ª falta para rescindir.` });
    // Comida sin registrar esta semana
    const lunes = lunesDeISO(hoy);
    const sinCom = state.data.asistencia.filter(a=> a.trabajadorId===t.id && a.fecha>=lunes && a.fecha<=hoy && comidaSinRegistrar(a));
    if(sinCom.length) out.push({ c:'#f59e0b', t: `🍽 <b>${escHtml(t.nombre)}</b>: comida sin registrar el ${sinCom.map(a=> diaSemanaTxt(a.fecha)).join(', ')} (se restó 1 h). Si comió a otra hora, agregue sus checadas de comida.` });
  });
  return out;
}
function htmlAvisosInicio(){
  const l = avisosPatron(); if(!l.length) return '';
  return `<div class="card gp-card" style="padding:12px 14px;">${l.map(x=> `<div style="font-size:13.5px; line-height:1.4; padding:6px 0 6px 10px; border-left:3px solid ${x.c}; margin:4px 0;">${x.t}</div>`).join('')}</div>`;
}
