// =====================================================================
// ---------- NUBE: los datos viven en Supabase ("Trabajos GRIMAR") ----------
// La app trabaja igual que antes con state.data; saveData() guarda una copia
// local y sube a la nube solo lo que cambió.
// =====================================================================
const SB_URL = 'https://vkrawaxcongukhtgnlfb.supabase.co';
const SB_KEY = 'sb_publishable_azCRjZSFdGESUIdxMUKcpw_qcZUtqlI';
const SESION_KEY = 'gr_admin_sesion';

// Cómo se guarda cada lista de la app en su tabla
const NUBE_TABLAS = [
  { col:'trabajadores', tabla:'gr_trabajadores', campos:{ id:'id', nombre:'nombre', sueldoDiario:'sueldo_diario', fechaIngreso:'fecha_ingreso', rango:'rango', fechaBaja:'fecha_baja', rfc:'rfc', curp:'curp', nss:'nss', foto:'foto', numEmpleado:'num_empleado' }, soloLectura:{ usuario:'usuario' } },
  { col:'incidencias',  tabla:'gr_incidencias',  campos:{ id:'id', nombre:'nombre', pagable:'pagable' } },
  { col:'conceptos',    tabla:'gr_conceptos',    campos:{ id:'id', nombre:'nombre', tipo:'tipo', cancelaConFalta:'cancela_con_falta', montoDefault:'monto_default', porRango:'por_rango', montosPorRango:'montos_por_rango', porCantidad:'por_cantidad', esSistema:'es_sistema' } },
  { col:'prestamos',    tabla:'gr_prestamos',    campos:{ id:'id', trabajadorId:'trabajador_id', monto:'monto', fecha:'fecha', nota:'nota', categoria:'categoria' } },
  { col:'movimientos',  tabla:'gr_movimientos',  campos:{ id:'id', trabajadorId:'trabajador_id', fecha:'fecha', conceptoId:'concepto_id', monto:'monto' } },
  { col:'asistencia',   tabla:'gr_asistencia',   campos:{ id:'id', trabajadorId:'trabajador_id', fecha:'fecha', tipo:'tipo', horaEntrada:'hora_entrada', horaSalida:'hora_salida', horasExtra:'horas_extra', incidenciaId:'incidencia_id', origen:'origen' }, soloLectura:{ comidaMin:'comida_min', comidaMarcada:'comida_marcada' } },
  { col:'marcas',       tabla:'gr_marcas_dia',   opcional:true, campos:{ id:'id', trabajadorId:'trabajador_id', fecha:'fecha', tipo:'tipo', constancia:'constancia', nota:'nota' } },
  { col:'abonos',       tabla:'gr_abonos',       campos:{ id:'id', prestamoId:'prestamo_id', trabajadorId:'trabajador_id', monto:'monto', fecha:'fecha', movimientoId:'movimiento_id', efectivo:'efectivo' } }
];
const NUMERICOS = new Set(['sueldo_diario','monto_default','monto','horas_extra']);
const BOOLEANOS = new Set(['pagable','cancela_con_falta','por_rango','por_cantidad','es_sistema','efectivo','constancia']);

const DEMO = (typeof window!=='undefined' && window.GR_DEMO) || null;
// Modo prueba: copia en JS de gr_recalcular_dia (en la app real lo hace la base de datos)
function demoRecalcularDia(tid, fecha){
  if(!DEMO || !tid || !fecha) return;
  const hhmm = d=> String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  const mins = d=> Math.floor(d.getTime()/60000);
  const del = DEMO.checadas.filter(c=> c.trabajador_id===tid && !c.anulada && toISODate(new Date(c.momento))===fecha)
    .map(c=> ({ tipo:c.tipo, t:new Date(c.momento) })).sort((a,b)=> a.t-b.t);
  const listas = [DEMO.data.asistencia, state.data && state.data.asistencia].filter(Boolean);
  const ent = del.find(c=> c.tipo==='entrada');
  if(!ent){ listas.forEach(L=>{ for(let i=L.length-1;i>=0;i--) if(L[i].trabajadorId===tid && L[i].fecha===fecha && L[i].origen==='checador') L.splice(i,1); }); return; }
  const sals = del.filter(c=> c.tipo==='salida' && c.t>ent.t); const sal = sals.length ? sals[sals.length-1] : null;
  let comida = 0, extra = 0;
  if(sal){
    let ini = null, marco = false;
    del.filter(c=> c.t>ent.t && c.t<sal.t).forEach(c=>{
      if(c.tipo==='salida_comida'){ ini = c.t; marco = true; }
      else if((c.tipo==='regreso_comida'||c.tipo==='entrada') && ini){ comida += mins(c.t)-mins(ini); ini = null; }
    });
    const hE = (descansoDe(fecha) || entradaAnticipada(tid, fecha)) ? null : horaEntradaDia(fecha);
    const desde = hE ? Math.max(mins(ent.t), mins(new Date(fecha+'T'+hE+':00'))) : mins(ent.t);
    const span = Math.max(0, mins(sal.t) - desde);
    if(!marco && span > 360 && new Date(fecha+'T00:00:00').getDay()!==6) comida = Number(cfgVal('comida_min','60')) || 60;
    var marcoC = marco;
    const jd = jornadaDia(fecha);
    extra = jd==null ? 0 : Math.max(0, Math.round((span - comida - jd*60)/60*100)/100);
  }
  const fila = { tipo:'trabajado', horaEntrada:hhmm(ent.t), horaSalida: sal ? hhmm(sal.t) : null, horasExtra:extra, incidenciaId:null, origen:'checador', comidaMin: sal ? Math.round(comida) : null, comidaMarcada: sal ? !!(typeof marcoC!=='undefined' && marcoC) : null };
  listas.forEach(L=>{
    const a = L.find(x=> x.trabajadorId===tid && x.fecha===fecha);
    if(a) Object.assign(a, fila); else L.push(Object.assign({ id: uid(), trabajadorId:tid, fecha }, fila));
  });
}
   // modo prueba (artefacto): sin nube
const nube = { sesion:null, snapshot:null, pendiente:false, subiendo:false, timer:null, error:null, ultimaCarga:null };

// ---------- conversión app <-> tabla ----------
function aFila(def, obj){
  const f = {};
  Object.keys(def.campos).forEach(k=>{
    const c = def.campos[k];
    let v = obj[k];
    if(v === undefined || v === '') v = null;
    if(BOOLEANOS.has(c)) v = !!v;
    if(c === 'horas_extra' && v === null) v = 0;
    f[c] = v;
  });
  return f;
}
function deFila(def, f){
  const o = {};
  const todos = Object.assign({}, def.campos, def.soloLectura || {});
  Object.keys(todos).forEach(k=>{
    let v = f[todos[k]];
    if(v === null || v === undefined){
      // la app v42 no guarda llaves vacías en algunos casos; se dejan como null
      if(BOOLEANOS.has(todos[k])) v = false; else v = null;
    }
    if(NUMERICOS.has(todos[k]) && v !== null) v = Number(v);
    o[k] = v;
  });
  // limpiar llaves que la app v42 no espera con null
  if(def.col==='conceptos'){
    if(o.montoDefault===null) delete o.montoDefault;
    if(!o.porRango){ delete o.porRango; delete o.montosPorRango; }
    if(!o.porCantidad) delete o.porCantidad;
    if(!o.esSistema) delete o.esSistema;
  }
  if(def.col==='trabajadores'){ if(!o.fechaBaja) delete o.fechaBaja; }
  return o;
}
function firma(def, obj){ return JSON.stringify(aFila(def, obj)); }

// ---------- sesión del administrador ----------
function leerSesion(){ try{ return JSON.parse(localStorage.getItem(SESION_KEY) || 'null'); }catch(e){ return null; } }
function guardarSesion(s){ try{ if(s) localStorage.setItem(SESION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESION_KEY); }catch(e){} }

async function authToken(cuerpo, tipo){
  const r = await fetch(SB_URL + '/auth/v1/token?grant_type=' + tipo, {
    method:'POST', headers:{ 'apikey':SB_KEY, 'Content-Type':'application/json' }, body: JSON.stringify(cuerpo)
  });
  const j = await r.json().catch(()=>({}));
  if(!r.ok){ const e = new Error(j.error_description || j.msg || j.error || ('Error '+r.status)); e.rechazo = r.status >= 400 && r.status < 500; throw e; }
  return { access_token:j.access_token, refresh_token:j.refresh_token, expires_at: Date.now() + (j.expires_in||3600)*1000, email: (j.user && j.user.email) || cuerpo.email };
}
// Renueva la sesión. Solo se cierra si el servidor rechaza la renovación; si falla la red
// (por ejemplo, el teléfono apenas despertó), se reintenta y la sesión se conserva.
let refrescando = null;
function cerrarPorSesion(){ nube.sesion = null; guardarSesion(null); pantallaLogin('Tu sesión terminó. Vuelve a entrar.'); return new Error('sin-sesion'); }
function refrescarSesion(){
  if(refrescando) return refrescando;                        // una sola renovación a la vez
  refrescando = (async ()=>{
    const rt = nube.sesion.refresh_token;
    for(let i = 0; i < 3; i++){
      try{ const s = await authToken({ refresh_token: rt }, 'refresh_token'); nube.sesion = s; guardarSesion(s); return s; }
      catch(e){
        if(e.rechazo){
          const g = leerSesion();                            // ¿otra ventana ya la renovó?
          if(g && g.refresh_token !== rt && g.expires_at - Date.now() > 60000){ nube.sesion = g; return g; }
          throw e;
        }
        await new Promise(r=> setTimeout(r, 1500 * (i + 1)));
      }
    }
    throw new Error('Sin conexión. Se reintentará en un momento.');
  })().finally(()=>{ refrescando = null; });
  return refrescando;
}
async function tokenVigente(){
  if(!nube.sesion) throw new Error('sin-sesion');
  if(nube.sesion.expires_at - Date.now() < 120000){
    try{ await refrescarSesion(); }
    catch(e){ if(e.rechazo) throw cerrarPorSesion(); throw e; }
  }
  return nube.sesion.access_token;
}
// Al volver a la app, renovar en segundo plano si ya está por vencer
document.addEventListener('visibilitychange', ()=>{
  if(document.visibilityState === 'visible' && !DEMO && nube.sesion && nube.sesion.expires_at - Date.now() < 300000) refrescarSesion().catch(()=>{});
});
async function sb(ruta, opciones, reintento){
  if(DEMO) return demoSb(ruta, opciones || {});
  const token = await tokenVigente();
  const o = opciones || {};
  const r = await fetch(SB_URL + ruta, {
    method: o.method || 'GET',
    headers: Object.assign({ 'apikey':SB_KEY, 'Authorization':'Bearer '+token, 'Content-Type':'application/json' }, o.headers || {}),
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  if(r.status === 401){
    if(reintento) throw cerrarPorSesion();
    try{ await refrescarSesion(); }catch(e){ if(e.rechazo) throw cerrarPorSesion(); throw e; }   // token vencido: renovar y repetir una vez
    return sb(ruta, opciones, true);
  }
  const txt = await r.text();
  let j = null; try{ j = txt ? JSON.parse(txt) : null; }catch(e){}
  if(!r.ok) throw new Error((j && (j.message || j.hint)) || ('Error '+r.status));
  return { datos:j, headers:r.headers };
}
async function rpc(fn, params){ return (await sb('/rest/v1/rpc/'+fn, { method:'POST', body: params || {} })).datos; }

// Trae una tabla completa (de 1000 en 1000)
async function traerTabla(tabla, extra, orden){
  let todo = [], desde = 0; const paso = 1000;
  for(;;){
    const r = await sb('/rest/v1/'+tabla+'?select=*'+(extra||'')+'&order='+(orden||'id'), { headers:{ 'Range-Unit':'items', 'Range': desde+'-'+(desde+paso-1) } });
    const filas = r.datos || [];
    todo = todo.concat(filas);
    if(filas.length < paso) break;
    desde += paso;
  }
  return todo;
}

// ---------- cargar y subir ----------
async function cargarDeNube(){
  if(DEMO){ state.data = JSON.parse(JSON.stringify(DEMO.data)); state.data.marcas = state.data.marcas || []; nube.snapshot = null; return; }
  const nuevo = {}; const snap = {};
  for(const def of NUBE_TABLAS){
    let filas;
    try{ filas = await traerTabla(def.tabla); }
    catch(e){ if(!def.opcional || e.message==='sin-sesion') throw e; filas = []; }   // si todavía no se corre el SQL v16
    nuevo[def.col] = filas.map(f=> deFila(def, f));
    snap[def.col] = {};
    nuevo[def.col].forEach(o=> snap[def.col][o.id] = firma(def, o));
  }
  nube.snapshot = snap;
  state.data = nuevo;
  nube.ultimaCarga = new Date();
  guardarCache();
}
function guardarCache(){ try{ localStorage.setItem(KEY, JSON.stringify(state.data)); }catch(e){} }

function saveData(){
  guardarCache();
  if(!nube.snapshot) return;
  nube.pendiente = true;
  pintarEstadoNube();
  clearTimeout(nube.timer);
  nube.timer = setTimeout(subirCambios, 400);
}

async function subirCambios(){
  if(nube.subiendo){ nube.timer = setTimeout(subirCambios, 500); return; }
  if(!nube.snapshot || !nube.sesion) return;
  nube.subiendo = true; nube.error = null;
  try{
    // 1) altas y cambios (padres primero)
    for(const def of NUBE_TABLAS){
      const lista = state.data[def.col] || [];
      const snap = nube.snapshot[def.col];
      const cambiados = [];
      lista.forEach(o=>{
        if(!o.id) o.id = uid();
        // si se edita a mano un día que llenó el checador, ya es "manual"
        if(def.col==='asistencia'){
          if(!o.origen) o.origen = 'manual';
          else if(o.origen==='checador' && snap[o.id] && snap[o.id] !== firma(def, o)) o.origen = 'manual';
        }
        const f = firma(def, o);
        if(snap[o.id] !== f) cambiados.push(o);
      });
      for(let i=0; i<cambiados.length; i+=500){
        const lote = cambiados.slice(i, i+500);
        await sb('/rest/v1/'+def.tabla+'?on_conflict=id', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' }, body: lote.map(o=> aFila(def, o)) });
        lote.forEach(o=> snap[o.id] = firma(def, o));
      }
    }
    // 2) bajas (hijos primero)
    for(const def of NUBE_TABLAS.slice().reverse()){
      const ids = new Set((state.data[def.col]||[]).map(o=>o.id));
      const borrar = Object.keys(nube.snapshot[def.col]).filter(id=> !ids.has(id));
      for(let i=0; i<borrar.length; i+=100){
        const lote = borrar.slice(i, i+100);
        await sb('/rest/v1/'+def.tabla+'?id=in.('+lote.map(x=> '"'+String(x).replace(/"/g,'')+'"').join(',')+')', { method:'DELETE', headers:{ 'Prefer':'return=minimal' } });
        lote.forEach(id=> delete nube.snapshot[def.col][id]);
      }
    }
    nube.pendiente = false;
    guardarCache();
  }catch(e){
    if(e.message !== 'sin-sesion'){
      nube.error = e.message;
      clearTimeout(nube.timer);
      nube.timer = setTimeout(subirCambios, 15000);  // reintenta solo
    }
  }
  nube.subiendo = false;
  pintarEstadoNube();
}

// Vuelve a leer la nube (checadas nuevas de los trabajadores) sin perder lo que se está editando
async function refrescarDeNube(forzar){
  if(!nube.sesion || nube.subiendo) return;
  if(nube.pendiente && !forzar) return;
  if(!forzar && document.getElementById('generic-modal-overlay')) return;
  const activo = document.activeElement;
  if(!forzar && activo && (activo.tagName==='INPUT' || activo.tagName==='SELECT' || activo.tagName==='TEXTAREA')) return;
  try{
    if(nube.pendiente) await subirCambios();
    await cargarDeNube();
    state.inicioCargado = false; state.horariosCargados = false; state.recibos = undefined;   // también checadas recientes y horarios
    render();
  }catch(e){ if(e.message!=='sin-sesion'){ nube.error = e.message; pintarEstadoNube(); } }
}

function textoEstadoNube(){
  if(DEMO) return `<span style="color:var(--amber);">Modo prueba: los cambios no se guardan</span>`;
  if(!nube.sesion) return '';
  if(nube.error) return `<span style="color:var(--danger);">⚠ Sin conexión — los cambios se guardarán al volver el internet</span>`;
  if(nube.pendiente || nube.subiendo) return `<span style="color:var(--text3);">Guardando…</span>`;
  return `<span style="color:var(--success);">✓ Guardado en la nube</span>`;
}
function pintarEstadoNube(){
  const el = document.getElementById('estado-nube');
  if(el) el.innerHTML = textoEstadoNube();
}
window.addEventListener('beforeunload', e=>{
  if(nube.pendiente){ e.preventDefault(); e.returnValue = ''; }
});

// ---------- pantalla de acceso ----------
let ultimoEmailLogin = '';
function pantallaLogin(error){
  const app = document.getElementById('app');
  app.innerHTML = `
    <div style="max-width:380px; margin:10vh auto 0;">
      <div style="text-align:center; margin-bottom:24px;">
        <img src="data:image/jpeg;base64,${LOGO_JPEG_B64}" alt="GRIMAR" style="width:110px; border-radius:12px;">
        <h1 class="font-head" style="font-size:34px; margin:12px 0 0;">GRIMAR Personal</h1>
        <p style="font-size:13px; color:var(--text3); margin:4px 0 0;">Asistencia, vacaciones y nómina</p>
      </div>
      <div class="card" style="padding:20px;">
        <form onsubmit="event.preventDefault(); entrarAdmin();">
          <span class="label">Correo</span>
          <input id="lg-email" type="email" autocomplete="username" value="${escHtml(ultimoEmailLogin || (leerSesion()||{}).email || '')}" style="margin-bottom:12px;">
          <span class="label">Contraseña</span>
          <input id="lg-pass" type="password" autocomplete="current-password">
          ${error ? `<p style="font-size:13px; color:var(--danger); margin:10px 0 0;">${error}</p>` : ''}
          <button class="btn" id="lg-btn" type="submit" style="width:100%; margin-top:16px; padding:14px;">Entrar</button>
        </form>
      </div>
      <p style="font-size:11px; color:var(--text3); text-align:center; margin-top:18px;">Versión ${APP_VERSION}</p>
    </div>`;
  setTimeout(()=>{ const i = document.getElementById(document.getElementById('lg-email').value ? 'lg-pass' : 'lg-email'); if(i) i.focus(); }, 50);
}
async function entrarAdmin(){
  const email = document.getElementById('lg-email').value.trim();
  const pass = document.getElementById('lg-pass').value;
  ultimoEmailLogin = email;
  if(!email || !pass){ pantallaLogin('Escribe tu correo y contraseña.'); return; }
  const btn = document.getElementById('lg-btn'); btn.textContent = 'Entrando…'; btn.disabled = true;
  try{
    nube.sesion = await authToken({ email, password: pass }, 'password');
    guardarSesion(nube.sesion);
  }catch(e){
    pantallaLogin(/invalid/i.test(e.message) ? 'Correo o contraseña incorrectos.' : (navigator.onLine ? e.message : 'Sin conexión a internet.'));
    return;
  }
  await arrancarConSesion();
}
async function arrancarConSesion(){
  document.getElementById('app').innerHTML = '<p style="text-align:center; color:var(--text2); margin-top:30vh;">Cargando datos…</p>';
  try{
    const esAdmin = await rpc('gr_es_admin');
    if(!esAdmin){ nube.sesion = null; guardarSesion(null); pantallaLogin('Este correo no tiene permiso de administrador.'); return; }
    await cargarDeNube();
  }catch(e){
    if(e.message==='sin-sesion') return;
    // sin internet: se muestra la última copia guardada, sin poder modificar la nube
    nube.error = e.message;
    showToast('Sin conexión. Se muestra la última copia guardada; los cambios se subirán al volver el internet.', true);
    nube.snapshot = null;
  }
  render();
}
function cerrarSesionAdmin(){
  const salir = ()=>{ nube.sesion = null; nube.snapshot = null; guardarSesion(null); closeModal(); pantallaLogin(''); };
  if(nube.pendiente) showConfirm('Hay cambios que todavía no se suben a la nube. Si sales ahora se pueden perder. ¿Salir de todos modos?', salir, 'Salir');
  else salir();
}

// ---------- importar respaldo de la app anterior (v42) ----------
function importarRespaldoANube(){ document.getElementById('restore-file-input').click(); }

// ---------- Modo prueba (artefacto): responde como la nube, con datos de ejemplo ----------
function demoSb(ruta, o){
  const ok = d=> Promise.resolve({ datos:d, headers:new Headers() });
  const q = new URLSearchParams(ruta.split('?')[1]||'');
  if(ruta.indexOf('/rest/v1/rpc/')===0){
    const fn = ruta.split('/rpc/')[1];
    if(fn==='gr_es_admin') return ok(true);
    if(fn==='gr_admin_info_usuarios') return ok(DEMO.usuarios || []);
    if(fn==='gr_admin_empezar_de_cero'){ const n = DEMO.data.trabajadores.length; DEMO.data.trabajadores = []; DEMO.data.asistencia = []; DEMO.checadas.length = 0; if(state.data){ state.data.trabajadores = []; state.data.asistencia = []; } return ok({ ok:true, trabajadores_borrados:n }); }
    if(fn==='gr_admin_corregir_checada'){
      const b = o.body || {};
      if(b.p_checada_id){ const c = DEMO.checadas.find(x=>x.id===b.p_checada_id); if(c){ c.anulada = true; c.anulada_motivo = b.p_motivo; } }
      let fechaAnt = null;
      if(b.p_checada_id){ const c0 = DEMO.checadas.find(x=>x.id===b.p_checada_id); if(c0) fechaAnt = toISODate(new Date(c0.momento)); }
      if(b.p_momento) DEMO.checadas.push({ id: Date.now(), trabajador_id:b.p_trabajador_id, tipo:b.p_tipo, momento:b.p_momento, origen:'correccion', motivo:b.p_motivo, anulada:false, fuera_de_rango:false, registrado_por:'demo', registrado_en:new Date().toISOString() });
      // igual que el disparador de la base (gr_recalcular_dia): la checada arma el día en asistencia
      const tid = b.p_trabajador_id || (DEMO.checadas.find(x=>x.id===b.p_checada_id)||{}).trabajador_id;
      const fechas = new Set([fechaAnt, b.p_momento ? toISODate(new Date(b.p_momento)) : null].filter(Boolean));
      fechas.forEach(f=> demoRecalcularDia(tid, f));
      return ok({ ok:true });
    }
    return ok({ ok:false, error:'En modo prueba esto no se guarda.' });
  }
  const tabla = ruta.split('?')[0].split('/').pop();
  if(tabla==='gr_config') return ok(Object.keys(DEMO.config).map(k=>({ clave:k, valor:DEMO.config[k] })));
  if(tabla==='gr_bitacora') return ok([]);
  if(tabla==='gr_horarios'){
    DEMO.horarios = DEMO.horarios || {};
    if((o.method||'GET')==='POST'){ (o.body||[]).forEach(f=> DEMO.horarios[f.fecha] = f.hora_entrada); return ok(null); }
    if(o.method==='DELETE'){ const f = (ruta.match(/fecha=eq\.([0-9-]+)/)||[])[1]; delete DEMO.horarios[f]; return ok(null); }
    return ok(Object.keys(DEMO.horarios).map(f=>({ fecha:f, hora_entrada:DEMO.horarios[f] })));
  }
  if(tabla==='gr_checadas'){
    const f = q.getAll('momento'); let l = DEMO.checadas.slice();
    f.forEach(x=>{ const [op,v] = [x.slice(0,x.indexOf('.')), x.slice(x.indexOf('.')+1)]; l = l.filter(c=> op==='gte' ? c.momento >= v : c.momento < v); });
    return ok(l);
  }
  if(tabla==='gr_recibos' || tabla==='gr_recibos_archivos'){
    const k = tabla==='gr_recibos' ? 'recibos' : 'archivos', pk = tabla==='gr_recibos' ? 'id' : 'recibo_id';
    DEMO[k] = DEMO[k] || [];
    if(o.method==='POST'){ (o.body||[]).forEach(f=>{ const i = DEMO[k].findIndex(x=> x[pk]===f[pk]); if(i>=0) DEMO[k][i] = Object.assign({}, DEMO[k][i], f); else DEMO[k].push(Object.assign({}, f)); }); return ok(null); }
    const id = (ruta.match(/recibo_id=eq\.([^&]+)/)||[])[1];
    return ok(id ? DEMO[k].filter(x=> x.recibo_id===decodeURIComponent(id)) : DEMO[k].map(x=> Object.assign({}, x)));
  }
  if((o.method||'GET')==='GET') return ok([]);
  return ok(null);
}
async function arrancarDemo(){
  nube.sesion = { email:'modo prueba', access_token:'demo', refresh_token:'demo', expires_at: Date.now()+1e12 };
  await cargarDeNube();
  render();
}
