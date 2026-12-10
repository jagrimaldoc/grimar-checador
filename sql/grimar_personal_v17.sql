-- GRIMAR Personal v17: sábado de 9:00 a 17:00 en 2026 (48 h a la semana).
-- 2027: 9:00–15:00 (46 h) · 2028: 4 h (44) · 2029: 2 h (42) · 2030: no se trabaja (40). Se puede correr varias veces.

create or replace function gr_jornada_dia(p_fecha date)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_anio int := extract(year from p_fecha); v_cfg text;
begin
  if extract(isodow from p_fecha) = 7 then return null; end if;          -- domingo: descanso
  if exists (select 1 from gr_horarios where fecha = p_fecha) then
    return case when extract(isodow from p_fecha) = 6 then coalesce((select valor::numeric from gr_config where clave = 'sabado_horas_' || v_anio),
             case when v_anio <= 2026 then 8 when v_anio = 2027 then 6 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end) else 8 end;
  end if;
  if gr_es_festivo(p_fecha) then return null; end if;                    -- festivo sin hora puesta: descanso
  if extract(isodow from p_fecha) = 6 then
    select valor into v_cfg from gr_config where clave = 'sabado_horas_' || v_anio;
    if v_cfg is not null and v_cfg <> '' then return v_cfg::numeric; end if;
    return case when v_anio <= 2026 then 8 when v_anio = 2027 then 6 when v_anio = 2028 then 4 when v_anio = 2029 then 2 else 0 end;
  end if;
  return 8;
end $$;



-- Recalcular los sábados del checador desde el 07-dic-2026
do $$ declare x record; begin
  for x in select distinct trabajador_id, fecha from gr_asistencia where origen = 'checador' and fecha >= date '2026-12-07' and extract(isodow from fecha) = 6 loop
    perform gr_recalcular_dia(x.trabajador_id, x.fecha);
  end loop;
end $$;
insert into gr_config values ('version', '17') on conflict (clave) do update set valor = '17';
