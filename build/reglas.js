// ===REGLAS GRIMAR=== (vigentes desde el 07-dic-2026)
// Este bloque es IGUAL en la app del taller y en la del empleado. Se edita en build/reglas.js
// y se copia a la app del empleado con: python3 sincronizar_reglas.py
const RG = {
  norm(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().trim(); },
  // Tipo de incidencia según su nombre
  cat(nombre){
    const s = RG.norm(nombre);
    if(/INCAPACIDAD/.test(s)) return 'incapacidad';
    if(/PATERNIDAD/.test(s)) return 'paternidad';
    if(/SUSPENSION/.test(s)) return 'suspension';
    if(/SIN GOCE/.test(s)) return 'singoce';
    if(/CON GOCE/.test(s)) return 'congoce';
    if(s.startsWith('VACACIONES')) return /A CUENTA|PATRON/.test(s) ? 'vaccuenta' : 'vacsol';
    if(/FALTA/.test(s)) return 'falta';
    return 'otra';
  },
  // Sábado de corrido (incluye media hora de descanso que cuenta como trabajada), para no pasar del máximo legal:
  // 2026: 9:00–17:00 (8 h → 48 h/sem) · 2027: 9:00–15:00 (6 h → 46) · 2028: 4 h (44) · 2029: 2 h (42) · 2030: no se trabaja (40)
  sabadoHoras(anio, cfg){
    if(cfg != null && cfg !== '') return Number(cfg);
    if(anio <= 2026) return 8; if(anio === 2027) return 6; if(anio === 2028) return 4; if(anio === 2029) return 2; return 0;
  },
  // Tope semanal de horas dobles (art. 66 LFT y 4° transitorio de la reforma de 2026)
  topeDoblesMin(anio){ return anio <= 2027 ? 540 : anio === 2028 ? 600 : anio === 2029 ? 660 : 720; },
  // Año que manda en la semana: el del jueves
  anioSemana(lunesISO){ const d = new Date(lunesISO + 'T00:00:00'); d.setDate(d.getDate() + 3); return d.getFullYear(); },
  // Reparte los minutos extra de cada día (lunes → sábado, en orden):
  // dobles hasta 4 h por día, en máximo 4 días y hasta el tope semanal; lo demás, triples.
  repartirExtras(dias, anio){
    const tope = RG.topeDoblesMin(anio); let dobles = 0, triples = 0, diasDobles = 0; const porDia = [];
    dias.forEach(x=>{ const min = Math.max(0, Math.round(x.min || 0)); if(!min) return;
      let d = 0;
      if(diasDobles < 4){ d = Math.max(0, Math.min(min, 240, tope - dobles)); if(d > 0) diasDobles++; }
      dobles += d; triples += min - d;
      porDia.push({ fecha: x.fecha, min, dobles: d, triples: min - d }); });
    return { dobles, triples, porDia, tope, excedeTriples: triples > 240 };
  },
  // Premios de la semana. dias = [{ fecha, trabajado, cat, festivo, sinRegistro, retardo, consulta:{constancia} }]
  //  · Falta injustificada / día sin registro, vacaciones solicitadas, permiso con goce o suspensión → sin premios.
  //  · Permiso sin goce o consulta del IMSS sin constancia → pierde asistencia.
  //  · 2 o más retardos (más de la tolerancia) → pierde puntualidad.
  //  · No afectan: vacaciones a cuenta (patrón), festivos, incapacidades, consulta con constancia, paternidad.
  //  · Semana sin ningún día trabajado → no hay premios.
  premios(dias){
    if(!dias.some(d=> d.trabajado)) return null;
    const ambos = [], soloA = [], ret = dias.filter(d=> d.retardo);
    const TXT = { falta:'Falta injustificada', vacsol:'Vacaciones solicitadas', congoce:'Permiso con goce', suspension:'Suspensión', singoce:'Permiso sin goce' };
    dias.forEach(d=>{
      if(d.sinRegistro) ambos.push({ fecha: d.fecha, txt: 'Falta (sin registro)' });
      if(d.cat && !d.festivo){
        if(['falta','vacsol','congoce','suspension'].includes(d.cat)) ambos.push({ fecha: d.fecha, txt: TXT[d.cat] });
        else if(d.cat === 'singoce') soloA.push({ fecha: d.fecha, txt: TXT.singoce });
      }
      if(d.consulta && !d.consulta.constancia) soloA.push({ fecha: d.fecha, txt: 'Consulta IMSS sin constancia' });
    });
    const mP = ambos.slice(); if(ret.length >= 2) mP.push({ fecha: null, txt: ret.length + ' retardos' });
    const mA = ambos.concat(soloA);
    return { ret, ambos, soloA, puntualidad: { aplica: !mP.length, motivos: mP }, asistencia: { aplica: !mA.length, motivos: mA } };
  },
  // Sueldo de lunes a sábado + domingo (séptimo día). dias = [{ pago:'completo'|'cero'|'horas', horas, falta }]
  // Domingo: completo si trabajó toda la semana; se descuenta 1/6 por cada falta injustificada.
  sueldo(SD, dias){
    let completos = 0, parcial = 0, horasParciales = 0, faltas = 0;
    dias.forEach(d=>{
      if(d.falta) faltas++;
      if(d.pago === 'completo') completos++;
      else if(d.pago === 'horas'){ horasParciales += d.horas || 0; parcial += Math.min(SD, (d.horas || 0) * SD / 8); }
    });
    const sextos = Math.max(0, dias.length - faltas);
    return { completos, parcial, horasParciales, faltas, transcurridos: dias.length, sextos,
             sueldoDias: SD * completos + parcial, septimo: SD * sextos / 6 };
  },
  // Tiempo extra del día (desde el 10-dic-2026): SOLO contra la hora de salida programada (minutos del día).
  //  salida programada = hora de entrada del día + jornada (+ 60 min de comida de lunes a viernes);
  //  con entrada anticipada autorizada se recorre lo mismo que se adelantó la entrada.
  //  Se paga cada minuto después de la salida programada (sale 18:25 → 25 min). La comida cuenta siempre 60 min.
  // Fecha desde la que aplica la regla de salida programada; los días anteriores conservan la regla anterior.
  SALIDA_DESDE: '2026-12-11',
  TOL_SALIDA: 0,    // sin tolerancia: el regreso al taller es jornada (art. 58 LFT); se paga desde el primer minuto
  usaReglaSalida(f){ return !f || f >= RG.SALIDA_DESDE; },
  salidaProgramada(o){
    let p = o.horaEntrada + Math.round(o.jornada * 60) + (o.sabado ? 0 : 60);
    if(o.anticipada && o.entrada != null && o.entrada < o.horaEntrada) p -= (o.horaEntrada - o.entrada);
    return p;
  },
  extraDia(o){
    if(o.salida == null || o.horaEntrada == null || !o.jornada) return 0;
    const ex = o.salida - RG.salidaProgramada(o), tol = o.tolerancia == null ? RG.TOL_SALIDA : Number(o.tolerancia);
    return ex > tol ? ex - tol : 0;   // se paga lo que pase de la salida + tolerancia
  },
  // Comida de lunes a viernes: 60 min fijos. Si regresa antes no suma; si tarda más, el exceso es para revisión.
  comidaEfectiva(real, marcada, sabado, f){ const r = Number(real || 0); return (marcada && !sabado && RG.usaReglaSalida(f)) ? Math.max(60, r) : r; },
  excesoComida(real, marcada, sabado, f){ const r = Number(real || 0); return (marcada && !sabado && r > 60 && RG.usaReglaSalida(f)) ? r - 60 : 0; },
  // Salario base de cotización: SD × factor de integración (aguinaldo 15 días + prima vacacional 25 %, a 4 decimales)
  //  × 1.0833 por la comida que da el patrón (art. 32 LSS: un alimento = 8.33 %). Tope 25 UMA.
  FACTOR_ALIMENTACION: 1.0833,
  sbc(SD, diasVac, UMA){
    const f = Math.round((1 + (15 + diasVac * 0.25) / 365) * 10000) / 10000;
    return Math.min(Math.round(SD * f * RG.FACTOR_ALIMENTACION * 100) / 100, 25 * UMA);
  },
  // Vacaciones por años cumplidos (art. 76 LFT)
  diasVacaciones(a){ if(a < 1) return 0; if(a <= 5) return [0,12,14,16,18,20][a]; if(a <= 10) return 22; if(a <= 15) return 24; if(a <= 20) return 26; if(a <= 25) return 28; return 30; }
};
// ===FIN REGLAS===
