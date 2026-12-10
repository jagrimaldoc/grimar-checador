-- GRIMAR Personal v10: las horas trabajadas cuentan A PARTIR DE LA HORA DE ENTRADA del día.
-- Si llegan antes (ej. 8:30 con entrada a las 9:00) se guarda la hora real, pero el tiempo corre desde las 9:00.
-- Solo toca tablas gr_. Se puede correr más de una vez.

create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  a gr_asistencia; c record;
  v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
  v_comida numeric := 0; v_inicio_comida timestamptz := null; v_marco_comida boolean := false;
  v_comida_def integer; v_horas numeric; v_ini timestamptz; v_hora text;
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
    if gr_jornada_dia(p_fecha) is not null then
      select hora_entrada into v_hora from gr_horarios where fecha = p_fecha;
      if v_hora is null then select valor into v_hora from gr_config where clave = 'hora_entrada'; end if;
      v_hora := coalesce(nullif(v_hora, ''), '09:00');
      v_ini := greatest(v_ent, ((p_fecha::text || ' ' || v_hora)::timestamp at time zone 'America/Mexico_City'));
    end if;
    v_horas := greatest(extract(epoch from (date_trunc('minute', v_sal) - date_trunc('minute', v_ini))) / 3600.0, 0);
    -- si no marcó la comida se descuenta la comida normal (si trabajó más de 6 horas)
    -- si no se marcó la comida, trabajaron de corrido: se resta solo la media hora de descanso (gr_config.comida_min = 30)
    if not v_marco_comida then
      select coalesce(valor::integer, 30) into v_comida_def from gr_config where clave = 'comida_min';
      if v_horas > 6 then v_comida := coalesce(v_comida_def, 30); end if;
    end if;
    -- horas extra del día (minutos exactos): lo que pasa de la jornada de ese día (L-V 8 h, sábado según el año; descansos 0 extra)
    if gr_jornada_dia(p_fecha) is null then v_extra := 0;
    else v_extra := greatest(round((v_horas - v_comida / 60.0) - gr_jornada_dia(p_fecha), 2), 0); end if;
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

-- Recalcular los días que llenó el checador desde el 30 de noviembre de 2026
do $$ declare r record; begin
  for r in select distinct trabajador_id, fecha from gr_asistencia where origen = 'checador' and fecha >= date '2026-11-30' loop
    perform gr_recalcular_dia(r.trabajador_id, r.fecha);
  end loop;
end $$;
insert into gr_config values ('version', '10') on conflict (clave) do update set valor = '10';
