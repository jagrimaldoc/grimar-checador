async function rpcDemo(fn, p){
  const D = window.DEMO_APP; await new Promise(r=>setTimeout(r, 250));
  if(fn==='gr_app_login') return { ok:true, token:'demo', nombre:D.trabajador.nombre };
  if(fn==='gr_app_logout') return { ok:true };
  if(fn==='gr_app_cambiar_password') return { ok:false, error:'En modo prueba no se cambia la contraseña.' };
  if(fn==='gr_app_mis_datos'){
    const v = { tiene_fecha:true, anios:2, corresponden:14, usados:3, disponibles:11, desde:'2026-03-01', hasta:'2027-02-28', proximo_aniversario:'2027-03-01', dias_proximo:16 };
    return { ok:true, ahora:new Date().toISOString(), hoy: iso(new Date()), trabajador:D.trabajador, vacaciones:v, horarios:D.horarios, hora_entrada_normal:'09:00', comida_min:'30', tolerancia_min:'15', bono:{ nombre:'Puntualidad y asistencia', monto:200 }, bono_puntualidad:{ nombre:'Bono de puntualidad', monto:100 }, bono_asistencia:{ nombre:'Bono de asistencia', monto:100 },
      checadas: D.checadas.slice().sort((a,b)=> b.momento.localeCompare(a.momento)), asistencia:D.asistencia, movimientos:D.movimientos, abonos:[],
      vacaciones_dias:['2026-07-14','2026-07-15','2026-07-16'], prestamos:[{ categoria:'Préstamo', nota:'', fecha:'2026-10-01', monto:2000, saldo:800 }],
      incidencias:D.incidencias, conceptos:D.conceptos };
  }
  if(fn==='gr_app_checar'){
    const ops = opcionesChecar(); const tipo = p.p_tipo || ops[0];
    if(ops.indexOf(tipo)<0) return { ok:false, error:'Ahora no puedes checar eso.' };
    const c = { tipo, momento:new Date().toISOString(), origen:'app', anulada:false, fuera_de_rango:false };
    D.checadas.push(c);
    const f = iso(new Date()); let a = D.asistencia.find(x=>x.fecha===f);
    if(tipo==='entrada' && !a) D.asistencia.push({ id:'hoy', fecha:f, tipo:'trabajado', hora_entrada: new Date().toTimeString().slice(0,5), hora_salida:null, horas_extra:0 });
    if(tipo==='salida' && a){ a.hora_salida = new Date().toTimeString().slice(0,5); }
    return { ok:true, tipo, momento:c.momento, nombre:D.trabajador.nombre, fuera_de_rango:false };
  }
  if(fn==='gr_app_mis_recibos'){
    const l = new Date(); const w = l.getDay(); l.setDate(l.getDate()+(w===0?-6:1-w)-7); const ini = iso(l); const fin = new Date(l); fin.setDate(fin.getDate()+6);
    const sab = new Date(l); sab.setDate(sab.getDate()+5);
    return { ok:true, recibos:[{ id:'r1', uuid:'A1B2C3D4-0000-4000-8000-1234567890AB', fecha_pago: iso(sab), periodo_inicio: ini, periodo_fin: iso(fin), dias_pagados:7,
      percepciones:2950, otros_pagos:0, deducciones:236.40, isr:162.85, imss:73.55, neto:2713.60, cancelado:false, tiene_pdf:false,
      detalle:{ percepciones:[{tipo:'001', concepto:'Sueldo', gravado:2400, exento:0},{tipo:'019', concepto:'Horas extra', gravado:175, exento:175},{tipo:'038', concepto:'Bono de puntualidad', gravado:200, exento:0}],
                deducciones:[{tipo:'002', concepto:'ISR', importe:162.85},{tipo:'001', concepto:'Seguridad social', importe:73.55}], otros_pagos:[] } }] };
  }
  if(fn==='gr_app_recibo_archivo') return { ok:true, uuid:'A1B2C3D4-0000-4000-8000-1234567890AB', contenido:'<?xml version="1.0"?><prueba>Modo prueba</prueba>' };
  return { ok:false, error:'no disponible' };
}