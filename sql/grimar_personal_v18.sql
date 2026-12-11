-- GRIMAR Personal v18: desde el 11-dic-2026 el tiempo extra se cuenta solo contra la hora de salida programada,
-- sin tolerancia (cada minuto cuenta). Los días anteriores conservan la regla anterior.
-- Solo toca tablas gr_. Se puede correr varias veces.

insert into gr_config values ('tolerancia_salida_min', '0') on conflict (clave) do update set valor = '0';

create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  a gr_asistencia; c record;
  v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
  v_comida numeric := 0; v_inicio_comida timestamptz := null; v_marco_comida boolean := false;
  v_comida_def integer; v_horas numeric; v_ini timestamptz; v_hora text; v_anticipada boolean;
  v_hora_ent timestamptz; v_prog timestamptz; v_ex_min integer; v_tol integer; v_jd numeric;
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
    v_jd := gr_jornada_dia(p_fecha);
    if v_jd is not null then
      select hora_entrada into v_hora from gr_horarios where fecha = p_fecha;
      if v_hora is null then select valor into v_hora from gr_config where clave = 'hora_entrada'; end if;
      v_hora := coalesce(nullif(v_hora, ''), '09:00');
      v_hora_ent := (p_fecha::text || ' ' || v_hora)::timestamp at time zone 'America/Mexico_City';
      if not v_anticipada then v_ini := greatest(v_ent, v_hora_ent); end if;
    end if;
    v_horas := greatest(extract(epoch from (date_trunc('minute', v_sal) - date_trunc('minute', v_ini))) / 3600.0, 0);
    -- si no marcó la comida se descuenta la comida normal (si trabajó más de 6 horas)
    -- si no se marcó la comida, trabajaron de corrido: se resta solo la media hora de descanso (gr_config.comida_min = 30)
    -- Comida sin registrar: de lunes a viernes se resta la hora de comida (gr_config.comida_min = 60) y queda
    -- comida_marcada = false para avisar al patrón. El sábado es de corrido: no se resta nada.
    -- (comida_min guarda la comida real registrada; las apps descuentan al menos 60 min de lunes a viernes)
    if not v_marco_comida and extract(isodow from p_fecha) <> 6 then
      select coalesce(valor::integer, 60) into v_comida_def from gr_config where clave = 'comida_min';
      if v_horas > 6 then v_comida := coalesce(v_comida_def, 60); end if;
    end if;
    -- TIEMPO EXTRA (desde v18): solo contra la hora de salida programada del día.
    --   salida programada = hora de entrada del día + jornada (+ 1 h de comida de lunes a viernes).
    --   Con entrada anticipada autorizada, la salida programada se recorre lo mismo que se adelantó la entrada.
    --   Se paga cada minuto después de la salida programada (el regreso al taller es jornada, art. 58 LFT).
    if v_jd is null or v_jd = 0 then v_extra := 0;
    elsif p_fecha < date '2026-12-11' then
      -- Días anteriores al 11-dic-2026: se conserva la regla anterior (lo trabajado menos la jornada del día)
      v_extra := greatest(round((v_horas - v_comida / 60.0) - v_jd, 2), 0);
    else
      v_prog := v_hora_ent + make_interval(mins => (v_jd * 60)::int + case when extract(isodow from p_fecha) <> 6 then 60 else 0 end);
      if v_anticipada and v_ent < v_hora_ent then v_prog := v_prog - (date_trunc('minute', v_hora_ent) - date_trunc('minute', v_ent)); end if;
      select coalesce(nullif(valor, '')::integer, 0) into v_tol from gr_config where clave = 'tolerancia_salida_min';
      v_ex_min := floor(extract(epoch from (date_trunc('minute', v_sal) - v_prog)) / 60)::int;
      v_extra := case when v_ex_min > coalesce(v_tol, 0) then round((v_ex_min - coalesce(v_tol, 0)) / 60.0, 2) else 0 end;
    end if;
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



do $$ declare x record; begin
  for x in select distinct trabajador_id, fecha from gr_asistencia where origen = 'checador' and fecha >= date '2026-12-07' loop
    perform gr_recalcular_dia(x.trabajador_id, x.fecha);
  end loop;
end $$;
insert into gr_config values ('version', '18') on conflict (clave) do update set valor = '18';
