-- =====================================================================
--  GRIMAR PERSONAL — actualización v6
--  * No se pueden registrar checadas con hora futura (correcciones del patrón).
--  * Después de checar la salida, el trabajador ya no puede volver a checar ese día.
--  * El trabajador ve el motivo de las checadas corregidas o anuladas.
--  Se corre DESPUÉS de v5. Se puede correr más de una vez. No borra datos.
-- =====================================================================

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
  if not found or ult.momento <= now() - interval '16 hours'
     or (ult.tipo = 'salida' and gr_fecha_local(ult.momento) < gr_fecha_local(now())) then
    v_permitidos := array['entrada'];
  elsif ult.tipo = 'salida' then
    -- ya checó su salida hoy: terminó su día (si fue un error, el patrón lo corrige)
    return json_build_object('ok', false, 'error', 'Ya checaste tu salida de hoy. Si fue un error, avisa a tu patrón.');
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
  if p_momento is not null and p_momento > now() + interval '2 minutes' then
    return json_build_object('ok', false, 'error', 'No se puede registrar una hora que todavía no pasa.');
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


-- El trabajador también ve el motivo de las correcciones y anulaciones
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

revoke execute on function gr_app_checar(text, text, double precision, double precision, text) from public, anon, authenticated;
grant execute on function gr_app_checar(text, text, double precision, double precision, text) to anon;
revoke execute on function gr_admin_corregir_checada(bigint, text, text, timestamptz, text) from public, anon;
grant execute on function gr_admin_corregir_checada(bigint, text, text, timestamptz, text) to authenticated;

insert into gr_config values ('version', '6') on conflict (clave) do update set valor = '6';
