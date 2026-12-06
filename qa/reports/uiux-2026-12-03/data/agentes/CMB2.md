# CMB2 — Auditoría UI/UX de `/combustibles/*` (resto del módulo)

Base: rama `fix/ci-verde`, HEAD `51aa0747c`; app `http://127.0.0.1:3180` (admin, 1440×900 y 390×844). Las rutas que redirigen (`analisis`, `anomalias`, `anomalias/reglas`, `bitacora`, `bitacora/historial/…`, `ciclo`, `consumo`, `cuenta-corriente`, `cuenta-corriente/[id]`, `facturas`, `[id]`, `importar`, `importar/[id]`, `importar/operaciones/[id]`, `indicadores`, `nueva`, `reportes`, `revision`, `sellos`, `configuracion`, `cuadratura`, `proveedores-combustible`) son páginas puente (`legacyFuelRedirect` en `lib/combustibles/legacy-redirects.ts`, `redirect()` con permiso en `consumo`, `cuadratura`, `configuracion`); no tienen UI propia y sus destinos se cuentan una sola vez. El periodo por defecto del entorno es diciembre 2026 (sin cargas); los datos con volumen se midieron con `?periodo=2026-10`.

Capturas: `qa/reports/uiux-2026-12-03/CMB2-*.png`.

## Alcance y verificaciones sin hallazgo

- **Roles.** `admin`: todas las pantallas. `jefemant` (global): ve Panel (variante de consulta), Cargas, Por revisar (botón «Ver», no «Decidir»: coherente con TB3), Sellos y Registrar; `/combustibles/pagos` y `/combustibles/pagos/estados` responden `/forbidden` (exigen `view_costs`). `faena` (supervisor_faena, Santa Fe): todo `/combustibles/*` responde `/forbidden` y el menú no ofrece el módulo (coherente; no es hallazgo).
- **Autorización visible.** Se contrastó cada acción que la UI muestra u oculta con `can(...)` contra su server action o servicio: `createMonthlyStatementAction`/`addPaymentAction`/`previewMonthlyStatementAction` (`manage_statements` + `assertFuelCostAccess({ global: true })`), `createFuelLoadAction`/`updateFuelLoadAction`/`registerFuelLoadAction`/`deleteFuelLoadAction`/`correctFuelLoadMeterAction` (`create`/`delete` + alcance de faena), `exportFuelLoadsXlsxAction` (`export_sensitive`), `exportFuelLogAction` (`export`), exportaciones de Sellos, Tarjeta y terreno, Litros, Rendimiento y Motor en vacío, `createFuelCycleMovementAction` (`create` + `canAccessWorksite`), `reviewTaeSubmissionAction` y `updateTaeMeterReadingAction` (`tae_review` + alcance), `decideFlaggedLoadsAction`, `reopenFlaggedDecisionAction`, `takeAnomalyCase(s)Action`, `closeAnomalyCasesAction`, `resolveReviewRequestAction`, `linkInboxPlateAction`, `updateAnomalyStatusAction`, `assignAnomalyAction`, `commentAnomalyAction` y `requestReviewAction`. No encontré una acción que la UI oculte sin control equivalente en el servidor.
- **Excepción declarada.** La tira de 5 pasos del Panel (tope de 5 tiles, avance una sola vez, insignia por paso) cumple lo escrito en `app/(app)/AGENTS.md`; sólo se reportan sus textos y su alineación (CMB2-15, CMB2-24).
- **Cumple y no se lista:** `PeriodControl` en `PageHeader.actions` (vía `FuelHeaderActions`) en todas las pantallas; `router.replace(…, { scroll: false })` en los filtros (`useUrlFilters`); filtros A2 (4–5 primarios + «Más filtros (N)» + chips) en Cargas, Facturas, Tarjetas y Rendimiento; sin `type="date"`, sin `uppercase` (salvo la patente tecleada, con su `eslint-disable`) ni `text-[10px]`, sin literales de color ni `font-bold` en `app/(app)/combustibles` y `components/combustibles`; gráficos de Panel, Estanques, Rendimiento mensual y Motor en vacío con nombre accesible, eje doble donde mezclan unidades (A5b) y «Ver datos»; `ConfirmDialog` con efecto dicho en «Descartar caso» y «Anular la carga»; estados vacíos de la bandeja con CTA; Excel `.xlsx` en todas las exportaciones.
- **Límites del recorrido.** El servidor de auditoría estuvo saturado (promedio de carga ~50): varias rutas agotaron el tiempo de 120 s en una de las pasadas (ficha de terreno en dic-2026, Rendimiento, Motor en vacío, Tarjeta y terreno con datos); las que no se pudieron ver con datos se marcan «ejecución parcial» en `CMB2-cobertura.tsv`. No se pulsó ningún botón que escriba (Validar, Anular, Registrar, Eliminar, Registrar pago, Crear estado de cuenta, Decidir) ni se envió ningún formulario: lo que depende de ellos (CMB2-09, -10, -13) se evidenció en código y con el comportamiento documentado por el propio repositorio.

### CMB2-01 — Las frases de periodo salen sin preposición: «Aún no hay cargas diciembre»
Severidad: Medium
Regla: A4 (estados vacíos en lenguaje de usuario) / terminología consistente (Checklist: «terminology consistency»)
Rutas: `/combustibles/cargas`, `/combustibles/cargas/tarjetas`, `/combustibles/pagos`, `/combustibles/revisar?vista=decididas` (verificadas en ejecución Cargas y Facturas; Tarjetas Copec y «Decididas» sólo en código)
Archivo: `app/(app)/combustibles/cargas/cargas-workbench.tsx:113`, `:116`, `:138`; `app/(app)/combustibles/cargas/tarjetas/page.tsx:207`; `app/(app)/combustibles/pagos/page.tsx:106`, `:130`; `app/(app)/combustibles/revisar/page.tsx:239`
Evidencia: `title={`Aún no hay cargas ${period.inLabel}`}` (cargas-workbench.tsx:138). `ResolvedFuelPeriod.inLabel` es «sin preposición» (así lo documenta `lib/combustibles/cargas-attention.ts:45-49`, que ya corrigió este mismo defecto en la tira de atención poniendo `en ${inLabel}`). [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png`: «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: «No hay facturas diciembre». En la lista con datos el contador dice «340 cargas octubre · mostrando 1 a 50» (línea 116; `CMB2-cargas-nov-desktop.png`) y el resumen de Facturas «Se facturaron 34 facturas por $9.668.510 octubre, a $1.540 por litro» (línea 106; `CMB2-pagos-nov-desktop.png`); en «Decididas» (sólo código) saldría «Lo que se decidió octubre.».
Impacto: es el texto de la lista principal del módulo (cada carga/factura/decisión, todos los meses) y del estado vacío que explica por qué no hay filas. Se lee como error de tipeo y resta confianza en cifras monetarias.
Corrección: un solo helper en `lib/combustibles/period` (p. ej. `inPeriod(period)` → `en ${inLabel}`) y usarlo en estos 7 sitios; o exponer `ResolvedFuelPeriod.inPhrase` con la preposición incluida. Añadir un test que renderice «Aún no hay cargas en diciembre» y «N cargas en octubre».
Novedad: Nuevo

### CMB2-02 — «Por revisar» y «Estados de cuenta» no tienen ningún buscador (la TopBar está oculta en todo `/combustibles`)
Severidad: Medium
Regla: app/AGENTS.md regla 1 / `ROUTES_WITH_OWN_SEARCH` (cada lista del módulo trae su buscador rotulado)
Rutas: `/combustibles/revisar` (Por decidir, En seguimiento, Decididas), `/combustibles/pagos/estados`
Archivo: `components/layout/top-bar.tsx:31-34` (comentario: «Cargas, Por revisar, Facturas, Archivos, Vehículos, Proveedores» tienen su buscador); `components/combustibles/inbox/inbox-filter-bar.tsx:62-101` (sólo faena, gravedad y estado); `app/(app)/combustibles/pagos/estados/statements-table.tsx:136-138` (`searchKeys` + `disableInternalSearch`, sin `search`)
Evidencia: [ejecución] `search: []` en `/combustibles/revisar`, `?tipo=caso`, `?vista=decididas` y `/pagos/estados` (sondeo propio, 2026-12-03); en cambio `/cargas`, `/cargas/tarjetas`, `/pagos`, `/cuadratura/tarjeta-y-terreno` y `/cuadratura/sellos?vista=historial` sí traen su `input[type=search]` rotulado. `DataTable` con `disableInternalSearch` y sin `search` no pinta ningún campo (`components/ui/data-table.tsx:198-201`). La bandeja tiene hoy 123 cargas por decidir + 330 casos en seguimiento (consulta a `fuel_anomaly_cases`), paginadas de a 50.
Impacto: quien necesita encontrar «CA-14» entre 450 pendientes, o el estado de cuenta de un proveedor, no puede buscar: el campo global fue ocultado precisamente porque «cada lista trae el suyo», y estas dos no. Obliga a paginar a mano.
Corrección: en la capa compartida, `InboxFilterBar` agrega `FilterSearchInput` (`q`) rotulado «Buscar equipo, patente o faena» y `getFuelInbox`/`getFuelInboxCaseGroups` filtran por `q`; en Estados, pasar `search` al `DataTable` (o `FilterSearchInput`) y quitar el `searchKeys` muerto. Mientras no exista, sacar «Por revisar» del comentario de `top-bar.tsx`.
Novedad: Nuevo

### CMB2-03 — Cargas: cuatro botones-ícono por fila fuera de `RowActions` (TB4), sin etiqueta visible
Severidad: Medium
Regla: TB4 (acciones frecuentes a la vista, raras en el menú; historial va en `RowActions`) y «Nunca tres botones iguales repetidos en cada fila»
Rutas: `/combustibles/cargas`
Archivo: `app/(app)/combustibles/cargas/bitacora-table.tsx:244`, `:255-266` (columna «Acciones» con `ReviewRequestControl` + Ficha del equipo + Fotos + Historial); `components/ui/row-actions.tsx` (primitivo no usado)
Evidencia: [ejecución + estático] el sondeo de `/combustibles/cargas?periodo=2026-10` cuenta hasta 5 controles en una fila (casilla + 4 íconos; `CMB2-cargas-nov-desktop.png` muestra «Pedir revisión» y «Ficha del equipo» en cada fila). La celda renderiza hasta cuatro `<Link>`/`<Button>` de 32 px (`h-8 w-8`) con ícono Flag/Truck/Camera/ClockCounterClockwise y nombre sólo en `aria-label`/`title`. En la tarjeta móvil sólo van «Pedir revisión» y «Abrir» (línea 289-292), es decir el mismo conjunto ya se reduce a 2 donde importa. Ninguna fila usa `RowActions`.
Impacto: en 50 filas hay 150-200 íconos idénticos; un supervisor no distingue «Fotos» de «Historial» sin pasar el puntero (en tablet táctil no hay `title`), y los blancos de 32 px quedan bajo 44 px en pantallas táctiles ≥ 768 px.
Corrección: dejar a la vista como máximo la acción de TB3 (decidir/corregir) y mover Ficha del equipo, Fotos, Historial y «Pedir que la revisen» a `RowActions` (`aria-label="Acciones de <equipo>"`); la identidad (`VehicleIdentity href`) ya abre el detalle.
Novedad: Nuevo

### CMB2-04 — TB2: columnas que repiten el mismo valor en ≥ 92 % de las filas (Cargas, Facturas, Tarjetas Copec, Detalle de sellos)
Severidad: Medium
Regla: TB2 (lo que se repite en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)
Rutas: `/combustibles/cargas` («Cómo llegó», «Estado», «Pendiente»), `/combustibles/pagos` («Estado»), `/combustibles/cargas/tarjetas` («Mes», «Tarjetas»), `/combustibles/cuadratura/sellos?vista=detalle` («Cadena de sellos»)
Archivo: `app/(app)/combustibles/pagos/invoices-table.tsx:108`, `:142`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:58`, `:84-89`; `app/(app)/combustibles/cargas/bitacora-table.tsx:125-127`; `app/(app)/combustibles/consumption-detail-table.tsx:100-101`, `:115-116`
Evidencia: [ejecución] sondeo del DOM de la página 1 (50 filas) con `?periodo=2026-10`: Cargas → «Cómo llegó» = «Registrada en la app» en el 94 %, «Estado» = «Por validar» en el 94 %, «Pendiente» = «—» en el 92 %; Facturas (34 filas) → «Estado» = «Registrado» en el 100 %; Tarjetas Copec (50 filas) → «Mes» = «Octubre 2026» en el 100 % y «Tarjetas» = «1» en el 100 %. [ejecución, base `bodega_uiux_audit`, consultas de sólo lectura] `fuel_loads`: 210 de 210 filas en estado `registered` (100 %, todos los meses). Cadena de sellos, octubre-2026: 287 de 287 `ok` (100 %); en todo el histórico 3.395 de 3.440 (98,7 %), 2 `mismatch`. Cargas, octubre-2026 (340 filas): 287 llegaron por «Registrada en la app» (84 %); septiembre-2026: 255 de 256 cargas de terreno `validated` (99,6 %), es decir «Estado» = «Validada» en casi toda fila de un mes cerrado (octubre aún tiene 97 «Por validar»: el estado sólo se reparte en el mes en curso). Captura `qa/reports/uiux-2026-12-03/CMB2-cargas-nov-desktop.png`: «Cómo llegó» pinta la misma insignia «Registrada en la app» en 7 de 8 filas. Captura `CMB2-sellos-det-oct-desktop.png`: la segunda línea de «Fecha y hora» dice «Hora del dispositivo» en las 6 filas visibles (3.189 de 3.440 en la base).
Impacto: columnas de ancho completo dicen lo mismo en casi toda fila y empujan a la derecha las que sí informan (Pendiente, Cadena rota, Total); en Facturas la columna «Estado» gasta ancho en una tabla de 13 columnas que ya desborda (ver CMB2-20).
Corrección: quitar la columna y marcar sólo la excepción (`Badge` junto a `VehicleIdentity` o en la columna de alertas: «Anulada», «Cadena rota»); el estado queda como filtro, que ya existe en la barra de Cargas y de Facturas. En Cargas, «Estado» y «Cómo llegó» sólo si el período es el actual o el reparto es parejo.
Novedad: Nuevo

### CMB2-05 — Un equipo se pinta de seis maneras distintas fuera de `VehicleIdentity`, en 11 celdas de 8 pantallas (TB1)
Severidad: Medium
Regla: TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano») y `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)
Rutas: `/combustibles/revisar` (3 vistas), `/combustibles/cuadratura/sellos` (detalle, historial, justificaciones), `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/estanques` (movimientos), `/combustibles/consumo/motor-en-vacio` (2 tablas), `/combustibles/pagos/estados/[id]` y `/combustibles/cargas/factura/[id]` (opciones de equipo del formulario)
Archivo: `components/combustibles/inbox/inbox-list.tsx:118`; `components/combustibles/inbox/case-group-list.tsx:154`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:72-74`; `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:89-90`; `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:121`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/coverage-table.tsx:59-60`; `app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:281`; `app/(app)/combustibles/consumo/motor-en-vacio/top-equipment-table.tsx:40-41`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:53`; `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:162`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:224`
Evidencia: [ejecución] en `/combustibles/revisar` (`CMB2-revisar-desktop.png`) cada fila dice «KA-125 · JFDR-85» en sans seminegrita y la faena debajo; en `CMB2-sellos-det-oct-desktop.png` el mismo tipo de equipo sale como «CA-16» sobre «JGZH-29» en sans (código y patente en dos líneas, sin tipo); en Cargas el mismo equipo sale con el código en mono y «Tipo · patente» debajo (`VehicleIdentity`). Formatos hallados en código: `código · patente` (bandeja, estados), `código` y `patente` en dos líneas (sellos detalle, tarjeta y terreno), `código (patente)` en una línea (historial de sellos), sólo `código ?? patente` (estanques), sólo el nombre (motor en vacío), `patente (tipo)` (edición de factura). `VehicleIdentity` sí se usa en Cargas, Facturas, Tarjetas Copec y Rendimiento.
Impacto: el mismo camión se ve distinto al saltar de una pantalla a otra (incluso en pestañas hermanas de Sellos: detalle e historial), no se puede escanear por código y la fila no abre la ficha con la misma convención.
Corrección: usar `VehicleIdentity` (con `href` a la ficha donde hoy hay `Link`) en estas 11 celdas; para los selects de equipo, un formateador común `código · patente` (ya existe `invoiceEquipmentLabel` en `pagos/invoice-params.ts`) en lugar de `${plate} (${type})`.
Novedad: Nuevo (las pantallas listadas no figuran en los informes revisados; el comentario de `components/fleet/vehicle-identity.tsx` dice que el primitivo nació de la auditoría 2026-11-13 T3 y cita justamente «Por revisar «KA-127 · KLJZ-69» en sans», defecto que sigue vigente en la bandeja)

### CMB2-06 — Pagos: botón «Ver» en cada fila y tarjetas móviles con 5–6 datos (TB4/TB6)
Severidad: Low
Regla: TB4 («el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), TB6 (tarjeta = identidad + señal + a lo más dos datos)
Rutas: `/combustibles/pagos`, `/combustibles/pagos/estados`, `/combustibles/cargas` (móvil)
Archivo: `app/(app)/combustibles/pagos/invoices-table.tsx:70-87` (6 campos + botón primario «Ver factura» por tarjeta), `:142-148` (botón «Ver» por fila); `app/(app)/combustibles/pagos/estados/statements-table.tsx:168-173` (botón «Ver»), `:196-205` (5 datos en la tarjeta); `app/(app)/combustibles/cargas/bitacora-table.tsx:294-297` (4 campos + «Abrir»)
Evidencia: [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-pagos-estados-mobile.png`: cada estado de cuenta es una tarjeta con 5 datos (Litros, Total, Pagado, Por pagar, Vence) y un botón primario «Ver estado de cuenta» ancho; en Facturas (`CMB2-pagos-mobile.png`) son 6 datos. La identidad de la factura (`VehicleIdentity`) no lleva `href` y el número de factura tampoco es enlace: la única entrada al detalle es el botón. En móvil cada tarjeta de Facturas es un botón primario ancho «Ver factura N°…» repetido 25 veces en la página.
Impacto: en una lista de 25-50 filas el botón «Ver» (ghost) repetido compite con la señal real (estado, anulada); en el teléfono la tarjeta pasa de una pantalla.
Corrección: pasar `href` a `VehicleIdentity` / hacer el N.º de factura el enlace y quitar los «Ver»; en `renderMobileCard` dejar identidad, estado y Total + N.º de factura; el desglose Neto/IEC/IVA/litros queda en el detalle.
Novedad: Nuevo

### CMB2-07 — Cargas: la columna «Pendiente» dice el estado, no la acción, y la lista no ofrece «Requiere tu atención (N)» (TB3/TB5)
Severidad: Low
Regla: TB3 (verbo en infinitivo), TB5 (`SegmentedControl` `Todos · Requiere tu atención (N)` como primer filtro)
Rutas: `/combustibles/cargas`
Archivo: `lib/combustibles/fuel-log-shared.ts:122-127` («Por decidir», «Con observación», «Revisión pedida», «Caso abierto»); `app/(app)/combustibles/cargas/bitacora-table.tsx:61-72`, `:127`; `app/(app)/combustibles/cargas/cargas-filters.tsx:36-40`, `:308-318` (el filtro vive como opción del `Select` de estado)
Evidencia: [sólo estático] las insignias de «Pendiente» son estados (`MetaBadge … variant: "signal"`) con motivos cortos («Lectura menor», «Valor de relleno»); el atajo «con algo pendiente» es una opción dentro del `Select` «Cualquier estado» y su cifra (`pendingTotal`) sólo aparece en la línea «Nada por validar… ; N cargas con algo pendiente» cuando las cuatro señales están en cero (`attention-strip.tsx:15-20`).
Impacto: quien revisa no ve «qué hacer» (Decidir / Corregir / Revisar) sino un estado; no hay un conmutador visible con el contador de lo que le toca.
Corrección: la insignia de acción lleva el verbo («Decidir», «Corregir», «Revisar el caso») y el motivo va en `title`; agregar el `SegmentedControl` `Todos · Requiere tu atención (N)` calculado en servidor con la misma condición que dispara la acción.
Novedad: Nuevo

### CMB2-08 — `ExportButton`: el nombre accesible no contiene el rótulo visible «Exportar Excel» (WCAG 2.5.3)
Severidad: Low
Regla: WCAG 2.2 2.5.3 Label in Name; contrato del propio primitivo (`components/ui/export-button.tsx`: «debe contener el rótulo»)
Rutas: `/combustibles/pagos`, `/combustibles/consumo/litros` (2 botones), `/combustibles/consumo/rendimiento/[familia]`, `/combustibles/consumo/motor-en-vacio`
Archivo: `app/(app)/combustibles/pagos/page.tsx:84`; `app/(app)/combustibles/consumo/litros/page.tsx:192`; `app/(app)/combustibles/consumo/litros/worksite-medium.tsx:43`; `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117`; `app/(app)/combustibles/consumo/motor-en-vacio/idle-export-button.tsx:7`
Evidencia: `label="Exportar Excel" ariaLabel="Exportar a Excel los litros del período y la serie mensual"` (litros/page.tsx:192) y `ariaLabel="Exportar las facturas con montos a Excel"` (pagos/page.tsx:84): «Exportar Excel» no es subcadena de ninguno de los dos. En cambio Cargas (`"Exportar (N seleccionadas) a Excel"`), el tablero (`"Exportar Excel: …"`) y Tarjeta y terreno sí lo contienen.
Impacto: quien usa control por voz dice «clic Exportar Excel» y no encuentra el botón; los lectores de pantalla anuncian otro nombre que el visible.
Corrección: prefijar «Exportar Excel» (p. ej. «Exportar Excel: litros del período y serie mensual») en los 5 usos y, en el primitivo, avisar en desarrollo si `ariaLabel` no incluye `label`.
Novedad: Nuevo

### CMB2-09 — Los formularios `<form action={…}>` pierden lo tecleado cuando el servidor rechaza (React 19 resetea los campos no controlados)
Severidad: Medium
Regla: Checklist «mutation success/error feedback» y principio de interfaces de faena (que no se pierda lo tecleado al fallar); la plataforma ya lo trata como defecto (ver Evidencia)
Rutas: `/combustibles/pagos/nueva`, `/combustibles/cargas/factura/[id]` (edición y corrección de lectura), `/combustibles/cuadratura/estanques` («Registrar movimiento»), `/combustibles/pagos/estados/[id]` («Registrar pago»), `/combustibles/pagos/estados` («Crear estado de cuenta»)
Archivo: `app/(app)/combustibles/pagos/nueva/new-fuel-load-form.tsx:41`, `:66`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:153`, `:190`; `app/(app)/combustibles/cuadratura/estanques/cycle-workbench.tsx:37-45`, `:58`; `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:197-205`, `:218`; `app/(app)/combustibles/pagos/estados/new-statement-dialog.tsx:122`
Evidencia: [sólo estático] las cinco acciones devuelven `{ ok:false, message, fieldErrors }` (`createFuelLoadAction`: «Revisa los datos»; `addPaymentAction`: «El pago excede lo que falta por pagar») sin devolver los valores, y los campos son no controlados (`Input name=…` sin `value`; `OptionSelect`/`DatePicker` con `name`). El propio repo documenta el mecanismo: `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:145-151` («React 19 pide el reset del formulario ANTES de correr la acción, así que con `action={handleSubmit}` un rechazo del servidor borraba el relato ya escrito») y lo cubre con `incident-report-form.test.tsx:73-75`. Aquí sólo sobreviven los pocos campos controlados (litros, neto, selects del movimiento).
Impacto: el administrativo que digita una factura de 15 campos (fecha, tarjeta, proveedor, faena, producto, boleta, medidores, nota) y recibe «Revisa los datos» vuelve a ver el formulario vacío (salvo litros y neto) y debe teclearlo de nuevo; igual en «Registrar pago» (monto > saldo borra fecha, método y comprobante) y en «Registrar movimiento» (litros, documento y observaciones).
Corrección: en la capa compartida (`lib/hooks/`), un hook `useFormActionKeepingValues` (o devolver `values` en `ActionState` y rehidratar con `defaultValue`) y aplicarlo a estos 5 formularios; alternativa ya probada en el repo: `onSubmit` + `startTransition` (incident-report-form).
Novedad: Nuevo

### CMB2-10 — Ficha de factura: «Registrar» y «Eliminar» son handlers imperativos sin estado pendiente; el diálogo de eliminar muestra el `isPending` de otra acción
Severidad: Medium
Regla: AGENTS.md «Form Operation Pattern» (handler imperativo → `useOperation`), Checklist «loading feedback» y «destructive-action confirmation»
Rutas: `/combustibles/cargas/factura/[id]`
Archivo: `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:106-123` (`handleDelete`, `handleRegister`), `:132` (botón «Registrar» sin `loading`/`disabled`), `:341-349` (`<ConfirmDialog … loading={isPending} onConfirm={handleDelete}/>`)
Evidencia: [sólo estático] `handleDelete` ejecuta `setConfirmDeleteOpen(false)` antes del `await deleteFuelLoadAction`, de modo que el diálogo se cierra al instante y no hay indicación de que se está eliminando; el `loading` del `ConfirmDialog` está atado a `isPending` de `updateFuelLoadAction`, que no interviene. `handleRegister` no tiene estado: «Registrar» (borrador → registrada, deja de ser editable) puede pulsarse dos veces y el segundo clic responde con el toast de error «La carga ya no está en borrador» (`actions-module/loads.ts:577`, `:605`).
Impacto: en conexión lenta de oficina regional el usuario no sabe si la eliminación o el registro corrió; el doble clic produce un error que parece fallo de una operación que sí se hizo. «Registrar» además cambia el estado y cierra la edición sin avisarlo en el momento (sólo lo dice el texto de la sección: «Registrarla la cierra para edición»).
Corrección: `useOperation` en ambos handlers (`pending` en el botón y en `ConfirmDialog loading`, éxito/error vía su `message`); el `ConfirmDialog` se cierra al terminar; «Registrar» pasa a `ConfirmDialog` o dice en el botón/descripción el efecto («Registrar y cerrar edición»).
Novedad: Nuevo

### CMB2-11 — Edición de factura: campos armados a mano con `Label`+`<p>` en vez de `Field`; errores sin `role="alert"` ni `aria-describedby`
Severidad: Low
Regla: AGENTS.md «ALWAYS use `Field` from `@/components/ui/field`… never unaccessible `<label>` wrappers»; DESIGN.md § Field + Label
Rutas: `/combustibles/cargas/factura/[id]`
Archivo: `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:155-180`, `:205-336` (20 pares `<div className="space-y-2"><Label …/>`), errores en `:158`, `:163`, `:178`, `:263`, `:268`, `:284`; `:318-320` (`Label className="text-lg font-semibold"` + `Input … text-lg font-semibold`)
Evidencia: [sólo estático] `<p className="text-sm text-[var(--color-danger-ink)]">{state.fieldErrors…[0]}</p>` sin `role`, sin `id` y sin `aria-describedby` en el input; el `*` de obligatorio va como texto dentro del `Label` («Fecha *»), no con `required`. El alta (`pagos/nueva/new-fuel-load-form.tsx`) sí usa `Field` con `error`, `helper` y `required`.
Impacto: un lector de pantalla no anuncia el error al enviar ni lo asocia al campo; la edición y el alta de la misma entidad se ven y se comportan distinto.
Corrección: reemplazar por `Field` (con `error`, `required`) igual que el alta; el «Total» destacado va como `Field` con valor `font-semibold`, no con `Label text-lg`.
Novedad: Nuevo (misma clase que AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12 «`<label>` sin `Field`», que lista otros archivos y no incluye `edit-fuel-load-form.tsx`)

### CMB2-12 — Ficha de factura registrada: los mismos datos dos veces y un formulario entero deshabilitado como si fuera lectura
Severidad: Low
Regla: A5 (una cifra no se repite en dos controles) y A3 (la ficha no es un formulario permanente)
Rutas: `/combustibles/cargas/factura/[id]` (las 210 facturas del entorno están `registered`)
Archivo: `components/combustibles/load-detail/factura-load-detail.tsx:61-63`, `:74-76`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:100`, `:203-336` (`disabled={!isEditable}` en cada control)
Evidencia: [ejecución parcial] la ficha abre con «Datos de la carga» (equipo, faena, fecha, litros, lectura, cómo llegó, estado, proveedor, N.º boleta) y debajo la sección «Factura» repite fecha, tipo de tarjeta, equipo, proveedor, faena, producto, boleta, kilómetro, horómetro, litros y montos en ≈ 15 controles `disabled` (3 tarjetas), más una insignia de estado (edit-fuel-load-form.tsx:129). `isEditable` exige `status==="draft"` y todas las del entorno están `registered` (consulta a `fuel_loads`), así que ese bloque es siempre de sólo lectura.
Captura `qa/reports/uiux-2026-12-03/CMB2-factura-desktop.png` (factura DEV-00019): bajo «Datos de la carga» (Estado «Registrada») viene la sección «Factura» con la insignia «Registrado» (otro género para el mismo estado; la lista de Facturas también dice «Registrado»), y su descripción sigue diciendo «Registrarla la cierra para edición» aunque ya está registrada; antes del formulario principal se abre «Corregir lectura del medidor» (Kilometraje vacío, Horómetro 12044) como formulario siempre abierto, y luego «Editar la carga» con la fecha, el servicio y el vehículo en gris.
Impacto: quien sólo quiere ver el neto/IEC/IVA recorre dos pantallas de datos duplicados; los controles deshabilitados tienen contraste reducido (opacidad) y no se pueden seleccionar para copiar un monto.
Corrección: en estado no editable mostrar «Montos» como lista de hechos (`LoadFacts`: Neto, IEC fijo/variable, IVA, Total) y sólo montar el formulario cuando `isEditable`; unificar la insignia de estado con la de «Datos de la carga».
Novedad: Nuevo

### CMB2-13 — «Registrar pago» no dice su consecuencia y no hay forma de anularlo; método de pago en texto libre
Severidad: High
Regla: Prioridad 1 (integridad de datos: un pago erróneo no se puede corregir desde la plataforma) / Checklist «destructive-action confirmation» (acción con consecuencia dicha en palabras) / A6 (vocabulario consistente)
Rutas: `/combustibles/pagos/estados/[id]`
Archivo: `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:208-232`; `app/(app)/combustibles/actions-module/statements.ts:132-217`
Evidencia: el diálogo dice sólo «Por pagar: $X» (`DialogDescription`) y su botón «Registrar pago» inserta en `fuel_payments`, recalcula `paidAmount` y pasa el estado a `paid`/`partial` (statements.ts:171-198). No existe acción para eliminar o anular un pago (búsqueda `deletePayment|voidPayment|removePayment` sin resultados en `app/`, `lib/`, `components/`). `paymentMethod` es `<Input>` libre con la pista «Transferencia, cheque…» (:226-228) y `amount` admite centavos (`step="0.01"`) para pesos chilenos.
Impacto: un monto o comprobante mal digitado queda para siempre en el estado de cuenta y el saldo; con un pago que lo salda el estado queda «Pagado» sin que el diálogo lo avise. Métodos escritos distinto («Transf.», «transferencia») impiden agrupar pagos.
Corrección: en el diálogo, mostrar el efecto antes de enviar («Quedan $Y por pagar» / «El estado quedará Pagado») y dejarlo como segundo paso de confirmación; `OptionSelect` para el método (transferencia, cheque, efectivo…); `step="1"`; y una acción de anulación con motivo y `recordAudit` (o decir en el diálogo que el pago no se puede deshacer).
Novedad: Nuevo

### CMB2-14 — Registrar movimiento de estanque: error sin `role="alert"`, hora por defecto del navegador y ornamento sobre el título
Severidad: Low
Regla: Checklist «mutation success/error feedback», AGENTS.md «Date Formatting» (hora de Chile), DESIGN.md (sin rótulos decorativos)
Rutas: `/combustibles/cuadratura/estanques`
Archivo: `app/(app)/combustibles/cuadratura/estanques/cycle-workbench.tsx:60`, `:75`, `:54`
Evidencia: `{state.message && !state.ok && <p className="flex gap-2 text-sm text-[var(--color-danger)]"><WarningCircle size={18} />{state.message}</p>}` (sin `role="alert"`, ícono sin `aria-hidden`; los demás diálogos del módulo usan `role="alert"`). `defaultValue={toLocalInputValue(new Date())}` formatea con la zona del navegador (`lib/utils.ts:724-727`) y la acción interpreta ese texto como hora de Chile (`cuadratura/estanques/actions.ts:23-26`). `<p className="text-eyebrow">Estanques</p>` sobre el título del diálogo.
Impacto: quien usa lector de pantalla no oye el rechazo («Selecciona un estanque…»); una persona con el equipo en otra zona horaria registra el movimiento con la hora corrida; el rótulo repite el contexto.
Corrección: `role="alert"` (o `Callout tone="danger"`) con ícono decorativo; la hora actual de Chile desde un helper de `lib/utils` (hay `todayInChile`) en vez de `new Date()` local; quitar el eyebrow.
Novedad: Nuevo

### CMB2-15 — Panel de combustible al iniciar cada mes: la tira de cifras de «Consumo» se vuelve cuatro frases largas apiladas, y el paso 2 repite su cifra
Severidad: Medium
Regla: A1 («un tile en estado vacío muestra la acción para dejar de estarlo, nunca “0”/“—” pelados»; cada cifra de la tira, accionable y corta), A5 (la misma cifra dos veces en un tile), test de los 5 segundos. La excepción declarada (5 pasos, tope de 5 tiles) NO se discute.
Rutas: `/combustibles` (jefatura/consulta)
Archivo: `app/(app)/combustibles/_indicadores/consumo-section.tsx:64`, `:200` (`value: figure.emptyHint, valueKind: "text"` y `value: "Sin datos del proveedor en este período"`); `lib/combustibles/panel/figures.ts:204`, `:215`, `:226` (`emptyHint` de 40-65 caracteres); `lib/combustibles/panel/steps.ts:218-235` (cifra `123` + `figureNote` «por decidir» y frase «123 cargas por decidir…»)
Evidencia: [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png` (periodo por defecto = diciembre, día 3): bajo «Consumo» la `SummaryBar board` muestra «Litros cargados Todavía no hay cargas en este período. · Costo del libro de Copec Sin datos del proveedor en este período · Camiones · km/L Aparece cuando hay cargas de camiones con lectura de medidor. · Maquinaria · L/h Aparece cuando hay cargas de maquinaria con lectura de horómetro.», en tres líneas de texto corrido, sin cifra ni acción visible (cada celda es un enlace, pero se lee como párrafo). En el paso 2: «123 por decidir» (cifra) y debajo «123 cargas por decidir. Lo más antiguo espera hace 30 días. 330 casos en seguimiento.» (misma cifra dos veces en la misma tarjeta). Además la cabecera a 1440 px (faena + periodo + Agregar datos + Exportar Excel + ?) comprime título y migas a 170 px: «Control operaci… / Combus…» y la descripción en dos líneas.
Impacto: el Panel se abre con el mes en curso por defecto, así que los primeros días de cada mes jefatura ve esa estampa en lugar de la tira «litros · costo · km/L · L/h»; no se entiende qué falta ni qué hacer (las celdas llevan a Cargas/Consumo pero parecen texto). Las migas truncadas no sirven para navegar.
Corrección: en `figureStat` con `figure.value === null`, omitir la celda vacía (ni «—» ni la frase de ayuda) (la tira queda con las que tienen dato y el mensaje único «Todavía no hay cargas en diciembre» + enlace «Ver cargas» en la descripción de la sección), y en el paso 2 no repetir la cifra en la frase («Lo más antiguo espera hace 30 días. 330 casos en seguimiento.»). Para la cabecera, mover «Exportar Excel» a un menú o dejar la faena en la fila de filtros del tablero (capa `FuelHeaderActions`/`BoardScope`).
Novedad: Nuevo

### CMB2-16 — Cuadratura › Sellos: vistas vacías sin acción, «Exportar Excel» activo sin filas y cifras de alerta sin destino
Severidad: Medium
Regla: A4 (estado vacío = significado + qué hacer + CTA real), A1/TB3 (una cifra de alerta es accionable: lleva a su subconjunto), consistencia de `ExportButton` (litros y rendimiento sólo exportan con datos)
Rutas: `/combustibles/cuadratura/sellos` (Por supervisor, Historial de sellos, Detalle por equipo)
Archivo: `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:33-41` (acción sólo si hay `clearHref`); `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:56-63` (ídem); `app/(app)/combustibles/cuadratura/sellos/page.tsx:175` (`SealsExportButton` siempre que `canExport`); `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:15-18`, `:90-96` (`Alert` = número rojo sin enlace)
Evidencia: [ejecución] Captura `qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-desktop.png` (diciembre): «No hay cargas en terreno con estos filtros / Prueba con otro período, quita el equipo elegido o revisa la faena.» sin botón, y «Exportar Excel» habilitado en la cabecera. `getSealHistory` vacío ídem (`clearHref ? … : undefined`). En «Por supervisor», las columnas «Sin sello retirado», «Sin sello nuevo» y «Cadena rota» son cifras en rojo (`Alert`) que no enlazan a las cargas afectadas aunque `cargasHref` ya se calcula en la página (sólo se usa en el vacío).
Impacto: el supervisor que ve «12 cargas sin sello» no tiene un clic para verlas; con el periodo recién iniciado la vista queda sin salida; se baja un Excel vacío.
Corrección: en el vacío por periodo, CTA «Ver el período anterior» (`period.prev`, como hace `StorageLevelTrend`); `Alert` enlaza a `Cargas?sello=faltante&supervisor=…` (o `evidencia=faltante`) con `scroll={false}`; `SealsExportButton` sólo con filas (como `litros/page.tsx:192`).
Novedad: Nuevo

### CMB2-17 — Vocabulario inconsistente en «Por revisar»: «Pedidas por una persona», «anomalías/severidad» frente a «casos/gravedad»
Severidad: Low
Regla: A6 (consistencia de vocabulario); Checklist «terminology consistency»
Rutas: `/combustibles/revisar`
Archivo: `lib/combustibles/inbox/types.ts:45` (`pedido: "Pedidas por una persona"`); `app/(app)/combustibles/anomalias/anomaly-empty-state.tsx:20`, `:28` («estado o severidad», «Aún no hay anomalías de combustible»); `components/combustibles/inbox/inbox-empty-state.tsx:21` («No hay pedidos de revisión»); `components/combustibles/inbox/inbox-filter-bar.tsx:81` («Filtrar por gravedad»)
Evidencia: [ejecución] `CMB2-revisar-desktop.png`: el segmentado dice «Cargas por decidir · 123 / Patentes sin vincular · 0 / Pedidas por una persona · 0» (femenino plural sin sustantivo: ¿pedidas qué?) y, vacío, «No hay pedidos de revisión». La pestaña dice «En seguimiento» y los casos «casos», pero el vacío sin filtros dice «anomalías» y el filtrado «severidad», mientras la barra dice «gravedad».
Impacto: la misma cosa tiene tres nombres en una pantalla; «Pedidas por una persona» es ininteligible para quien no conoce el modelo.
Corrección: `pedido: "Pedidos de revisión"`; unificar «caso» y «gravedad» (y cambiar «anomalías» por «casos» en `AnomalyEmptyState`).
Novedad: Nuevo

### CMB2-18 — Decidir cargas en lote no dice qué significa «Cuentan / No cuentan»
Severidad: Low
Regla: Checklist (acción con consecuencia dicha en palabras); coherencia con la decisión individual
Rutas: `/combustibles/revisar` (Por decidir con cargas seleccionadas)
Archivo: `components/combustibles/inbox/bulk-decide-bar.tsx:53-57`; comparar con `components/combustibles/inbox/decide-load-buttons.tsx:74-75` (cada opción trae `copy.yesEffect`/`copy.noEffect`) y `inbox-detail-sheet.tsx:28-30` (`EFFECT`: «Mientras nadie decide, sus litros cuentan, pero no entra a los promedios del equipo»)
Evidencia: [sólo estático] la barra ofrece «Cuentan» / «No cuentan» y una nota única; sólo el pie aclara el caso «duplicada». La hoja individual sí explica el efecto de cada botón y la consecuencia de no decidir. No se pide confirmación a propósito (decisión de producto: decidir es rutina y se deshace desde «Decididas»).
Impacto: quien decide 20 cargas de una vez con una sola nota no ve que «No cuentan» las saca de los promedios de rendimiento de sus equipos.
Corrección: una línea fija bajo los botones con el efecto («Cuentan: entran a los promedios del equipo · No cuentan: quedan fuera. Se puede deshacer en Decididas»), reutilizando `decisionCopyFor`. Sin diálogo adicional.
Novedad: Nuevo

### CMB2-19 — Panel: «Sin datos del proveedor» se dice en la tira de cifras y en el aviso de cobertura a la vez (CoverageNotice debe ser la única representación)
Severidad: Low
Regla: DESIGN.md § Aviso de cobertura de datos («es el único lugar de una pantalla que dice “sin datos del proveedor”: no se repite… en el detalle de un tile ni en una nota al pie»), A5
Rutas: `/combustibles` (sección «Consumo»)
Archivo: `app/(app)/combustibles/_indicadores/consumo-section.tsx:199-201` (celda «Costo del libro de Copec» con `value: "Sin datos del proveedor en este período"`) y `:236` (`<CoverageNotice …/>` de la misma sección); `app/(app)/combustibles/_indicadores/indicators-charts.tsx:92`, `:123` (titular y pie del tooltip repiten «sin datos del proveedor»)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-desktop.png`: la tira dice «Costo del libro de Copec · Sin datos del proveedor en este período» y la línea inmediata inferior del aviso de cobertura dice «Sin datos del proveedor en dic-2026: los litros y el costo del libro de Copec no incluyen ese mes. Ver cobertura de las fuentes». El gráfico de costo marca además el mes vacío en su titular al apuntarlo.
Impacto: la misma salvedad tres veces en 60 px de alto; el aviso pierde su función de «una sola frase, una sola redacción» y la tira queda ocupada por un mensaje en vez de una cifra.
Corrección: cuando `cost.amount === null` por hueco de proveedor, omitir la celda de costo de la tira (el aviso ya lo nombra) y dejar el texto del titular/tooltip como marca del hueco («—»), como indica DESIGN.md («el gráfico marca el hueco; el aviso lo nombra»).
Novedad: Nuevo

### CMB2-20 — Tablas anchas que se salen del pozo a 1440 px: en Facturas «Total» y «Estado» quedan fuera de pantalla
Severidad: Medium
Regla: Checklist «responsive overflow and clipping»; DESIGN.md § Table («primero intenta que las columnas quepan»); TB2 (sobran columnas); TB6 (en móvil, tarjeta)
Rutas: `/combustibles/pagos` (1403 px de tabla en 1126 px de pozo), `/combustibles/cargas` (1171 en 1126); por estructura también `/combustibles/cuadratura/sellos?vista=detalle` (13 columnas con `whitespace-nowrap`, sin `min-w`) y `/combustibles/consumo/motor-en-vacio` (11 columnas)
Archivo: `app/(app)/combustibles/pagos/invoices-table.tsx:94-111` (13 `TableHead`, `min-w-[1040px]`); `app/(app)/combustibles/cargas/bitacora-table.tsx:239` (`min-w-[1000px]`); `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:46-62`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:35-49`
Evidencia: [ejecución] sondeo propio a 1440×900, `?periodo=2026-10`: Facturas → tabla 1403 px, contenedor 1126 px (277 px de desplazamiento horizontal); Cargas → 1171 vs 1126 px. Captura `qa/reports/uiux-2026-12-03/CMB2-pagos-nov-desktop.png`: la última columna visible es «IVA»; «Total», «Estado» y «Ver» exigen desplazar. Captura `qa/reports/uiux-2026-12-03/CMB2-sellos-det-oct-desktop.png` (Sellos › Detalle por equipo, octubre): la columna «Cadena de sellos» —lo que esa vista existe para revisar— queda cortada en el borde derecho («Cadena…»), y «Observaciones» y «Fotos» están fuera de pantalla. No hay `scrollHint` en ninguna de estas tablas (`TableRoot scrollHint` está apagado por defecto). En 390 px, Sellos › Detalle por equipo sigue siendo la tabla de 13 columnas con desplazamiento horizontal, sin `renderMobileCard` (`qa/reports/uiux-2026-12-03/CMB2-cuad-sellos-det-mobile.png`; sus enlaces de equipo miden 34×13 px).
Impacto: en Facturas, la cifra que importa (Total a pagar) y el estado de la factura son justo lo que queda escondido, y en Sellos lo es la cadena rota; el usuario no sabe que hay más columnas porque no hay pista de desplazamiento.
Corrección: reducir columnas (quitar «Estado» y «Ver», fundir Proveedor+Tarjeta y Faena+Producto en una celda, TB1/TB2), mover «Total» junto a la identidad o a la primera columna numérica, y activar `scrollHint` en las que sigan siendo anchas.
Novedad: Nuevo

### CMB2-21 — «En seguimiento»: el filtro por regla (`?regla=`) sólo se alcanza desde un `<details>` cerrado bajo la lista de hasta 50 grupos
Severidad: Medium
Regla: A2 (filtros activos descubribles; los primarios a la vista), A5 (la dimensión «regla» tiene una sola representación interactiva, y ésa debe encontrarse), DESIGN.md § Drill-down («el segmento del gráfico es el selector de ese filtro»)
Rutas: `/combustibles/revisar?tipo=caso` (pestaña «En seguimiento»)
Archivo: `app/(app)/combustibles/revisar/page.tsx:295` (la barra sólo ofrece faena, gravedad y estado), `:317` (paginación), `:321-359` (`<details>` «Casos por semana y por regla» con el `RankedList` cuyo `href` fija `regla`; línea 356)
Evidencia: [ejecución + estático] `qa/reports/uiux-2026-12-03/CMB2-revisar-casos-desktop.png` (octubre): sobre la lista sólo hay tres selectores («Todas las faenas», «Toda gravedad», «Cualquier estado») y 77 grupos agrupados por equipo y causa, sin selector de regla. El único control que escribe `regla=` es el ranking «Pendientes por regla» dentro de un `<details className="mt-6">` colapsado que va DESPUÉS de la lista y su paginación; en este entorno hay 330 casos abiertos agrupados por equipo y causa, paginados de a 50. El chip de la regla aparece sólo una vez puesto el filtro (`inBar` falso) y no hay `Select` de regla en `InboxFilterBar`.
Impacto: quien quiere trabajar «todos los casos de la regla X» (la cola por causa que el rediseño de 2026-11-15 buscaba) debe adivinar que hay un bloque plegado al final de la página; con 6+ grupos por página ese bloque queda a 2-3 pantallas.
Corrección: poner la distribución por regla (o un `Select`/segmentado «Regla») sobre la lista, junto a Gravedad y Estado en `InboxFilterBar`, y dejar sólo la serie semanal plegada; el chip de regla ya es `removible`.
Novedad: Nuevo

### CMB2-22 — «Exportar Excel» queda activo con la lista vacía en Cargas, Facturas y Tarjeta y terreno, pero Litros y Rendimiento lo condicionan a tener datos
Severidad: Low
Regla: DESIGN.md § Exportar / consistencia de `ExportButton` (mismo criterio en todo el módulo)
Rutas: `/combustibles/cargas`, `/combustibles/pagos`, `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/sellos` (ver CMB2-16)
Archivo: `app/(app)/combustibles/cargas/export-button.tsx:32`; `app/(app)/combustibles/pagos/page.tsx:83-85`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/page.tsx:76`; contraste: `app/(app)/combustibles/consumo/litros/page.tsx:192` (`loads.loadCount > 0`) y `app/(app)/combustibles/consumo/rendimiento/[familia]/page.tsx:117` (`anyLoads.data !== false`)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-desktop.png` (diciembre sin cargas): «Exportar Excel» habilitado junto a «Aún no hay cargas diciembre»; `CMB2-pagos-desktop.png`: ídem con «No hay facturas diciembre». El tablero (`BoardExportButton`) en cambio se deshabilita con `title="Ningún gráfico de la pantalla tiene datos que exportar"`.
Impacto: el primer día de cada mes se puede bajar un libro vacío; el comportamiento cambia de una pantalla a otra del mismo módulo.
Corrección: un criterio único en el primitivo (`ExportButton disabled` + `title` cuando `rows === 0`), igual que `BoardExportButton`.
Novedad: Nuevo

### CMB2-23 — Las puentes `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` redirigen desde dentro de un `loading.tsx`: 200 + meta-refresh y un esqueleto con título equivocado
Severidad: Low
Regla: Checklist «loading feedback»; el propio contrato del módulo (`app/(app)/combustibles/panel-loading.tsx` explica por qué un `loading.tsx` bajo una puente impide el 308 real)
Rutas: `/combustibles/vehiculos`, `/combustibles/proveedores-combustible`
Archivo: `app/(app)/combustibles/vehiculos/page.tsx:1-5` y `app/(app)/combustibles/vehiculos/loading.tsx:1-14`; `app/(app)/combustibles/proveedores-combustible/page.tsx:1-5` y `…/loading.tsx:1-14`
Evidencia: [ejecución parcial] en `crawl.ndjson` la fila de `/combustibles/vehiculos` termina con `finalUrl: /combustibles/vehiculos`, `redirected: false` y sin título (la captura quedó en el esqueleto), mientras `/combustibles/proveedores-combustible` figura con `status: 200` y destino `/admin/flota-catalogos/proveedores-combustible` (no un 307). Next documenta que `redirect()` en un contexto de streaming «insertará una meta tag para emitir la redirección en el cliente» (`node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md:12`); las demás puentes del módulo (`analisis`, `facturas`, `nueva`…) no tienen `loading.tsx` (comprobado con `find … -name loading.tsx`: sólo estas dos carpetas puente lo tienen). Mientras llega la redirección el usuario ve un esqueleto titulado «Vehículos de combustible» / «Proveedores de combustible» con migas «Combustibles › Vehículos» (nombre que no existe en el menú).
Impacto: marcadores y enlaces viejos hacen un parpadeo de pantalla falsa; según la documentación de Next, un cliente sin JS o un rastreador recibe un 200 con una meta-etiqueta en vez de una redirección HTTP.
Corrección: borrar ambos `loading.tsx` (la redirección no consulta datos) y dejar `redirect()` sin Suspense; las pantallas reales ya viven bajo `/admin/flota-catalogos/*` con su propio `loading.tsx`.
Novedad: Nuevo

### CMB2-24 — Panel: la nota de la cifra del paso 3 («mandantes fuera de tolerancia») se parte en dos líneas y desalinea la tira de cinco pasos
Severidad: Low
Regla: DESIGN.md § Reglas de tablero (la tira es una sola fila legible); test de los 5 segundos. La excepción de los 5 pasos NO se discute: aquí se mide la alineación dentro de ella.
Rutas: `/combustibles?periodo=2026-10` (jefatura, 1440 px)
Archivo: `components/combustibles/panel/panel-steps.tsx:76-94` (`StepFigure`: la nota va en un `<span>` dentro del `<p>` de la cifra, sin `whitespace-nowrap` ni tope); `lib/combustibles/panel/steps.ts:292` (`figureNote: "mandantes fuera de tolerancia"`)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-oct-desktop.png`: el paso 3 dice «3 mandantes fuera de» y baja «tolerancia» a una segunda línea; su encabezado «¿Cuadra lo entregado?» queda a ~34 px más abajo que los de los pasos 1, 2, 4 y 5 (que están en la misma línea), y sus cuatro celdas vecinas mantienen la cifra a una línea. Además el paso 1 dice «Copec: El mes de octubre no está completo en Copec.» (el sujeto «Copec» dos veces).
Impacto: la tira que debe leerse como secuencia de cinco pasos iguales pierde el ritmo justo en el paso rojo («No cuadra»); la nota larga compite con la cifra.
Corrección: nota corta al lado de la cifra («3 fuera de tolerancia» → `figureNote: "fuera"` con el nombre completo en `title`/`sr-only`), o dejar la nota en una línea propia en todas las celdas (alto fijo), y quitar el prefijo repetido de la frase de la fuente.
Novedad: Nuevo

### CMB2-25 — `Checkbox labelHidden` mide 16×24 px: las casillas de selección de fila de «Por revisar» (y de otras pantallas) no cumplen el blanco mínimo
Severidad: Medium
Regla: WCAG 2.2 2.5.8 Target Size (Minimum) — 24×24 CSS px; criterio del proyecto: blancos ≥ 44 px en móvil (Checklist «keyboard accessibility», UI Audit)
Rutas: `/combustibles/revisar` (selección en lote de cargas y de grupos de casos; verificada a 390 px); mismo primitivo en `/combustibles/cargas` (selección para exportar, escritorio), `/compras`, `/aprobaciones`, `/admin/productos`, `/admin/trabajadores`, `/prevencion/*` y `/mantencion/*` (31 usos de `labelHidden` en `app/` y `components/`)
Archivo: `components/ui/checkbox.tsx:26-50` (`<label className="flex min-h-6 …">` + `<input className="h-4 w-4 …">` + etiqueta `sr-only`); usos en este módulo: `components/combustibles/inbox/inbox-list.tsx:103-108`, `components/combustibles/inbox/case-group-list.tsx:140-146`, `app/(app)/combustibles/cargas/bitacora-table.tsx:242`, `:253`
Evidencia: [ejecución] sondeo a 390×844 de `/combustibles/revisar?periodo=2026-10`: 50 elementos `input[type=checkbox]` de 16×16 px (`small` del sondeo). El comentario del primitivo reconoce que sube el objetivo «al mínimo de 24px» sólo en alto (`min-h-6`) «sin agrandar la casilla (16px)»; con `labelHidden` la etiqueta es `sr-only`, así que el ancho pulsable queda en 16 px. Captura `qa/reports/uiux-2026-12-03/CMB2-revisar-mobile.png`: la casilla de la fila es el cuadrado de 16 px sobre la insignia.
Impacto: quien decide cargas en lote desde el teléfono o una tablet con guantes falla al marcar la fila y marca la vecina (cada tarjeta mide ~250 px, pero la casilla es del tamaño de una letra); en escritorio con ratón no hay problema.
Corrección: en el primitivo, `labelHidden` pasa a un área de toque de 44×44 en móvil (`min-h-11 min-w-11 justify-center sm:min-h-6 sm:min-w-6`, el `<input>` queda en 16 px visibles); una sola corrección cubre las 31 apariciones.
Novedad: Nuevo

### CMB2-26 — En móvil la cabecera y los filtros empujan la primera tarjeta bajo el pliegue; el ícono «¿Qué significa?» queda solo en una fila
Severidad: Medium
Regla: A2/A3 (la página es la lista), TB6 («en vistas de faena la tarjeta es la unidad principal»), test de los 5 segundos
Rutas: `/combustibles/cargas`, `/combustibles/revisar`, `/combustibles/pagos` (verificadas a 390×844); misma composición en `/combustibles/pagos/estados` y `/combustibles/cuadratura/*` (cabecera con período + acciones)
Archivo: `components/combustibles/fuel-header-actions.tsx:35-56` (período en su fila + acciones en `flex-wrap` + `FuelGlossaryButton` al final); `app/(app)/combustibles/cargas/cargas-workbench.tsx:92-98`; `app/(app)/combustibles/cargas/cargas-filters.tsx:289-319` (4 filtros primarios + «Más filtros» apilados a ancho completo); `app/(app)/combustibles/pagos/invoice-filters.tsx:75-156`
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cargas-mobile.png` (390×844): período (1 fila), «Agregar datos / Exportar Excel / Registrar carga» (1 fila) y el ícono «?» solo en una tercera; luego pestañas, 4 celdas de atención (2 filas), búsqueda, 3 filas de selectores y «340 cargas octubre…»: la primera tarjeta empieza en y≈716 de 844 px. `CMB2-revisar-mobile.png`: período + «?» huérfano, pestañas, segmentado en 2 filas y faena antes de la primera carga (y≈590); cada fila es una tarjeta de ~250 px con siete líneas (insignia, equipo, faena, dato, «Datos de marzo 2026», «Venció el 10 nov», «Espera 31 días») y su botón «Decidir» en una línea aparte. `CMB2-pagos-mobile.png`: período, dos filas de botones (Exportar Excel, Agregar datos, Nueva factura), pestañas, resumen, búsqueda y cuatro filtros apilados antes de la primera factura (y≈700).
Impacto: quien revisa desde el teléfono tiene que desplazarse ~700 px antes de ver la primera carga; con 50 tarjetas por página «Por revisar» obliga a recorrer ~12.000 px.
Corrección: en `< sm`, «Exportar Excel» y «Agregar datos» pasan a un menú «Más acciones» (la acción primaria queda visible) y el glosario va en la misma fila que el período; los filtros tras un botón «Filtros (N)» (`FilterToolbar` ya tiene `overflowFilters`); la tarjeta de la bandeja muestra identidad + motivo + «Espera N días» y el resto en la hoja de decisión (TB6).
Novedad: Nuevo

### CMB2-27 — Cuadratura de estanques: la misma cantidad se escribe con 0 y con 1 decimal, el signo aparece sólo en un lado y la cifra de la diferencia se parte en dos líneas
Severidad: Medium
Regla: Prioridad: correcto comportamiento de negocio (cifras que no cuadran a la vista) / DESIGN.md «una cifra con su unidad no se parte en dos líneas» (`TableCell nowrap`); cuadratura: consistencia de cifras
Rutas: `/combustibles/cuadratura/estanques`
Archivo: `app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:28` (`stageAmount`, `maximumFractionDigits: 0`) frente a `app/(app)/combustibles/cuadratura/_components/format.ts:6-7` (`litersText`, 1 decimal) y `estanques-sections.tsx:48-52` (`cycleAnswer` usa `Math.abs`); `app/(app)/combustibles/cuadratura/estanques/page.tsx:132-148` (los tres tiles con `stageAmount`, la diferencia con `litersText` sin valor absoluto); `components/ui/kpi-card.tsx` (el valor no lleva `whitespace-nowrap`)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-cuad-estanques-mobile.png` (octubre, 390 px): frase «se entregaron 64.154,4 L a equipos… la diferencia es 32.020,4 L (49,9 %)»; tiles «Recibido 32.134 L», «Entregado 64.154 L» y «Diferencia −32.020,4 L», es decir 32.134 − 64.154 = −32.020, no −32.020,4. La frase da la diferencia sin signo y el tile con signo; en el tile el «L» cae a una segunda línea («−32.020,4» / «L»).
Impacto: en la pantalla cuyo propósito es cuadrar litros, las tres cifras no se leen como una resta y el signo (faltante o sobrante) sólo está en un lugar; quien concilia con calculadora ve 0,4 L de diferencia que no existe en pantalla.
Corrección: una sola regla de formato para litros del ciclo (1 decimal en tiles, frase y tabla, o 0 en todos) en `lib/combustibles` y la diferencia siempre con signo y la etiqueta «faltan / sobran N L» en la frase; `KpiCard` con `value` `whitespace-nowrap` (o `text-xl` en móvil) para que cifra y unidad no se separen.
Novedad: Nuevo

### CMB2-28 — ~15 gráficos del módulo (Facturas, «Más análisis de tarjetas», «Planilla de cargas») no tienen alternativa en datos («Ver datos»)
Severidad: Medium
Regla: DESIGN.md § Gráficos («Cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`/`ChartDataTable`)
Rutas: `/combustibles/pagos` (bloque «Gráficos de facturación»), `/combustibles/consumo/litros?seccion=tarjetas`, `/combustibles/consumo/litros?seccion=planilla` (incluido su «Gasto por faena y por proveedor»)
Archivo: `app/(app)/combustibles/pagos/invoice-charts.tsx:45`, `:49`, `:55`, `:59`; `app/(app)/combustibles/consumo/litros/cards-analysis.tsx:95`, `:97`, `:105`, `:119`, `:123`, `:138`, `:147`, `:152`, `:157`, `:162`; `app/(app)/combustibles/consumo/litros/planilla-analysis.tsx:46`, `:57`, `:70`, `:75`; implementaciones: `app/(app)/combustibles/consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx`, `worksite-equipment-heatmap.tsx`
Evidencia: [sólo estático] `grep -n "ChartDataTable|ChartSection|Ver datos"` en `consumption-charts.tsx`, `fuel-charts.tsx`, `scatter-charts.tsx`, `operations-category-chart.tsx` y `worksite-equipment-heatmap.tsx` no devuelve ninguna coincidencia; sólo «Evolución por equipo» (`cards-analysis.tsx:132`) trae `ChartDataTable`. Los gráficos de Panel, Rendimiento mensual, Motor en vacío, Estanques y Casos por semana sí la traen. El nombre accesible existe (títulos/`aria-label` en la raíz) pero un lector de pantalla recibe «Ranking de patentes por cantidad» sin ninguna cifra; sólo bajo 360 px los rankings pasan a `RankedList` (`DenseChart`). Además `consumption-charts.tsx:109`, `:170`, `:249`, `:325` ponen `aria-label` en un `<div>` sin rol (lo ignoran los lectores de pantalla; el nombre real sale del `title` del gráfico).
Impacto: quien no ve el dibujo (lector de pantalla) o necesita copiar una cifra no tiene tabla ni Excel; son justamente los análisis que usa Control de gestión para decidir sobre patentes.
Corrección: envolver cada uno con `ChartFrame`/`ChartSection` o añadir `<ChartDataTable … excel={excel} />` bajo el gráfico (como hace `evolutionTable`), y quitar los `aria-label` huérfanos de los `<div>`; en la guarda `chart-guard.test.ts` agregar la regla «un gráfico trae `ChartDataTable` o `ChartSection`».
Novedad: Nuevo

### CMB2-29 — Un equipo cuyo código es igual a su patente se nombra dos veces: «TO-34 · TO-34», «Carga de GR-08 · GR-08»
Severidad: Low
Regla: TB1 / `components/AGENTS.md` (identidad de vehículo única); DESIGN.md § terminología
Rutas: `/combustibles/cargas/[origen]/[id]` (título, migas y datos), `…/historial`, `/combustibles/pagos` (selector de equipo), `/combustibles/revisar` (fila y hoja), `/combustibles/pagos/nueva`, `/combustibles/cargas?equipo=…` (chip)
Archivo: `lib/combustibles/fuel-log-detail.ts:179-183` (`vehicleLabel`); `lib/combustibles/inbox/queries.ts:133-137` (`equipmentLabelOf`); `app/(app)/combustibles/pagos/invoice-params.ts:62-65` (`invoiceEquipmentLabel`); `lib/combustibles/fuel-log.ts:678` (columna «Equipo» del Excel); `lib/combustibles/tae-import-plan.ts:64`; `app/(app)/combustibles/cargas/page.tsx:165`
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/CMB2-carga-terreno-desktop.png`: título «Carga de GR-08 · GR-08», migas «… / GR-08 · GR-08» y hecho «Equipo: GR-08 · GR-08»; título de tarjeta móvil de `/combustibles/pagos` (mismo `invoiceEquipmentLabel` que alimenta el selector de equipo): «TO-34 · TO-34». En la base `bodega_uiux_audit`, 13 de 161 vehículos tienen código = patente. `vehicleIdentityParts` (`components/fleet/vehicle-identity.tsx:34-40`) sí lo resuelve («la patente no se repite abajo»), pero los seis armadores de texto de este módulo hacen `[code, plate].filter(Boolean).join(" · ")` sin comparar.
Impacto: en el 8 % de la flota el título de la ficha, el Excel exportado y las opciones de equipo repiten el mismo identificador, lo que se lee como dato duplicado o roto.
Corrección: un único `equipmentText({ code, plate })` en `lib/combustibles` basado en `vehicleIdentityParts` (devuelve «GR-08» cuando coinciden) y usarlo en los seis sitios; ya hay un patrón equivalente propuesto para Mantención en AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md (S «un solo equipmentText»).
Novedad: Nuevo
