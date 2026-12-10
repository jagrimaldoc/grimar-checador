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
