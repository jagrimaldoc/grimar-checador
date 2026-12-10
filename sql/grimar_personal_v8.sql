-- =====================================================================
--  GRIMAR PERSONAL — actualización v8: horas extra POR DÍA con horario fijo
--  Lunes a viernes: 8 h (9-6, 8-5 o 7-4 con 1 h de comida, que no cuenta como trabajo).
--  Comida marcada: se resta lo real. Sin marcar = de corrido: se resta media hora.
--  Sábado de corrido: 2026 8 h (9-5) · 2027 6 h (9-3) · 2028 4 h (9-1) · 2029 2 h (9-11) · 2030+ no se trabaja.
--  Lo que pase de la jornada del día es hora extra. Se puede cambiar el sábado con gr_config 'sabado_horas_AAAA'.
--  Se corre DESPUÉS de v7. Se puede correr más de una vez. No borra datos.
-- =====================================================================

create or replace function gr_jornada_dia(p_fecha date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_anio int := extract(year from p_fecha); v_cfg text;
begin
  if extract(isodow from p_fecha) = 7 then return null; end if;          -- domingo: descanso
  if exists (select 1 from gr_horarios where fecha = p_fecha) then
    return case when extract(isodow from p_fecha) = 6 then coalesce((select valor::numeric from gr_config where clave = 'sabado_horas_' || v_anio),
             case when v_anio < 2026 then 8 when v_anio = 2026 then 8 when v_anio = 2027 then 6 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end) else 8 end;
  end if;
  if gr_es_festivo(p_fecha) then return null; end if;                    -- festivo sin hora puesta: descanso
  if extract(isodow from p_fecha) = 6 then
    select valor into v_cfg from gr_config where clave = 'sabado_horas_' || v_anio;
    if v_cfg is not null and v_cfg <> '' then return v_cfg::numeric; end if;
    return case when v_anio <= 2026 then 8 when v_anio = 2027 then 6 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end;
  end if;
  return 8;
end $$;

-- Festivos oficiales (art. 74 LFT)
create or replace function gr_es_festivo(p_fecha date)
returns boolean language plpgsql immutable as $$
declare y int := extract(year from p_fecha); m int := extract(month from p_fecha); d int := extract(day from p_fecha);
        dow int := extract(isodow from p_fecha);
begin
  if (m = 1 and d = 1) or (m = 5 and d = 1) or (m = 9 and d = 16) or (m = 12 and d = 25) then return true; end if;
  if m = 10 and d = 1 and (y - 2024) % 6 = 0 then return true; end if;
  if dow = 1 and ((m = 2 and d <= 7) or (m = 3 and d between 15 and 21) or (m = 11 and d between 15 and 21)) then return true; end if;
  return false;
end $$;

create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  a gr_asistencia; c record;
  v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
  v_comida numeric := 0; v_inicio_comida timestamptz := null; v_marco_comida boolean := false;
  v_comida_def integer; v_horas numeric;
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
    v_horas := extract(epoch from (date_trunc('minute', v_sal) - date_trunc('minute', v_ent))) / 3600.0;
    -- si no marcó la comida se descuenta la comida normal (si trabajó más de 6 horas)
    -- si no se marcó la comida, trabajaron de corrido: se resta solo la media hora de descanso (gr_config.comida_min = 30)
    if not v_marco_comida then
      select coalesce(valor::integer, 30) into v_comida_def from gr_config where clave = 'comida_min';
      if v_horas > 6 then v_comida := coalesce(v_comida_def, 30); end if;
    end if;
    -- horas extra del día: lo que pasa de la jornada de ese día (L-V 8 h, sábado según el año; descansos 0 extra)
    if gr_jornada_dia(p_fecha) is null then v_extra := 0;
    else v_extra := greatest(round(((v_horas - v_comida / 60.0) - gr_jornada_dia(p_fecha)) * 2) / 2, 0); end if;
  end if;

  insert into gr_asistencia (id, trabajador_id, fecha, tipo, hora_entrada, hora_salida, horas_extra, origen, comida_min)
  values (gr_id(), p_trabajador_id, p_fecha, 'trabajado', gr_hhmm(v_ent),
          case when v_sal is null then null else gr_hhmm(v_sal) end, v_extra, 'checador',
          case when v_sal is null then null else round(v_comida)::integer end)
  on conflict (trabajador_id, fecha) do update
     set tipo = 'trabajado', hora_entrada = excluded.hora_entrada, hora_salida = excluded.hora_salida,
         horas_extra = excluded.horas_extra, comida_min = excluded.comida_min, incidencia_id = null, origen = 'checador', actualizado = now()
   ;
end $$;



-- Si no se marca la comida es que trabajaron de corrido: se resta media hora (se puede cambiar en Menú → Horario normal, tolerancia y comida)
insert into gr_config values ('comida_min', '30') on conflict (clave) do update set valor = '30';

-- Recalcular con la regla nueva los días del checador desde el 30-nov-2026
do $$
declare r record;
begin
  for r in select trabajador_id, fecha from gr_asistencia where origen = 'checador' and fecha >= date '2026-11-30' loop
    perform gr_recalcular_dia(r.trabajador_id, r.fecha);
  end loop;
end $$;

insert into gr_config values ('version', '8') on conflict (clave) do update set valor = '8';
