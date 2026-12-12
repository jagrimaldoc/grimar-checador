-- GRIMAR Personal v19: número de empleado para el recibo de Aspel. Solo toca tablas gr_. Se puede correr varias veces.
alter table gr_trabajadores add column if not exists num_empleado text;
update gr_trabajadores set num_empleado = '001' where rfc = 'DOPG870317LY5' and num_empleado is null;
update gr_trabajadores set num_empleado = '002' where rfc = 'AURA070104843' and num_empleado is null;
update gr_trabajadores set num_empleado = '002', rfc = coalesce(rfc, 'AURA070104843') where nombre = 'JOSE ARMANDO AGUILAR REYES' and num_empleado is null;
insert into gr_config values ('version', '19') on conflict (clave) do update set valor = '19';
