# GRIMAR Personal — Guía de integración para el programa de PC

**Para:** el Claude que trabaja en el programa de escritorio de GRIMAR (Electron + SQLite, ingresos/egresos/SAT).
**Objetivo:** agregar al programa de PC el módulo de **Personal** (trabajadores, horarios, sueldos, vacaciones, incidencias, bonos, préstamos, cierre semanal, checadas), usando **los mismos datos en la nube** que usa la app móvil de los trabajadores.

> Regla principal: los datos de personal **viven en Supabase**, no en SQLite. La app móvil de los trabajadores escribe ahí (checadas) y lee de ahí (días, vacaciones, recibos). Si el programa de PC guarda el personal solo en SQLite, la app móvil deja de funcionar.

---

## 1. Conexión

| Dato | Valor |
|---|---|
| Proyecto Supabase | **Trabajos GRIMAR** (comparte proyecto con la Agenda GRIMAR; no tocar tablas que no empiecen con `gr_`) |
| URL | `https://vkrawaxcongukhtgnlfb.supabase.co` |
| Clave pública (publishable) | `sb_publishable_azCRjZSFdGESUIdxMUKcpw_qcZUtqlI` |
| Inicio de sesión del administrador | Supabase Auth, correo + contraseña (`POST /auth/v1/token?grant_type=password`). Correos con permiso: los que están en la tabla `gr_admins` (hoy `grimar.autocristales@gmail.com` y `jagrimaldoc@gmail.com`). |
| Plataforma web actual (referencia funcional) | `https://checador-electronico.grimar.workers.dev/` |
| App de trabajadores | `https://checador-electronico.grimar.workers.dev/app/` |

- Todas las peticiones REST llevan `apikey: <clave pública>` y `Authorization: Bearer <access_token del admin>`.
- La seguridad (RLS) solo deja leer/escribir las tablas `gr_` a correos que estén en `gr_admins`. **No** usar nunca la clave `service_role` dentro del programa.
- Se puede usar `@supabase/supabase-js` o `fetch` directo a `/rest/v1/...`.
- PostgREST regresa máximo 1000 filas por petición: paginar con el encabezado `Range` o `limit/offset`.

## 2. Tablas (todas en `public`)

### Catálogos y datos de nómina (el admin puede leer, crear, editar y borrar)

| Tabla | Campos | Notas |
|---|---|---|
| `gr_trabajadores` | `id` text PK, `nombre`, `sueldo_diario` numeric, `fecha_ingreso` date, `rango` text (`maestro`/`ayudante`/`aprendiz`), `fecha_baja` date, `rfc`, `curp`, `nss` (para reconocer sus recibos timbrados), `foto` (desde SQL v7: imagen JPEG cuadrada 256×256 guardada como texto `data:image/jpeg;base64,...`; la pone el patrón y el trabajador la ve en su app; reducirla antes de guardar), `usuario` text (solo lectura aquí), `actualizado` | `usuario` y contraseña de la app se cambian **solo** con la función `gr_admin_usuario` |
| `gr_incidencias` | `id`, `nombre`, `pagable` bool | Catálogo (ver v12 y v14). Las vacaciones se reconocen porque el nombre **empieza con** "Vacaciones" (`gr_normalizar(nombre) like 'vacaciones%'`): "Vacaciones solicitadas" y "Vacaciones a cuenta (patrón)" |
| `gr_conceptos` | `id`, `nombre`, `tipo` (`bono`/`descuento`), `cancela_con_falta` bool, `monto_default`, `por_rango` bool, `montos_por_rango` jsonb `{maestro, ayudante, aprendiz}`, `por_cantidad` bool, `es_sistema` bool | Bonos y descuentos |
| `gr_asistencia` | `id`, `trabajador_id`, `fecha` date, `tipo` (`trabajado`/`incidencia`), `hora_entrada` text `'HH:MM'`, `hora_salida` text, `horas_extra` numeric, `incidencia_id`, `origen` (`checador`/`manual`), `comida_min` int (solo lo llena el checador) | **Un registro por trabajador por día** (único `trabajador_id + fecha`) |
| `gr_movimientos` | `id`, `trabajador_id`, `fecha`, `concepto_id`, `monto` | Bonos y descuentos aplicados |
| `gr_prestamos` | `id`, `trabajador_id`, `monto`, `fecha`, `nota`, `categoria` | |
| `gr_abonos` | `id`, `prestamo_id`, `trabajador_id`, `monto`, `fecha`, `movimiento_id`, `efectivo` bool | Abono en efectivo, o ligado al movimiento de descuento en nómina |
| `gr_config` | `clave`, `valor` | `qr_token`, `taller_lat`, `taller_lng`, `taller_radio_m`, `taller_direccion` (texto que se muestra en lugar de coordenadas), `hora_entrada` (normal), `tolerancia_min` (15), `prima_rt`, `comida_min` (30), `esquema` (=2, no cambiar), `version`. Opcionales: `extras_semanales_desde`, `jornada_AAAA` (ej. `jornada_2027` = 46) |
| `gr_recibos` | `id`, `trabajador_id`, `uuid` (folio fiscal, único), `fecha_pago`, `periodo_inicio`, `periodo_fin`, `dias_pagados`, `percepciones`, `otros_pagos`, `deducciones`, `isr` (deducción 002), `imss` (deducción 001), `neto`, `detalle` jsonb `{percepciones, deducciones, otros_pagos}`, `fecha_timbrado`, `cancelado` bool, `tiene_pdf` bool | Recibos de nómina **timbrados en Aspel** (CFDI 4.0 + Nómina 1.2). Se llenan leyendo el XML. Upsert por `id` (reusar el `id` si el `uuid` ya existe). |
| `gr_recibos_archivos` | `recibo_id` PK, `xml` text, `pdf` text (base64) | Archivos aparte para no llenar la bitácora |
| `gr_horarios` | `fecha` date PK, `hora_entrada` text `'HH:MM'`, `nota` | Hora de entrada de un día específico (el patrón la avisa el día anterior). Si no hay fila, se usa `gr_config.hora_entrada`. La app del trabajador la muestra ("Mañana entras a las…") y se usa para marcar retardos. |

### Solo lectura para el admin (se modifican por funciones o por la app)

| Tabla | Para qué |
|---|---|
| `gr_checadas` | Entradas/salidas de la app: `id`, `trabajador_id`, `tipo` (`entrada`/`salida_comida`/`regreso_comida`/`salida`), `momento` timestamptz, `lat`, `lng`, `distancia_m`, `fuera_de_rango`, `origen` (`app`/`correccion`), `corrige_a`, `motivo`, `anulada`, `anulada_motivo`, `registrado_por`, `registrado_en`. **Nunca se borran.** |
| `gr_bitacora` | Quién cambió qué y cuándo (se llena sola con triggers). Evidencia para el registro electrónico de jornada 2027. |
| `gr_admins` | Correos administradores |

Tablas internas que el admin **no** puede ver: `gr_credenciales` (contraseñas cifradas de la app), `gr_sesiones`.

## 3. Reglas que el programa de PC debe respetar

1. **Las checadas llenan los días solas.** Un trigger en `gr_checadas` crea/actualiza `gr_asistencia` con `origen = 'checador'`: primera entrada y última salida del día (hora de México). Comida: se resta el tiempo marcado (`salida_comida` → `regreso_comida`); si no se marcó y el día pasó de 6 horas, se restan `gr_config.comida_min` (30). `horas_extra` = (horas − comida − 8), redondeadas a media hora, mínimo 0 (solo se usa en semanas anteriores al 30‑nov‑2026; desde ahí las extras se calculan por semana, ver sección 4). Los días capturados a mano usan la regla anterior (sin restar comida).
2. **Días a mano:** si el admin crea o edita un día, guardarlo con `origen = 'manual'`. El trigger **nunca** modifica días `manual`. Si el admin edita un día que era `checador`, cambiarlo a `manual`.
2a. **Las checadas mandan (desde SQL v5):** si un día tiene checada de entrada válida, el trigger lo deja como `trabajado` / `origen = 'checador'` aunque antes se hubiera marcado una incidencia (falta, etc.); se borra la incidencia de ese día. Por eso, para marcar una incidencia en un día con checadas, primero hay que anular las checadas. No mostrar a la vez incidencia y checadas: si existen checadas válidas, el día es trabajado.
2c. Las **faltas** se muestran siempre en **rojo y negritas** (marcadas por la empresa o por no checar).
2b. **Ya no hay captura manual de horas**: las horas solo vienen de las checadas; los cambios se hacen con `gr_admin_corregir_checada` (con motivo). A mano solo se capturan incidencias (faltas, vacaciones, permisos), bonos/descuentos y préstamos.
3. Para que un día vuelva a calcularse con las checadas: `rpc gr_admin_dia_automatico(p_trabajador_id, p_fecha)`.
4. **Corregir checadas** (nunca editar ni borrar `gr_checadas` directo; no hay permiso):
   - Tipos válidos: `entrada`, `salida_comida`, `regreso_comida`, `salida`.
   - Agregar una faltante: `rpc gr_admin_corregir_checada(p_checada_id: null, p_trabajador_id, p_tipo, p_momento, p_motivo)`
   - Cambiar hora: `rpc gr_admin_corregir_checada(p_checada_id: <id>, p_trabajador_id, p_tipo, p_momento, p_motivo)` → anula la original y crea la corregida
   - Anular: `rpc gr_admin_corregir_checada(p_checada_id: <id>, null, null, null, p_motivo)`
   - El motivo es obligatorio.
   - **No se aceptan horas futuras** (desde SQL v6): el servidor responde "No se puede registrar una hora que todavía no pasa." Validarlo también en el programa.
   - Después de checar la **salida**, el trabajador ya no puede checar ese día (servidor: "Ya checaste tu salida de hoy…"); la app le muestra "Ya terminaste tu día". Si fue un error, el patrón anula la salida.
5. **Usuarios de la app:** `rpc gr_admin_usuario(p_trabajador_id, p_usuario, p_password)` (contraseña mínimo 6; `p_password: null` para solo cambiar usuario/desbloquear). Estado: `rpc gr_admin_info_usuarios()` → `[{id, usuario, tiene_password, bloqueado, ultima_sesion}]`.
6. **QR del taller:** el texto del QR es `gr_config.qr_token`. Nuevo QR: `rpc gr_admin_nuevo_qr()`. El QR impreso debe contener exactamente ese texto.
7. **Ubicación del taller:** escribir `taller_lat`, `taller_lng`, `taller_radio_m` en `gr_config` (upsert por `clave`).
8. Dar de baja: poner `fecha_baja`; desde el día siguiente su app ya no entra.
9. Las fechas son `YYYY-MM-DD` y las horas `HH:MM` en hora de México (`America/Mexico_City`).

## 4a. Desde el alta en el IMSS: prenómina (reglas oficiales)

- Las apps **ya no calculan pagos**. Reportes es la **Prenómina para Aspel** por semana y trabajador: días trabajados, incidencias por tipo (sin goce marcadas), vacaciones (prima vacacional 25%), horas trabajadas vs jornada, horas extra dobles/triples, domingos trabajados (prima dominical 25%), festivos oficiales trabajados (art. 74 LFT, pago triple), descansos obligatorios de la semana, bonos (no aplican si hubo falta y el concepto lo indica), descuentos/abonos a préstamo, días sin registro y días sin salida. Se descarga en PDF.
- **Bonos (desde p23; REGLA VIGENTE en v13/v14 al final de esta guía):** ya no se capturan bonos a mano. Solo existe el **bono de puntualidad y asistencia**, automático cada semana, con el monto del concepto bono cuyo nombre contiene "puntual" (`monto_default` o `montos_por_rango` según `rango`). **Se pierde completo** si en la semana hubo al menos un **retardo** (día trabajado, no descanso, con `hora_entrada` mayor que la hora de entrada del día —`gr_horarios` o `gr_config.hora_entrada`— más `gr_config.tolerancia_min`) o al menos una **falta** (incidencia cuyo nombre contiene "falta", o día laboral ya pasado sin registro). **Desde p24 las apps ya no manejan préstamos** (ni abonos ni descuentos): no se muestran ni se capturan; las tablas `gr_prestamos`, `gr_abonos` y los movimientos de descuento se conservan solo como historial.
- Festivos: 1 ene, 1er lunes feb, 3er lunes mar, 1 may, 16 sep, 3er lunes nov, 25 dic y 1 oct cada 6 años desde 2024.
- **Días de descanso** (apps y PC iguales): domingos y festivos oficiales, **salvo** que haya fila en `gr_horarios` para esa fecha (entonces es día laboral normal). En descanso no hay hora de entrada, ni retardo, ni "sin entrada"; si alguien checa, cuenta como domingo/festivo trabajado. Días sin checadas ni incidencia se muestran (sin guardar nada) como "Descanso", "Descanso obligatorio · festivo" (verde) o "Falta" (día laboral ya pasado, rojo); sin leyenda antes del ingreso o después de la baja. App del trabajador: "Hoy descansas (domingo)", "Hoy es descanso obligatorio (festivo)", "Mañana descansas".
- Registro de jornada (PDF): checadas por día, fuera del taller, correcciones con motivo y quién, anuladas, horas por día.
- `rpc gr_admin_empezar_de_cero(p_confirmacion: 'EMPEZAR DE CERO')`: borra trabajadores y todo lo suyo (checadas, días, bonos, préstamos, recibos, usuarios); conserva config, QR, horarios, catálogos y bitácora. **Desde v15** funciona en Supabase (antes fallaba con "DELETE requires a WHERE clause"). En la plataforma va en dos pasos: 1) descargar respaldo JSON (datos + checadas + recibos), 2) escribir EMPEZAR DE CERO y borrar; después recarga y verifica que queden 0 trabajadores.
- La app del trabajador muestra en Recibos solo los recibos timbrados.

## 4. Cálculo de la nómina semanal (anterior al alta en el IMSS; se conserva como referencia)

Semana de lunes a domingo; se paga el sábado.

- `diasTrabajados` = días con `tipo = 'trabajado'`
- `diasPagables` = días `incidencia` cuya incidencia tiene `pagable = true`
- `sueldoBase` = (`diasTrabajados` + `diasPagables`) × `sueldo_diario`
- `pagoHorasExtra`:
  - **Semanas que empiezan antes del lunes 30‑nov‑2026** (regla anterior, por día): suma de `horas_extra` × (`sueldo_diario` / 8) × **2**
  - **DESDE SQL v8 / p26 (2‑dic‑2026) LA REGLA ES POR DÍA (sustituye a la regla semanal de abajo):**
    - Jornada ordinaria del día: **lunes a viernes 8 h** (9–6, 8–5 o 7–4, con 1 h de comida que NO cuenta como trabajo). **Sábado de corrido**: 2026 = 8 h (9–5), 2027 = 6 h (9–3), 2028 = 4 h (9–1), 2029 = 2 h (9–11), 2030 en adelante = 0 h (no se trabaja). Se puede cambiar con `gr_config.sabado_horas_AAAA`. Domingos y festivos sin hora en `gr_horarios` = descanso (no generan extra por esta regla). SQL: `gr_jornada_dia(fecha)`.
    - Horas del día = (salida − entrada) − comida. Comida = la marcada (tiempo real). Si **no se marcó**, se entiende que trabajaron **de corrido** y, si el día pasó de 6 h, se resta solo **media hora** (`gr_config.comida_min` = 30). Aplica igual todos los días, incluido el sábado.
    - Minutos extra del día = máx(0, minutos trabajados − jornada del día × 60). Se suman los de lunes a sábado y se pagan los **minutos exactos** (sin redondear; SQL v9). Ej.: 82 min = 1:22 h = 1.37 h. Primeras 9 h de la semana dobles, el resto triples.
    - `gr_asistencia.horas_extra` vuelve a guardar las extras del día (horas con 2 decimales, minutos exactos), solo como referencia.
    - "Horas X de Y": Y = suma de la jornada de cada día laborable (sin vacaciones/incapacidad/permisos ni festivos); si faltan horas, solo aviso.
  - **Desde el lunes 30‑nov‑2026** (regla semanal; la plataforma permite cambiar esa fecha con `gr_config.extras_semanales_desde`, pero la app del trabajador la trae fija: si se cambia, avisar en el chat de la app móvil):
    - Horas del día = (`hora_salida` − `hora_entrada`) − comida. Comida = `comida_min` si viene; si no, y el día pasó de 6 h, `gr_config.comida_min` (30); si no, 0.
    - `jornada` = 48 h en 2026, 46 en 2027, 44 en 2028, 42 en 2029, 40 de 2030 en adelante (se toma el año del jueves de la semana; se puede cambiar con `gr_config.jornada_AAAA`).
    - `jornadaEfectiva` = `jornada` × (6 − días que bajan la jornada) / 6. **Bajan la jornada**: incidencias que NO son falta (vacaciones, incapacidad, permisos…) y festivos oficiales de lunes a sábado sin hora puesta en `gr_horarios` y sin registro ese día. **Las faltas NO bajan la jornada** (la semana sigue siendo de 48 h en 2026, 46 en 2027…). Es falta toda incidencia cuyo nombre contiene "falta".
    - `trabajadas` = suma de horas del día; `extra` = máx(0, `trabajadas` − `jornadaEfectiva`), redondeada a media hora
    - `dobles` = mín(9, `extra`); `triples` = `extra` − 9 si pasa de 9
    - `pagoHorasExtra` = `dobles` × (`sueldo_diario`/8) × 2 + `triples` × (`sueldo_diario`/8) × 3
    - Si `trabajadas` < `jornadaEfectiva` **solo se muestra un aviso** ("Faltaron X h"); **no se descuenta** nada. El sueldo sigue siendo por día.
    - En este modo se ignora la columna `horas_extra` de cada día.
- `hayFalta` = existe en la semana algún día `incidencia` **no** pagable
- Bonos: suma de `gr_movimientos` cuyo concepto es `bono`; si el concepto tiene `cancela_con_falta = true` y `hayFalta`, ese bono **no se paga**
- Descuentos: suma de movimientos con concepto `descuento`
- **Total** = `sueldoBase` + `pagoHorasExtra` + bonos − descuentos

Este cálculo se verificó contra 94 semanas de la app anterior (v42) con resultados idénticos.

## 4b. Nómina timbrada (ISR e IMSS)

- Los impuestos **no** se calculan en las apps: se timbra en **Aspel** y se suben los XML/PDF (la plataforma tiene "Subir recibos timbrados" en Reportes). El programa de PC puede hacer lo mismo: leer el XML y guardar en `gr_recibos` + `gr_recibos_archivos`.
- El trabajador se reconoce por RFC, luego CURP, luego nombre; si fue por nombre, se guardan su RFC/CURP/NSS en `gr_trabajadores`.
- Un recibo pertenece a la semana en que cae `periodo_fin` (o `fecha_pago`).
- Aviso si `percepciones` timbradas ≠ prenómina del checador (sueldo + horas extra + bonos) por más de $1.
- Cancelados: `cancelado = true` (solo si ya se canceló en Aspel); el trabajador lo ve como cancelado.
- La app del trabajador usa `gr_app_mis_recibos(p_token)` y `gr_app_recibo_archivo(p_token, p_id, p_tipo 'pdf'|'xml')`; solo ve los suyos.
- Las cuotas patronales del IMSS y el impuesto sobre nómina no van en el recibo del trabajador.

## 5. Vacaciones (Ley Federal del Trabajo, reforma 2023)

Años cumplidos → días: 1→12, 2→14, 3→16, 4→18, 5→20, 6–10→22, 11–15→24, 16–20→26, 21–25→28, 26+→30.
Periodo actual = del último aniversario de `fecha_ingreso` al siguiente. Días usados = días con incidencia "Vacaciones" dentro del periodo. Disponibles = corresponden − usados. (La app móvil usa la función SQL `gr_vacaciones_resumen`, con esta misma regla.)

## 6. Lo que la app móvil usa (no cambiar sin avisar en el chat de la app móvil)

Funciones para `anon`: `gr_app_login`, `gr_app_logout`, `gr_app_cambiar_password`, `gr_app_checar(p_token, p_qr, p_lat, p_lng, p_tipo)` (`p_tipo` opcional: el servidor valida que sea el paso permitido: entrada → salida o salida_comida → regreso_comida o salida → salida). **Entrada y salida requieren el QR del taller; la comida no** (comen en la calle; se guarda la ubicación solo como referencia y nunca se marca `fuera_de_rango`), `gr_app_mis_datos` (incluye `horarios` de hoy a 7 días, `hora_entrada_normal` y `comida_min`; desde v6 las checadas traen `motivo` y `anulada_motivo`, que el trabajador ve en Mis días). Por eso el motivo de cada corrección debe escribirse pensando en que el trabajador lo lee.
`gr_app_mis_datos` regresa: trabajador, vacaciones, checadas, asistencia, movimientos, abonos, días de vacaciones, préstamos con saldo, incidencias y conceptos.
Si se renombran tablas o columnas, o se cambia el cálculo de la nómina, la app móvil se tiene que actualizar al mismo tiempo.

## 7. Recomendación de arquitectura

- Módulo "Personal" en el programa de PC que lee/escribe directo en Supabase (no copiar a SQLite como fuente principal; si se quiere, SQLite solo como caché para ver sin internet).
- Al entrar al módulo, pedir correo/contraseña del admin (o guardar el `refresh_token` de forma segura) y renovar el token antes de que venza.
- Refrescar checadas cada minuto o con un botón "Actualizar".
- Mostrar checadas con ⚠ cuando `fuera_de_rango = true` (lejos del taller o sin GPS).

## Cambio v10 (2-dic-2026): el tiempo cuenta desde la hora de entrada
- Las horas trabajadas de un día laboral se cuentan desde **max(entrada real, hora de entrada del día)**. La hora de entrada del día es `gr_horarios.hora_entrada` de esa fecha, o si no hay, `gr_config.hora_entrada` (por omisión 09:00).
- `gr_asistencia.hora_entrada` sigue guardando la hora REAL de llegada (ej. 08:30); solo el cálculo de horas y horas extra arranca a las 09:00.
- En descansos (domingo/festivo sin `gr_horarios`) se cuenta desde la entrada real.
- Script: `grimar_personal_v10.sql` (reemplaza `gr_recalcular_dia` y recalcula desde el 30-nov-2026).

## Importes estimados en la prenómina (p37, 3-dic-2026)
Solo cálculo en la app (no cambia la base). Parámetros 2026: UMA 117.31 (113.14 en enero), SM 315.04, tarifa ISR semanal Anexo 8 RMF 2026, subsidio 15.02 % UMA mensual (15.59 % enero) con tope 11,492.66/mes, CEAV patronal 2026 por rango, ISN Veracruz 3 %, prima RT en `gr_config.prima_rt` (por omisión 2.59840).
- Sueldo = SD × días pagados; días pagados = (laborables − no pagados) × 7/6 (séptimo día proporcional, art. 72 LFT). No pagados = faltas, permisos sin goce, incapacidades y días sin registro.
- Extras: dobles × SD/8 × 2, triples × 3; exento 50 % hasta 5 UMA/semana (todo exento al salario mínimo).
- SBC = SD × (1 + (15 + días vac × 0.25)/365), tope 25 UMA. IMSS obrero: 0.40 % excedente 3 UMA, 0.25 %, 0.375 %, 0.625 %, 1.125 %. Al salario mínimo el patrón cubre la cuota obrera y no se retiene ISR.
- Es ESTIMACIÓN: el recibo oficial lo calcula y timbra Aspel.

## v11 (3-dic-2026): pago estimado en la app del empleado
- `gr_app_mis_datos` ahora devuelve `tolerancia_min` y `bono` {nombre, monto según el rango del trabajador}, y los `horarios` desde `p_desde`.
- La app del empleado (a22) muestra en "Mis días" su pago ESTIMADO (mismo cálculo que la prenómina, sin costo patronal) con la leyenda de que lo pagado es lo del recibo timbrado.

## v12 (4-dic-2026): catálogo de incidencias
Falta injustificada (no pagada) · Permiso sin goce (falta justificada) (no) · Permiso con goce (sí) · Vacaciones (sí + prima 25 %) · Incapacidad por enfermedad general / riesgo de trabajo / maternidad (no: las paga el IMSS) · Permiso de paternidad (sí, 5 días art. 132-XXVII bis LFT) · Suspensión disciplinaria (no).
Pierden el bono: nombres con FALTA, SIN GOCE o SUSPENSIÓN. Colores: rojo faltas, naranja sin goce/suspensión, azul vacaciones, morado incapacidades, amarillo con goce.

## v13 (4-dic-2026): bono dividido
- "Bono de puntualidad" (por omisión $100 por rango): se permite 1 retardo por semana; se pierde al 2° retardo o con una falta. Tolerancia 15 min (gr_config.tolerancia_min).
- "Bono de asistencia" (lo que quedaba del bono anterior menos $100): se pierde solo con falta (FALTA / SIN GOCE / SUSPENSIÓN).
- `gr_app_mis_datos` devuelve `bono_puntualidad` y `bono_asistencia` (y `bono` para compatibilidad).

## v14 (5-dic-2026): vacaciones en dos tipos y nuevas reglas de premios
- Incidencias: "Vacaciones solicitadas" (las pide el trabajador) y "Vacaciones a cuenta (patrón)" (cierre de año, puentes, Semana Santa). Las dos descuentan del saldo (`gr_normalizar(nombre) like 'vacaciones%'`) y pagan prima del 25 %.
- Premios por semana (lunes–domingo):
  · Falta injustificada / día laborable pasado sin registro, vacaciones solicitadas, permiso con o sin goce o suspensión → puntualidad $0 y asistencia $0.
  · Si no: se ignoran vacaciones a cuenta del patrón, festivos, incapacidades del IMSS y paternidad; asistencia = monto; puntualidad = monto con 0–1 retardos (>15 min), $0 con 2 o más.
  · Sin ningún día trabajado → no se generan premios.

## v15 y p49 (6-dic-2026): corrección de "Empezar de cero"
- Supabase tiene activa la protección que rechaza `DELETE` sin `WHERE`. `gr_admin_empezar_de_cero` ahora usa `delete from gr_checadas where true; delete from gr_trabajadores where true;`. **Regla para el programa de PC:** cualquier borrado masivo (en funciones SQL o por REST) debe llevar filtro; por REST, PostgREST también exige filtro en DELETE.
- Script: `grimar_personal_v15.sql` (solo reemplaza esa función).

## Estado anterior (6-dic-2026) — REEMPLAZADO por la sección "ESTADO ACTUAL (8-dic-2026)" al final
**Versiones en producción:** plataforma del taller p49 (`sw` grimar-personal-p49), app del empleado a32 (`sw` grimar-app-a32). Scripts SQL corridos: todos, hasta v15 (el usuario corre cada script en cuanto lo recibe). El archivo `grimar_personal.sql` contiene todo acumulado.

**Arranque real:** lunes 7-dic-2026, alta en el IMSS ese día. Se borran los datos de prueba con "Empezar de cero" y se dan de alta los 2 trabajadores con `fecha_ingreso` = 2026-12-07. Montos de bonos en $0 hasta que el patrón los defina (se cambian cuando sea, en el concepto).

**Alta de trabajador (plataforma):** pide nombre, sueldo diario, fecha de ingreso, rango y datos fiscales/IMSS: RFC (13, con homoclave), CURP (18), NSS (11 dígitos), validados en formato. El PC debe validar igual.

**Reglas de cálculo vigentes (resumen; el detalle está arriba):**
1. Horas del día = desde max(entrada real, hora de entrada del día) hasta la salida, menos comida (marcada o 30 min si no se marcó y pasó de 6 h).
2. Extras por día en **minutos exactos** sobre la jornada del día (`gr_jornada_dia`); semana: primeros 540 min dobles, el resto triples.
3. Retardo = entrada > hora de entrada del día + 15 min (`tolerancia_min`), solo en días laborables. No es incidencia: es un dato que se muestra (chip naranja "Retardo N min") y se cuenta por semana.
4. "Sin registro": día laborable **ya pasado** sin checadas ni incidencia = falta. **El día de hoy nunca cuenta como falta** aunque no hayan checado.
5. Días pagados estimados = (días transcurridos laborables − no pagados) × 7/6, progresivo según avanza la semana (plataforma y app del empleado dan el mismo número).
6. Premios: reglas de v14 (arriba).
7. Importes (ISR, IMSS, cuotas patronales, ISN 3 %) son **estimados**; el recibo oficial se timbra en Aspel.

**Pantallas de referencia (para imitar en el PC):**
- Inicio: tarjetas de cada trabajador con estado (trabajando / en comida / salió), contador en vivo de horas extra del día, retardos de la semana; "Hoy entran" se oculta cuando todos ya checaron; ya no hay "Alertas recientes".
- Checadas de la semana: formato lista por día (entrada, comida, salida, horas, extra, línea de retardo) con botón "+ checada".
- Colores de incidencias: rojo falta, naranja sin goce/suspensión, azul vacaciones, morado incapacidad, amarillo con goce.
- QR del taller lleva el logotipo al centro (el texto sigue siendo `gr_config.qr_token`).

**App del empleado (no cambiar sin avisar en su chat):** usa `gr_app_mis_datos` con `tolerancia_min`, `bono_puntualidad`, `bono_asistencia`, `horarios`; muestra pago estimado en Recibos con leyenda de estimado, aviso pequeño al final de Checar cuando lleva 1 retardo (con otro pierde el premio de puntualidad), contador de extras y el botón de regreso de comida desactivado mientras no corresponde (una sola comida por día).

**Cosas que el PC NO debe hacer:** guardar personal solo en SQLite; usar la clave `service_role`; editar o borrar `gr_checadas` directo; tocar tablas que no empiecen con `gr_` (el proyecto lo comparte la Agenda GRIMAR).


---

# ESTADO ACTUAL (8-dic-2026) — ESTA SECCIÓN MANDA SOBRE TODO LO ANTERIOR

**Versiones en producción:** plataforma del taller **p52** (`sw` grimar-personal-p52), app del empleado **a35** (`sw` grimar-app-a35). SQL corridos: **todos hasta v18**. Código fuente en GitHub `jagrimaldoc/grimar-checador` (se publica solo en Cloudflare). Arranque real: lunes 7-dic-2026 (alta IMSS). Trabajadores: Gabriel Domínguez ($500/día) y José Aguilar ($350/día), ingreso 07-dic-2026, premios $100 puntualidad + $100 asistencia por semana.

**Objetivo para el programa de PC:** mostrar EXACTAMENTE lo mismo que la app del taller. Para lograrlo, copia tal cual el bloque `RG` de abajo (es el mismo código en las dos apps) y úsalo para todos los cálculos; no reescribas las reglas por tu cuenta.

## A. Cambios en la base (v16 y v17)
- **Tabla nueva `gr_marcas_dia`** (`id`, `trabajador_id`, `fecha`, `tipo` = `'entrada_anticipada'` | `'consulta_imss'`, `constancia` boolean, `nota`, `actualizado`; único por trabajador+fecha+tipo; borrado en cascada con el trabajador; RLS admin; tiene trigger de bitácora y trigger que **recalcula el día** al insertar/cambiar/borrar). La escribe solo el patrón.
- **`gr_asistencia.comida_marcada`** (boolean; null en registros viejos): `false` = la comida no se registró y el sistema restó 1 h → mostrar aviso "Comida sin registrar".
- **`gr_config.comida_min` = 60.** De lunes a viernes, si no hay checadas de comida y el día pasa de 6 h, se restan 60 min. **Sábado: nunca se resta comida** (es de corrido; la media hora de descanso cuenta como trabajada).
- **`gr_jornada_dia(fecha)`**: L–V 8 h; sábado 2026 = 8 h (9:00–17:00), 2027 = 6 h (9:00–15:00), 2028 = 4 h, 2029 = 2 h (provisional, por definir), 2030 = 0; domingo y festivos = descanso. Override opcional: `gr_config.sabado_horas_AAAA`.
- **Jornada semanal:** 2026 = 48 h, 2027 = 46, 2028 = 44, 2029 = 42, 2030 = 40.
- **Entrada anticipada:** `gr_recalcular_dia` cuenta desde la checada real si existe la marca `entrada_anticipada` para ese día; si no, desde la hora de entrada del día.
- **Vacaciones:** `gr_vacaciones_resumen` y `gr_app_mis_datos` **no cuentan festivos** (25-dic y 1-ene no se descuentan aunque caigan en el cierre).
- **`gr_app_mis_datos`** ahora también devuelve `marcas` y `comida_marcada` en asistencia (no cambiar: lo usa la app del empleado).
- Supabase exige `WHERE` en cualquier `DELETE` (también por REST).

## B. Reglas de cálculo (iguales en las dos apps)
1. **Horas del día** = salida − max(entrada, hora de entrada del día) − comida. Con entrada anticipada autorizada: desde la checada real. En domingo/festivo: desde la checada real.
2. **Retardo** = entrada > hora de entrada del día + `tolerancia_min` (15). No cuenta en domingo/festivo, ni en días con consulta IMSS o entrada anticipada. No es incidencia.
3. **Tiempo extra por día** (minutos exactos) = trabajado − jornada del día; no se compensa entre días. Reparto semanal (lunes→sábado, en orden): **dobles hasta 4 h por día, en máximo 4 días y hasta el tope semanal** (9 h en 2026–2027; 10 h en 2028; 11 h en 2029; 12 h en 2030); el resto, **triples**. Alertas: día con más de 12 h; más de 4 h triples en la semana.
4. **Domingo/festivo trabajado:** salario doble adicional; en domingo, además, prima dominical 25 % (exenta hasta 1 UMA por domingo).
5. **Sueldo lunes–sábado:** día trabajado, festivo, incidencia pagable o consulta IMSS **con** constancia = día completo; **consulta IMSS sin constancia** = solo horas trabajadas × (SD/8), tope SD; falta, permiso sin goce, incapacidad, día pasado sin registro = $0. **El día de hoy sin checar no cuenta todavía.**
6. **Domingo (séptimo día)** = SD × (días transcurridos lun–sáb − faltas injustificadas) / 6. Solo las faltas injustificadas (o días pasados sin registro) lo reducen.
7. **Premios** (ver `RG.premios`):
   - Sin ambos premios: falta injustificada o día sin registro, vacaciones **solicitadas**, permiso **con** goce, suspensión.
   - Solo pierde asistencia: permiso sin goce, consulta IMSS sin constancia.
   - Pierde puntualidad: 2 o más retardos en la semana.
   - No afectan: vacaciones a cuenta (patrón), festivos, incapacidad, consulta con constancia, paternidad.
   - Semana sin días trabajados: no hay premios.
8. **"Falta"** = solo la falta injustificada (o día pasado sin registro). El permiso sin goce NO es falta.
9. Clasificación de incidencias por nombre: `RG.cat(nombre)`.

## C. Lo que muestra la app del taller (imitar)
- **Inicio:** tarjeta de "Avisos" (solo si hay): aniversario (15 días antes a 7 después, con días de vacaciones y SBC nuevo, presentar modificación en IDSE en 5 días hábiles — art. 34 LSS); más de 3 faltas injustificadas en 30 días (art. 47 fr. X LFT); comidas sin registrar en la semana. Contador en vivo de tiempo extra con "ya en triples" y "cerca de 12 h".
- **Semana del trabajador, cada día:** líneas de checadas, línea naranja de retardo, líneas de marcas ("🕗 Entrada anticipada autorizada", "🏥 Consulta IMSS con/sin constancia", "🍽 Comida sin registrar: se restó 60 min"), botones "+ checada" y "Permiso / consulta".
- **Ventana "Permiso / consulta":** casilla de entrada anticipada; selector de consulta IMSS (no fue / sin constancia / con constancia); nota.
- **Prenómina:** días trabajados, retardos (con día y minutos), consultas, entradas anticipadas, horas de X h (jornada efectiva), extra por día en minutos con desglose dobles/triples, premios ganados/perdidos con motivo, vacaciones y prima, avisos (comida sin registrar, más de 12 h, triples > 4 h) e importes estimados ("Sueldo", "Consulta IMSS sin constancia (solo horas)", "Séptimo día (domingo) N/6", extras, premios, ISR, IMSS, costo patronal, ISN 3 %).

## D. Código de reglas (copiar tal cual)
```js
// ===REGLAS GRIMAR=== (vigentes desde el 07-dic-2026)
// Este bloque es IGUAL en la app del taller y en la del empleado. Se edita en build/reglas.js
// y se copia a la app del empleado con: python3 sincronizar_reglas.py
const RG = {
  norm(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().trim(); },
  // Tipo de incidencia según su nombre
  cat(nombre){
    const s = RG.norm(nombre);
    if(/INCAPACIDAD/.test(s)) return 'incapacidad';
    if(/PATERNIDAD/.test(s)) return 'paternidad';
    if(/SUSPENSION/.test(s)) return 'suspension';
    if(/SIN GOCE/.test(s)) return 'singoce';
    if(/CON GOCE/.test(s)) return 'congoce';
    if(s.startsWith('VACACIONES')) return /A CUENTA|PATRON/.test(s) ? 'vaccuenta' : 'vacsol';
    if(/FALTA/.test(s)) return 'falta';
    return 'otra';
  },
  // Sábado de corrido (incluye media hora de descanso que cuenta como trabajada), para no pasar del máximo legal:
  // 2026: 9:00–17:00 (8 h → 48 h/sem) · 2027: 9:00–15:00 (6 h → 46) · 2028: 4 h (44) · 2029: 2 h (42) · 2030: no se trabaja (40)
  sabadoHoras(anio, cfg){
    if(cfg != null && cfg !== '') return Number(cfg);
    if(anio <= 2026) return 8; if(anio === 2027) return 6; if(anio === 2028) return 4; if(anio === 2029) return 2; return 0;
  },
  // Tope semanal de horas dobles (art. 66 LFT y 4° transitorio de la reforma de 2026)
  topeDoblesMin(anio){ return anio <= 2027 ? 540 : anio === 2028 ? 600 : anio === 2029 ? 660 : 720; },
  // Año que manda en la semana: el del jueves
  anioSemana(lunesISO){ const d = new Date(lunesISO + 'T00:00:00'); d.setDate(d.getDate() + 3); return d.getFullYear(); },
  // Reparte los minutos extra de cada día (lunes → sábado, en orden):
  // dobles hasta 4 h por día, en máximo 4 días y hasta el tope semanal; lo demás, triples.
  repartirExtras(dias, anio){
    const tope = RG.topeDoblesMin(anio); let dobles = 0, triples = 0, diasDobles = 0; const porDia = [];
    dias.forEach(x=>{ const min = Math.max(0, Math.round(x.min || 0)); if(!min) return;
      let d = 0;
      if(diasDobles < 4){ d = Math.max(0, Math.min(min, 240, tope - dobles)); if(d > 0) diasDobles++; }
      dobles += d; triples += min - d;
      porDia.push({ fecha: x.fecha, min, dobles: d, triples: min - d }); });
    return { dobles, triples, porDia, tope, excedeTriples: triples > 240 };
  },
  // Premios de la semana. dias = [{ fecha, trabajado, cat, festivo, sinRegistro, retardo, consulta:{constancia} }]
  //  · Falta injustificada / día sin registro, vacaciones solicitadas, permiso con goce o suspensión → sin premios.
  //  · Permiso sin goce o consulta del IMSS sin constancia → pierde asistencia.
  //  · 2 o más retardos (más de la tolerancia) → pierde puntualidad.
  //  · No afectan: vacaciones a cuenta (patrón), festivos, incapacidades, consulta con constancia, paternidad.
  //  · Semana sin ningún día trabajado → no hay premios.
  premios(dias){
    if(!dias.some(d=> d.trabajado)) return null;
    const ambos = [], soloA = [], ret = dias.filter(d=> d.retardo);
    const TXT = { falta:'Falta injustificada', vacsol:'Vacaciones solicitadas', congoce:'Permiso con goce', suspension:'Suspensión', singoce:'Permiso sin goce' };
    dias.forEach(d=>{
      if(d.sinRegistro) ambos.push({ fecha: d.fecha, txt: 'Falta (sin registro)' });
      if(d.cat && !d.festivo){
        if(['falta','vacsol','congoce','suspension'].includes(d.cat)) ambos.push({ fecha: d.fecha, txt: TXT[d.cat] });
        else if(d.cat === 'singoce') soloA.push({ fecha: d.fecha, txt: TXT.singoce });
      }
      if(d.consulta && !d.consulta.constancia) soloA.push({ fecha: d.fecha, txt: 'Consulta IMSS sin constancia' });
    });
    const mP = ambos.slice(); if(ret.length >= 2) mP.push({ fecha: null, txt: ret.length + ' retardos' });
    const mA = ambos.concat(soloA);
    return { ret, ambos, soloA, puntualidad: { aplica: !mP.length, motivos: mP }, asistencia: { aplica: !mA.length, motivos: mA } };
  },
  // Sueldo de lunes a sábado + domingo (séptimo día). dias = [{ pago:'completo'|'cero'|'horas', horas, falta }]
  // Domingo: completo si trabajó toda la semana; se descuenta 1/6 por cada falta injustificada.
  sueldo(SD, dias){
    let completos = 0, parcial = 0, horasParciales = 0, faltas = 0;
    dias.forEach(d=>{
      if(d.falta) faltas++;
      if(d.pago === 'completo') completos++;
      else if(d.pago === 'horas'){ horasParciales += d.horas || 0; parcial += Math.min(SD, (d.horas || 0) * SD / 8); }
    });
    const sextos = Math.max(0, dias.length - faltas);
    return { completos, parcial, horasParciales, faltas, transcurridos: dias.length, sextos,
             sueldoDias: SD * completos + parcial, septimo: SD * sextos / 6 };
  },
  // Vacaciones por años cumplidos (art. 76 LFT)
  diasVacaciones(a){ if(a < 1) return 0; if(a <= 5) return [0,12,14,16,18,20][a]; if(a <= 10) return 22; if(a <= 15) return 24; if(a <= 20) return 26; if(a <= 25) return 28; return 30; }
};
// ===FIN REGLAS===
```


## E. v18 (10-dic-2026) — tiempo extra por hora de salida (aplica desde el 11-dic-2026)
- **Desde el 11-dic-2026:** tiempo extra del día = cada minuto después de la **salida programada** (sin tolerancia; el regreso al taller es jornada). Salida programada = hora de entrada del día (`gr_horarios` o `hora_entrada`) + jornada del día + 60 min de comida de lunes a viernes (sábado sin comida). Con entrada anticipada autorizada, la salida programada se adelanta lo mismo que la entrada. Llegar tarde no reduce el extra. Ver `RG.extraDia` y `RG.SALIDA_DESDE`.
- **Días anteriores al 11-dic-2026:** se conserva la regla anterior (trabajado − jornada).
- **Comida L–V:** 60 min fijos (`RG.comidaEfectiva`): si regresa antes se restan 60; si tarda más se resta lo real y sale aviso "Exceso de comida" (`RG.excesoComida`). `gr_asistencia.comida_min` guarda la comida real.
- `gr_config.tolerancia_salida_min` = 0.
