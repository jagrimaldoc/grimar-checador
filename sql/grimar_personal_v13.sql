-- GRIMAR Personal v13: el bono se divide en DOS:
--   * Bono de puntualidad ($100 por omisión): se pierde con un retardo o una falta.
--   * Bono de asistencia (lo que quedaba del bono anterior menos $100): se pierde solo con una falta.
-- Además: tolerancia de 15 minutos y se permite 1 retardo por semana (la puntualidad se pierde al 2°).
-- Convierte el bono "Puntualidad y asistencia" que ya existe. Solo toca tablas gr_. Se puede correr más de una vez.
do $$
declare v_viejo record; v_m jsonb := '{}'; k text;
begin
  if not exists (select 1 from gr_conceptos where tipo = 'bono' and nombre ilike '%puntual%' and nombre not ilike '%asistencia%') then
    select * into v_viejo from gr_conceptos where tipo = 'bono' and nombre ilike '%puntual%' and nombre ilike '%asistencia%' order by nombre limit 1;
    insert into gr_conceptos(nombre, tipo, cancela_con_falta, por_rango, montos_por_rango)
      values ('Bono de puntualidad', 'bono', true, true, '{"maestro":100,"ayudante":100,"aprendiz":100}');
    if v_viejo.id is not null then
      for k in select jsonb_object_keys(coalesce(v_viejo.montos_por_rango, '{}')) loop
        v_m := v_m || jsonb_build_object(k, greatest(coalesce((v_viejo.montos_por_rango ->> k)::numeric, 0) - 100, 0));
      end loop;
      update gr_conceptos set nombre = 'Bono de asistencia', por_rango = true, cancela_con_falta = true,
        montos_por_rango = case when v_m = '{}'::jsonb then jsonb_build_object('maestro', greatest(coalesce(v_viejo.monto_default,0) - 100, 0),
                                  'ayudante', greatest(coalesce(v_viejo.monto_default,0) - 100, 0), 'aprendiz', greatest(coalesce(v_viejo.monto_default,0) - 100, 0)) else v_m end
        where id = v_viejo.id;
    elsif not exists (select 1 from gr_conceptos where tipo = 'bono' and nombre ilike '%asistencia%' and nombre not ilike '%puntual%') then
      insert into gr_conceptos(nombre, tipo, cancela_con_falta, por_rango, montos_por_rango)
        values ('Bono de asistencia', 'bono', true, true, '{"maestro":0,"ayudante":0,"aprendiz":0}');
    end if;
  end if;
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
insert into gr_config values ('tolerancia_min', '15') on conflict (clave) do update set valor = '15';
insert into gr_config values ('version', '13') on conflict (clave) do update set valor = '13';
