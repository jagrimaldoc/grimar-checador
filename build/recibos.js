// ===================== Recibos de nómina timbrados (Aspel) =====================
// El patrón timbra en Aspel y sube aquí los XML y PDF. Se leen del XML (CFDI 4.0 + complemento de nómina 1.2).
// state.recibos: lista de gr_recibos (sin archivos); undefined = sin cargar
let recibosPorSubir = [];      // revisión antes de guardar

function normalizarTxt(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/\s+/g,' ').trim(); }
function num(v){ const n = parseFloat(v); return isNaN(n) ? 0 : n; }

function leerXMLNomina(txt){
  const doc = new DOMParser().parseFromString(txt, 'application/xml');
  if(doc.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un XML válido.');
  const q = n=> Array.from(doc.getElementsByTagNameNS('*', n));
  const comp = q('Comprobante')[0];
  const nom = q('Nomina')[0];
  if(!comp || !nom) throw new Error('No es un recibo de nómina (le falta el complemento de nómina).');
  const tfd = q('TimbreFiscalDigital')[0];
  if(!tfd || !tfd.getAttribute('UUID')) throw new Error('El recibo no está timbrado (no tiene folio fiscal).');
  const receptores = q('Receptor');
  const recCfdi = receptores.find(r=> !/nomina/i.test(r.namespaceURI||'')) || {};
  const recNom = receptores.find(r=> /nomina/i.test(r.namespaceURI||'')) || {};
  const at = (el, a)=> el && el.getAttribute ? (el.getAttribute(a) || '') : '';
  const percepciones = q('Percepcion').map(p=>({ tipo:at(p,'TipoPercepcion'), clave:at(p,'Clave'), concepto:at(p,'Concepto'), gravado:num(at(p,'ImporteGravado')), exento:num(at(p,'ImporteExento')) }));
  const deducciones = q('Deduccion').map(d=>({ tipo:at(d,'TipoDeduccion'), clave:at(d,'Clave'), concepto:at(d,'Concepto'), importe:num(at(d,'Importe')) }));
  const otros_pagos = q('OtroPago').map(o=>({ tipo:at(o,'TipoOtroPago'), clave:at(o,'Clave'), concepto:at(o,'Concepto'), importe:num(at(o,'Importe')) }));
  const suma = (l, f)=> Math.round(l.reduce((s,x)=> s + f(x), 0)*100)/100;
  const totPer = at(nom,'TotalPercepciones') !== '' ? num(at(nom,'TotalPercepciones')) : suma(percepciones, x=> x.gravado + x.exento);
  const totDed = at(nom,'TotalDeducciones') !== '' ? num(at(nom,'TotalDeducciones')) : suma(deducciones, x=> x.importe);
  const totOtros = at(nom,'TotalOtrosPagos') !== '' ? num(at(nom,'TotalOtrosPagos')) : suma(otros_pagos, x=> x.importe);
  return {
    uuid: at(tfd,'UUID').toUpperCase(),
    fecha_timbrado: at(tfd,'FechaTimbrado') || null,
    rfc: at(recCfdi,'Rfc').toUpperCase(), nombre: at(recCfdi,'Nombre'),
    curp: at(recNom,'Curp').toUpperCase(), nss: at(recNom,'NumSeguridadSocial'),
    fecha_pago: at(nom,'FechaPago') || null, periodo_inicio: at(nom,'FechaInicialPago') || null, periodo_fin: at(nom,'FechaFinalPago') || null,
    dias_pagados: num(at(nom,'NumDiasPagados')),
    percepciones: totPer, deducciones: totDed, otros_pagos: totOtros,
    isr: suma(deducciones.filter(d=>d.tipo==='002'), x=> x.importe),
    imss: suma(deducciones.filter(d=>d.tipo==='001'), x=> x.importe),
    neto: at(comp,'Total') !== '' ? num(at(comp,'Total')) : Math.round((totPer + totOtros - totDed)*100)/100,
    detalle: { percepciones, deducciones, otros_pagos }
  };
}

// A qué trabajador pertenece: RFC, luego CURP, luego nombre
function buscarTrabajadorRecibo(x){
  const ts = state.data.trabajadores;
  let t = x.rfc && ts.find(t=> normalizarTxt(t.rfc) === x.rfc);
  if(t) return { t, por:'rfc' };
  t = x.curp && ts.find(t=> normalizarTxt(t.curp) === x.curp);
  if(t) return { t, por:'curp' };
  const n = normalizarTxt(x.nombre);
  t = n && ts.find(t=> normalizarTxt(t.nombre) === n);
  if(!t && n) t = ts.find(t=> { const a = normalizarTxt(t.nombre).split(' '); return a.length >= 2 && a.every(p=> n.split(' ').includes(p)); });
  return t ? { t, por:'nombre' } : { t:null, por:null };
}

async function cargarRecibos(){
  try{ state.recibos = await traerTabla('gr_recibos', '', 'periodo_fin'); }catch(e){ state.recibos = state.recibos || []; errorNube(e); }
  if(state.tab==='cierre' || state.tab==='reportes') render();
}
function reciboDe(trabajadorId, lunesISO){
  const d = new Date(lunesISO+'T00:00:00'); d.setDate(d.getDate()+6); const dom = toISODate(d);
  return (state.recibos||[]).find(r=> r.trabajador_id===trabajadorId && !r.cancelado && (r.periodo_fin || r.fecha_pago) >= lunesISO && (r.periodo_fin || r.fecha_pago) <= dom)
      || (state.recibos||[]).find(r=> r.trabajador_id===trabajadorId && (r.periodo_fin || r.fecha_pago) >= lunesISO && (r.periodo_fin || r.fecha_pago) <= dom) || null;
}

// Tarjeta en Reportes (debajo de los recibos de la semana)
function seccionRecibosTimbrados(lunesISO, sabadoISO){
  if(state.recibos === undefined){ state.recibos = []; cargarRecibos(); }
  const dom = (()=>{ const d = new Date(lunesISO+'T00:00:00'); d.setDate(d.getDate()+6); return toISODate(d); })();
  const activos = state.data.trabajadores.filter(t=> !t.fechaBaja || t.fechaBaja >= lunesISO);
  const filas = activos.map(t=>{
    const r = reciboDe(t.id, lunesISO);
    if(!r) return `<div style="display:flex; justify-content:space-between; gap:8px; padding:8px 0; border-top:1px solid var(--line); font-size:13px;"><span>${escHtml(t.nombre)}</span><span style="color:var(--text3);">Sin timbrar</span></div>`;
    const c = calcularSemana(t.id, lunesISO, dom);
    const bruto = Math.round((c.sueldoBase + c.pagoHorasExtra + c.bonos)*100)/100;
    const timbrado = Math.round(Number(r.percepciones)*100)/100;
    const difiere = Math.abs(bruto - timbrado) > 1;
    return `<div style="padding:8px 0; border-top:1px solid var(--line); font-size:13px; cursor:pointer;" onclick="verReciboTimbrado('${r.id}')">
      <div style="display:flex; justify-content:space-between; gap:8px;"><strong>${escHtml(t.nombre)}</strong>
        <span style="color:${r.cancelado?'var(--danger)':'var(--success)'}; font-weight:600;">${r.cancelado?'Cancelado':'✓ Timbrado'} ›</span></div>
      <div style="display:flex; flex-wrap:wrap; gap:6px 14px; color:var(--text2); margin-top:4px;">
        <span>Percepciones ${fmt(r.percepciones)}</span><span>ISR −${fmt(r.isr)}</span><span>IMSS −${fmt(r.imss)}</span><span>Neto <strong style="color:var(--text);">${fmt(r.neto)}</strong></span>
      </div>
      ${difiere ? `<div style="color:#f59e0b; margin-top:4px;">⚠ Lo timbrado (${fmt(timbrado)}) no coincide con la prenómina del checador (${fmt(bruto)}).</div>` : ''}
    </div>`;
  }).join('');
  return `<div class="card" style="margin-bottom:16px;">
    <p style="font-weight:600; font-size:15px; margin:0 0 4px;">Recibos timbrados (Aspel)</p>
    <p style="font-size:12px; color:var(--text3); margin:0 0 8px;">Los trabajadores los ven en su app con sus retenciones y pueden descargar el PDF y el XML.</p>
    ${filas || '<p style="font-size:13px; color:var(--text3);">Sin trabajadores.</p>'}
    <button class="btn" style="width:100%; margin-top:10px;" onclick="document.getElementById('gr-recibos-input').click()">Subir recibos timbrados (XML y PDF)</button>
    <input id="gr-recibos-input" type="file" multiple accept=".xml,.pdf,application/xml,text/xml,application/pdf" style="display:none" onchange="leerArchivosRecibos(this.files); this.value='';">
  </div>`;
}

function leerArchivo(f, comoTexto){
  return new Promise((ok, mal)=>{ const r = new FileReader(); r.onload = ()=> ok(r.result); r.onerror = ()=> mal(r.error);
    if(comoTexto) r.readAsText(f, 'utf-8'); else r.readAsDataURL(f); });
}
const baseNombre = n=> String(n||'').replace(/\.[^.]+$/,'').toUpperCase();

async function leerArchivosRecibos(files){
  files = Array.from(files || []); if(!files.length) return;
  const xmls = files.filter(f=> /\.xml$/i.test(f.name) || /xml/.test(f.type));
  const pdfs = files.filter(f=> /\.pdf$/i.test(f.name) || f.type==='application/pdf');
  const errores = []; const lista = [];
  for(const f of xmls){
    try{
      const x = leerXMLNomina(await leerArchivo(f, true)); x.xml = await leerArchivo(f, true); x.archivo = f.name;
      const m = buscarTrabajadorRecibo(x); x.trabajadorId = m.t ? m.t.id : ''; x.por = m.por;
      const ya = (state.recibos||[]).find(r=> r.uuid === x.uuid); x.yaExiste = !!ya; x.id = ya ? ya.id : uid();
      lista.push(x);
    }catch(e){ errores.push(f.name + ': ' + e.message); }
  }
  // PDF: mismo nombre que el XML, o que contenga el folio fiscal o el RFC
  const sobrantes = [];
  for(const f of pdfs){
    const b = baseNombre(f.name);
    const x = lista.find(x=> !x.pdfFile && (baseNombre(x.archivo) === b || b.includes(x.uuid) || (x.rfc && b.includes(x.rfc))));
    if(x) x.pdfFile = f; else sobrantes.push(f);
  }
  const sinPdf = lista.filter(x=> !x.pdfFile);
  if(sobrantes.length === 1 && sinPdf.length === 1){ sinPdf[0].pdfFile = sobrantes.pop(); }
  recibosPorSubir = lista; recibosPorSubir.sobrantes = sobrantes;
  if(!lista.length){ showToast(errores[0] || 'Selecciona los archivos XML de los recibos.', true); return; }
  pintarRevisionRecibos(errores);
}

function pintarRevisionRecibos(errores){
  const L = recibosPorSubir, sob = L.sobrantes || [];
  const opcT = sel=> '<option value="">— Elegir trabajador —</option>' + state.data.trabajadores.map(t=> `<option value="${t.id}" ${t.id===sel?'selected':''}>${escHtml(t.nombre)}</option>`).join('');
  const opcPdf = (i)=> `<option value="">Sin PDF</option>` + sob.map((f,j)=> `<option value="${j}">${escHtml(f.name)}</option>`).join('');
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 4px;">Revisar recibos (${L.length})</p>
    <p style="font-size:12px; color:var(--text3); margin:0 0 10px;">Datos leídos del XML timbrado. Revisa que cada uno esté con el trabajador correcto.</p>
    ${(errores||[]).length ? `<div style="color:var(--danger); font-size:12px; margin-bottom:8px;">${errores.map(escHtml).join('<br>')}</div>` : ''}
    ${L.map((x,i)=>`<div style="border:1px solid var(--line); border-radius:10px; padding:10px; margin-bottom:8px; font-size:13px;">
      <div style="font-weight:600;">${escHtml(x.nombre || x.rfc)}${x.yaExiste ? ' <span style="color:#f59e0b; font-weight:400;">(ya estaba; se actualiza)</span>' : ''}</div>
      <div style="color:var(--text3);">RFC ${escHtml(x.rfc)} · ${x.periodo_inicio ? fmtDateShort(x.periodo_inicio)+' — '+fmtDateShort(x.periodo_fin) : 'sin periodo'} · pago ${x.fecha_pago ? fmtDateShort(x.fecha_pago) : '—'}</div>
      <div style="display:flex; flex-wrap:wrap; gap:4px 12px; margin:4px 0;">
        <span>Percepciones ${fmt(x.percepciones)}</span>${x.otros_pagos ? `<span>Otros pagos +${fmt(x.otros_pagos)}</span>` : ''}<span>ISR −${fmt(x.isr)}</span><span>IMSS −${fmt(x.imss)}</span><span>Neto <strong>${fmt(x.neto)}</strong></span>
      </div>
      <select onchange="recibosPorSubir[${i}].trabajadorId=this.value" style="width:100%; margin-top:4px;">${opcT(x.trabajadorId)}</select>
      ${x.por==='nombre' ? `<div style="font-size:12px; color:var(--text3); margin-top:4px;">Reconocido por el nombre: se guardará su RFC, CURP y NSS en su ficha.</div>` : ''}
      <div style="margin-top:6px;">${x.pdfFile ? `📄 ${escHtml(x.pdfFile.name)}` : (sob.length ? `<select onchange="recibosPorSubir[${i}].pdfIdx=this.value" style="width:100%;">${opcPdf(i)}</select>` : '<span style="color:var(--text3);">Sin PDF (puedes subirlo después junto con su XML)</span>')}</div>
    </div>`).join('')}
    <div style="display:flex; gap:8px; justify-content:flex-end; margin-top:10px;">
      <button class="btn-ghost" onclick="closeModal()">Cancelar</button>
      <button class="btn" id="btn-guardar-recibos" onclick="guardarRecibosTimbrados()">Guardar recibos</button>
    </div>`);
}

async function guardarRecibosTimbrados(){
  const L = recibosPorSubir, sob = L.sobrantes || [];
  if(L.some(x=> !x.trabajadorId)){ showToast('Elige el trabajador de cada recibo.', true); return; }
  const btn = document.getElementById('btn-guardar-recibos'); if(btn){ btn.disabled = true; btn.textContent = 'Guardando…'; }
  try{
    // Datos fiscales en la ficha del trabajador (si no los tenía)
    let cambio = false;
    L.forEach(x=>{ const t = state.data.trabajadores.find(t=> t.id===x.trabajadorId); if(!t) return;
      if(x.rfc && !t.rfc){ t.rfc = x.rfc; cambio = true; } if(x.curp && !t.curp){ t.curp = x.curp; cambio = true; } if(x.nss && !t.nss){ t.nss = x.nss; cambio = true; } });
    if(cambio){ saveData(); if(!DEMO) await subirCambios(); }
    for(const x of L){
      let pdf = null; const f = x.pdfFile || (x.pdfIdx !== undefined && x.pdfIdx !== '' ? sob[Number(x.pdfIdx)] : null);
      if(f){ const u = await leerArchivo(f, false); pdf = String(u).split(',')[1] || null; }
      const fila = { id:x.id, trabajador_id:x.trabajadorId, uuid:x.uuid, fecha_pago:x.fecha_pago, periodo_inicio:x.periodo_inicio, periodo_fin:x.periodo_fin,
        dias_pagados:x.dias_pagados, percepciones:x.percepciones, otros_pagos:x.otros_pagos, deducciones:x.deducciones, isr:x.isr, imss:x.imss, neto:x.neto,
        detalle:x.detalle, fecha_timbrado:x.fecha_timbrado, cancelado:false, tiene_pdf: !!pdf || !!(x.yaExiste && ((state.recibos||[]).find(r=>r.id===x.id)||{}).tiene_pdf), actualizado:new Date().toISOString() };
      await sb('/rest/v1/gr_recibos?on_conflict=id', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' }, body:[fila] });
      const arch = { recibo_id:x.id, xml:x.xml }; if(pdf) arch.pdf = pdf;
      await sb('/rest/v1/gr_recibos_archivos?on_conflict=recibo_id', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' }, body:[arch] });
    }
  }catch(e){ errorNube(e); if(btn){ btn.disabled = false; btn.textContent = 'Guardar recibos'; } return; }
  closeModal(); showToast(L.length + (L.length===1 ? ' recibo guardado.' : ' recibos guardados.'));
  await cargarRecibos();
}

function verReciboTimbrado(id){
  const r = (state.recibos||[]).find(x=> x.id===id); if(!r) return;
  const t = state.data.trabajadores.find(t=> t.id===r.trabajador_id) || {};
  const d = r.detalle || {};
  const fila = (n, m, c)=> `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 0; ${c||''}"><span>${escHtml(n)}</span><strong>${m}</strong></div>`;
  showModal(`
    <p style="font-weight:600; font-size:16px; margin:0 0 2px;">${escHtml(t.nombre||'')}</p>
    <p style="font-size:12px; color:var(--text3); margin:0 0 10px;">${r.periodo_inicio ? fmtDateShort(r.periodo_inicio)+' — '+fmtDateShort(r.periodo_fin) : ''} · pago ${r.fecha_pago ? fmtDateShort(r.fecha_pago) : '—'}${r.cancelado ? ' · <span style="color:var(--danger);">CANCELADO</span>' : ''}</p>
    <div style="font-size:13px;">
      ${(d.percepciones||[]).map(p=> fila(p.concepto + (p.exento ? ` (exento ${fmt(p.exento)})` : ''), fmt(p.gravado + p.exento))).join('')}
      ${(d.otros_pagos||[]).map(p=> fila(p.concepto, '+'+fmt(p.importe))).join('')}
      ${(d.deducciones||[]).map(p=> fila(p.concepto, '−'+fmt(p.importe), 'color:var(--danger);')).join('')}
      <div style="border-top:1px solid var(--line); margin-top:6px; padding-top:6px;">${fila('Neto', fmt(r.neto), 'font-size:15px;')}</div>
      <p style="font-size:11px; color:var(--text3); word-break:break-all;">Folio fiscal: ${escHtml(r.uuid)}</p>
    </div>
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
      ${r.tiene_pdf ? `<button class="btn-ghost" style="flex:1;" onclick="descargarArchivoRecibo('${r.id}','pdf')">Ver PDF</button>` : ''}
      <button class="btn-ghost" style="flex:1;" onclick="descargarArchivoRecibo('${r.id}','xml')">Descargar XML</button>
    </div>
    <div style="display:flex; gap:8px; justify-content:space-between; margin-top:14px;">
      <button class="btn-danger" onclick="marcarReciboCancelado('${r.id}', ${!r.cancelado})">${r.cancelado ? 'Quitar marca de cancelado' : 'Marcar como cancelado'}</button>
      <button class="btn-ghost" onclick="closeModal()">Cerrar</button>
    </div>`);
}

async function descargarArchivoRecibo(id, tipo){
  const r = (state.recibos||[]).find(x=> x.id===id); if(!r) return;
  let filas; try{ filas = (await sb('/rest/v1/gr_recibos_archivos?order=recibo_id&select=' + tipo + '&recibo_id=eq.' + encodeURIComponent(id))).datos; }catch(e){ errorNube(e); return; }
  const v = filas && filas[0] && filas[0][tipo]; if(!v){ showToast('Ese archivo no está guardado.', true); return; }
  let blob;
  if(tipo==='pdf'){ const b = atob(v); const a = new Uint8Array(b.length); for(let i=0;i<b.length;i++) a[i] = b.charCodeAt(i); blob = new Blob([a], { type:'application/pdf' }); }
  else blob = new Blob([v], { type:'application/xml' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = 'recibo-' + r.uuid + '.' + tipo; if(tipo==='pdf') a.target = '_blank';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=> URL.revokeObjectURL(url), 60000);
}

function marcarReciboCancelado(id, cancelar){
  const r = (state.recibos||[]).find(x=> x.id===id); if(!r) return;
  showConfirm(cancelar ? '¿Marcar este recibo como cancelado? Hazlo solo si ya lo cancelaste en Aspel. El trabajador lo verá como cancelado.' : '¿Quitar la marca de cancelado?', async ()=>{
    const fila = Object.assign({}, r, { cancelado: cancelar, actualizado: new Date().toISOString() });
    try{ await sb('/rest/v1/gr_recibos?on_conflict=id', { method:'POST', headers:{ 'Prefer':'resolution=merge-duplicates,return=minimal' }, body:[fila] }); }catch(e){ errorNube(e); return; }
    closeModal(); showToast(cancelar ? 'Recibo marcado como cancelado.' : 'Listo.'); await cargarRecibos();
  }, cancelar ? 'Marcar cancelado' : 'Quitar marca');
}
