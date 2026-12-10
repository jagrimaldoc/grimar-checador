-- GRIMAR Personal v14: vacaciones en DOS tipos (las dos descuentan del saldo y pagan prima del 25 %):
--   * "Vacaciones solicitadas"          → las pide el trabajador (quitan los premios de esa semana)
--   * "Vacaciones a cuenta (patrón)"    → cierre de fin de año, puentes, Semana Santa (no quitan premios)
-- Solo toca tablas gr_. Se puede correr más de una vez. No borra días registrados.
update gr_incidencias set nombre = 'Vacaciones solicitadas', pagable = true where gr_normalizar(nombre) = 'vacaciones';
insert into gr_incidencias(nombre, pagable)
  select 'Vacaciones solicitadas', true where not exists (select 1 from gr_incidencias where gr_normalizar(nombre) = 'vacaciones solicitadas');
insert into gr_incidencias(nombre, pagable)
  select 'Vacaciones a cuenta (patrón)', true where not exists (select 1 from gr_incidencias where gr_normalizar(nombre) like 'vacaciones a cuenta%');

-- El saldo de vacaciones cuenta los DOS tipos
create or replace function gr_vacaciones_resumen(p_trabajador_id text)
returns json language plpgsql stable security definer set search_path = public as $$
declare t gr_trabajadores; v_anios int; v_inicio date; v_fin date; v_corresp int; v_usados int;
begin
  select * into t from gr_trabajadores where id = p_trabajador_id;
  if not found or t.fecha_ingreso is null then
    return json_build_object('tiene_fecha', false, 'anios', 0, 'corresponden', 0, 'usados', 0, 'disponibles', 0);
  end if;
  v_anios := extract(year from age(gr_hoy(), t.fecha_ingreso))::int;
  if v_anios < 1 then
    return json_build_object('tiene_fecha', true, 'anios', 0, 'corresponden', 0, 'usados', 0, 'disponibles', 0,
                             'proximo_aniversario', (t.fecha_ingreso + interval '1 year')::date, 'dias_proximo', 12);
  end if;
  v_inicio := (t.fecha_ingreso + make_interval(years => v_anios))::date;
  v_fin := (t.fecha_ingreso + make_interval(years => v_anios + 1))::date;
  v_corresp := gr_dias_vacaciones_por_anio(v_anios);
  select count(*) into v_usados from gr_asistencia a join gr_incidencias i on i.id = a.incidencia_id
   where a.trabajador_id = t.id and a.tipo = 'incidencia' and gr_normalizar(i.nombre) like 'vacaciones%'
     and a.fecha >= v_inicio and a.fecha < v_fin;
  return json_build_object('tiene_fecha', true, 'anios', v_anios, 'corresponden', v_corresp, 'usados', v_usados,
                           'disponibles', greatest(v_corresp - v_usados, 0), 'desde', v_inicio, 'hasta', v_fin - 1,
                           'proximo_aniversario', v_fin, 'dias_proximo', gr_dias_vacaciones_por_anio(v_anios + 1));
end $$;

create or replace function gr_app_mis_datos(p_token text, p_desde date, p_hasta date)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  return json_build_object('ok', true, 'ahora', now(), 'hoy', gr_hoy(),
    'trabajador', json_build_object('id', t.id, 'nombre', t.nombre, 'usuario', t.usuario, 'rango', t.rango,
                                    'fecha_ingreso', t.fecha_ingreso, 'sueldo_diario', t.sueldo_diario, 'foto', t.foto),
    'vacaciones', gr_vacaciones_resumen(t.id),
    'horarios', coalesce((select json_agg(json_build_object('fecha', fecha, 'hora_entrada', hora_entrada, 'nota', nota) order by fecha)
                            from gr_horarios where fecha between least(p_desde, gr_hoy() - 1) and gr_hoy() + 7), '[]'::json),
    'hora_entrada_normal', (select valor from gr_config where clave = 'hora_entrada'),
    'comida_min', (select valor from gr_config where clave = 'comida_min'),
    'tolerancia_min', (select valor from gr_config where clave = 'tolerancia_min'),
    'bono', (select json_build_object('nombre', c.nombre,
                     'monto', coalesce(case when c.por_rango then (c.montos_por_rango ->> t.rango)::numeric end, c.monto_default, 0))
               from gr_conceptos c where c.tipo = 'bono' and c.nombre ilike '%puntual%' order by c.nombre limit 1),
    'bono_puntualidad', (select json_build_object('nombre', c.nombre,
                     'monto', coalesce(case when c.por_rango then (c.montos_por_rango ->> t.rango)::numeric end, c.monto_default, 0))
               from gr_conceptos c where c.tipo = 'bono' and c.nombre ilike '%puntual%' and c.nombre not ilike '%asistencia%' order by c.nombre limit 1),
    'bono_asistencia', (select json_build_object('nombre', c.nombre,
                     'monto', coalesce(case when c.por_rango then (c.montos_por_rango ->> t.rango)::numeric end, c.monto_default, 0))
               from gr_conceptos c where c.tipo = 'bono' and c.nombre ilike '%asistencia%' and c.nombre not ilike '%puntual%' order by c.nombre limit 1),
    'checadas', coalesce((select json_agg(x order by x.momento desc) from (
        select tipo, momento, fuera_de_rango, origen, anulada, motivo, anulada_motivo from gr_checadas
         where trabajador_id = t.id and gr_fecha_local(momento) between p_desde and p_hasta) x), '[]'::json),
    'asistencia', coalesce((select json_agg(x order by x.fecha) from (
        select a.id, a.fecha, a.tipo, a.hora_entrada, a.hora_salida, a.horas_extra, a.incidencia_id, a.comida_min
          from gr_asistencia a where a.trabajador_id = t.id and a.fecha between p_desde and p_hasta) x), '[]'::json),
    'movimientos', coalesce((select json_agg(x order by x.fecha) from (
        select m.id, m.fecha, m.concepto_id, m.monto from gr_movimientos m
         where m.trabajador_id = t.id and m.fecha between p_desde and p_hasta) x), '[]'::json),
    'abonos', coalesce((select json_agg(x order by x.fecha) from (
        select b.id, b.prestamo_id, b.fecha, b.monto, b.efectivo from gr_abonos b
         where b.trabajador_id = t.id and b.fecha between p_desde and p_hasta) x), '[]'::json),
    'vacaciones_dias', coalesce((select json_agg(a.fecha order by a.fecha desc) from gr_asistencia a
         join gr_incidencias i on i.id = a.incidencia_id
         where a.trabajador_id = t.id and gr_normalizar(i.nombre) like 'vacaciones%' and a.fecha >= gr_hoy() - 730), '[]'::json),
    'prestamos', coalesce((select json_agg(x order by x.fecha desc) from (
        select p.categoria, p.nota, p.fecha, p.monto,
               p.monto - coalesce((select sum(b.monto) from gr_abonos b where b.prestamo_id = p.id), 0) as saldo
          from gr_prestamos p where p.trabajador_id = t.id) x), '[]'::json),
    'incidencias', coalesce((select json_agg(json_build_object('id', id, 'nombre', nombre, 'pagable', pagable)) from gr_incidencias), '[]'::json),
    'conceptos', coalesce((select json_agg(json_build_object('id', id, 'nombre', nombre, 'tipo', tipo,
                                    'cancela_con_falta', cancela_con_falta)) from gr_conceptos), '[]'::json)
  );
end $$;

revoke execute on function gr_app_mis_datos(text, date, date) from public, authenticated;
grant execute on function gr_app_mis_datos(text, date, date) to anon;
insert into gr_config values ('version', '14') on conflict (clave) do update set valor = '14';
