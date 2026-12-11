// =====================================================================
// ---------- CHECADOR: usuarios de la app, QR, ubicación y checadas ----------
// =====================================================================
function linkAppTrabajadores(){ try{ return new URL('app/', location.href).href; }catch(e){ return 'app/'; } }
function hhmmLocal(iso){ const d = new Date(iso); return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
function hora12(iso){ return new Date(iso).toLocaleTimeString('es-MX',{hour:'numeric', minute:'2-digit'}); }
function escHtml(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function errorNube(e){ if(e && e.message==='sin-sesion') return; showToast(navigator.onLine ? ('No se pudo: '+(e && e.message || 'error')) : 'Sin conexión a internet.', true); }

// ---------- Panel del checador ----------
async function abrirChecador(){
  showModal('<p style="font-size:14px; color:var(--text2); margin:0;">Cargando…</p>', true);
  try{
    const [config, usuarios] = await Promise.all([ traerTabla('gr_config', '', 'clave'), rpc('gr_admin_info_usuarios') ]);
    state.chkConfig = {}; config.forEach(c=> state.chkConfig[c.clave] = c.valor);
    state.chkUsuarios = {}; (usuarios||[]).forEach(u=> state.chkUsuarios[u.id] = u);
  }catch(e){ closeModal(); errorNube(e); return; }
  pintarPanelChecador();
}
function pintarPanelChecador(){
  const cfg = state.chkConfig || {};
  const hoy = toISODate(new Date());
  const filas = state.data.trabajadores.filter(t=> !t.fechaBaja || t.fechaBaja >= hoy).map(t=>{
    const u = state.chkUsuarios[t.id] || {};
    let estado;
    if(!u.usuario || !u.tiene_password) estado = `<span style="color:var(--text3);">Sin usuario</span>`;
    else if(u.bloqueado) estado = `<span style="color:var(--danger);">Bloqueado por intentos fallidos</span>`;
    else estado = `<span style="color:var(--success);">Usuario: <strong>${escHtml(u.usuario)}</strong></span>${u.ultima_sesion ? ` <span style="color:var(--text3);">· último uso ${new Date(u.ultima_sesion).toLocaleDateString('es-MX')}</span>` : ''}`;
    return `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px 0; border-bottom:1px solid var(--line);">
        <div><div style="font-size:15px; font-weight:600;">${escHtml(t.nombre)}</div><div style="font-size:12px; margin-top:2px;">${estado}</div></div>
        <button class="btn-sm" onclick="editarUsuarioApp('${t.id}')">${u.usuario && u.tiene_password ? 'Cambiar' : 'Crear usuario'}</button>
      </div>`;
  }).join('') || '<p style="font-size:13px; color:var(--text3);">No hay trabajadores activos.</p>';
  const tieneUbic = cfg.taller_lat && cfg.taller_lng;
  showModal(`
    <p style="font-weight:600; font-size:17px; margin:0 0 14px;">Checador — configuración</p>

    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:0 0 4px;">1. Usuarios de la app de trabajadores</p>
    ${filas}

    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:20px 0 8px;">2. Código QR del taller</p>
    <div style="display:flex; gap:16px; align-items:center; flex-wrap:wrap;">
      <div style="background:#fff; border-radius:10px; padding:10px;"><canvas id="chk-qr-canvas" style="width:170px; height:170px;"></canvas></div>
      <div style="display:flex; flex-direction:column; gap:8px; flex:1; min-width:200px;">
        <button class="btn" onclick="descargarHojaQR()">Descargar QR para imprimir</button>
        <button class="btn-ghost" style="font-size:12px;" onclick="cambiarQR()">Cambiar QR (si alguien le sacó foto)</button>
      </div>
    </div>

    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:20px 0 8px;">3. Ubicación del taller</p>
    <p style="font-size:13px; margin:0 0 8px;">${tieneUbic ? `<span style="color:var(--success);">✓ Guardada:</span> ${escHtml(cfg.taller_direccion || 'ubicación marcada en el mapa')} — se aceptan checadas a menos de <strong>${cfg.taller_radio_m||150} m</strong>. <a href="https://www.google.com/maps?q=${cfg.taller_lat},${cfg.taller_lng}" target="_blank" rel="noopener" style="color:var(--accent);">Ver en el mapa ›</a>` : '<span style="color:var(--warn);">Sin ubicación:</span> las checadas no se validan por distancia.'}</p>
    <div style="display:grid; grid-template-columns:2fr 1fr; gap:8px;">
      <div><span class="label">Dirección del taller</span><input id="chk-dir" placeholder="Calle, número, colonia, ciudad" value="${escHtml(cfg.taller_direccion||'')}"></div>
      <div><span class="label">Distancia permitida (m)</span><input id="chk-radio" type="number" value="${cfg.taller_radio_m||150}"></div>
    </div>
    <input id="chk-coords" type="hidden" value="${tieneUbic ? cfg.taller_lat+', '+cfg.taller_lng : ''}">
    <p id="chk-encontrado" style="font-size:12px; color:var(--text3); margin:6px 0 8px;">Lo más exacto es estar en el taller y tocar "Usar la ubicación de este equipo": la dirección se llena sola. También puede escribir la dirección y tocar "Buscar dirección".</p>
    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button class="btn-ghost" onclick="buscarDireccionTaller()">🔎 Buscar dirección</button>
      <button class="btn-ghost" onclick="usarUbicacionEquipo()">📍 Usar la ubicación de este equipo</button>
      <button class="btn" onclick="guardarUbicacionTaller()">Guardar ubicación</button>
    </div>

    <p style="font-size:12px; color:var(--text2); text-transform:uppercase; margin:20px 0 8px;">Enlace de la app para trabajadores</p>
    <div style="display:flex; gap:8px; align-items:center;">
      <div style="flex:1; font-size:13px; word-break:break-all; background:var(--surface2); border:1px solid var(--line); border-radius:8px; padding:10px;">${linkAppTrabajadores()}</div>
      <button class="btn-sm" onclick="copiarTexto('${linkAppTrabajadores()}')">Copiar</button>
    </div>
  `, true);
  if(cfg.qr_token) dibujarQR(document.getElementById('chk-qr-canvas'), cfg.qr_token, 6);
}
function copiarTexto(t){
  try{ navigator.clipboard.writeText(t).then(()=> showToast('Copiado.'), ()=> showToast('No se pudo copiar.', true)); }
  catch(e){ showToast('No se pudo copiar.', true); }
}

function editarUsuarioApp(trabajadorId){
  const t = state.data.trabajadores.find(x=>x.id===trabajadorId);
  const u = state.chkUsuarios[trabajadorId] || {};
  const sugerido = u.usuario || normalizarNombre(t.nombre.split(' ')[0]).replace(/[^a-z0-9]/g,'');
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Usuario de ${escHtml(t.nombre)}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px;">Con esto entra a la app para checar y ver sus registros.</p>
    <span class="label">Usuario</span>
    <input id="ua-usuario" value="${escHtml(sugerido)}" autocomplete="off" style="margin-bottom:10px;">
    <span class="label">${u.tiene_password ? 'Contraseña nueva (déjela vacía para no cambiarla)' : 'Contraseña (mínimo 6)'}</span>
    <input id="ua-pass" type="text" autocomplete="off" placeholder="${u.tiene_password ? 'sin cambio' : ''}">
    ${u.tiene_password ? `<p style="font-size:12px; color:var(--text3); margin:6px 0 0;">Si cambia la contraseña, su celular tendrá que volver a entrar.</p>` : ''}
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="pintarPanelChecador()">Cancelar</button>
      <button class="btn" onclick="guardarUsuarioApp('${trabajadorId}', ${u.tiene_password?'true':'false'})">Guardar</button>
    </div>
  `);
}
async function guardarUsuarioApp(trabajadorId, yaTenia){
  const usuario = document.getElementById('ua-usuario').value.trim();
  const pass = document.getElementById('ua-pass').value.trim();
  if(!usuario){ showToast('Escribe el usuario.', true); return; }
  if(!yaTenia && pass.length < 6){ showToast('La contraseña debe tener al menos 6 caracteres.', true); return; }
  if(pass && pass.length < 6){ showToast('La contraseña debe tener al menos 6 caracteres.', true); return; }
  let r;
  try{ r = await rpc('gr_admin_usuario', { p_trabajador_id: trabajadorId, p_usuario: usuario, p_password: pass || null }); }
  catch(e){ errorNube(e); return; }
  if(!r || !r.ok){ showToast((r && r.error) || 'No se pudo guardar.', true); return; }
  const t = state.data.trabajadores.find(x=>x.id===trabajadorId);
  if(t) t.usuario = usuario.toLowerCase();
  if(pass){
    const msj = `Hola ${t.nombre.split(' ')[0]}, esta es tu app para checar entrada y salida en GRIMAR:\n${linkAppTrabajadores()}\n\nUsuario: ${usuario.toLowerCase()}\nContraseña: ${pass}\n\nÁbrela en Chrome y toca los 3 puntitos → "Agregar a pantalla principal" (o "Instalar app").`;
    showModal(`
      <p style="font-weight:600; font-size:16px; margin:0 0 8px;">Listo ✓</p>
      <p style="font-size:14px; margin:0 0 4px;">Usuario: <strong>${escHtml(usuario.toLowerCase())}</strong></p>
      <p style="font-size:14px; margin:0 0 12px;">Contraseña: <strong>${escHtml(pass)}</strong></p>
      <p style="font-size:12px; color:var(--text3); margin:0 0 14px;">Mándeselo a ${escHtml(t.nombre.split(' ')[0])}. Él puede cambiar su contraseña desde la app.</p>
      <div style="display:flex; flex-direction:column; gap:8px;">
        <a class="btn" style="text-align:center; text-decoration:none; background:#25d366;" href="https://wa.me/?text=${encodeURIComponent(msj)}" target="_blank" rel="noopener">Enviar por WhatsApp</a>
        <button class="btn-ghost" onclick="copiarTexto(${JSON.stringify(msj).replace(/"/g,'&quot;')})">Copiar mensaje</button>
        <button class="btn-ghost" onclick="abrirChecador()">Volver</button>
      </div>`);
  } else {
    showToast('Usuario guardado.');
    abrirChecador();
  }
}

function leerCoordenadas(txt){
  const m = String(txt||'').match(/(-?\d{1,3}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)/);
  if(!m) return null;
  const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
  if(Math.abs(lat)>90 || Math.abs(lng)>180) return null;
  return { lat, lng };
}
async function guardarConfig(pares){
  await sb('/rest/v1/gr_config?on_conflict=clave', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' },
    body: Object.keys(pares).map(k=>({ clave:k, valor:String(pares[k]) })) });
}
async function guardarUbicacionTaller(){
  const c = leerCoordenadas(document.getElementById('chk-coords').value);
  const dir = document.getElementById('chk-dir').value.trim();
  const radio = parseInt(document.getElementById('chk-radio').value) || 150;
  if(!c){ showToast('Primero toca "Buscar dirección" o "Usar la ubicación de este equipo".', true); return; }
  try{ await guardarConfig({ taller_lat:c.lat, taller_lng:c.lng, taller_radio_m:radio, taller_direccion:dir }); }catch(e){ errorNube(e); return; }
  showToast('Ubicación del taller guardada.');
  abrirChecador();
}
// Dirección ⇄ punto en el mapa (OpenStreetMap, gratis). La app sigue validando por distancia con el punto.
async function buscarDireccionTaller(){
  const dir = document.getElementById('chk-dir').value.trim();
  if(dir.length < 6){ showToast('Escribe la dirección completa: calle, número, colonia y ciudad.', true); return; }
  showToast('Buscando dirección…');
  try{
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=mx&accept-language=es&q='+encodeURIComponent(dir));
    const j = await r.json();
    if(!j.length){ showToast('No encontré esa dirección. Prueba con menos detalle (calle, colonia, ciudad) o usa la ubicación del equipo estando en el taller.', true); return; }
    const lat = Number(j[0].lat), lng = Number(j[0].lon);
    document.getElementById('chk-coords').value = lat.toFixed(6)+', '+lng.toFixed(6);
    document.getElementById('chk-encontrado').innerHTML = '✓ Encontrada: '+escHtml(j[0].display_name)+' — <a href="https://www.google.com/maps?q='+lat+','+lng+'" target="_blank" rel="noopener" style="color:var(--accent);">revisar en el mapa ›</a>. Si está bien, toca "Guardar ubicación".';
  }catch(e){ showToast('Sin conexión para buscar la dirección. Intenta de nuevo.', true); }
}
async function direccionDePunto(lat, lng){
  try{
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=es&lat='+lat+'&lon='+lng);
    const j = await r.json(); const a = j.address || {};
    const partes = [ [a.road, a.house_number].filter(Boolean).join(' '), a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village, a.state ].filter(Boolean);
    return partes.join(', ') || j.display_name || '';
  }catch(e){ return ''; }
}
function usarUbicacionEquipo(){
  if(!navigator.geolocation){ showToast('Este equipo no puede leer su ubicación. Escribe la dirección y toca "Buscar dirección".', true); return; }
  showToast('Leyendo ubicación…');
  navigator.geolocation.getCurrentPosition(async p=>{
    const lat = p.coords.latitude, lng = p.coords.longitude;
    document.getElementById('chk-coords').value = lat.toFixed(6)+', '+lng.toFixed(6);
    const dir = await direccionDePunto(lat, lng);
    if(dir) document.getElementById('chk-dir').value = dir;
    document.getElementById('chk-encontrado').innerHTML = '✓ Ubicación leída (±'+Math.round(p.coords.accuracy||0)+' m) — <a href="https://www.google.com/maps?q='+lat+','+lng+'" target="_blank" rel="noopener" style="color:var(--accent);">revisar en el mapa ›</a>. Corrige la dirección si hace falta y toca "Guardar ubicación".';
  }, ()=> showToast('Este equipo no pudo leer su ubicación. Escribe la dirección y toca "Buscar dirección".', true), { enableHighAccuracy:true, timeout:20000, maximumAge:0 });
}
function cambiarQR(){
  showConfirm('Se creará un QR nuevo y <strong>el que está pegado en el taller dejará de servir</strong>. Tendrás que imprimir y pegar el nuevo. ¿Continuar?', async ()=>{
    try{ const r = await rpc('gr_admin_nuevo_qr'); if(!r.ok) throw new Error(r.error); }catch(e){ errorNube(e); return; }
    showToast('QR nuevo creado. Imprímelo y reemplaza el anterior.');
    abrirChecador();
  }, 'Cambiar QR');
}
function dibujarQR(canvas, texto, escala){
  if(!canvas) return;
  const qr = new GrimarQR(-1, 2); qr.addData(texto); qr.make();   // nivel H: aguanta el logo al centro
  const n = qr.getModuleCount(), margen = 4, tam = (n + margen*2) * escala;
  canvas.width = tam; canvas.height = tam;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0,0,tam,tam); ctx.fillStyle = '#000';
  for(let r=0;r<n;r++) for(let c=0;c<n;c++) if(qr.isDark(r,c)) ctx.fillRect((c+margen)*escala, (r+margen)*escala, escala, escala);
  // Logotipo de GRIMAR al centro (ocupa ~22% del código; el nivel H lo tolera)
  const lado = Math.round(n * 0.22) * escala, x = Math.round((tam - lado)/2), pad = Math.max(2, Math.round(escala*0.8));
  ctx.fillStyle = '#fff'; ctx.fillRect(x - pad, x - pad, lado + pad*2, lado + pad*2);
  const img = logoQR();
  if(img.complete && img.naturalWidth) ctx.drawImage(img, x, x, lado, lado);
  else img.addEventListener('load', ()=> ctx.drawImage(img, x, x, lado, lado), { once:true });
}
let _logoQR = null;
function logoQR(){ if(!_logoQR){ _logoQR = new Image(); _logoQR.src = 'data:image/jpeg;base64,' + LOGO_JPEG_B64; } return _logoQR; }
setTimeout(()=>{ try{ logoQR(); }catch(e){} }, 0);
function descargarHojaQR(){
  const cfg = state.chkConfig || {};
  if(!cfg.qr_token){ showToast('No hay QR todavía.', true); return; }
  const qrCanvas = document.createElement('canvas'); dibujarQR(qrCanvas, cfg.qr_token, 22);
  const W = 1240, H = 1754, c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0,0,W,H); ctx.textAlign = 'center';
  ctx.fillStyle = '#111'; ctx.font = 'bold 72px sans-serif'; ctx.fillText('GRIMAR AUTOCRISTALES', W/2, 190);
  ctx.fillStyle = '#1466c2'; ctx.font = 'bold 96px sans-serif'; ctx.fillText('CHECADOR', W/2, 320);
  const q = Math.min(1000, qrCanvas.width); ctx.drawImage(qrCanvas, (W-q)/2, 400, q, q);
  ctx.fillStyle = '#111'; ctx.font = '48px sans-serif';
  ctx.fillText('Escanea con la app GRIMAR al llegar y al salir', W/2, 1520);
  c.toBlob(b=> descargarBlobGenerico(b, 'QR_checador_GRIMAR.png'), 'image/png');
}

// ---------- Pestaña "Checadas" ----------
function renderChecadas(){
  if(!state.chkSemana) state.chkSemana = toISODate(mondayOf(toISODate(new Date())));
  setTimeout(()=> cargarChecadasSemana(), 0);
  return `<div id="checadas-cont"><p style="color:var(--text2);">Cargando checadas…</p></div>`;
}
async function cargarChecadasSemana(){
  const lunes = state.chkSemana;
  const d = new Date(lunes+'T00:00:00'), h = new Date(d); h.setDate(h.getDate()+7);
  try{
    state.chkChecadas = await traerTabla('gr_checadas', '&momento=gte.'+encodeURIComponent(d.toISOString())+'&momento=lt.'+encodeURIComponent(h.toISOString()));
  }catch(e){ errorNube(e); const c = document.getElementById('checadas-cont'); if(c) c.innerHTML = '<p style="color:var(--danger);">No se pudieron cargar las checadas.</p>'; return; }
  pintarChecadas();
}
function moverSemanaChecadas(n){
  const d = new Date(state.chkSemana+'T00:00:00'); d.setDate(d.getDate()+7*n);
  state.chkSemana = toISODate(d);
  const c = document.getElementById('checadas-cont'); if(c) c.innerHTML = '<p style="color:var(--text2);">Cargando checadas…</p>';
  cargarChecadasSemana();
}
const TIPO_CHECADA = { entrada:'Entrada', salida:'Salida', salida_comida:'Comida', regreso_comida:'Regreso' };
const OPC_TIPOS = sel=> Object.keys(TIPO_CHECADA).map(k=>`<option value="${k}" ${sel===k?'selected':''}>${({entrada:'Entrada', salida_comida:'Salida a comer', regreso_comida:'Regreso de comer', salida:'Salida'})[k]}</option>`).join('');
function chipChecada(c){
  const col = c.anulada ? 'var(--text3)' : ({ entrada:'var(--success)', regreso_comida:'var(--success)', salida_comida:'#2dd4bf', salida:'var(--lila)' })[c.tipo] || 'var(--text)';
  let extra = '';
  if(!c.anulada && c.fuera_de_rango) extra += ` <span style="color:var(--danger);">⚠ ${c.distancia_m!=null ? c.distancia_m+' m' : 'sin GPS'}</span>`;
  if(c.origen==='correccion') extra += ` <span style="color:var(--text3);">✎</span>`;
  return `<span class="badge" onclick="opcionesChecada(${c.id})" title="Clic para corregir o anular" style="cursor:pointer; padding:6px 10px; font-size:13px; color:${col}; ${c.anulada?'text-decoration:line-through;':''} ${!c.anulada && c.fuera_de_rango?'border-color:var(--danger);':''}">${TIPO_CHECADA[c.tipo]||c.tipo} ${hora12(c.momento)}${extra}</span>`;
}
function pintarChecadas(){
  const cont = document.getElementById('checadas-cont'); if(!cont) return;
  const lunes = state.chkSemana, checadas = state.chkChecadas || [];
  const dias = []; for(let i=0;i<7;i++){ const d = new Date(lunes+'T00:00:00'); d.setDate(d.getDate()+i); dias.push(toISODate(d)); }
  const porDia = {}; checadas.forEach(c=>{ const k = c.trabajador_id+'|'+toISODate(new Date(c.momento)); (porDia[k] = porDia[k] || []).push(c); });
  const trabajadores = state.data.trabajadores.filter(t=> activoEnSemana(t, lunes) || checadas.some(c=>c.trabajador_id===t.id));
  const alertas = checadas.filter(c=> !c.anulada && c.fuera_de_rango).length;
  const hoyISO = toISODate(new Date());
  if(!state.horariosCargados) setTimeout(cargarHorarios, 0);
  const tarjetas = trabajadores.map(t=>{
    const TXT = { entrada:'Entrada', salida_comida:'Salida a comer', regreso_comida:'Regreso de comer', salida:'Salida' };
    const h24 = m=> { const x = new Date(m); return String(x.getHours()).padStart(2,'0') + ':' + String(x.getMinutes()).padStart(2,'0'); };
    const fCorta = f=> { const x = new Date(f+'T00:00:00'); const w = x.toLocaleDateString('es-MX',{weekday:'short'}).replace('.',''); return w.charAt(0).toUpperCase() + w.slice(1,3) + ' ' + String(x.getDate()).padStart(2,'0') + '/' + String(x.getMonth()+1).padStart(2,'0'); };
    const filas = dias.map(f=>{
      const lista = (porDia[t.id+'|'+f] || []).sort((a,b)=> a.momento.localeCompare(b.momento));
      const a = state.data.asistencia.find(x=>x.trabajadorId===t.id && x.fecha===f);
      if(f > hoyISO && !lista.length && !a) return '';
      let res;
      if(a && a.tipo==='trabajado') res = a.horaSalida ? `<div class="dl-res">${a.horaEntrada}–${a.horaSalida} · <b>${hmm(horasDia(a))} h</b></div>` : `<div class="dl-res">${a.horaEntrada||''}– · <span style="color:var(--danger);">sin salida</span></div>`;
      else if(a) res = `<div class="dl-res ${claseIncidencia(etiquetaTipoDia(a))}">${etiquetaTipoDia(a)}</div>`;
      else if(lista.length) res = '';
      else { const l = leyendaSinRegistro(t, f, hoyISO); const txt = l ? l.replace(/<[^>]+>/g,'') : 'Sin registro'; res = `<div class="dl-res ${/Falta/.test(txt) ? 'mal' : l ? 'desc' : ''}">${txt}</div>`; }
      const lineas = lista.map(c=> `<div class="dl-lin dl-clic ${c.anulada ? 'anul' : ''} ${!c.anulada && c.fuera_de_rango ? 'lejos' : ''}" onclick="opcionesChecada(${c.id})" title="Toca para corregir o anular">
          <span class="t">${h24(c.momento)} ${TXT[c.tipo]||c.tipo}</span>${!c.anulada && c.fuera_de_rango ? `<span style="color:var(--danger);">⚠ ${c.distancia_m!=null ? c.distancia_m+' m' : 'sin GPS'}</span>` : ''}${c.origen==='correccion' ? `<span class="dl-mot">corregida${c.motivo ? ': ' + escHtml(c.motivo) : ''}</span>` : ''}</div>`
        + (c.anulada ? `<div class="dl-anul">anulada${c.anulada_motivo ? ': ' + escHtml(c.anulada_motivo) : ''}</div>` : '')).join('');
      const hER = horaEntradaDia(f), mtR = esRetardo(a);
      const retR = mtR ? `<div class="dl-ret">⏰ Retardo: llegó ${mtR} min tarde (entrada ${horaBonita(hER)})</div>` : '';
      const marcasR = lineasMarcasDia(t.id, f, a);
      return `<div class="dl-dia"><div class="dl-cab"><div class="dl-fecha ${f===hoyISO ? 'hoy' : ''}">${fCorta(f)}</div>${res}</div>${retR}${marcasR}${lineas}
          <div style="display:flex; gap:6px; margin-top:10px;">
            <button class="btn-sm" style="flex:1;" onclick="agregarChecada('${t.id}','${f}')">+ checada</button>
            <button class="btn-sm" style="flex:1;" onclick="abrirMarcasDia('${t.id}','${f}')">Permiso / consulta</button>
            ${a && a.origen==='manual' && lista.length ? `<button class="btn-sm" title="Volver a calcular con las checadas" onclick="diaAutomatico('${t.id}','${f}')">↺</button>` : ''}
          </div></div>`;
    }).join('');
    return `<div class="card" style="margin-bottom:14px; padding:14px 16px;">
      <div style="display:flex; align-items:center; gap:10px; margin:0 0 10px;">${avatar(t.nombre, 40, t.foto)}<p style="font-size:17px; font-weight:700; margin:0;">${escHtml(t.nombre)}${badgeBaja(t)}</p></div>
      <div class="dl-dias">${filas}</div>
    </div>`;
  }).join('') || '<p style="color:var(--text3);">No hay trabajadores.</p>';
  cont.innerHTML = `
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:10px;">
      <button class="md-flecha" onclick="moverSemanaChecadas(-1)" aria-label="Semana anterior"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button>
      <div class="md-rango">${fmtDateShort(lunes)} – ${fmtDateShort(dias[6])}</div>
      <button class="md-flecha" onclick="moverSemanaChecadas(1)" aria-label="Semana siguiente"><svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></button>
    </div>
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px; flex-wrap:wrap;">
      <div style="flex:1;"></div>
      ${alertas ? `<span class="badge" style="border-color:var(--danger); color:var(--danger);">⚠ ${alertas} checada(s) lejos del taller</span>` : ''}
      <button class="btn-ghost" style="padding:8px 14px;" onclick="abrirChecador()">⚙ Usuarios, QR y ubicación</button>
    </div>
    <p style="font-size:12px; color:var(--text3); margin:0 0 12px;">Las checadas llenan los días solas. Horas del día = desde la hora de entrada (o desde la checada si autorizó entrada anticipada) hasta la salida, menos la comida (de lunes a viernes 1 h fija; si tarda más, sale un aviso de exceso; el sábado es de corrido). Tiempo extra: cada minuto después de la hora de salida programada (incluye el regreso al taller), en minutos exactos. Clic en una checada para corregirla o anularla (pide motivo; la original queda tachada, no se borra). ⚠ = checó lejos del taller o sin GPS. en azul = corregida por usted, con su motivo.</p>
    ${tarjetas}`;
}
function opcionesChecada(id){
  const c = (state.chkChecadas||[]).find(x=>x.id===id); if(!c) return;
  const t = state.data.trabajadores.find(x=>x.id===c.trabajador_id);
  const fecha = toISODate(new Date(c.momento));
  const info = [];
  if(c.fuera_de_rango) info.push(c.distancia_m!=null ? `Checó a <strong>${c.distancia_m} m</strong> del taller.` : 'Checó <strong>sin ubicación GPS</strong>.');
  if(c.lat!=null) info.push(`<a href="https://www.google.com/maps?q=${c.lat},${c.lng}" target="_blank" rel="noopener">Ver en el mapa dónde checó</a>`);
  if(c.origen==='correccion') info.push('Agregada/corregida por '+escHtml(c.registrado_por||'')+'. Motivo: '+escHtml(c.motivo||'—'));
  if(c.anulada) info.push('<span style="color:var(--danger);">Anulada.</span> Motivo: '+escHtml(c.anulada_motivo||'—'));
  info.push('Guardada en el servidor: '+new Date(c.registrado_en).toLocaleString('es-MX'));
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">${escHtml(t?t.nombre:'')} — ${TIPO_CHECADA[c.tipo]||c.tipo} ${hora12(c.momento)}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(fecha)}</p>
    <div style="font-size:13px; color:var(--text2); display:flex; flex-direction:column; gap:4px; margin-bottom:14px;">${info.map(x=>'<div>'+x+'</div>').join('')}</div>
    ${c.anulada ? '' : `
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div><span class="label">Tipo</span><select id="cc-tipo">${OPC_TIPOS(c.tipo)}</select></div>
      <div><span class="label">Hora correcta</span><input id="cc-hora" type="time" value="${hhmmLocal(c.momento)}"></div>
      <div style="grid-column:1/-1;"><span class="label">Motivo (obligatorio)</span><input id="cc-motivo" placeholder="ej. olvidó checar, se le acabó la pila"></div>
    </div>
    <div style="display:flex; gap:8px; margin-top:14px; flex-wrap:wrap;">
      <button class="btn" onclick="guardarCorreccion(${c.id}, '${c.trabajador_id}', '${fecha}')">Guardar corrección</button>
      <button class="btn-ghost" style="border-color:var(--danger); color:var(--danger);" onclick="anularChecada(${c.id})">Anular</button>
    </div>`}
    <div style="display:flex; justify-content:flex-end; margin-top:12px;"><button class="btn-ghost" onclick="closeModal()">Cerrar</button></div>
  `);
}
function agregarChecada(trabajadorId, fecha){
  const t = state.data.trabajadores.find(x=>x.id===trabajadorId);
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Agregar checada — ${escHtml(t?t.nombre:'')}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(fecha)}</p>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div><span class="label">Tipo</span><select id="cc-tipo">${OPC_TIPOS('salida')}</select></div>
      <div><span class="label">Hora</span><input id="cc-hora" type="time"></div>
      <div style="grid-column:1/-1;"><span class="label">Motivo (obligatorio)</span><input id="cc-motivo" placeholder="ej. olvidó checar su salida"></div>
    </div>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:14px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarCorreccion(null, '${trabajadorId}', '${fecha}')">Agregar</button>
    </div>
  `);
}
async function guardarCorreccion(checadaId, trabajadorId, fecha){
  const tipo = document.getElementById('cc-tipo').value;
  const hora = document.getElementById('cc-hora').value;
  const motivo = document.getElementById('cc-motivo').value.trim();
  if(!hora){ showToast('Escribe la hora.', true); return; }
  if(!motivo){ showToast('Escribe el motivo. Queda en el registro.', true); return; }
  if(new Date(fecha+'T'+hora+':00').getTime() > Date.now() + 60000){ showToast('No se puede registrar una hora que todavía no pasa.', true); return; }
  try{
    const r = await rpc('gr_admin_corregir_checada', { p_checada_id: checadaId, p_trabajador_id: trabajadorId, p_tipo: tipo, p_momento: new Date(fecha+'T'+hora+':00').toISOString(), p_motivo: motivo });
    if(!r.ok) throw new Error(r.error);
  }catch(e){ errorNube(e); return; }
  closeModal(); showToast('Guardado.');
  await refrescarDeNube(true);
}
function anularChecada(checadaId){
  const motivo = (document.getElementById('cc-motivo').value||'').trim();
  if(!motivo){ showToast('Escribe el motivo antes de anular.', true); return; }
  showConfirm('¿Anular esta checada? Quedará tachada en el registro, no se borra.', async ()=>{
    try{
      const r = await rpc('gr_admin_corregir_checada', { p_checada_id: checadaId, p_trabajador_id: null, p_tipo: null, p_momento: null, p_motivo: motivo });
      if(!r.ok) throw new Error(r.error);
    }catch(e){ errorNube(e); return; }
    closeModal(); showToast('Checada anulada.');
    await refrescarDeNube(true);
  }, 'Anular');
}
async function diaAutomatico(trabajadorId, fecha){
  showConfirm('Este día fue capturado o editado a mano. ¿Volver a calcularlo con las checadas? Se reemplazará lo capturado a mano.', async ()=>{
    try{ const r = await rpc('gr_admin_dia_automatico', { p_trabajador_id: trabajadorId, p_fecha: fecha }); if(!r.ok) throw new Error(r.error); }
    catch(e){ errorNube(e); return; }
    await refrescarDeNube(true);
  }, 'Recalcular');
}

// ---------- Bitácora (quién cambió qué) ----------
async function abrirBitacora(){
  showModal('<p style="color:var(--text2); margin:0;">Cargando…</p>', true);
  let filas;
  try{ filas = (await sb('/rest/v1/gr_bitacora?select=momento,usuario,tabla,accion,antes,despues&order=id.desc&limit=200')).datos || []; }
  catch(e){ closeModal(); errorNube(e); return; }
  const nombres = { gr_trabajadores:'Trabajador', gr_asistencia:'Día', gr_movimientos:'Bono/descuento', gr_prestamos:'Préstamo', gr_abonos:'Abono', gr_checadas:'Checada', gr_conceptos:'Concepto', gr_incidencias:'Incidencia', gr_config:'Configuración' };
  const acc = { insert:'agregó', update:'cambió', delete:'borró' };
  const nomTrab = id=>{ const t = state.data.trabajadores.find(x=>x.id===id); return t ? t.nombre.split(' ')[0] : ''; };
  const html = filas.map(f=>{
    const d = f.despues || f.antes || {};
    let det = '';
    if(f.tabla==='gr_asistencia') det = `${nomTrab(d.trabajador_id)} ${d.fecha||''} ${d.hora_entrada||''}${d.hora_salida?'–'+d.hora_salida:''}`;
    else if(f.tabla==='gr_checadas') det = `${nomTrab(d.trabajador_id)} ${d.tipo||''} ${d.momento?new Date(d.momento).toLocaleString('es-MX'):''}${d.anulada?' (anulada)':''}`;
    else if(f.tabla==='gr_trabajadores') det = d.nombre || '';
    else if(f.tabla==='gr_movimientos' || f.tabla==='gr_abonos' || f.tabla==='gr_prestamos') det = `${nomTrab(d.trabajador_id)} ${d.fecha||''} ${fmt(d.monto)}`;
    else if(f.tabla==='gr_config') det = d.clave || '';
    else det = d.nombre || '';
    return `<tr><td style="white-space:nowrap;">${new Date(f.momento).toLocaleString('es-MX')}</td><td>${escHtml(f.usuario||'')}</td><td>${acc[f.accion]||f.accion} ${nombres[f.tabla]||f.tabla}</td><td>${escHtml(det)}</td></tr>`;
  }).join('');
  showModal(`
    <p style="font-weight:600; font-size:17px; margin:0 0 4px;">Bitácora de cambios</p>
    <p style="font-size:12px; color:var(--text3); margin:0 0 12px;">Últimos 200 movimientos. Sirve como evidencia del registro electrónico de jornada.</p>
    <div style="overflow-x:auto;"><table class="tabla-checadas" style="width:100%; border-collapse:collapse; font-size:13px;">
      <thead><tr><th>Fecha</th><th>Quién</th><th>Qué</th><th>Detalle</th></tr></thead><tbody>${html || '<tr><td colspan="4">Sin movimientos.</td></tr>'}</tbody></table></div>
  `, true);
}

// ---------- Pestaña "Hoy": las horas llegan solas del checador ----------
function renderHoy(){
  if(!state.horariosCargados) setTimeout(cargarHorarios, 0);
  if(!state.inicioCargado) setTimeout(cargarDatosInicio, 0);
  const fecha = fechaRegistro();
  const hoy = toISODate(new Date());
  const desc = descansoDe(fecha);
  const nombreDia = new Date(fecha+'T00:00:00').toLocaleDateString('es-MX', {weekday:'long'});
  const visibles = state.data.trabajadores.filter(t => activoEnFecha(t, fecha) || state.data.asistencia.some(a=>a.trabajadorId===t.id && a.fecha===fecha));
  let presentes = 0, sinRegistro = 0, conIncidencia = 0;
  const filas = visibles.map(t=>{
    const r = state.data.asistencia.find(a=>a.trabajadorId===t.id && a.fecha===fecha);
    const acciones = '';
    let color, estado, botones = '';
    if(r && r.tipo==='trabajado'){
      presentes++;
      const ent = r.horaEntrada ? horaBonita(r.horaEntrada) : '--';
      if(r.horaSalida){
        color = 'var(--success)';
        estado = `<span style="color:var(--success);">✓ Entrada ${ent} · Salida ${horaBonita(r.horaSalida)}</span> <span style="color:var(--text2);">· ${hmm(horasDia(r))} h trabajadas</span>`;
      } else if(fecha===hoy && enComida(t.id, fecha)){
        color = '#2dd4bf';
        estado = `<span style="color:#2dd4bf;">🍽 En comida desde ${hora12(enComida(t.id, fecha).momento)}</span> <span style="color:var(--text3);">· entró ${ent}</span>`;
      } else if(fecha===hoy){
        color = 'var(--success)';
        estado = `<span style="color:var(--success);">● En el taller desde ${ent}</span>`;
      } else {
        color = 'var(--danger)';
        estado = `<span style="color:var(--danger);">Entrada ${ent} · <strong>no checó salida</strong></span>`;
      }
      if(r.origen==='manual') estado += ` <span style="color:var(--text3);">(a mano)</span>`;
      estado += lineasMarcasDia(t.id, fecha, r);
      botones = `<div style="display:flex; gap:6px; flex-wrap:wrap;"><button class="btn-sm" onclick="abrirMarcasDia('${t.id}','${fecha}')">Permiso / consulta</button><button class="btn-sm" onclick="verChecadasDe('${fecha}')">Checadas ›</button></div>`;
    } else if(r){
      conIncidencia++;
      color = esFaltaDia(r) ? 'var(--danger)' : 'var(--amber)';
      estado = `<span style="color:${esFaltaDia(r) ? 'var(--danger)' : 'var(--amber)'}; font-weight:700;">${etiquetaTipoDia(r)}</span>`;
      botones = `<button class="btn-sm" onclick="editarIncidenciaDia('${r.id}')">Cambiar</button>`;
    } else if(desc || (t.fechaIngreso && fecha < t.fechaIngreso)){
      color = desc ? 'var(--success)' : 'var(--line)';
      estado = leyendaSinRegistro(t, fecha, hoy) || `<span style="color:var(--text3);">—</span>`;
    } else {
      sinRegistro++;
      color = fecha < hoy ? 'var(--danger)' : 'var(--line)';
      estado = fecha > hoy ? `<span style="color:var(--text3);">—</span>`
             : fecha===hoy ? `<span style="color:var(--text3);">Todavía no checa</span>`
             : `<span style="color:var(--danger); font-weight:700;">Falta</span>`;
      const cq = consultaDia(t.id, fecha);
      if(cq){ estado = `<span style="color:#c084fc; font-weight:700;">Consulta IMSS ${cq.constancia ? 'con constancia' : 'sin constancia'}</span>`; color = '#c084fc'; }
      botones = `<div style="display:flex; gap:6px; flex-wrap:wrap;"><button class="btn-sm" onclick="marcarIncidenciaDia('${t.id}','${fecha}')">Marcar falta / vacaciones…</button><button class="btn-sm" onclick="abrirMarcasDia('${t.id}','${fecha}')">Consulta IMSS…</button></div>`;
    }
    return `
      <div class="card" style="margin-bottom:10px; padding:12px 14px; border-left:4px solid ${color};">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <span style="display:flex; align-items:center; gap:10px; font-size:17px; font-weight:600;">${avatar(t.nombre, 38, t.foto)}${escHtml(t.nombre)}${badgeBaja(t)}</span>
          <div style="display:flex; gap:6px;">${acciones}</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:6px; font-size:14px; flex-wrap:wrap;">
          <span>${estado}</span>${botones}
        </div>
      </div>`;
  }).join('');
  return `
    <div class="card" style="margin-bottom:14px; padding:12px;">
      <div style="display:flex; align-items:center; gap:8px;">
        <button class="btn-ghost" style="padding:8px 14px; font-size:18px; line-height:1;" onclick="moverDiaRapido(-1)" aria-label="Día anterior">‹</button>
        <div style="flex:1; text-align:center;">
          <input type="date" value="${fecha}" onchange="cambiarFechaRapido(this.value)" style="text-align:center;">
          <div style="font-size:13px; color:var(--text2); margin-top:4px; text-transform:capitalize;">${nombreDia}${fecha===hoy?' · hoy':''}</div>
        </div>
        <button class="btn-ghost" style="padding:8px 14px; font-size:18px; line-height:1;" onclick="moverDiaRapido(1)" aria-label="Día siguiente">›</button>
      </div>
    </div>
    ${desc ? `<div class="card" style="text-align:center; color:var(--success); font-weight:700; padding:14px; margin-bottom:12px;">${desc.tipo==='domingo' ? 'Domingo: día de descanso' : escHtml(desc.texto)}<div style="font-weight:400; font-size:12px; color:var(--text2); margin-top:4px;">Si alguien checa, se registra como ${desc.tipo==='domingo' ? 'domingo' : 'festivo'} trabajado.</div></div>` : ''}${`
      <div style="display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap; align-items:center;">
        <span class="badge" style="color:var(--success);">${presentes} con checada</span>
        ${conIncidencia ? `<span class="badge" style="color:var(--amber);">${conIncidencia} con incidencia</span>` : ''}
        ${sinRegistro ? `<span class="badge" style="color:${fecha<hoy?'var(--danger)':'var(--text3)'};">${sinRegistro} sin registro</span>` : ''}
      </div>
      <p style="font-size:13px; color:var(--text2); margin:0 0 12px;">Las entradas y salidas llegan solas de la app de los trabajadores. Aquí solo marca faltas, vacaciones o permisos. El bono de puntualidad y asistencia se calcula solo en Reportes.</p>
      ${filas || `<div class="card" style="text-align:center; color:var(--text3); padding:16px;">No hay trabajadores activos en esta fecha.</div>`}
    `}
  `;
}
function horaBonita(hhmm){
  const [h,m] = String(hhmm).split(':').map(Number);
  const d = new Date(); d.setHours(h, m||0, 0, 0);
  return d.toLocaleTimeString('es-MX',{hour:'numeric', minute:'2-digit'});
}
function marcarIncidenciaDia(trabajadorId, fecha){
  const t = state.data.trabajadores.find(x=>x.id===trabajadorId);
  const opciones = state.data.incidencias.map(i=>`<option value="${i.id}">${escHtml(i.nombre)}${i.pagable?' (se paga)':' (no se paga)'}</option>`).join('');
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">${escHtml(t.nombre)}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(fecha)}</p>
    <span class="label">¿Qué pasó este día?</span>
    <select id="mi-inc">${opciones}</select>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarIncidenciaDia('${trabajadorId}','${fecha}')">Guardar</button>
    </div>
  `);
}
function guardarIncidenciaDia(trabajadorId, fecha){
  const incId = document.getElementById('mi-inc').value;
  if(state.data.asistencia.some(a=>a.trabajadorId===trabajadorId && a.fecha===fecha)){ showToast('Ese día ya tiene registro.', true); closeModal(); render(); return; }
  state.data.asistencia.push({ id: uid(), trabajadorId, fecha, tipo:'incidencia', horaEntrada:null, horaSalida:null, horasExtra:0, incidenciaId: incId, origen:'manual' });
  saveData(); closeModal(); render();
  const inc = state.data.incidencias.find(i=>i.id===incId);
  showToast('Guardado: '+(inc?inc.nombre:'incidencia')+'.');
}


// ---------- Hora de entrada por día (la avisa el patrón el día anterior) ----------
function horaEntradaDia(fecha){
  if(state.horarios && state.horarios[fecha]) return state.horarios[fecha];
  return cfgVal('hora_entrada', '09:00');
}
// Domingos y festivos oficiales son descanso, salvo que el patrón haya puesto hora de entrada ese día (gr_horarios)
function descansoDe(fecha){
  if(!fecha || (state.horarios && state.horarios[fecha])) return null;
  const f = festivoDe(fecha);
  if(f) return { tipo:'festivo', nombre:f, texto:'Descanso obligatorio · ' + f };
  if(esDomingo(fecha)) return { tipo:'domingo', nombre:'domingo', texto:'Descanso' };
  return null;
}
// Leyenda de un día sin checadas ni incidencia (solo se muestra, no se guarda nada)
function leyendaSinRegistro(t, fecha, hoy){
  if((t.fechaIngreso && fecha < t.fechaIngreso) || (t.fechaBaja && fecha > t.fechaBaja)) return '';
  const d = descansoDe(fecha);
  if(d) return `<span style="color:var(--success); font-weight:700;">${escHtml(d.texto)}</span>`;
  const cq = consultaDia(t.id, fecha);
  if(cq) return `<span style="color:#c084fc; font-weight:700;">Consulta IMSS ${cq.constancia ? 'con constancia (se paga)' : 'sin constancia (no se paga)'}</span>`;
  if(fecha < hoy) return `<span style="color:var(--danger); font-weight:700;">Falta</span>`;
  return '';
}
async function cargarHorarios(){
  const d = new Date(); d.setDate(d.getDate()-60);
  try{
    const filas = await traerTabla('gr_horarios', '&fecha=gte.'+toISODate(d), 'fecha');
    state.horarios = {}; filas.forEach(f=> state.horarios[f.fecha] = f.hora_entrada);
  }catch(e){ state.horarios = state.horarios || {}; }
  state.horariosCargados = true;
  render();
}
function siguienteDiaLaboral(){
  const d = new Date(); d.setDate(d.getDate()+1);
  for(let i=0; i<10 && descansoDe(toISODate(d)); i++) d.setDate(d.getDate()+1);
  return toISODate(d);
}
function abrirHoraEntradaDia(fecha){
  const dsc = descansoDe(fecha);
  if(dsc){ showToast(dsc.tipo==='domingo' ? 'El domingo es descanso.' : 'Es descanso obligatorio: ' + dsc.nombre + '.'); return; }
  const opciones = ['06:00','06:30','07:00','07:30','08:00','08:30','09:00','09:30','10:00'];
  const actual = horaEntradaDia(fecha);
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Hora de entrada</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(fecha)}</p>
    <div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px;">
      ${opciones.map(h=>`<button class="btn-sm" style="padding:10px 12px; ${h===actual?'background:var(--amber); border-color:var(--amber); color:#fff;':''}" onclick="document.getElementById('he-hora').value='${h}'; guardarHoraEntradaDia('${fecha}')">${horaBonita(h)}</button>`).join('')}
    </div>
    <span class="label">Otra hora</span>
    <input id="he-hora" type="time" value="${actual}">
    <p style="font-size:12px; color:var(--text3); margin:8px 0 0;">${fecha===toISODate(new Date()) ? 'Si cambia la hora de hoy (por ejemplo, porque cancelaron un servicio), sus trabajadores la ven al abrir su app y los retardos se calculan con la nueva hora.' : 'Sus trabajadores la ven en su app ("Mañana entras a las…") y se usa para marcar retardos.'}</p>
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px; flex-wrap:wrap;">
      ${state.horarios && state.horarios[fecha] ? `<button class="btn-ghost" onclick="quitarHoraEntradaDia('${fecha}')">Usar la normal</button>` : ''}
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarHoraEntradaDia('${fecha}')">Guardar</button>
    </div>`);
}
async function guardarHoraEntradaDia(fecha){
  const h = document.getElementById('he-hora').value;
  if(!h){ showToast('Elige la hora.', true); return; }
  try{ await sb('/rest/v1/gr_horarios?on_conflict=fecha', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' }, body:[{ fecha, hora_entrada:h }] }); }
  catch(e){ errorNube(e); return; }
  state.horarios = state.horarios || {}; state.horarios[fecha] = h;
  closeModal(); render(); showToast('Entrada del '+fmtDateShort(fecha)+': '+horaBonita(h));
}
async function quitarHoraEntradaDia(fecha){
  try{ await sb('/rest/v1/gr_horarios?fecha=eq.'+fecha, { method:'DELETE', headers:{ 'Prefer':'return=minimal' } }); }
  catch(e){ errorNube(e); return; }
  if(state.horarios) delete state.horarios[fecha];
  closeModal(); render();
}
// Si el trabajador salió a comer y no ha regresado
function enComida(trabajadorId, fecha){
  const l = (state.chkRecientes||[]).filter(c=> c.trabajador_id===trabajadorId && !c.anulada && toISODate(new Date(c.momento))===fecha)
                                    .sort((a,b)=> a.momento.localeCompare(b.momento));
  const u = l[l.length-1];
  return u && u.tipo==='salida_comida' ? u : null;
}


// ---------- Sin captura manual de horas: las horas solo vienen del checador ----------
function verChecadasDe(fecha){
  closeModal();
  state.subAsis = 'checadas'; state.chkSemana = toISODate(mondayOf(fecha));
  setTab('asistencia');
}
// Reemplaza al "Editar" de la app anterior (Reportes, historial y Asistencia)
function abrirEditarAsistencia(id){
  const r = state.data.asistencia.find(a=>a.id===id); if(!r) return;
  if(r.tipo==='incidencia'){ editarIncidenciaDia(id); return; }
  const t = state.data.trabajadores.find(x=>x.id===r.trabajadorId);
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">${escHtml(t?t.nombre:'')}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(r.fecha)}</p>
    <p style="font-size:15px; margin:0 0 6px;">Entrada <strong>${r.horaEntrada ? horaBonita(r.horaEntrada) : '--'}</strong> · Salida <strong>${r.horaSalida ? horaBonita(r.horaSalida) : '--'}</strong></p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 14px;">${r.comidaMin ? r.comidaMin+' min de comida · ' : ''}${hmm(horasDia(r))} h trabajadas</p>
    <p style="font-size:13px; color:var(--text3); margin:0 0 14px;">Las horas salen de las checadas. Para cambiarlas, corrija la checada (queda el motivo en la bitácora).</p>
    <div style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn" onclick="verChecadasDe('${r.fecha}')">Ver / corregir checadas</button>
      <button class="btn-ghost" onclick="abrirBonosDia('${r.trabajadorId}','${r.fecha}')">Bonos y descuentos de este día</button>
      <button class="btn-ghost" onclick="closeModal()">Cerrar</button>
    </div>`);
}
function editarIncidenciaDia(id){
  const r = state.data.asistencia.find(a=>a.id===id); if(!r) return;
  const t = state.data.trabajadores.find(x=>x.id===r.trabajadorId);
  const opciones = state.data.incidencias.map(i=>`<option value="${i.id}" ${i.id===r.incidenciaId?'selected':''}>${escHtml(i.nombre)}${i.pagable?' (se paga)':' (no se paga)'}</option>`).join('');
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">${escHtml(t?t.nombre:'')}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 12px; text-transform:capitalize;">${fmtDateLong(r.fecha)}</p>
    <span class="label">Incidencia</span>
    <select id="ei-inc">${opciones}</select>
    <div style="display:flex; gap:8px; justify-content:space-between; margin-top:16px; flex-wrap:wrap;">
      <button class="btn-danger" style="padding:9px 12px;" onclick="quitarIncidenciaDia('${id}')">Quitar incidencia</button>
      <span style="display:flex; gap:8px;">
        <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
        <button class="btn" onclick="guardarCambioIncidencia('${id}')">Guardar</button>
      </span>
    </div>`);
}
function guardarCambioIncidencia(id){
  const r = state.data.asistencia.find(a=>a.id===id); if(!r) return;
  r.incidenciaId = document.getElementById('ei-inc').value;
  saveData(); closeModal(); render(); showToast('Incidencia cambiada.');
}
function quitarIncidenciaDia(id){
  showConfirm('¿Quitar la incidencia de este día? Si el trabajador checó, el día se volverá a llenar con sus checadas.', async ()=>{
    const r = state.data.asistencia.find(a=>a.id===id); if(!r) return;
    state.data.asistencia = state.data.asistencia.filter(a=>a.id!==id);
    saveData(); closeModal(); render(); showToast('Incidencia quitada.');
    if(!DEMO){ try{ await subirCambios(); await rpc('gr_admin_dia_automatico', { p_trabajador_id: r.trabajadorId, p_fecha: r.fecha }); await refrescarDeNube(true); }catch(e){} }
  }, 'Quitar');
}

// ---------- Bonos y descuentos de un día (sin registrar horas) ----------
function abrirBonosDia(trabajadorId, fecha){
  const t = state.data.trabajadores.find(x=>x.id===trabajadorId); if(!t) return;
  state.selTrabAsistencia = trabajadorId; state.bonosFecha = fecha;
  const movs = state.data.movimientos.filter(m=> m.trabajadorId===trabajadorId && m.fecha===fecha);
  const lista = movs.map(m=>{
    const c = state.data.conceptos.find(x=>x.id===m.conceptoId); const esBono = c && c.tipo==='bono';
    return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid var(--line); font-size:14px;">
      <span>${escHtml(c?c.nombre:'—')}</span>
      <span style="display:flex; align-items:center; gap:8px;"><strong style="color:${esBono?'var(--success)':'var(--danger)'};">${esBono?'+':'-'}${fmt(m.monto)}</strong>
      <button class="btn-danger" onclick="quitarBonoDia('${m.id}')">Quitar</button></span></div>`;
  }).join('');
  const form = formBonoDescuentoHTML().replace('onclick="agregarBDPendiente()"', 'onclick="agregarBonoDia()"').replace('onclick="mostrarFormBD(false)"', 'onclick="closeModal()"');
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Bonos y descuentos — ${escHtml(t.nombre)}</p>
    <div style="display:flex; align-items:center; gap:8px; margin:0 0 12px;">
      <span class="label" style="margin:0;">Fecha</span>
      <input type="date" value="${fecha}" style="max-width:180px;" onchange="if(this.value) abrirBonosDia('${trabajadorId}', this.value)">
    </div>
    ${lista || '<p style="font-size:13px; color:var(--text3); margin:0 0 10px;">Sin bonos ni descuentos este día.</p>'}
    <div style="height:10px;"></div>
    <div id="bd-lista"></div><button id="bd-abrir" style="display:none;"></button>
    <div id="bd-form">${form}</div>
  `);
  actualizarMontoPB();
}
function agregarBonoDia(){
  const conceptoId = document.getElementById('pb-concepto').value;
  const monto = parseFloat(document.getElementById('pb-monto').value);
  if(!conceptoId){ showToast('Crea un concepto primero en Conceptos.', true); return; }
  if(!monto){ showToast('Escribe el monto.', true); return; }
  state.data.movimientos.push({ id: uid(), trabajadorId: state.selTrabAsistencia, fecha: state.bonosFecha, conceptoId, monto });
  saveData(); render();
  const c = state.data.conceptos.find(x=>x.id===conceptoId);
  showToast((c?c.nombre:'Concepto')+' agregado.');
  abrirBonosDia(state.selTrabAsistencia, state.bonosFecha);
}
function quitarBonoDia(movId){
  eliminarMovimientoConAbono(movId);
  saveData(); render();
  abrirBonosDia(state.selTrabAsistencia, state.bonosFecha);
}

// ---------- Horas extra por SEMANA (desde el 30-nov-2026) ----------
// Jornada semanal por año (reforma de 40 horas); se puede cambiar en gr_config: jornada_AAAA
const JORNADA_POR_ANIO = { 2026:48, 2027:46, 2028:44, 2029:42, 2030:40 };
const EXTRAS_SEMANALES_DESDE = '2026-11-30';
// Jornada ordinaria por DÍA: lunes a viernes 8 h (9-6, 8-5 o 7-4 con 1 h de comida). Sábado según el año:
// 2026–2027: 9:00–14:00 (5 h) · 2028: 4 h · 2029: 2 h · 2030 en adelante: no se trabaja (ver RG.sabadoHoras).
function horasSabado(anio){ return RG.sabadoHoras(anio, cfgVal('sabado_horas_'+anio, null)); }
// ---------- Marcas del día que pone el patrón (gr_marcas_dia) ----------
function marcaDia(tid, fecha, tipo){ return (state.data.marcas||[]).find(m=> m.trabajadorId===tid && m.fecha===fecha && m.tipo===tipo) || null; }
function entradaAnticipada(tid, fecha){ return !!marcaDia(tid, fecha, 'entrada_anticipada'); }
function consultaDia(tid, fecha){ const m = marcaDia(tid, fecha, 'consulta_imss'); return m ? { constancia: !!m.constancia, nota: m.nota } : null; }
function esRetardo(a){
  if(!a || a.tipo!=='trabajado' || !a.horaEntrada || descansoDe(a.fecha)) return 0;
  if(consultaDia(a.trabajadorId, a.fecha) || entradaAnticipada(a.trabajadorId, a.fecha)) return 0;
  const hE = horaEntradaDia(a.fecha); if(!hE) return 0;
  const m = minutosHHMM(a.horaEntrada) - minutosHHMM(hE);
  return m > Number(cfgVal('tolerancia_min','15')) ? m : 0;
}
function comidaSinRegistrar(a){ return !!(a && a.tipo==='trabajado' && a.horaSalida && a.comidaMarcada===false && new Date(a.fecha+'T00:00:00').getDay()!==6 && !descansoDe(a.fecha) && a.comidaMin > 0); }
function jornadaDia(fecha){
  if(descansoDe(fecha)) return null;                      // domingos y festivos: descanso
  const d = new Date(fecha+'T00:00:00');
  return d.getDay()===6 ? horasSabado(d.getFullYear()) : 8;
}
// Minutos extra de un día: lo trabajado (sin la comida) que pasa de la jornada de ese día
function minExtraDia(a){
  if(!a || a.tipo!=='trabajado' || !a.horaSalida) return 0;
  const jd = jornadaDia(a.fecha); if(jd == null) return 0;
  if(!RG.usaReglaSalida(a.fecha)) return Math.max(0, Math.round(horasDia(a)*60) - jd*60);   // regla anterior (antes del 11-dic-2026)
  // Solo contra la hora de salida programada, con tolerancia de salida (RG.extraDia)
  return RG.extraDia({ entrada: minutosHHMM(a.horaEntrada), salida: minutosHHMM(a.horaSalida), horaEntrada: minutosHHMM(horaEntradaDia(a.fecha) || '09:00'),
    jornada: jd, sabado: new Date(a.fecha+'T00:00:00').getDay()===6, anticipada: entradaAnticipada(a.trabajadorId, a.fecha),
    tolerancia: Number(cfgVal('tolerancia_salida_min', String(RG.TOL_SALIDA))) });
}
function excesoComidaDia(a){ return a && a.tipo==='trabajado' ? RG.excesoComida(a.comidaMin, a.comidaMarcada===true, new Date(a.fecha+'T00:00:00').getDay()===6, a.fecha) : 0; }
function extraDia(a){ return minExtraDia(a) / 60; }   // minutos exactos
function jornadaSemanal(lunesISO){
  const j = new Date(lunesISO+'T00:00:00'); j.setDate(j.getDate()+3);   // el jueves define el año de la semana
  const anio = j.getFullYear();
  const cfg = cfgVal('jornada_'+anio, null);
  if(cfg) return Number(cfg);
  return JORNADA_POR_ANIO[anio] || (anio > 2030 ? 40 : 48);
}
function minutosHHMM(h){ if(!h) return null; const [a,b] = String(h).split(':').map(Number); return a*60 + (b||0); }
// Horas trabajadas de un día: de la entrada a la salida, menos la comida
function hmm(h){ const m = Math.round(Number(h||0)*60); return Math.floor(m/60) + ':' + String(m%60).padStart(2,'0'); }
function horasDia(a){
  if(!a || a.tipo!=='trabajado' || !a.horaEntrada || !a.horaSalida) return 0;
  // El tiempo cuenta desde la hora de entrada del día: llegar antes no suma horas
  // (salvo entrada anticipada autorizada por el patrón: ese día cuenta desde la checada)
  const ini = (a.fecha && !descansoDe(a.fecha) && !entradaAnticipada(a.trabajadorId, a.fecha)) ? Math.max(minutosHHMM(a.horaEntrada), minutosHHMM(horaEntradaDia(a.fecha))) : minutosHHMM(a.horaEntrada);
  const span = minutosHHMM(a.horaSalida) - ini;
  if(span <= 0) return 0;
  // comida: la registrada; si no se registró, lunes a viernes se resta 1 h (gr_config.comida_min); el sábado es de corrido
  const sab = a.fecha && new Date(a.fecha+'T00:00:00').getDay()===6;
  const comida = (a.comidaMin!=null) ? RG.comidaEfectiva(a.comidaMin, a.comidaMarcada===true, sab, a.fecha) : (!sab && span > 360 ? Number(cfgVal('comida_min','60')) : 0);
  return Math.round((span - comida) / 60 * 100) / 100;
}
function esFaltaNombre(n){ return RG.cat(n)==='falta'; }   // solo la falta injustificada es falta
// Color de cada tipo de incidencia: rojo faltas · naranja sin goce/suspensión · azul vacaciones · morado incapacidades · amarillo con goce
function claseIncidencia(n){
  const s = String(n||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase();
  if(/SIN GOCE|JUSTIFICADA$|JUSTIFICADA\)|SUSPENSION/.test(s) && !/INJUSTIFICADA/.test(s)) return 'nar';
  if(/FALTA/.test(s)) return 'mal';
  if(/VACACION/.test(s)) return 'azul';
  if(/INCAPACIDAD/.test(s)) return 'mor';
  return 'inc';
}
const COLOR_INC = { mal:'#f87171', nar:'#fb923c', azul:'#60a5fa', mor:'#c084fc', inc:'#fbbf24' };

function esFaltaDia(a){ if(!a || a.tipo!=='incidencia') return false; const i = state.data.incidencias.find(x=> x.id===a.incidenciaId); return esFaltaNombre(i ? i.nombre : ''); }
function calculoSemanalGR(asis, lunesISO, forzar){
  if(!forzar && lunesISO < cfgVal('extras_semanales_desde', EXTRAS_SEMANALES_DESDE)) return null;
  const jornada = jornadaSemanal(lunesISO);
  // Horas que tocaban en la semana: suma de la jornada de cada día de lunes a sábado.
  // No cuentan los días de vacaciones, incapacidad o permiso ni los festivos de descanso. Las FALTAS sí cuentan.
  let jornadaEfectiva = 0, minExtra = 0; const diasExtra = [], largos = [];
  for(let i=0;i<6;i++){ const d = new Date(lunesISO+'T00:00:00'); d.setDate(d.getDate()+i); const f = toISODate(d);
    const a = asis.find(x=> x.fecha===f);
    if(a && horasDia(a) > 12) largos.push(f);                      // jornada + extra no puede pasar de 12 h (art. 68 LFT)
    const jd = jornadaDia(f); if(jd == null) continue;
    if(a && a.tipo==='incidencia' && !esFaltaDia(a)) continue;
    jornadaEfectiva += jd;
    const me = minExtraDia(a); minExtra += me; diasExtra.push({ fecha:f, min:me }); }
  asis.filter(a=> descansoDe(a.fecha) && horasDia(a) > 12).forEach(a=> largos.push(a.fecha));
  const rep = RG.repartirExtras(diasExtra, RG.anioSemana(lunesISO));
  const trabajadas = Math.round(asis.reduce((s,a)=> s + horasDia(a), 0) * 100) / 100;
  // Horas extra POR DÍA: lo que pasa de la jornada de cada día (la comida no cuenta como trabajo); se pagan los minutos exactos
  const extra = minExtra / 60;
  const faltan = Math.max(0, Math.round((jornadaEfectiva - trabajadas) * 2) / 2);
  return { jornada, jornadaEfectiva: Math.round(jornadaEfectiva*10)/10, trabajadas, extra,
           dobles: rep.dobles / 60, triples: rep.triples / 60, minExtra, faltan, porDia: rep.porDia, largos, excedeTriples: rep.excedeTriples, topeDobles: rep.tope };
}
// Texto de horas para cada día en recibos y tablas
function textoHorasDia(a, calc){
  if(a.tipo!=='trabajado') return '—';
  if(calc && calc.modoSemanal) return hmm(horasDia(a)) + ' h';
  return (a.horasExtra||0) + ' h';
}
function lineaExtras(calc){
  if(!calc.modoSemanal) return 'Horas extra doble ('+hmm(calc.horasExtra)+' h)';
  if(calc.horasTriples > 0) return 'Horas extra ('+hmm(calc.horasDobles)+' h dobles + '+hmm(calc.horasTriples)+' h triples)';
  return 'Horas extra doble ('+hmm(calc.horasExtra)+' h)';
}

// ---------- Marcas del día: entrada anticipada autorizada y consulta del IMSS ----------
function lineasMarcasDia(tid, fecha, a){
  const out = [];
  if(entradaAnticipada(tid, fecha)) out.push(`<div style="font-size:12.5px; color:#60a5fa; font-weight:700; margin-top:3px;">🕗 Entrada anticipada autorizada${(marcaDia(tid, fecha, 'entrada_anticipada').nota ? ': ' + escHtml(marcaDia(tid, fecha, 'entrada_anticipada').nota) : '')}</div>`);
  const cq = consultaDia(tid, fecha);
  if(cq && a) out.push(`<div style="font-size:12.5px; color:#c084fc; font-weight:700; margin-top:3px;">🏥 Consulta IMSS ${cq.constancia ? 'con constancia: se paga el día completo' : 'sin constancia: solo horas trabajadas'}</div>`);
  const exc = excesoComidaDia(a);
  if(exc) out.push(`<div style="font-size:12.5px; color:#f59e0b; font-weight:700; margin-top:3px;">🍽 Exceso de comida: ${a.comidaMin} min (${exc} min de más, para revisión)</div>`);
  if(comidaSinRegistrar(a)) out.push(`<div style="font-size:12.5px; color:#f59e0b; font-weight:700; margin-top:3px;">🍽 Comida sin registrar: se restó ${a.comidaMin} min</div>`);
  return out.join('');
}
function abrirMarcasDia(tid, fecha){
  const t = state.data.trabajadores.find(x=> x.id===tid); if(!t) return;
  const ea = marcaDia(tid, fecha, 'entrada_anticipada'), cq = marcaDia(tid, fecha, 'consulta_imss');
  const val = cq ? (cq.constancia ? 'con' : 'sin') : '';
  showModal(`
    <p style="font-weight:700; font-size:17px; margin:0 0 2px;">${escHtml(t.nombre)}</p>
    <p style="font-size:13px; color:var(--text2); margin:0 0 14px; text-transform:capitalize;">${fmtDateLong(fecha)}</p>
    <label style="display:flex; gap:10px; align-items:flex-start; font-size:14px; margin-bottom:14px;"><input type="checkbox" id="md-ea" ${ea ? 'checked' : ''} style="width:22px; height:22px; flex:none;">
      <span><b>Entrada anticipada autorizada</b><br><span style="font-size:12px; color:var(--text2);">Usted le pidió llegar antes (traslado, consulta). Ese día el tiempo cuenta desde su checada de entrada.</span></span></label>
    <span class="label">Consulta en el IMSS</span>
    <select id="md-cq">
      <option value="" ${val===''?'selected':''}>No fue a consulta</option>
      <option value="sin" ${val==='sin'?'selected':''}>Sin constancia todavía (solo horas trabajadas, pierde asistencia)</option>
      <option value="con" ${val==='con'?'selected':''}>Con constancia entregada (día completo pagado)</option>
    </select>
    <p style="font-size:12px; color:var(--text3); margin:6px 0 12px;">La constancia debe entregarla a más tardar el día hábil siguiente. Mientras no la entregue déjelo "sin constancia"; cuando la entregue, cámbielo aquí y guarde una copia en su expediente.</p>
    <span class="label">Nota (opcional)</span>
    <input id="md-nota" value="${escHtml((cq && cq.nota) || (ea && ea.nota) || '')}" placeholder="Ej. consulta UMF 61, traslado a Boca del Río">
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:16px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" onclick="guardarMarcasDia('${tid}','${fecha}')">Guardar</button>
    </div>`);
}
function guardarMarcasDia(tid, fecha){
  state.data.marcas = state.data.marcas || [];
  const nota = (document.getElementById('md-nota').value || '').trim() || null;
  const quiereEA = document.getElementById('md-ea').checked, cqv = document.getElementById('md-cq').value;
  const poner = (tipo, si, extra)=>{
    const i = state.data.marcas.findIndex(m=> m.trabajadorId===tid && m.fecha===fecha && m.tipo===tipo);
    if(!si){ if(i >= 0) state.data.marcas.splice(i, 1); return; }
    const obj = Object.assign({ trabajadorId:tid, fecha, tipo, constancia:false, nota }, extra || {});
    if(i >= 0) Object.assign(state.data.marcas[i], obj); else state.data.marcas.push(Object.assign({ id: uid() }, obj));
  };
  poner('entrada_anticipada', quiereEA);
  poner('consulta_imss', !!cqv, { constancia: cqv==='con' });
  saveData(); closeModal(); render(); showToast('Guardado.');
}
