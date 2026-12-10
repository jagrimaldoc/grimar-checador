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
