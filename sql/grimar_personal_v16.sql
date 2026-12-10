-- GRIMAR Personal v16: reglas vigentes desde el 07-dic-2026.
--  · Sábado de corrido 9:00–14:00 (5 h, incluye media hora de descanso pagada) en 2026–2027; 2028: 4 h; 2029: 2 h; 2030: no se trabaja.
--  · De lunes a viernes la comida (1 h) no cuenta como jornada; si no se registró se resta 1 h y se avisa (comida_marcada = false).
--  · Marcas del día que pone el patrón (tabla gr_marcas_dia): entrada anticipada autorizada y consulta del IMSS (con o sin constancia).
--  · El 25 de diciembre y el 1 de enero no se descuentan de vacaciones.
-- Solo toca tablas gr_. Se puede correr varias veces.

-- 1) Marcas del día
create table if not exists gr_marcas_dia (
  id text primary key default gr_id(),
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  fecha date not null,
  tipo text not null check (tipo in ('entrada_anticipada','consulta_imss')),
  constancia boolean not null default false,
  nota text,
  actualizado timestamptz not null default now(),
  unique (trabajador_id, fecha, tipo)
);
alter table gr_marcas_dia enable row level security;
drop policy if exists admin_todo on gr_marcas_dia;
create policy admin_todo on gr_marcas_dia for all to authenticated using (gr_es_admin()) with check (gr_es_admin());
grant select, insert, update, delete on gr_marcas_dia to authenticated;
drop trigger if exists bitacora on gr_marcas_dia;
create trigger bitacora after insert or update or delete on gr_marcas_dia for each row execute function gr_bitacora_trigger();

alter table gr_asistencia add column if not exists comida_marcada boolean;

-- 2) Jornada del día
create or replace function gr_jornada_dia(p_fecha date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_anio int := extract(year from p_fecha); v_cfg text;
begin
  if extract(isodow from p_fecha) = 7 then return null; end if;          -- domingo: descanso
  if exists (select 1 from gr_horarios where fecha = p_fecha) then
    return case when extract(isodow from p_fecha) = 6 then coalesce((select valor::numeric from gr_config where clave = 'sabado_horas_' || v_anio),
             case when v_anio < 2026 then 8 when v_anio <= 2027 then 5 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end) else 8 end;
  end if;
  if gr_es_festivo(p_fecha) then return null; end if;                    -- festivo sin hora puesta: descanso
  if extract(isodow from p_fecha) = 6 then
    select valor into v_cfg from gr_config where clave = 'sabado_horas_' || v_anio;
    if v_cfg is not null and v_cfg <> '' then return v_cfg::numeric; end if;
    return case when v_anio < 2026 then 8 when v_anio <= 2027 then 5 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end;
  end if;
  return 8;
end $$;


-- 3) Cálculo del día con las checadas
create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  a gr_asistencia; c record;
  v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
  v_comida numeric := 0; v_inicio_comida timestamptz := null; v_marco_comida boolean := false;
  v_comida_def integer; v_horas numeric; v_ini timestamptz; v_hora text; v_anticipada boolean;
begin
  select * into a from gr_asistencia where trabajador_id = p_trabajador_id and fecha = p_fecha;
  -- Las checadas mandan: si hay entrada válida, el día es trabajado aunque antes se haya marcado una incidencia

  select min(momento) into v_ent from gr_checadas
   where trabajador_id = p_trabajador_id and not anulada and tipo = 'entrada' and gr_fecha_local(momento) = p_fecha;
  if v_ent is not null then
    select max(momento) into v_sal from gr_checadas
     where trabajador_id = p_trabajador_id and not anulada and tipo = 'salida'
       and gr_fecha_local(momento) = p_fecha and momento > v_ent;
  end if;
  if v_ent is null then
    delete from gr_asistencia where trabajador_id = p_trabajador_id and fecha = p_fecha and origen = 'checador';
    return;
  end if;

  if v_sal is not null then
    -- tiempo de comida marcado (salida_comida -> siguiente regreso_comida o entrada)
    for c in select tipo, momento from gr_checadas
              where trabajador_id = p_trabajador_id and not anulada and gr_fecha_local(momento) = p_fecha
                and momento > v_ent and momento < v_sal order by momento loop
      if c.tipo = 'salida_comida' then v_inicio_comida := c.momento; v_marco_comida := true;
      elsif c.tipo in ('regreso_comida','entrada') and v_inicio_comida is not null then
        v_comida := v_comida + extract(epoch from (date_trunc('minute', c.momento) - date_trunc('minute', v_inicio_comida))) / 60.0;
        v_inicio_comida := null;
      end if;
    end loop;
    -- El tiempo cuenta a partir de la hora de entrada del día: llegar antes no suma horas
    v_ini := v_ent;
    -- Entrada anticipada autorizada por el patrón (traslados, consultas): ese día cuenta desde la checada
    select exists(select 1 from gr_marcas_dia where trabajador_id = p_trabajador_id and fecha = p_fecha and tipo = 'entrada_anticipada') into v_anticipada;
    if gr_jornada_dia(p_fecha) is not null and not v_anticipada then
      select hora_entrada into v_hora from gr_horarios where fecha = p_fecha;
      if v_hora is null then select valor into v_hora from gr_config where clave = 'hora_entrada'; end if;
      v_hora := coalesce(nullif(v_hora, ''), '09:00');
      v_ini := greatest(v_ent, ((p_fecha::text || ' ' || v_hora)::timestamp at time zone 'America/Mexico_City'));
    end if;
    v_horas := greatest(extract(epoch from (date_trunc('minute', v_sal) - date_trunc('minute', v_ini))) / 3600.0, 0);
    -- si no marcó la comida se descuenta la comida normal (si trabajó más de 6 horas)
    -- si no se marcó la comida, trabajaron de corrido: se resta solo la media hora de descanso (gr_config.comida_min = 30)
    -- Comida sin registrar: de lunes a viernes se resta la hora de comida (gr_config.comida_min = 60) y queda
    -- comida_marcada = false para avisar al patrón. El sábado es de corrido: no se resta nada.
    if not v_marco_comida and extract(isodow from p_fecha) <> 6 then
      select coalesce(valor::integer, 60) into v_comida_def from gr_config where clave = 'comida_min';
      if v_horas > 6 then v_comida := coalesce(v_comida_def, 60); end if;
    end if;
    -- horas extra del día (minutos exactos): lo que pasa de la jornada de ese día (L-V 8 h, sábado según el año; descansos 0 extra)
    if gr_jornada_dia(p_fecha) is null then v_extra := 0;
    else v_extra := greatest(round((v_horas - v_comida / 60.0) - gr_jornada_dia(p_fecha), 2), 0); end if;
  end if;

  insert into gr_asistencia (id, trabajador_id, fecha, tipo, hora_entrada, hora_salida, horas_extra, origen, comida_min, comida_marcada)
  values (gr_id(), p_trabajador_id, p_fecha, 'trabajado', gr_hhmm(v_ent),
          case when v_sal is null then null else gr_hhmm(v_sal) end, v_extra, 'checador',
          case when v_sal is null then null else round(v_comida)::integer end, v_marco_comida)
  on conflict (trabajador_id, fecha) do update
     set tipo = 'trabajado', hora_entrada = excluded.hora_entrada, hora_salida = excluded.hora_salida,
         horas_extra = excluded.horas_extra, comida_min = excluded.comida_min, comida_marcada = excluded.comida_marcada, incidencia_id = null, origen = 'checador', actualizado = now()
   ;
end $$;


-- Al poner o quitar una marca, el día se vuelve a calcular
create or replace function gr_marcas_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('INSERT','UPDATE') then perform gr_recalcular_dia(new.trabajador_id, new.fecha); end if;
  if tg_op in ('UPDATE','DELETE') then perform gr_recalcular_dia(old.trabajador_id, old.fecha); end if;
  return null;
end $$;
drop trigger if exists recalcular on gr_marcas_dia;
create trigger recalcular after insert or update or delete on gr_marcas_dia for each row execute function gr_marcas_trigger();

-- 4) Comida de 1 hora de lunes a viernes
insert into gr_config values ('comida_min', '60') on conflict (clave) do update set valor = '60';

-- 5) Vacaciones sin contar festivos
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
     and not gr_es_festivo(a.fecha)   -- 25-dic y 1-ene no se descuentan de vacaciones
     and a.fecha >= v_inicio and a.fecha < v_fin;
  return json_build_object('tiene_fecha', true, 'anios', v_anios, 'corresponden', v_corresp, 'usados', v_usados,
                           'disponibles', greatest(v_corresp - v_usados, 0), 'desde', v_inicio, 'hasta', v_fin - 1,
                           'proximo_aniversario', v_fin, 'dias_proximo', gr_dias_vacaciones_por_anio(v_anios + 1));
end $$;


-- 6) App del empleado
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
    'marcas', coalesce((select json_agg(json_build_object('fecha', m.fecha, 'tipo', m.tipo, 'constancia', m.constancia, 'nota', m.nota) order by m.fecha)
                          from gr_marcas_dia m where m.trabajador_id = t.id and m.fecha between p_desde and p_hasta), '[]'::json),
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
        select a.id, a.fecha, a.tipo, a.hora_entrada, a.hora_salida, a.horas_extra, a.incidencia_id, a.comida_min, a.comida_marcada
          from gr_asistencia a where a.trabajador_id = t.id and a.fecha between p_desde and p_hasta) x), '[]'::json),
    'movimientos', coalesce((select json_agg(x order by x.fecha) from (
        select m.id, m.fecha, m.concepto_id, m.monto from gr_movimientos m
         where m.trabajador_id = t.id and m.fecha between p_desde and p_hasta) x), '[]'::json),
    'abonos', coalesce((select json_agg(x order by x.fecha) from (
        select b.id, b.prestamo_id, b.fecha, b.monto, b.efectivo from gr_abonos b
         where b.trabajador_id = t.id and b.fecha between p_desde and p_hasta) x), '[]'::json),
    'vacaciones_dias', coalesce((select json_agg(a.fecha order by a.fecha desc) from gr_asistencia a
         join gr_incidencias i on i.id = a.incidencia_id
         where a.trabajador_id = t.id and gr_normalizar(i.nombre) like 'vacaciones%' and not gr_es_festivo(a.fecha) and a.fecha >= gr_hoy() - 730), '[]'::json),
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

-- 7) Recalcular los días del checador desde el 07-dic-2026
do $$ declare x record; begin
  for x in select distinct trabajador_id, fecha from gr_asistencia where origen = 'checador' and fecha >= date '2026-12-07' loop
    perform gr_recalcular_dia(x.trabajador_id, x.fecha);
  end loop;
end $$;
insert into gr_config values ('version', '16') on conflict (clave) do update set valor = '16';
