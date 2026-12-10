-- =====================================================================
--  GRIMAR PERSONAL — actualización v5: las checadas mandan sobre las incidencias
--  Si un día tiene checada de entrada válida, queda como día trabajado aunque
--  antes se haya marcado falta u otra incidencia. No borra checadas.
--  Se corre DESPUÉS de v4. Se puede correr más de una vez.
-- =====================================================================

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
    if not v_marco_comida then
      select coalesce(valor::integer, 30) into v_comida_def from gr_config where clave = 'comida_min';
      if v_horas > 6 then v_comida := coalesce(v_comida_def, 30); end if;
    end if;
    v_extra := greatest(round(((v_horas - v_comida / 60.0) - 8) * 2) / 2, 0);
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


-- Corregir los días que hoy tienen incidencia (o nada) pero sí tienen checada de entrada
do $$
declare r record;
begin
  for r in select distinct c.trabajador_id, gr_fecha_local(c.momento) as fecha
             from gr_checadas c
            where not c.anulada and c.tipo = 'entrada'
              and not exists (select 1 from gr_asistencia a
                               where a.trabajador_id = c.trabajador_id and a.fecha = gr_fecha_local(c.momento)
                                 and a.tipo = 'trabajado' and a.origen = 'checador')
  loop
    perform gr_recalcular_dia(r.trabajador_id, r.fecha);
  end loop;
end $$;

insert into gr_config values ('version', '5') on conflict (clave) do update set valor = '5';
