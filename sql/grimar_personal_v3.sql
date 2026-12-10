-- =====================================================================
--  GRIMAR PERSONAL — actualización v3: comida y hora de entrada por día
--  Se corre DESPUÉS de grimar_personal.sql. No borra datos.
--  Se puede correr más de una vez.
-- =====================================================================

-- 1) Checadas de comida
alter table gr_checadas drop constraint if exists gr_checadas_tipo_check;
alter table gr_checadas add constraint gr_checadas_tipo_check
  check (tipo in ('entrada','salida','salida_comida','regreso_comida'));

-- 2) Minutos de comida descontados en cada día calculado por el checador
alter table gr_asistencia add column if not exists comida_min integer;

-- 3) Hora de entrada de cada día (la avisa el patrón el día anterior)
create table if not exists gr_horarios (
  fecha date primary key,
  hora_entrada text not null,          -- 'HH:MM'
  nota text,
  actualizado timestamptz not null default now()
);
alter table gr_horarios enable row level security;
drop policy if exists admin_todo on gr_horarios;
create policy admin_todo on gr_horarios for all to authenticated using (gr_es_admin()) with check (gr_es_admin());
grant select, insert, update, delete on gr_horarios to authenticated;
drop trigger if exists bitacora on gr_horarios;
create trigger bitacora after insert or update or delete on gr_horarios for each row execute function gr_bitacora_trigger();

-- bitácora: gr_horarios usa "fecha" como identificador
create or replace function gr_bitacora_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_despues jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('UPDATE','INSERT') then v_despues := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_antes - 'actualizado') = (v_despues - 'actualizado') then return new; end if;
  insert into gr_bitacora (usuario, tabla, accion, registro_id, antes, despues)
  values (coalesce(auth.jwt() ->> 'email', nullif(current_setting('gr.usuario', true), ''), 'sistema'),
          tg_table_name, lower(tg_op),
          coalesce(v_despues ->> 'id', v_antes ->> 'id', v_despues ->> 'fecha', v_antes ->> 'fecha', v_despues ->> 'clave', v_antes ->> 'clave'),
          v_antes, v_despues);
  return coalesce(new, old);
end $$;

insert into gr_config values ('comida_min', '30') on conflict (clave) do nothing;

-- 4) Cálculo del día: primera entrada, última salida, menos la comida
create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare
  a gr_asistencia; c record;
  v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
  v_comida numeric := 0; v_inicio_comida timestamptz := null; v_marco_comida boolean := false;
  v_comida_def integer; v_horas numeric;
begin
  select * into a from gr_asistencia where trabajador_id = p_trabajador_id and fecha = p_fecha;
  if found and a.origen = 'manual' then return; end if;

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
         horas_extra = excluded.horas_extra, comida_min = excluded.comida_min, incidencia_id = null, actualizado = now()
   where gr_asistencia.origen = 'checador';
end $$;

-- 5) Checar con tipo elegido (entrada / salir a comer / regresar / salida)
drop function if exists gr_app_checar(text, text, double precision, double precision);
create or replace function gr_app_checar(p_token text, p_qr text, p_lat double precision, p_lng double precision, p_tipo text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  t gr_trabajadores; ult gr_checadas;
  v_tipo text; v_permitidos text[]; v_ya_comio boolean;
  v_dist integer; v_fuera boolean := false;
  v_qr text; v_lat double precision; v_lng double precision; v_radio integer;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  select * into ult from gr_checadas where trabajador_id = t.id and not anulada order by momento desc limit 1;
  if found and ult.momento > now() - interval '2 minutes' and ult.momento <= now() then
    return json_build_object('ok', true, 'repetida', true, 'tipo', ult.tipo, 'momento', ult.momento, 'nombre', t.nombre);
  end if;

  -- qué puede checar ahora
  if not found or ult.tipo = 'salida' or ult.momento <= now() - interval '16 hours' then
    v_permitidos := array['entrada'];
  elsif ult.tipo = 'salida_comida' then
    v_permitidos := array['regreso_comida','salida'];
  else  -- entrada o regreso_comida
    -- ¿ya salió a comer en este turno? (después de la última entrada)
    select exists (select 1 from gr_checadas c where c.trabajador_id = t.id and not c.anulada and c.tipo = 'salida_comida'
                    and c.momento > (select max(e.momento) from gr_checadas e where e.trabajador_id = t.id and not e.anulada
                                       and e.tipo = 'entrada' and e.momento > now() - interval '16 hours'))
      into v_ya_comio;
    v_permitidos := case when v_ya_comio then array['salida'] else array['salida','salida_comida'] end;
  end if;
  v_tipo := coalesce(p_tipo, v_permitidos[1]);
  if not (v_tipo = any(v_permitidos)) then
    return json_build_object('ok', false, 'error', 'Ahora no puedes checar eso. Actualiza la app e intenta otra vez.');
  end if;

  -- Entrada y salida se checan en el taller con el QR; la comida es en la calle (sin QR)
  if v_tipo in ('entrada','salida') then
    select valor into v_qr from gr_config where clave = 'qr_token';
    if v_qr is null or p_qr is distinct from v_qr then
      return json_build_object('ok', false, 'error', 'Ese no es el código QR del taller.');
    end if;
  end if;

  select valor::double precision into v_lat from gr_config where clave = 'taller_lat';
  select valor::double precision into v_lng from gr_config where clave = 'taller_lng';
  select coalesce(valor::integer, 150) into v_radio from gr_config where clave = 'taller_radio_m';
  if v_lat is not null and p_lat is not null then
    v_dist := gr_distancia_m(v_lat, v_lng, p_lat, p_lng);
    v_fuera := v_dist > coalesce(v_radio, 150);
  elsif v_lat is not null then
    v_fuera := true;
  end if;
  if v_tipo in ('salida_comida','regreso_comida') then v_fuera := false; end if;  -- se come fuera del taller

  perform set_config('gr.usuario', 'trabajador:' || t.usuario, true);
  insert into gr_checadas (trabajador_id, tipo, lat, lng, distancia_m, fuera_de_rango, registrado_por)
  values (t.id, v_tipo, p_lat, p_lng, v_dist, v_fuera, 'trabajador:' || t.usuario)
  returning * into ult;
  return json_build_object('ok', true, 'tipo', ult.tipo, 'momento', ult.momento, 'nombre', t.nombre,
                           'fuera_de_rango', v_fuera, 'distancia_m', v_dist);
end $$;

-- 6) Lo que ve el trabajador: se agregan horarios de entrada y minutos de comida
create or replace function gr_app_mis_datos(p_token text, p_desde date, p_hasta date)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  return json_build_object('ok', true, 'ahora', now(), 'hoy', gr_hoy(),
    'trabajador', json_build_object('id', t.id, 'nombre', t.nombre, 'usuario', t.usuario, 'rango', t.rango,
                                    'fecha_ingreso', t.fecha_ingreso, 'sueldo_diario', t.sueldo_diario),
    'vacaciones', gr_vacaciones_resumen(t.id),
    'horarios', coalesce((select json_agg(json_build_object('fecha', fecha, 'hora_entrada', hora_entrada, 'nota', nota) order by fecha)
                            from gr_horarios where fecha between gr_hoy() - 1 and gr_hoy() + 7), '[]'::json),
    'hora_entrada_normal', (select valor from gr_config where clave = 'hora_entrada'),
    'comida_min', (select valor from gr_config where clave = 'comida_min'),
    'checadas', coalesce((select json_agg(x order by x.momento desc) from (
        select tipo, momento, fuera_de_rango, origen, anulada from gr_checadas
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

-- 7) Corrección de checadas: acepta los tipos de comida
create or replace function gr_admin_corregir_checada(p_checada_id bigint, p_trabajador_id text,
                                                     p_tipo text, p_momento timestamptz, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  if coalesce(trim(p_motivo), '') = '' then return json_build_object('ok', false, 'error', 'Escribe el motivo.'); end if;
  if p_momento is not null and p_tipo not in ('entrada','salida','salida_comida','regreso_comida') then
    return json_build_object('ok', false, 'error', 'Tipo de checada no válido.');
  end if;
  if p_checada_id is not null then
    update gr_checadas set anulada = true, anulada_motivo = p_motivo where id = p_checada_id;
  end if;
  if p_momento is not null then
    insert into gr_checadas (trabajador_id, tipo, momento, origen, corrige_a, motivo, registrado_por)
    values (p_trabajador_id, p_tipo, p_momento, 'correccion', p_checada_id, p_motivo, auth.jwt() ->> 'email')
    returning id into v_id;
  end if;
  return json_build_object('ok', true, 'id', v_id);
end $$;

-- Permisos
revoke execute on function gr_app_checar(text, text, double precision, double precision, text) from public, anon, authenticated;
grant execute on function gr_app_checar(text, text, double precision, double precision, text) to anon;
revoke execute on function gr_app_mis_datos(text, date, date) from public, authenticated;
grant execute on function gr_app_mis_datos(text, date, date) to anon;
revoke execute on function gr_admin_corregir_checada(bigint, text, text, timestamptz, text) from public, anon;
grant execute on function gr_admin_corregir_checada(bigint, text, text, timestamptz, text) to authenticated;
revoke execute on function gr_recalcular_dia(text, date) from public, anon, authenticated;
revoke execute on function gr_bitacora_trigger() from public, anon, authenticated;

insert into gr_config values ('version', '3') on conflict (clave) do update set valor = '3';
