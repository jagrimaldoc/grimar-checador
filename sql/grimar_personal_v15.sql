-- GRIMAR Personal v15: corrige 'Empezar de cero' (Supabase exige WHERE en DELETE).
-- Solo toca la función gr_admin_empezar_de_cero. Se puede correr varias veces.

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
