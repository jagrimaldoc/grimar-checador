-- GRIMAR Personal v11: la app del empleado recibe el monto de SU bono de puntualidad y la tolerancia,
-- para mostrarle su pago ESTIMADO de la semana. Solo toca tablas gr_. Se puede correr más de una vez. No borra datos.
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
         where a.trabajador_id = t.id and gr_normalizar(i.nombre) = 'vacaciones' and a.fecha >= gr_hoy() - 730), '[]'::json),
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
insert into gr_config values ('version', '11') on conflict (clave) do update set valor = '11';
