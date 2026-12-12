-- =====================================================================
--  GRIMAR PERSONAL — base de datos (proyecto Supabase "Trabajos GRIMAR")
--  Versión de esquema 2. Todas las tablas empiezan con gr_ ;
--  no toca nada de la agenda. Se puede correr más de una vez sin borrar datos.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- Si existe la versión 1 (vacía, de prueba), se quita para crear la versión 2.
do $$
declare v_es2 boolean := false;
begin
  if to_regclass('public.gr_config') is not null then
    execute 'select exists (select 1 from gr_config where clave = ''esquema'' and valor = ''2'')' into v_es2;
  end if;
  if to_regclass('public.gr_config') is not null and not v_es2 then
    drop table if exists gr_bitacora, gr_sesiones, gr_cierres, gr_abonos, gr_prestamos, gr_movimientos,
                         gr_conceptos, gr_asistencia, gr_checadas, gr_credenciales, gr_trabajadores,
                         gr_incidencias, gr_config cascade;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Administradores (correo con el que entra al programa de la PC)
-- ---------------------------------------------------------------------
create table if not exists gr_admins (email text primary key);
insert into gr_admins values ('jagrimaldoc@gmail.com') on conflict do nothing;

create or replace function gr_es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from gr_admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

create or replace function gr_id() returns text language sql volatile as $$
  select replace(gen_random_uuid()::text, '-', '');
$$;

-- ---------------------------------------------------------------------
-- Tablas (mismos datos que la app de sueldos v42)
-- ---------------------------------------------------------------------
create table if not exists gr_config (clave text primary key, valor text);

create table if not exists gr_trabajadores (
  id text primary key default gr_id(),
  nombre text not null,
  sueldo_diario numeric(10,2) not null default 0,
  fecha_ingreso date,
  rango text,                    -- maestro / ayudante / aprendiz
  fecha_baja date,
  usuario text unique,           -- usuario para la app del trabajador
  actualizado timestamptz not null default now()
);

-- Contraseñas de la app del trabajador (cifradas; nadie puede leer esta tabla)
create table if not exists gr_credenciales (
  trabajador_id text primary key references gr_trabajadores(id) on delete cascade,
  password_hash text not null,
  intentos_fallidos int not null default 0,
  bloqueado_hasta timestamptz
);

create table if not exists gr_incidencias (
  id text primary key default gr_id(),
  nombre text not null,
  pagable boolean not null default false
);

create table if not exists gr_conceptos (
  id text primary key default gr_id(),
  nombre text not null,
  tipo text not null check (tipo in ('bono','descuento')),
  cancela_con_falta boolean not null default false,
  monto_default numeric(10,2),
  por_rango boolean not null default false,
  montos_por_rango jsonb,
  por_cantidad boolean not null default false,
  es_sistema boolean not null default false
);

-- Un registro por trabajador por día
create table if not exists gr_asistencia (
  id text primary key default gr_id(),
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  fecha date not null,
  tipo text not null check (tipo in ('trabajado','incidencia')),
  hora_entrada text,             -- 'HH:MM'
  hora_salida text,
  horas_extra numeric(5,2) not null default 0,
  incidencia_id text references gr_incidencias(id) on delete set null,
  origen text not null default 'manual' check (origen in ('checador','manual')),
  actualizado timestamptz not null default now(),
  unique (trabajador_id, fecha)
);

create table if not exists gr_movimientos (
  id text primary key default gr_id(),
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  fecha date not null,
  concepto_id text references gr_conceptos(id) on delete set null,
  monto numeric(10,2) not null
);

create table if not exists gr_prestamos (
  id text primary key default gr_id(),
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  monto numeric(10,2) not null,
  fecha date not null,
  nota text,
  categoria text
);

create table if not exists gr_abonos (
  id text primary key default gr_id(),
  prestamo_id text not null references gr_prestamos(id) on delete cascade,
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  monto numeric(10,2) not null,
  fecha date not null,
  movimiento_id text,
  efectivo boolean not null default false
);

-- Checadas: nunca se borran. Una corrección anula la original y crea otra.
create table if not exists gr_checadas (
  id bigserial primary key,
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  tipo text not null check (tipo in ('entrada','salida')),
  momento timestamptz not null default now(),
  lat double precision,
  lng double precision,
  distancia_m integer,
  fuera_de_rango boolean not null default false,
  origen text not null default 'app' check (origen in ('app','correccion')),
  corrige_a bigint references gr_checadas(id),
  motivo text,
  anulada boolean not null default false,
  anulada_motivo text,
  registrado_por text,
  registrado_en timestamptz not null default now()
);
create index if not exists gr_checadas_trab_mom on gr_checadas (trabajador_id, momento);

create table if not exists gr_sesiones (
  token text primary key,
  trabajador_id text not null references gr_trabajadores(id) on delete cascade,
  creada timestamptz not null default now(),
  ultima timestamptz not null default now()
);

create table if not exists gr_bitacora (
  id bigserial primary key,
  momento timestamptz not null default now(),
  usuario text,
  tabla text not null,
  accion text not null,
  registro_id text,
  antes jsonb,
  despues jsonb
);

-- ---------------------------------------------------------------------
-- Seguridad
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['gr_admins','gr_config','gr_trabajadores','gr_credenciales','gr_incidencias','gr_conceptos',
                           'gr_asistencia','gr_movimientos','gr_prestamos','gr_abonos','gr_checadas','gr_sesiones','gr_bitacora'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists admin_todo on %I', t);
  end loop;
  foreach t in array array['gr_config','gr_trabajadores','gr_incidencias','gr_conceptos',
                           'gr_asistencia','gr_movimientos','gr_prestamos','gr_abonos'] loop
    execute format('create policy admin_todo on %I for all to authenticated using (gr_es_admin()) with check (gr_es_admin())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
  foreach t in array array['gr_checadas','gr_bitacora','gr_admins'] loop
    execute format('create policy admin_todo on %I for select to authenticated using (gr_es_admin())', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
grant usage, select on all sequences in schema public to authenticated;

-- ---------------------------------------------------------------------
-- Bitácora automática
-- ---------------------------------------------------------------------
create or replace function gr_bitacora_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_antes jsonb; v_despues jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then v_antes := to_jsonb(old); end if;
  if tg_op in ('UPDATE','INSERT') then v_despues := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and (v_antes - 'actualizado') = (v_despues - 'actualizado') then return new; end if;
  insert into gr_bitacora (usuario, tabla, accion, registro_id, antes, despues)
  values (coalesce(auth.jwt() ->> 'email', nullif(current_setting('gr.usuario', true), ''), 'sistema'),
          tg_table_name, lower(tg_op), coalesce(v_despues ->> 'id', v_antes ->> 'id'), v_antes, v_despues);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['gr_trabajadores','gr_incidencias','gr_conceptos','gr_asistencia','gr_movimientos',
                           'gr_prestamos','gr_abonos','gr_checadas','gr_config'] loop
    execute format('drop trigger if exists bitacora on %I', t);
    execute format('create trigger bitacora after insert or update or delete on %I for each row execute function gr_bitacora_trigger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function gr_hoy() returns date language sql stable as $$
  select (now() at time zone 'America/Mexico_City')::date;
$$;
create or replace function gr_fecha_local(m timestamptz) returns date language sql stable as $$
  select (m at time zone 'America/Mexico_City')::date;
$$;
create or replace function gr_hhmm(m timestamptz) returns text language sql stable as $$
  select to_char(m at time zone 'America/Mexico_City', 'HH24:MI');
$$;
create or replace function gr_distancia_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns integer language sql immutable as $$
  select round(2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )))::integer;
$$;
create or replace function gr_normalizar(s text) returns text language sql immutable as $$
  select lower(translate(trim(coalesce(s, '')), 'ÁÉÍÓÚÜáéíóúü', 'AEIOUUaeiouu'));
$$;

-- Días de vacaciones por años cumplidos (misma tabla que la app v42)
create or replace function gr_dias_vacaciones_por_anio(anios int)
returns int language sql immutable as $$
  select case when anios < 1 then 0 when anios = 1 then 12 when anios = 2 then 14 when anios = 3 then 16
              when anios = 4 then 18 when anios = 5 then 20 when anios <= 10 then 22 when anios <= 15 then 24
              when anios <= 20 then 26 when anios <= 25 then 28 else 30 end;
$$;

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
   where a.trabajador_id = t.id and a.tipo = 'incidencia' and gr_normalizar(i.nombre) = 'vacaciones'
     and a.fecha >= v_inicio and a.fecha < v_fin;
  return json_build_object('tiene_fecha', true, 'anios', v_anios, 'corresponden', v_corresp, 'usados', v_usados,
                           'disponibles', greatest(v_corresp - v_usados, 0), 'desde', v_inicio, 'hasta', v_fin - 1,
                           'proximo_aniversario', v_fin, 'dias_proximo', gr_dias_vacaciones_por_anio(v_anios + 1));
end $$;

-- Llena el día con las checadas (no toca días capturados a mano)
create or replace function gr_recalcular_dia(p_trabajador_id text, p_fecha date)
returns void language plpgsql security definer set search_path = public as $$
declare a gr_asistencia; v_ent timestamptz; v_sal timestamptz; v_extra numeric := 0;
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
    -- igual que la app v42: horas arriba de 8, redondeadas a media hora
    v_extra := greatest(round(((extract(epoch from (date_trunc('minute', v_sal) - date_trunc('minute', v_ent))) / 3600.0) - 8) * 2) / 2, 0);
  end if;
  insert into gr_asistencia (id, trabajador_id, fecha, tipo, hora_entrada, hora_salida, horas_extra, origen)
  values (gr_id(), p_trabajador_id, p_fecha, 'trabajado', gr_hhmm(v_ent), case when v_sal is null then null else gr_hhmm(v_sal) end, v_extra, 'checador')
  on conflict (trabajador_id, fecha) do update
     set tipo = 'trabajado', hora_entrada = excluded.hora_entrada, hora_salida = excluded.hora_salida,
         horas_extra = excluded.horas_extra, incidencia_id = null, actualizado = now()
   where gr_asistencia.origen = 'checador';
end $$;

create or replace function gr_checadas_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform gr_recalcular_dia(new.trabajador_id, gr_fecha_local(new.momento));
  if tg_op = 'UPDATE' and gr_fecha_local(old.momento) <> gr_fecha_local(new.momento) then
    perform gr_recalcular_dia(old.trabajador_id, gr_fecha_local(old.momento));
  end if;
  return new;
end $$;
drop trigger if exists recalcular on gr_checadas;
create trigger recalcular after insert or update on gr_checadas for each row execute function gr_checadas_trigger();

-- =====================================================================
--  APP DEL TRABAJADOR
-- =====================================================================
create or replace function gr_sesion(p_token text)
returns gr_trabajadores language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores;
begin
  select tr.* into t from gr_sesiones s join gr_trabajadores tr on tr.id = s.trabajador_id
   where s.token = p_token and s.ultima > now() - interval '180 days'
     and (tr.fecha_baja is null or tr.fecha_baja >= gr_hoy());
  if found then update gr_sesiones set ultima = now() where token = p_token; end if;
  return t;
end $$;

create or replace function gr_app_login(p_usuario text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores; c gr_credenciales; v_token text;
begin
  select * into t from gr_trabajadores where lower(usuario) = lower(trim(p_usuario));
  if found then select * into c from gr_credenciales where trabajador_id = t.id; end if;
  if t.id is null or c.trabajador_id is null then
    return json_build_object('ok', false, 'error', 'Usuario o contraseña incorrectos.');
  end if;
  if t.fecha_baja is not null and t.fecha_baja < gr_hoy() then
    return json_build_object('ok', false, 'error', 'Tu usuario está dado de baja.');
  end if;
  if c.bloqueado_hasta is not null and c.bloqueado_hasta > now() then
    return json_build_object('ok', false, 'error', 'Demasiados intentos. Espera 15 minutos o pide ayuda a tu patrón.');
  end if;
  if c.password_hash <> extensions.crypt(p_password, c.password_hash) then
    update gr_credenciales
       set intentos_fallidos = intentos_fallidos + 1,
           bloqueado_hasta = case when intentos_fallidos + 1 >= 5 then now() + interval '15 minutes' end
     where trabajador_id = t.id;
    return json_build_object('ok', false, 'error', 'Usuario o contraseña incorrectos.');
  end if;
  update gr_credenciales set intentos_fallidos = 0, bloqueado_hasta = null where trabajador_id = t.id;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into gr_sesiones (token, trabajador_id) values (v_token, t.id);
  return json_build_object('ok', true, 'token', v_token, 'nombre', t.nombre);
end $$;

create or replace function gr_app_logout(p_token text)
returns json language sql security definer set search_path = public as $$
  delete from gr_sesiones where token = p_token;
  select json_build_object('ok', true);
$$;

create or replace function gr_app_cambiar_password(p_token text, p_actual text, p_nueva text)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores; c gr_credenciales;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  select * into c from gr_credenciales where trabajador_id = t.id;
  if c.password_hash <> extensions.crypt(p_actual, c.password_hash) then
    return json_build_object('ok', false, 'error', 'La contraseña actual no es correcta.');
  end if;
  if length(coalesce(p_nueva, '')) < 6 then
    return json_build_object('ok', false, 'error', 'La nueva contraseña debe tener al menos 6 caracteres.');
  end if;
  update gr_credenciales set password_hash = extensions.crypt(p_nueva, extensions.gen_salt('bf')) where trabajador_id = t.id;
  return json_build_object('ok', true);
end $$;

create or replace function gr_app_checar(p_token text, p_qr text, p_lat double precision, p_lng double precision)
returns json language plpgsql security definer set search_path = public as $$
declare
  t gr_trabajadores; ult gr_checadas;
  v_tipo text; v_dist integer; v_fuera boolean := false;
  v_qr text; v_lat double precision; v_lng double precision; v_radio integer;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  select valor into v_qr from gr_config where clave = 'qr_token';
  if v_qr is null or p_qr is distinct from v_qr then
    return json_build_object('ok', false, 'error', 'Ese no es el código QR del taller.');
  end if;
  select * into ult from gr_checadas where trabajador_id = t.id and not anulada order by momento desc limit 1;
  if found and ult.momento > now() - interval '2 minutes' and ult.momento <= now() then
    return json_build_object('ok', true, 'repetida', true, 'tipo', ult.tipo, 'momento', ult.momento, 'nombre', t.nombre);
  end if;
  if found and ult.tipo = 'entrada' and ult.momento > now() - interval '16 hours' then v_tipo := 'salida';
  else v_tipo := 'entrada'; end if;

  select valor::double precision into v_lat from gr_config where clave = 'taller_lat';
  select valor::double precision into v_lng from gr_config where clave = 'taller_lng';
  select coalesce(valor::integer, 150) into v_radio from gr_config where clave = 'taller_radio_m';
  if v_lat is not null and p_lat is not null then
    v_dist := gr_distancia_m(v_lat, v_lng, p_lat, p_lng);
    v_fuera := v_dist > coalesce(v_radio, 150);
  elsif v_lat is not null then
    v_fuera := true;
  end if;

  perform set_config('gr.usuario', 'trabajador:' || t.usuario, true);
  insert into gr_checadas (trabajador_id, tipo, lat, lng, distancia_m, fuera_de_rango, registrado_por)
  values (t.id, v_tipo, p_lat, p_lng, v_dist, v_fuera, 'trabajador:' || t.usuario)
  returning * into ult;
  return json_build_object('ok', true, 'tipo', ult.tipo, 'momento', ult.momento, 'nombre', t.nombre,
                           'fuera_de_rango', v_fuera, 'distancia_m', v_dist);
end $$;

-- Todo lo que el trabajador ve en su app (rango de fechas)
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
    'checadas', coalesce((select json_agg(x order by x.momento desc) from (
        select tipo, momento, fuera_de_rango, origen, anulada from gr_checadas
         where trabajador_id = t.id and gr_fecha_local(momento) between p_desde and p_hasta) x), '[]'::json),
    'asistencia', coalesce((select json_agg(x order by x.fecha) from (
        select a.id, a.fecha, a.tipo, a.hora_entrada, a.hora_salida, a.horas_extra, a.incidencia_id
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

-- =====================================================================
--  FUNCIONES DEL ADMINISTRADOR
-- =====================================================================
create or replace function gr_admin_usuario(p_trabajador_id text, p_usuario text, p_password text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  if coalesce(trim(p_usuario), '') = '' then return json_build_object('ok', false, 'error', 'Escribe el usuario.'); end if;
  if exists (select 1 from gr_trabajadores where lower(usuario) = lower(trim(p_usuario)) and id <> p_trabajador_id) then
    return json_build_object('ok', false, 'error', 'Ese usuario ya lo tiene otro trabajador.');
  end if;
  if p_password is not null and length(p_password) < 6 then
    return json_build_object('ok', false, 'error', 'La contraseña debe tener al menos 6 caracteres.');
  end if;
  update gr_trabajadores set usuario = lower(trim(p_usuario)) where id = p_trabajador_id;
  if p_password is not null then
    insert into gr_credenciales (trabajador_id, password_hash)
    values (p_trabajador_id, extensions.crypt(p_password, extensions.gen_salt('bf')))
    on conflict (trabajador_id) do update
       set password_hash = excluded.password_hash, intentos_fallidos = 0, bloqueado_hasta = null;
    delete from gr_sesiones where trabajador_id = p_trabajador_id;
  else
    update gr_credenciales set intentos_fallidos = 0, bloqueado_hasta = null where trabajador_id = p_trabajador_id;
  end if;
  return json_build_object('ok', true);
end $$;

create or replace function gr_admin_info_usuarios()
returns json language plpgsql security definer set search_path = public as $$
begin
  if not gr_es_admin() then return '[]'::json; end if;
  return coalesce((select json_agg(json_build_object(
      'id', t.id, 'usuario', t.usuario, 'tiene_password', c.trabajador_id is not null,
      'bloqueado', c.bloqueado_hasta is not null and c.bloqueado_hasta > now(),
      'ultima_sesion', (select max(ultima) from gr_sesiones s where s.trabajador_id = t.id)))
    from gr_trabajadores t left join gr_credenciales c on c.trabajador_id = t.id), '[]'::json);
end $$;

create or replace function gr_admin_corregir_checada(p_checada_id bigint, p_trabajador_id text,
                                                     p_tipo text, p_momento timestamptz, p_motivo text)
returns json language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  if coalesce(trim(p_motivo), '') = '' then return json_build_object('ok', false, 'error', 'Escribe el motivo.'); end if;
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

-- Devolver un día a "automático" (que lo vuelvan a llenar las checadas)
create or replace function gr_admin_dia_automatico(p_trabajador_id text, p_fecha date)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  delete from gr_asistencia where trabajador_id = p_trabajador_id and fecha = p_fecha;
  perform gr_recalcular_dia(p_trabajador_id, p_fecha);
  return json_build_object('ok', true);
end $$;

create or replace function gr_admin_nuevo_qr()
returns json language plpgsql security definer set search_path = public as $$
declare v text := 'GRIMAR-' || encode(extensions.gen_random_bytes(16), 'hex');
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  insert into gr_config values ('qr_token', v) on conflict (clave) do update set valor = excluded.valor;
  return json_build_object('ok', true, 'qr_token', v);
end $$;

-- Valores iniciales
insert into gr_config values ('esquema', '2') on conflict (clave) do update set valor = '2';
insert into gr_config values ('qr_token', 'GRIMAR-' || encode(extensions.gen_random_bytes(16), 'hex')) on conflict (clave) do nothing;
insert into gr_config values ('taller_radio_m', '150') on conflict (clave) do nothing;

-- Permisos de funciones (solo las gr_; no se toca ninguna función de la agenda)
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'gr\_%' loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.firma);
  end loop;
end $$;
grant execute on function gr_app_login(text, text) to anon;
grant execute on function gr_app_logout(text) to anon;
grant execute on function gr_app_cambiar_password(text, text, text) to anon;
grant execute on function gr_app_checar(text, text, double precision, double precision) to anon;
grant execute on function gr_app_mis_datos(text, date, date) to anon;
grant execute on function gr_es_admin() to authenticated;
grant execute on function gr_id() to authenticated;
grant execute on function gr_admin_usuario(text, text, text) to authenticated;
grant execute on function gr_admin_info_usuarios() to authenticated;
grant execute on function gr_admin_corregir_checada(bigint, text, text, timestamptz, text) to authenticated;
grant execute on function gr_admin_dia_automatico(text, date) to authenticated;
grant execute on function gr_admin_nuevo_qr() to authenticated;
grant execute on function gr_hoy() to anon, authenticated;
grant execute on function gr_fecha_local(timestamptz) to anon, authenticated;
grant execute on function gr_hhmm(timestamptz) to anon, authenticated;
grant execute on function gr_normalizar(text) to anon, authenticated;
grant execute on function gr_dias_vacaciones_por_anio(int) to anon, authenticated;
grant execute on function gr_distancia_m(double precision, double precision, double precision, double precision) to anon, authenticated;

-- ===================== ACTUALIZACIÓN v3 (incluida) =====================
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

-- ===================== ACTUALIZACIÓN v4 (incluida) =====================
-- =====================================================================
--  GRIMAR PERSONAL — actualización v4: recibos de nómina timbrados (Aspel)
--  Se corre DESPUÉS de las versiones anteriores. No borra datos.
--  Se puede correr más de una vez.
-- =====================================================================

-- 1) Datos fiscales del trabajador (para reconocer su XML)
alter table gr_trabajadores add column if not exists rfc text;
alter table gr_trabajadores add column if not exists curp text;
alter table gr_trabajadores add column if not exists nss text;

-- 2) Recibos timbrados (datos leídos del XML)
create table if not exists gr_recibos (
  id              text primary key default gen_random_uuid()::text,
  trabajador_id   text not null references gr_trabajadores(id) on delete cascade,
  uuid            text not null unique,              -- folio fiscal
  fecha_pago      date,
  periodo_inicio  date,
  periodo_fin     date,
  dias_pagados    numeric,
  percepciones    numeric not null default 0,
  otros_pagos     numeric not null default 0,         -- ej. subsidio al empleo
  deducciones     numeric not null default 0,
  isr             numeric not null default 0,         -- deducción tipo 002
  imss            numeric not null default 0,         -- deducción tipo 001
  neto            numeric not null default 0,
  detalle         jsonb,                              -- percepciones/deducciones/otros pagos línea por línea
  fecha_timbrado  timestamptz,
  cancelado       boolean not null default false,
  tiene_pdf       boolean not null default false,
  subido          timestamptz not null default now(),
  actualizado     timestamptz not null default now()
);
create index if not exists gr_recibos_trab on gr_recibos (trabajador_id, periodo_fin);

-- 3) Archivos (XML y PDF) aparte, para no llenar la bitácora
create table if not exists gr_recibos_archivos (
  recibo_id  text primary key references gr_recibos(id) on delete cascade,
  xml        text,
  pdf        text        -- PDF en base64
);

alter table gr_recibos enable row level security;
alter table gr_recibos_archivos enable row level security;
drop policy if exists admin_todo on gr_recibos;
create policy admin_todo on gr_recibos for all to authenticated using (gr_es_admin()) with check (gr_es_admin());
drop policy if exists admin_todo on gr_recibos_archivos;
create policy admin_todo on gr_recibos_archivos for all to authenticated using (gr_es_admin()) with check (gr_es_admin());
grant select, insert, update, delete on gr_recibos, gr_recibos_archivos to authenticated;
revoke all on gr_recibos, gr_recibos_archivos from anon;
drop trigger if exists bitacora on gr_recibos;
create trigger bitacora after insert or update or delete on gr_recibos for each row execute function gr_bitacora_trigger();

-- 4) App del trabajador: sus recibos timbrados (solo los suyos)
create or replace function gr_app_mis_recibos(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  return json_build_object('ok', true, 'recibos', coalesce((select json_agg(x order by x.periodo_fin desc) from (
    select id, uuid, fecha_pago, periodo_inicio, periodo_fin, dias_pagados, percepciones, otros_pagos, deducciones,
           isr, imss, neto, detalle, fecha_timbrado, cancelado, tiene_pdf
      from gr_recibos where trabajador_id = t.id) x), '[]'::json));
end $$;

create or replace function gr_app_recibo_archivo(p_token text, p_id text, p_tipo text)
returns json language plpgsql security definer set search_path = public as $$
declare t gr_trabajadores; v text; u text;
begin
  t := gr_sesion(p_token);
  if t.id is null then return json_build_object('ok', false, 'sesion', false, 'error', 'Tu sesión terminó. Vuelve a entrar.'); end if;
  select case when p_tipo = 'pdf' then a.pdf else a.xml end, r.uuid into v, u
    from gr_recibos r join gr_recibos_archivos a on a.recibo_id = r.id
   where r.id = p_id and r.trabajador_id = t.id;
  if v is null then return json_build_object('ok', false, 'error', 'Ese archivo no está disponible.'); end if;
  return json_build_object('ok', true, 'uuid', u, 'contenido', v);
end $$;

revoke execute on function gr_app_mis_recibos(text) from public, authenticated;
grant execute on function gr_app_mis_recibos(text) to anon;
revoke execute on function gr_app_recibo_archivo(text, text, text) from public, authenticated;
grant execute on function gr_app_recibo_archivo(text, text, text) to anon;

insert into gr_config values ('version', '4') on conflict (clave) do update set valor = '4';

-- 5) Empezar de cero (el día del alta en el IMSS). Conserva configuración, QR, horarios, catálogos y bitácora.
create or replace function gr_admin_empezar_de_cero(p_confirmacion text)
returns json language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not gr_es_admin() then return json_build_object('ok', false, 'error', 'Sin permiso.'); end if;
  if p_confirmacion is distinct from 'EMPEZAR DE CERO' then return json_build_object('ok', false, 'error', 'Falta la confirmación.'); end if;
  select count(*) into n from gr_trabajadores;
  delete from gr_checadas where true;            -- 'where true': Supabase exige WHERE en DELETE; primero (se referencian entre sí por correcciones)
  delete from gr_trabajadores where true;        -- borra en cascada días, bonos, préstamos, abonos, recibos, usuarios y sesiones
  delete from gr_conceptos where es_sistema and nombre ilike 'abono a prestamo - %';
  insert into gr_bitacora (usuario, tabla, accion, registro_id, antes, despues)
  values (coalesce(auth.jwt() ->> 'email', 'admin'), 'todas', 'empezar_de_cero', null, jsonb_build_object('trabajadores', n), null);
  return json_build_object('ok', true, 'trabajadores_borrados', n);
end $$;
revoke execute on function gr_admin_empezar_de_cero(text) from public, anon;
grant execute on function gr_admin_empezar_de_cero(text) to authenticated;

-- ===================== ACTUALIZACIÓN v5 (incluida) =====================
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

-- ===================== ACTUALIZACIÓN v6 (incluida) =====================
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

-- ===================== ACTUALIZACIÓN v7 (incluida) =====================
-- =====================================================================
--  GRIMAR PERSONAL — actualización v7: foto de cada trabajador
--  La foto se guarda pequeña (JPEG 256x256 en texto) en gr_trabajadores.foto.
--  La pone el patrón; el trabajador la ve en su app. Se corre DESPUÉS de v6.
--  Se puede correr más de una vez. No borra datos.
-- =====================================================================

alter table gr_trabajadores add column if not exists foto text;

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

insert into gr_config values ('version', '7') on conflict (clave) do update set valor = '7';

-- ===================== ACTUALIZACIÓN v8 (incluida) =====================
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
-- GRIMAR Personal v9: horas extra con los MINUTOS EXACTOS (ya no se redondean a media hora)
-- Solo toca tablas gr_. Se puede correr más de una vez.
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
insert into gr_config values ('version', '9') on conflict (clave) do update set valor = '9';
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

-- GRIMAR Personal v12: catálogo de incidencias conforme a la LFT y la LSS.
-- Renombra las que ya existen (conserva su historial), agrega las que faltan y quita las que sobran
-- SOLO si no se han usado. Las incapacidades quedan como "no se paga" (las paga el IMSS).
-- Solo toca tablas gr_. Se puede correr más de una vez. No borra días registrados.
do $$
declare
  r record; v_id text;
  cat constant jsonb := '[
    {"n":"Falta injustificada",                    "p":false, "a":["falta","falta injustificada"]},
    {"n":"Permiso sin goce (falta justificada)",   "p":false, "a":["permiso sin goce (falta justificada)","permiso sin goce","falta justificada","enfermedad"]},
    {"n":"Permiso con goce",                       "p":true,  "a":["permiso con goce","descanso con paga","no se trabajo"]},
    {"n":"Vacaciones solicitadas",                 "p":true,  "a":["vacaciones solicitadas","vacaciones"]},
    {"n":"Vacaciones a cuenta (patrón)",           "p":true,  "a":["vacaciones a cuenta (patron)"]},
    {"n":"Incapacidad por enfermedad general",     "p":false, "a":["incapacidad por enfermedad general","incapacidad","incapacidad por enfermedad"]},
    {"n":"Incapacidad por riesgo de trabajo",      "p":false, "a":["incapacidad por riesgo de trabajo"]},
    {"n":"Incapacidad por maternidad",             "p":false, "a":["incapacidad por maternidad"]},
    {"n":"Permiso de paternidad",                  "p":true,  "a":["permiso de paternidad"]},
    {"n":"Suspensión disciplinaria",               "p":false, "a":["suspension disciplinaria"]}
  ]';
  e jsonb; alias text[];
begin
  for e in select * from jsonb_array_elements(cat) loop
    alias := array(select jsonb_array_elements_text(e->'a'));
    select id into v_id from gr_incidencias where gr_normalizar(nombre) = any(alias)
      order by (gr_normalizar(nombre) = gr_normalizar(e->>'n')) desc, id limit 1;
    if v_id is null then
      insert into gr_incidencias(nombre, pagable) values (e->>'n', (e->>'p')::boolean);
    else
      update gr_incidencias set nombre = e->>'n', pagable = (e->>'p')::boolean where id = v_id;
      -- los demás sinónimos: si no se usan se borran; si se usan, se pasan al principal
      update gr_asistencia set incidencia_id = v_id
        where incidencia_id in (select id from gr_incidencias where gr_normalizar(nombre) = any(alias) and id <> v_id);
      delete from gr_incidencias where gr_normalizar(nombre) = any(alias) and id <> v_id;
    end if;
    v_id := null;
  end loop;
  -- Sobran (la app ya los calcula sola o no son incidencias): se borran si nadie los usa
  delete from gr_incidencias i
   where gr_normalizar(i.nombre) in ('dia festivo','baja','descanso por depresion')
     and not exists (select 1 from gr_asistencia a where a.incidencia_id = i.id);
end $$;
insert into gr_config values ('version', '12') on conflict (clave) do update set valor = '12';
select nombre, pagable from gr_incidencias order by nombre;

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

-- GRIMAR Personal v14: vacaciones en DOS tipos (las dos descuentan del saldo y pagan prima del 25 %):
--   * "Vacaciones solicitadas"          → las pide el trabajador (quitan los premios de esa semana)
--   * "Vacaciones a cuenta (patrón)"    → cierre de fin de año, puentes, Semana Santa (no quitan premios)
-- Solo toca tablas gr_. Se puede correr más de una vez. No borra días registrados.
update gr_incidencias set nombre = 'Vacaciones solicitadas', pagable = true where gr_normalizar(nombre) = 'vacaciones';
insert into gr_incidencias(nombre, pagable)
  select 'Vacaciones solicitadas', true where not exists (select 1 from gr_incidencias where gr_normalizar(nombre) = 'vacaciones solicitadas');
insert into gr_incidencias(nombre, pagable)
  select 'Vacaciones a cuenta (patrón)', true where not exists (select 1 from gr_incidencias where gr_normalizar(nombre) like 'vacaciones a cuenta%');

-- El saldo de vacaciones cuenta los DOS tipos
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
     and a.fecha >= v_inicio and a.fecha < v_fin;
  return json_build_object('tiene_fecha', true, 'anios', v_anios, 'corresponden', v_corresp, 'usados', v_usados,
                           'disponibles', greatest(v_corresp - v_usados, 0), 'desde', v_inicio, 'hasta', v_fin - 1,
                           'proximo_aniversario', v_fin, 'dias_proximo', gr_dias_vacaciones_por_anio(v_anios + 1));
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
         where a.trabajador_id = t.id and gr_normalizar(i.nombre) like 'vacaciones%' and a.fecha >= gr_hoy() - 730), '[]'::json),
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
insert into gr_config values ('version', '14') on conflict (clave) do update set valor = '14';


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


-- GRIMAR Personal v19: número de empleado para el recibo de Aspel. Solo toca tablas gr_. Se puede correr varias veces.
alter table gr_trabajadores add column if not exists num_empleado text;
update gr_trabajadores set num_empleado = '001' where rfc = 'DOPG870317LY5' and num_empleado is null;
update gr_trabajadores set num_empleado = '002' where rfc = 'AURA070104843' and num_empleado is null;
update gr_trabajadores set num_empleado = '002', rfc = coalesce(rfc, 'AURA070104843') where nombre = 'JOSE ARMANDO AGUILAR REYES' and num_empleado is null;
insert into gr_config values ('version', '19') on conflict (clave) do update set valor = '19';
