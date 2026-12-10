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
  delete from gr_checadas;            -- primero (se referencian entre sí por correcciones)
  delete from gr_trabajadores;        -- borra en cascada días, bonos, préstamos, abonos, recibos, usuarios y sesiones
  delete from gr_conceptos where es_sistema and nombre ilike 'abono a prestamo - %';
  insert into gr_bitacora (usuario, tabla, accion, registro_id, antes, despues)
  values (coalesce(auth.jwt() ->> 'email', 'admin'), 'todas', 'empezar_de_cero', null, jsonb_build_object('trabajadores', n), null);
  return json_build_object('ok', true, 'trabajadores_borrados', n);
end $$;
revoke execute on function gr_admin_empezar_de_cero(text) from public, anon;
grant execute on function gr_admin_empezar_de_cero(text) to authenticated;
