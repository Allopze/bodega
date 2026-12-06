# CMB1 — Combustible: Ajustes, Fuentes de datos y carga en terreno (pública /tae)

Alcance: `/combustibles/ajustes*`, `/combustibles/fuentes*`, `/combustibles/control*` y `/combustibles/tae*` (14 rutas son puentes permanentes que sólo redirigen: se auditó su destino), y las 4 páginas públicas `/tae*`.
Las páginas públicas requieren token: no hay token válido en la base (los enlaces se guardan con hash). Se auditaron por código y, para el flujo del formulario, en el navegador con la **API interceptada** (`page.route` simulando `/api/tae/access`, `/api/tae/submit`, `/api/tae/identity`, `/api/pwa/aviso`; nada se escribió en la base).
Capturas: `qa/reports/uiux-2026-12-03/CMB1-*.png`.

Limitación: el servidor de pruebas :3180 se cayó dos veces durante la auditoría; las pruebas de ejecución que no se pudieron repetir están marcadas «sólo estático».


### CMB1-01 — La PWA de terreno no tiene tiempo límite en ninguna de sus tres llamadas de red: con señal «colgada» el formulario queda bloqueado sin salida
Severidad: High
Regla: Interfaces de terreno (mala conectividad: estados pendiente/error/reintento); Prioridad: correcto comportamiento de negocio; WCAG 2.2 2.2.1 (límites de tiempo/sin salida) y 3.3.4
Rutas: `/tae` (formulario y envío), `/tae/acceso/[accessToken]` y `/tae/access/[accessToken]` (activación)
Archivo: `app/(public)/tae/tae-form.tsx:83` (validación del acceso al abrir, `fetch` con `signal` que sólo se aborta al desmontar); `app/(public)/tae/tae-submitter.ts:87` (`fetch("/api/tae/submit")` sin `signal` ni tiempo máximo); `app/(public)/tae/access/[accessToken]/access-activation.tsx:80-85`; `app/(public)/tae/tae-form.tsx:161` (spinner sin texto); `components/combustibles/field-load/field-load-wizard.tsx:282,336` (`Atrás` y `Enviando…` deshabilitados mientras `submitting`)
Evidencia: [ejecución] Con `/api/tae/submit` sin responder (el caso típico del faena: hay barras pero no pasa tráfico), a los 12 s la pantalla «Revisar y enviar» queda con `Atrás` y `Enviando…` deshabilitados y ningún botón de cancelar ni «Guardar y enviar después»: `CMB1-tae-envio-colgado-mobile.png`. `createPublicSubmitter` sólo encola cuando `fetch` **lanza**; un `fetch` que no termina nunca llega a ese `catch`. Lo mismo al abrir: `TaeForm` espera la respuesta de `/api/tae/access` antes de mostrar nada y sólo lee la configuración guardada (`getTaeAccessConfig`) si el `fetch` falla (líneas 96-111): con la configuración ya en el teléfono la persona ve un spinner (`CircleNotch` sin texto ni `role="status"`) hasta que el navegador corta la conexión. Con la configuración ya guardada en IndexedDB y `/api/tae/access` sin responder, a los 15 s el documento tiene `innerText` vacío, un `svg.animate-spin` y 0 botones: pantalla en blanco con un círculo (`CMB1-tae-acceso-colgado-mobile.png`).
Impacto: el operador que carga combustible con 4 fotos pesadas en una faena con cobertura intermitente no puede volver atrás, corregir ni dejar la carga en cola: sólo cerrar la app. No pierde lo tecleado (hay borrador), pero la tarea queda bloqueada minutos y es lo que más se repite en terreno.
Corrección: en `createPublicSubmitter`/`sendQueued` envolver el `fetch` con `AbortSignal.timeout(20_000)` (o `AbortController`) y tratar el aborto como error de red (encolar y devolver `queued`); mostrar bajo «Enviando…» un botón «Guardar y enviar después». En `TaeForm`, mostrar de inmediato la configuración guardada (`getTaeAccessConfig`) y validar el acceso en segundo plano con el mismo tiempo máximo; añadir `role="status"` y un texto («Abriendo el formulario…») al spinner de `tae-form.tsx:161` y de `access-activation.tsx`.
Novedad: Nuevo

### CMB1-02 — Una carga «pendiente» no se puede reintentar ni ver: sólo hay un contador gris de 14 px y el formulario se reinicia
Severidad: Medium
Regla: Interfaces de terreno (estados pendiente/error/reintento; que nada se pierda al fallar la red); A4/feedback de mutación (checklist: «mutation success/error feedback»)
Rutas: `/tae`
Archivo: `app/(public)/tae/tae-form.tsx:122-136` (`syncPending` sólo corre al abrir y al cambiar `online`), `app/(public)/tae/tae-form.tsx:196` (único indicador), `components/combustibles/field-load/field-load-wizard.tsx:248-251` (toast + `startOver()`), `app/(public)/tae/tae-outbox.tsx` (sólo lista las `failed`)
Evidencia: [ejecución] Sin red se envía una carga: vuelve a «Paso 1 de 6» con un toast y la única huella es «Sin conexión · 1 pendiente(s)» en `text-sm` gris bajo el título (`CMB1-tae-offline-encolada-t6-mobile.png`). Al volver la red con el servidor respondiendo 503 el encabezado pasa a «Conectado · 1 pendiente(s)» y se contaron **0** botones de reintento (`getByRole('button', {name:/enviar ahora|reintentar/i})`): `CMB1-tae-pendiente-503-mobile.png`. `grep` de `setInterval|visibilitychange|Enviar ahora` en la PWA: sin resultados; el único reintento es el evento `online`, la apertura y la sincronización en segundo plano del service worker (no existe en Safari/iOS).
Impacto: tras un 503 o una caída del servidor con el teléfono «conectado» la carga queda en la cola indefinidamente y el trabajador no puede saberlo ni empujarla; en iOS la cola sólo se vacía al reabrir la app. Cada carga encolada lleva 4 fotos que ocupan el almacenamiento del teléfono sin que nadie lo vea.
Corrección: en `TaeForm` una franja visible (no sólo texto) cuando `pendingCount > 0`: «N cargas sin enviar» con botón `Enviar ahora` (llama a `syncPending`) y reintento automático cada 30–60 s mientras `navigator.onLine`; tras encolar, mostrar una pantalla de confirmación «Guardada en este teléfono, falta enviarla» en vez de volver al paso 1; listar las pendientes en `TaeOutbox` con fecha y equipo.
Novedad: Nuevo

### CMB1-03 — Interruptor «Activa» de las reglas de detección: sin manejo de fallo de red (queda bloqueado mostrando un estado que no se guardó) y sin confirmación
Severidad: Medium
Regla: Checklist: «mutation success/error feedback» y «destructive-action confirmation»; Prioridad: integridad de datos; `useOperation` (AGENTS.md, patrón de formularios)
Rutas: `/combustibles/ajustes/reglas` (también `/combustibles/anomalias/reglas` por redirección)
Archivo: `app/(app)/combustibles/ajustes/reglas/rule-catalog.tsx:34-44` (función `toggle` con `await` sin `try/finally`), `:85` (`Switch`)
Evidencia: [sólo estático — el servidor de pruebas :3180 se cayó antes de poder abortar la Server Action desde el navegador] el código hace `setPendingId(row.id); setShown(...next); const result = await setAnomalyRuleStatusAction(...)` y recién después `setPendingId(null)`. `useOperation` (`lib/hooks/use-operation.ts:92-107`) existe justamente para capturar la excepción de red; esta función la saltea. Si la Server Action no llega al servidor, la promesa rechaza: no se ejecuta `setPendingId(null)` ni el rollback de `shown`.
Impacto: el supervisor desactiva una regla en una faena con mala señal; el interruptor queda deshabilitado y mostrando «inactiva» aunque el servidor nunca lo recibió (hasta recargar), y la regla sigue abriendo —o dejando de abrir— casos sin que nadie lo sepa. Además desactivar una regla de detección no pide confirmación ni motivo (ver CMB1-04).
Corrección: reemplazar el manejador manual por `useOperation({ feedback: "toast" })` (`run(() => setAnomalyRuleStatusAction(...), undefined, rollback)`), como ya hacen `mandantes-table.tsx` y `equipment-families-table.tsx`; desactivar (no activar) pasa por `ConfirmDialog`.
Novedad: Nuevo

### CMB1-04 — Cambios de alto impacto de «Ajustes» se aplican con un clic, sin confirmación ni deshacer (desactivar mandante/medio/regla, familia, estanque, recálculo)
Severidad: Medium
Regla: Checklist: «destructive-action confirmation»; Prioridad: integridad de datos / negocio; app/(app)/AGENTS.md TB4 («Eliminar … pide confirmación (`ConfirmDialog`)»)
Rutas: `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/familias`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/umbrales` (y por redirección `/combustibles/control/configuracion`)
Archivo: `app/(app)/combustibles/ajustes/mandantes/mandantes-table.tsx:98-104` (`Desactivar` → `setMandanteActiveAction`), `ajustes/medios/supply-media-table.tsx:89-97`, `ajustes/reglas/rule-catalog.tsx:85` (`Switch` → `setAnomalyRuleStatusAction`), `ajustes/familias/equipment-families-table.tsx:62` (`Select` → `setEquipmentTypeFamilyAction`), `ajustes/puntos-de-carga/loading-points-panel.tsx:121` (`Select` → `setTaeLoadingPointStorageAction`), `ajustes/umbrales/thresholds-form.tsx:136` («Recalcular las cargas anteriores»)
Evidencia: [sólo estático + crawl] `crawl.ndjson` marca `destructiveButtons` = «Desactivar Mandante de demostración 1…3» y «Desactivar TCT/TAE/Surtidor CMPC/Copec…» (botón `ghost-danger` que ejecuta de inmediato). `supply-media-table.tsx` documenta que los medios «aparecen en el formulario en terreno y ordenan la cuadratura» (página, línea de descripción): desactivar TCT o TAE los quita del formulario de terreno al instante. `loading-points-panel.tsx:128` avisa que sin estanque «lo que se entrega aquí no se descuenta del saldo de ningún estanque» y aun así el `Select` escribe al cambiar. El único `ConfirmDialog` de estas pantallas es el de revocar QR (`loading-points-panel.tsx:172`).
Impacto: quien hace un clic de más sobre «Desactivar» deja a una faena sin medio de suministro en el formulario de terreno o saca un mandante de la cuadratura; mover un punto de carga de estanque cambia saldos sin pedir motivo; «Recalcular las cargas anteriores» recorre todas las cargas de la faena (puede pasar cargas a «Por decidir») sin pedir confirmación cuando el formulario no está modificado (el aviso amarillo sólo sale con valores nuevos, `thresholds-form.tsx:128-132`).
Corrección: `ConfirmDialog` (variante `warning`, con el efecto concreto en la descripción: «Se quitará de los formularios de terreno de N faenas») para desactivar mandante/medio/regla y para el recálculo manual; para los `Select` de familia y estanque, aplicar al elegir sólo tras un diálogo corto o con «Guardar» explícito. Los activar/desactivar van además en `RowActions` (ver CMB1-06).
Novedad: Nuevo

### CMB1-05 — «Vincular» una patente, equipo o faena en la ficha de un archivo importado: `Select` sin búsqueda ni identidad, sin confirmación y con efecto permanente
Severidad: Medium
Regla: Checklist: «destructive-action confirmation» y «terminology consistency»; Prioridad: integridad de datos; TB1 (vehículos con `VehicleIdentity`); components/AGENTS.md (primitivos compartidos: `OptionSelect`/`Combobox` existen)
Rutas: `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta` y `planilla`)
Archivo: `app/(app)/combustibles/importar/batch-detail-actions.tsx:35-43` (`LinkPlateForm`), `app/(app)/combustibles/importar/operaciones/batch-detail-actions.tsx:35-43,70-78` (`LinkOperationVehicleForm`, `LinkOperationWorksiteForm`), `app/(app)/combustibles/actions-consumos.ts:526-560` (la acción actualiza todos los registros del lote **y** inserta un `fuelProviderMappings` activo para los reportes futuros)
Evidencia: [sólo estático] `SelectItem` = `{v.plate}` solamente (sin código interno ni tipo de equipo); lista completa de equipos del alcance en un `Select` de Radix sin búsqueda; `aria-label="Elegir vehículo…"` idéntico en todas las filas de «Patentes sin vincular» (el nombre no dice de qué patente es); el botón `Vincular` ejecuta directamente. El texto de la sección dice «quedan vinculadas para los próximos reportes» (`tarjeta-detail.tsx:83`).
Impacto: vincular mal una patente a otro equipo reasigna litros y rendimiento de todo el lote y queda como mapeo vigente para los siguientes reportes de Copec; no hay confirmación y la única salida es revertir el archivo entero.
Corrección: reemplazar el `Select` por el `Combobox`/`OptionSelect` compartido con búsqueda y opción «código · patente · tipo» (`VehicleIdentity`), poner la patente en el `aria-label` («Equipo para la patente AB1234») y pasar «Vincular» por `ConfirmDialog` que diga «Todas las cargas de AB1234 de este archivo y los reportes futuros irán a EQ-012».
Novedad: Nuevo

### CMB1-06 — TB4: botones repetidos en cada fila (Editar + Desactivar; Ver + Rechazos + Revertir) y el primitivo `RowActions` que dice el AGENTS.md no existe
Severidad: Medium
Regla: app/(app)/AGENTS.md TB4 («Nunca tres botones iguales repetidos en cada fila… el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), components/AGENTS.md («per-row actions … → `RowActions` (`components/ui/row-actions.tsx`)»)
Rutas: `/combustibles/fuentes` (tabla «Archivos importados»), `/combustibles/fuentes/archivos`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`
Archivo: `app/(app)/combustibles/fuentes/imported-files-table.tsx:35-72` (función local **llamada `RowActions`**: `Ver` + `Rechazos` + `Revertir`), `:129`; `ajustes/mandantes/mandantes-table.tsx:95-104` y `ajustes/medios/supply-media-table.tsx:88-97` (`Editar` + `Desactivar` en cada fila)
Evidencia: [ejecución] `crawl.ndjson` `/combustibles/fuentes/archivos` → `tables[0].maxActionsPerRow: 2`, `rowActionMenus: 0`, columna «Acciones» = «Ver Revertir» en las 25 filas; `/combustibles/ajustes/medios` → «Editar Desactivar» en las 6 filas; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__medios.jpg`. `components/ui/row-actions.tsx` **no existe** ni existió en el historial (`git log -- components/ui/row-actions.tsx` vacío): el contrato cita un archivo inexistente y por eso cada lista reimplementa el suyo (hay `components/admin/catalog-row-actions.tsx`, otra variante, y las 17 listas que dicen usar `RowActions`).
Impacto: el detalle de un archivo importado sólo se abre con un botón «Ver» (la fila y el nombre del archivo no son clicables); «Revertir» —irreversible— queda al mismo nivel y al lado de «Ver» en cada fila; en móvil las tres acciones van en la tarjeta.
Corrección: crear de verdad `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, «Eliminar/Revertir» último en `text-danger`) o corregir la documentación a `CatalogRowActions`; en la tabla de archivos, hacer del nombre del archivo el enlace a la ficha (TB4) y dejar `Rechazos` y `Revertir` en el menú; en mandantes y medios, `Editar` por clic en el nombre y `Desactivar` en el menú con confirmación (CMB1-04).
Novedad: Nuevo

### CMB1-07 — «Revertir archivo» borra datos sin pedir motivo en 3 de los 4 tipos y sin decir cuántas filas
Severidad: Medium
Regla: Checklist: «destructive-action confirmation»; Prioridad: integridad de datos y auditoría; `ConfirmDialog` P5/P6 de la auditoría 2026-09-14 («un acto irreversible se explica»)
Rutas: `/combustibles/fuentes`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes/archivos/[tipo]/[id]`
Archivo: `app/(app)/combustibles/fuentes/revert-file.tsx:85` (`reasonLabel` sólo cuando `target?.kind === "planilla"`), `:26-42` (`revertTaeImportBatchAction(id)` y `revertControlImportBatchAction({ batchId })` ni siquiera aceptan motivo), `:45-58` (`revertDescription` sólo muestra cifras en la variante telemetría/surtidor; la ficha pasa el `target` sin `newRows`)
Evidencia: [sólo estático] el comentario de la línea 84 dice «Borrar cargas de la serie canónica es irreversible: el motivo queda en la auditoría (CMB-2)», pero el reporte de tarjeta («Se eliminarán los totales por patente y mes»), el histórico de sellos («todas las cargas y evidencias que importó») y las importaciones del control se revierten sin motivo. El texto de planilla/sellos/tarjeta no dice cuántas cargas se eliminan.
Impacto: en la auditoría de la reversa de un lote de sellos (cientos de cargas con fotos) no queda quién ni por qué; quien revierte no sabe la magnitud antes de confirmar.
Corrección: pedir `reasonLabel` para todo tipo (mismo umbral de `reason-thresholds`) y propagar el motivo a las acciones de sellos y de control; completar `RevertTarget` con las filas/litros que se eliminarán (la ficha ya los tiene: `batch.filasValidas`, `totalLitros`) y decirlas en la descripción.
Novedad: Nuevo

### CMB1-08 — TB1: las tablas de registros de un archivo muestran la patente dos veces (columnas «Patente» y «Equipo»), sin `VehicleIdentity`, sin paginación ni búsqueda
Severidad: Medium
Regla: app/(app)/AGENTS.md TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»), TB2, A2/búsqueda propia (`ROUTES_WITH_OWN_SEARCH`)
Rutas: `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta`, `planilla` y `sellos`)
Archivo: `app/(app)/combustibles/fuentes/archivos/[tipo]/[id]/tarjeta-detail.tsx:138-151` (`{record.patente}` y `{record.vehicle?.plate ?? <Badge>Sin vincular</Badge>}`), `planilla-detail.tsx:160-174` (idem con `record.plate`), `sellos-detail.tsx:165` (`code · plate` armado a mano); `tarjeta-detail.tsx:34` (carga todos los `records` del lote, sin límite)
Evidencia: [sólo estático + crawl] cuando el equipo está vinculado, la columna «Patente» (la del archivo) y la columna «Equipo» (`vehicle.plate`) dicen lo mismo; sólo difieren en las filas «Sin vincular». `tarjeta-detail` pinta `batch.records` completo (hasta una fila por patente y mes de Copec) en una tabla sin buscador: `/combustibles` está en `ROUTES_WITH_OWN_SEARCH` (`components/layout/top-bar.tsx:58`) y el buscador de la barra no aparece (`crawl.ndjson` `topbarSearch:false`, `searchInMain:[]`). Sellos corta en 500 y avisa; tarjeta y planilla no.
Impacto: la persona que revisa un reporte con 150 patentes no puede buscar una ni ve el código interno del equipo (el que usa en el resto de Combustible).
Corrección: una sola celda `VehicleIdentity` (código · patente, y el rótulo «Sin vincular» como `Badge` junto a la patente del archivo); `DataTable` con `searchKeys` o `FilterSearchInput` + paginación servidor como `fuentes/archivos`.
Novedad: Nuevo

### CMB1-09 — Revisión de Copec: lista truncada a 25 sin decirlo (hay 92 abiertas), sin agrupar y de a una con diálogo y motivo obligatorio
Severidad: Medium
Regla: A4/A2 (lista sin contador ni paginación); Checklist: «loading/empty states… discoverability»; Prioridad: negocio (el barrido de Copec no avanza hasta decidir)
Rutas: `/combustibles/fuentes`
Archivo: `lib/combustibles/copec-sync.ts:164` (`listOpenCopecRejections({ limit: 25 })`), `app/(app)/combustibles/fuentes/copec-period-review.tsx:96-122` (una tarjeta por fila, sin total, sin «ver más»), `:126-190` (dos `ConfirmDialog` con motivo obligatorio, uno por cada fila decidida)
Evidencia: [ejecución] base mock: `select count(*) from fuel_provider_rejections where status='open'` = 92; la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra ~25 tarjetas casi idénticas («La tarjeta TAE 1-242269-00258-9-8 no tiene estanque activo para Diésel» repetida 9 veces para una misma tarjeta) cada una con «Marcar revisada». Nada dice «25 de 92».
Impacto: quien revisa no sabe que hay 67 filas más ni que 9 de las 25 son el mismo problema (una sola tarjeta sin estanque); decide una por una, cada vez con un motivo escrito, y la lista se rellena sola al cerrar.
Corrección: encabezar con el total («92 filas por revisar») y paginar; agrupar por causa y tarjeta/patente («Tarjeta 1-242269-00258-9-8 · 9 cargas · sin estanque activo») con una sola decisión y un solo motivo para el grupo; enlazar a la corrección real (asignar la tarjeta a un estanque).
Novedad: Nuevo

### CMB1-10 — Todo `/combustibles` busca «por su cuenta», pero ninguna de estas listas tiene buscador: Familias, Reglas, Puntos de carga, Archivos importados, Revisión de Copec y los registros de un archivo
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Routes that own their search» («Give every table on the page its own labelled input»); prompt de auditoría: «¿cada lista tiene su buscador rotulado?»
Rutas: `/combustibles/ajustes/familias`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes` (Revisión de Copec), `/combustibles/fuentes/archivos/[tipo]/[id]`
Archivo: `components/layout/top-bar.tsx:58` (`"/combustibles"` en `ROUTES_WITH_OWN_SEARCH`), `app/(app)/combustibles/fuentes/archivos/page.tsx:65-87` (lista paginada de 25 sin buscador), `ajustes/reglas/rule-catalog.tsx:60-95`, `ajustes/familias/equipment-families-table.tsx:45-75`, `ajustes/puntos-de-carga/loading-points-panel.tsx:96-141` (`Table` crudo, no `DataTable`)
Evidencia: [ejecución] `crawl.ndjson`, las 13 rutas de ajustes/fuentes: `topbarSearch:false` y `searchInMain:[]` (ni el buscador de la barra ni uno propio). Volúmenes en la base mock: 22 reglas, 20 tipos de equipo, 14 puntos de carga, 92 filas de revisión de Copec, 25 archivos por página. El primitivo que existe para esto, `FilterSearchInput` (`components/ui/filter-search-input.tsx`, URL-sincronizado y pensado para rutas que se registran en `ROUTES_WITH_OWN_SEARCH`), no se usa en ninguna de estas pantallas.
Impacto: quien busca el archivo «dev-operaciones-1.xlsx» entre varias páginas, la regla «Sello repetido» o el punto «Yungay» sólo puede desplazarse y mirar; el atajo `/` del TopBar tampoco enfoca nada.
Corrección: añadir `FilterSearchInput` (rotulado, p. ej. «Buscar archivo por nombre o responsable») a `fuentes/archivos` con `textSearchSql` en `listImportedFiles`, y `DataTable` con `searchKeys` (o un `Input` rotulado local de filtro en cliente) a reglas, familias y puntos; en las fichas de archivo, ver CMB1-08.
Novedad: Nuevo

### CMB1-11 — Los importadores de Combustible traen tres zonas de carga propias, duplicando `FileDropzone`, y las dos primeras no muestran el foco del teclado
Severidad: Medium
Regla: components/AGENTS.md y AGENTS.md raíz («Reuse Before Creating»); WCAG 2.2 2.4.7 (foco visible) y 2.1.1 (teclado); DESIGN.md § Accesibilidad («Foco: `:focus-visible` … aplicado de forma consistente»)
Rutas: `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`, `/combustibles/fuentes?agregar=telemetria|surtidor` (y su puente `/combustibles/control/importar`), `/combustibles/fuentes?agregar=facturas`
Archivo: `app/(app)/combustibles/importar/import-wizard-primitives.tsx:73-120` (`ImportFileDropzone`, que además usan los diálogos de telemetría y surtidor en `control/importar/import-wizard.tsx:145-153`: `<label>` + `<input className="sr-only">` sin `focus-within`/`has-[:focus-visible]`), `app/(app)/combustibles/import-fuel-modal-upload.tsx:23-55` (otra copia, `label` sin estilo de foco y `<input>` sin `aria-label`); existe `components/ui/file-dropzone.tsx:54-72`, cuyo comentario explica justo este arreglo («El anillo de foco se pinta acá con `has-[:focus-visible]` porque el input que recibe el foco es visualmente oculto»)
Evidencia: [ejecución] en `/combustibles/fuentes/agregar/tarjeta`, con el `input[type=file]` enfocado por teclado (`:focus-visible` verdadero): `getComputedStyle(label).outlineStyle = "none"` y `boxShadow = "none"`; el único contorno es el del propio `input`, que es `sr-only` (1 px recortado) y no se ve. [sólo estático] la copia de `import-fuel-modal-upload.tsx` tampoco define `outline`/`ring` al enfocar.
Impacto: quien navega con teclado llega al control de subir archivo sin ver dónde está en cuatro de los cinco importadores (tarjeta, planilla, telemetría/surtidor y facturas); sólo el de sellos tiene su propia copia con `focus-within` (`tae-import-report-form.tsx:106`), así que «Agregar datos» se comporta distinto según el tipo de archivo.
Corrección: borrar `ImportFileDropzone` y `UploadStep` y usar `FileDropzone` de `components/ui` (acepta `accept`, `description`, `id`), ampliándolo con el estado de error y el nombre del archivo que hoy dan las copias; cada importador (`ImportWizard`, `OperationsImportWizard`, `ControlImportWizard`, `ImportFuelLoadsModal`) pasa a la misma pieza.
Novedad: Nuevo (el mismo defecto del primitivo `components/ui/file-dropzone.tsx` se reportó en `docs/audits/AUDITORIA_INTEGRAL_CHOME_2026-09-12.md` y allí está corregido; las copias locales de Combustible no)

### CMB1-12 — Importadores de tarjeta y planilla: el campo «Notas (opcional)» no tiene etiqueta asociada y el resto de los rótulos son `Label` sueltos, no `Field`
Severidad: Medium
Regla: AGENTS.md raíz («ALWAYS use `Field` … Never … unaccessible `<label>` wrappers»); WCAG 2.2 1.3.1, 3.3.2 y 4.1.2
Rutas: `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`
Archivo: `app/(app)/combustibles/importar/import-wizard.tsx:221-243` (`Faena`, `Período desde`, `Período hasta`, `Notas (opcional)` con `<Label className="text-xs">` sin `htmlFor`), `app/(app)/combustibles/importar/operations-import-wizard.tsx:224-227`
Evidencia: [ejecución] `crawl.ndjson` `unlabeledInputs`: `{"sel":"input.flex.h-11","placeholder":"Ej: reporte semanal","type":"text"}` en `/combustibles/fuentes/agregar/tarjeta` y `{"placeholder":"Ej: consolidado octubre-junio"}` en `/combustibles/fuentes/agregar/planilla`. El `Select` de «Faena» sólo tiene `aria-label="Selecciona faena"` (no el rótulo visible) y los dos `DatePicker` no están ligados a su `Label`.
Impacto: un lector de pantalla anuncia «cuadro de edición» sin nombre; al tocar el rótulo «Notas» en móvil no se enfoca el campo.
Corrección: `Field label="Notas (opcional)" htmlFor=…` (y lo mismo con Faena y período) como ya hace `control/importar/import-wizard.tsx:131-139`.
Novedad: Nuevo

### CMB1-13 — Resumen previo a importar tarjeta/planilla: 8 tiles (A1), `Stat` con una clase que no existe, período en ISO crudo y cifra final sin formato
Severidad: Low
Regla: A1 (máx. 4 tiles; secundarias en tira de texto), A6 (fechas con `formatDate`; cifras es-CL), DESIGN.md § Tipografía/Tokens («Nunca hardcodear», sólo tokens del tema), Exportar (`ExportButton`/`downloadBase64Xlsx`, «No se arman enlaces de descarga a mano»)
Rutas: `/combustibles/fuentes/agregar/tarjeta`, `/combustibles/fuentes/agregar/planilla`
Archivo: `app/(app)/combustibles/importar/import-wizard.tsx:167-176` y `operations-import-wizard.tsx:151-160` (dos filas de 4 `Stat`); `lib/combustibles/wizard-helpers.tsx:44` (`text-muted-foreground`: no hay `--color-muted-foreground` en `app/globals.css`, la clase no genera nada y el rótulo hereda el color del cuerpo); `operations-import-wizard.tsx:154` (`` `${preview.totales.periodoDesde} a ${preview.totales.periodoHasta}` `` = `2026-10-01 a 2026-10-31`, texto `text-lg` dentro de una celda de 2 columnas); `import-wizard.tsx:143` y `operations-import-wizard.tsx:119` (`{result.imported}` sin `formatQty`: 2246 en vez de 2.246); `import-wizard-primitives.tsx:30` y `lib/combustibles/wizard-helpers.tsx:3-32` (la descarga de errores arma el `Blob` y el `<a>` a mano en vez de `downloadBase64Xlsx`)
Evidencia: [sólo estático] `grep -rn "muted-foreground"` en `app/`, `components/` y `lib/` devuelve sólo `wizard-helpers.tsx:44`; `periodoDesde` es `YYYY-MM-DD` (`lib/combustibles/operations-import-shared.ts:66-77`). El resumen que sí es correcto está en `control/importar/import-preview.tsx` (3 cifras, `formatDate`, qué pasará con cada fila).
Impacto: la pantalla donde se decide importar un archivo con miles de filas muestra ocho cajas del mismo peso (cuatro secundarias), una fecha en formato técnico y rótulos sin el gris del sistema; la descarga de errores es la única exportación que no pasa por `ExportButton`.
Corrección: reducir a una tira de 4 cifras (válidas, rechazadas, litros, monto) con las demás en texto; `Stat` → `text-[var(--color-text-muted)]` o reemplazar por `SummaryBar`/`MetricBar`; `formatDate(periodoDesde)`; `formatQty(result.imported)`; que `ImportErrorList` use `downloadBase64Xlsx` (o `ExportButton` con una acción de servidor).
Novedad: Nuevo, salvo la descarga manual del Excel de errores: Ya reportado (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, `lib/combustibles/wizard-helpers.tsx`) — sigue vigente

### CMB1-14 — «Importar facturas en Excel» crea vehículos, proveedores y faenas sin decir cuántos y con colores literales, fechas ISO y mensajes de error crudos
Severidad: Medium
Regla: Prioridad: integridad de datos; prompt de auditoría («importaciones: confirmación y resumen del efecto»); DESIGN.md (tokens, no hay dark mode); A6 (fechas con `formatDate`, siglas con título)
Rutas: `/combustibles/fuentes?agregar=facturas`
Archivo: `app/(app)/combustibles/import-fuel-modal-preview.tsx:70-79` (casilla «Crear automáticamente vehículos y proveedores faltantes» sin cuenta), `:84-135` (opciones «Crear faena «X»» y «Omitir estas filas» en un `Select`), `:226` (`{l.loadDate}` ISO), `:209` («Serv.» sin título), `:239-242` (`toLocaleString`), `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`), `app/(app)/combustibles/import-fuel-modal.tsx:100,154` (`toast.error(\`Error al importar: ${err.message}\`)`)
Evidencia: [sólo estático] la casilla de «crear» y el `Select` de faenas son lo que decide si el import crea registros maestros, pero la vista previa sólo dice «N cargas», «Errores» y «Duplicados»; en el importador de planilla la misma casilla sí lleva la cuenta («Crear automáticamente los N vehículos sin catálogo»). `bg-blue-50` y las variantes `dark:` son colores literales fuera de los tokens (la plataforma es sólo clara). Al fallar la red el aviso queda «Error al importar: Failed to fetch».
Impacto: quien confirma un Excel de facturas no sabe cuántos vehículos, proveedores o faenas nuevos va a crear en el catálogo (datos que luego no se pueden revertir desde «Archivos importados»); el mensaje de red en inglés no le dice qué hacer.
Corrección: calcular en la vista previa «Se crearán N vehículos, M proveedores y K faenas» (misma lógica que ya recorre `loads`) y mostrarlo junto al botón de confirmar; reemplazar el aviso azul por `Callout tone="info"`; `formatDate(l.loadDate)`, `formatQty`/`formatCLP`; traducir el fallo de red a «No se pudo enviar el archivo. Revisa la conexión e inténtalo de nuevo».
Novedad: Nuevo

### CMB1-15 — TB2: columnas que repiten el mismo valor en todas las filas (Estado «Activo»/«Importado», «Enlaces activos» 0, «Casos este mes» 0)
Severidad: Low
Regla: app/(app)/AGENTS.md TB2 (valor en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)
Rutas: `/combustibles/ajustes/medios`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes`
Archivo: `app/(app)/combustibles/ajustes/medios/supply-media-table.tsx:70,85` (columna «Estado»), `ajustes/mandantes/mandantes-table.tsx:75,92`, `ajustes/puntos-de-carga/loading-points-panel.tsx:104,130` («Enlaces activos»), `ajustes/reglas/rule-catalog.tsx:67-68,84-86` («Casos este mes» y «Activa»), `fuentes/imported-files-table.tsx:112,128` («Estado»)
Evidencia: [ejecución] `crawl.ndjson` `tables[].repeated` con `share: 1`: medios `Estado=Activo` (6/6), puntos `Enlaces activos=0` (14/14), reglas `Casos este mes=0` (22/22), archivos `Estado=Importado` (25/25); además 11 de 14 puntos repiten bajo el `Select` el mismo texto largo «Sin este enlace, lo que se entrega aquí no se descuenta del saldo de ningún estanque» (`loading-points-panel.tsx:128`) y 13 de 22 reglas dicen «Siempre que ocurre.». Datos de la base mock (clon de prod): verificar con datos de producción.
Impacto: ruido que oculta la fila que sí requiere acción (el punto sin estanque, la regla apagada, el archivo revertido).
Corrección: quitar las columnas y marcar sólo la excepción con `Badge`/`StateBadge` junto a la identidad («Inactivo», «Revertido», «Sin estanque» con la acción «Vincular estanque»), como pide TB2/TB3.
Novedad: Nuevo

### CMB1-16 — Ajustes: las tablas de Puntos de carga y Reglas (`min-w-[860px]`) no caben en el área de contenido a 1440 px: el botón «Generar QR» queda cortado y hay scroll horizontal; ninguna de las tablas de Ajustes tiene versión de tarjetas en móvil
Severidad: Medium
Regla: Checklist: «responsive overflow and clipping»; app/(app)/AGENTS.md TB6 y DESIGN.md § Mobile («`renderMobileCard` en tablas»); WCAG 2.2 1.4.10
Rutas: `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas` (desbordan en escritorio); `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`, `/combustibles/ajustes/familias` (sin tarjetas en móvil)
Archivo: `app/(app)/combustibles/ajustes/layout.tsx:29-33` (columna de submenú `md:w-72` + `PageContainer` con su propio `px-8` dentro de `flex-1`), `ajustes/puntos-de-carga/loading-points-panel.tsx:97` (`<Table className="min-w-[860px]">`), `ajustes/reglas/rule-catalog.tsx:61` (`min-w-[860px]`), `:101` (tabla «Avanzado» `min-w-[680px]`); las cinco tablas usan `TableRoot`/`Table` crudos, no `DataTable` con `renderMobileCard`
Evidencia: [ejecución] `crawl.ndjson` a 1440×900: `/combustibles/ajustes/puntos-de-carga` → `tables[0].scrollWrapper = {scrollW: 860, clientW: 838}` y `/combustibles/ajustes/reglas` → `{scrollW: 860, clientW: 838}`; la captura `shots/admin-desktop/combustibles__ajustes__puntos-de-carga.jpg` muestra «Generar QR» recortado en el borde derecho de todas las filas. [ejecución] a 390×844 (`qa/reports/uiux-2026-12-03/CMB1-ajustes-puntos-mobile.png`): la tabla mide 860 px dentro de 356 px, así que sólo se ven «Punto de carga», «Faena» y «Tipo»; «Estanque» y «Generar QR» quedan fuera de pantalla; el submenú de Ajustes es una fila de 1492 px dentro de 390 px donde la sección actual («Puntos de carga y QR») ni siquiera está a la vista. [sólo estático] en las otras cuatro tablas el código tampoco ofrece tarjetas.
Impacto: a 1440 px (el escritorio habitual) la acción principal de cada fila de Puntos de carga está parcialmente fuera de la tabla y obliga a desplazar; en el teléfono la jefatura que revisa reglas o medios lee tablas de 6–7 columnas con scroll lateral.
Corrección: bajar los `min-w` a lo que de verdad caben (≈ 780 px) o quitar columnas (CMB1-15); reducir el submenú de Ajustes a pestañas horizontales bajo 1536 px (el componente móvil ya existe en `AjustesNav`) para devolver 288 px al contenido; `DataTable` + `renderMobileCard` (identidad + una señal + dos datos) en las cinco tablas.
Novedad: Nuevo

### CMB1-17 — PWA de terreno: el conductor (y el supervisor) de la carga anterior reaparecen como «Verificado» en la carga siguiente
Severidad: Medium
Regla: Prioridad: integridad de datos (atribución de la carga); interfaces de terreno (que el dato no se arrastre sin que la persona lo note)
Rutas: `/tae`
Archivo: `components/combustibles/field-load/use-field-identity.ts:40-56` (`loadCached` lee `getTaeIdentity(scopeKey, role)` y `onMatched` guarda la última verificación), `lib/hooks/use-rut-identity.ts:47-53` (al montar, `loadMatched()` fija `matched`), `components/combustibles/field-load/payload.ts:36-40` (`driverWorkerId: driver.matched?.id`, `manualIdentity: !driver.matched || !supervisor.matched`), `components/combustibles/field-load/field-load-wizard.tsx:205-221` (`startOver` limpia el estado en memoria, no el caché de IndexedDB)
Evidencia: [sólo estático — el servidor de pruebas se cayó antes de ejecutar la reproducción] la clave del caché es `identity:<faena>:<punto>:<rol>`: cada vez que se abre la PWA (nueva carga) el paso «Personas» parte con el conductor y el supervisor de la última verificación hecha en ese teléfono, y la carga viaja con su `workerId` y **sin** la marca `manualIdentity`, es decir, sin el aviso de revisión que sí genera escribir el nombre a mano.
Impacto: en un surtidor donde cada equipo trae un conductor distinto, un operador apurado toca «Siguiente» y la carga queda atribuida, como verificada, al conductor anterior; el supervisor de la revisión no ve ninguna alerta.
Corrección: restaurar del caché sólo cuando no hay red (que es lo que dice el comentario del hook: «reutilizable offline»), o mostrarlo como sugerencia («¿Es Juan Pérez? Sí / Cambiar») en vez de «Verificado»; no restaurar el conductor y sí, con confirmación, el supervisor del turno.
Novedad: Nuevo

### CMB1-18 — Integraciones: la tarjeta afirma «Se actualiza cada mañana» mientras su propio dato dice «Actualización diaria: Desactivada»
Severidad: Low
Regla: Prioridad: correcto comportamiento de negocio (texto que no corresponde al estado); A4/terminología consistente
Rutas: `/combustibles/ajustes/integraciones`
Archivo: `app/(app)/combustibles/ajustes/integraciones/page.tsx:87,98` (`summary` fijo), `:56` (`config.syncEnabled ? "Activada" : "Desactivada"`)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__integraciones.jpg`: tarjeta VisionLink con «Se actualiza cada mañana hacia las 06:00 con la telemetría de los equipos…» y, tres líneas debajo, «Credenciales: Sin configurar · Actualización diaria: Desactivada»; la de Copec dice «Activada» con credenciales «Sin configurar» y la insignia «Sin corridas».
Impacto: la jefatura lee que la telemetría llega sola cuando la integración está apagada o sin credenciales; es el mismo síntoma que hace buscar «¿por qué no hay datos de motor en vacío?».
Corrección: construir el `summary` desde el estado: activa y con credenciales → texto actual; sin credenciales → «Sin credenciales: no se actualiza»; desactivada → «Desactivada: cuando la actives se actualizará cada mañana hacia las 06:00».
Novedad: Nuevo

### CMB1-19 — Puntos de carga: sólo se pueden crear; no hay cómo renombrar ni desactivar uno, y «Nuevo punto de carga» deshabilitado se explica sólo con `title`
Severidad: Low
Regla: A3/A4 (acciones de la lista; CTA real); TB4 (editar/desactivar en el menú de la fila); WCAG 2.2 3.3.2 (el motivo de un botón deshabilitado debe estar a la vista, no en un tooltip)
Rutas: `/combustibles/ajustes/puntos-de-carga`
Archivo: `app/(app)/combustibles/ajustes/puntos-de-carga/loading-points-panel.tsx:96-139` (columna «Acciones» sólo con «Generar QR»; `Badge` «Inactivo» en la línea 116 sin ninguna forma de llegar a ese estado), `ajustes/puntos-de-carga/new-loading-point-button.tsx:27` (`disabled={worksites.length === 0} title={…}`), `app/(app)/combustibles/tae/actions.ts` (sólo `createTaeLoadingPointAction`, `setTaeLoadingPointStorageAction`, `createTaePublicLinkAction`, `revokeTaePublicLinkAction`)
Evidencia: [sólo estático] la tabla pinta «Inactivo» pero ninguna acción cambia `isActive` ni el nombre; un punto creado con un error de tipeo queda para siempre (y «Generar QR» sólo se deshabilita en los inactivos).
Impacto: la jefatura que crea «Surtidor principa» en vez de «principal» no puede corregirlo ni retirarlo del formulario de terreno; en móvil el `title` del botón deshabilitado no se ve.
Corrección: añadir «Renombrar» y «Desactivar» (con `ConfirmDialog`, revocando sus QR vigentes) en un `RowActions`, y dejar el motivo del botón deshabilitado como texto visible bajo el encabezado.
Novedad: Nuevo

### CMB1-20 — PWA de terreno: lenguaje y detalles de la interfaz que no están pensados para quien carga con guantes y poca alfabetización digital
Severidad: Low
Regla: Interfaces de terreno (lenguaje claro; blancos ≥ 44 px; `inputmode`/teclados correctos); DESIGN.md § Accesibilidad; app/AGENTS.md regla 8 (tokens, nada de `slate-*`)
Rutas: `/tae`, `/tae/resultado/[token]`, `/tae/acceso/[accessToken]`
Archivo: `app/(public)/tae/tae-form.tsx:196` («1 pendiente(s)», «1 rechazada(s)» con paréntesis para el plural; título «Carga TAE»), `components/combustibles/field-load/step-seals.tsx:32` (número de sello `BigInput` sin `inputMode` ni `enterKeyHint`, abre el teclado de letras), `components/combustibles/field-load/step-vehicle.tsx:59-61` (`role="listbox"`/`role="option"` con `aria-selected={false}` fijo sobre botones, sin navegación por flechas), `components/combustibles/field-load/step-header.tsx:26` (el `h2` «Equipo» repite lo que dice el `h3` de abajo «¿A qué equipo le cargaste?»), `app/(public)/tae/resultado/[token]/tae-result-actions.tsx:86,103,109,110` (botones `size="lg"` de 44 px y avisos clave —por qué «Finalizar» está bloqueado— en `text-xs`, mientras el formulario usa botones de 56 px y texto de 16–20 px), `app/(public)/tae/layout.tsx:18-20` (`border-slate-200 bg-white text-slate-950 text-slate-600`, colores literales)
Evidencia: [ejecución] captura `CMB1-tae-offline-encolada-t6-mobile.png` («Sin conexión · 1 pendiente(s)»); medición en 390 px: todos los controles del formulario miden 56 px de alto (`BigButton`, `BigInput`, opciones), sin blancos < 44 px en los pasos 1–2 (`CMB1-tae-paso1-mobile.png`, `CMB1-tae-paso2-mobile.png`); [sólo estático] el resto.
Impacto: «TAE» y «pendiente(s)» se leen como jerga a quien no sabe qué es una carga TAE; el aviso que explica por qué no se puede finalizar es del tamaño más chico de la pantalla; un lector de pantalla anuncia «opción, no seleccionada» en todos los equipos y no hay flechas.
Corrección: «1 carga sin enviar» / «2 cargas sin enviar» con `countOf` (ya existe en `lib/utils`), «Carga de combustible» como título (TAE sólo en el detalle); `inputMode="numeric"`/`enterKeyHint="next"` en los sellos; quitar `role="listbox"/"option"` (son botones: `aria-pressed` o simplemente lista de botones); unificar `BigButton` y `text-base` en `TaeResultActions`; tokens (`--color-border`, `--color-surface`) en el `layout`.
Novedad: Nuevo

### CMB1-21 — `/combustibles/fuentes` emite en consola «Each child in a list should have a unique "key" prop» (CopecSyncStatus)
Severidad: Low
Regla: Checklist: «console errors»; AGENTS.md raíz (Definition of Done: «no unexplained console/network errors»)
Rutas: `/combustibles/fuentes`
Archivo: `app/(app)/combustibles/fuentes/copec-sync-status.tsx` (componente citado por React), `app/(app)/combustibles/fuentes/page.tsx:150-165` (el elemento pasado desde `FuentesPage`)
Evidencia: [ejecución] `crawl.ndjson` (admin, escritorio): `console: ["error: Each child in a list should have a unique \"key\" prop.%s%s See https://react.dev/link/warning-keys … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage."]`; el indicador de Next en la captura `shots/admin-desktop/combustibles__fuentes.jpg` muestra «1 issue». No se pudo localizar la lista sin `key` por lectura (todas las `.map` de `copec-sync-status.tsx` y de `SourceRow` llevan `key`); la repetición dirigida con el componente stack de React en desarrollo la resuelve.
Impacto: ruido en el CI/E2E y, si la lista cambia de orden, estado mezclado entre filas.
Corrección: reproducir con `npm run dev` y la pila de componentes del aviso, y dar a ese elemento una `key` estable.
Novedad: Nuevo

### CMB1-22 — `Switch` compartido: objetivo de 36×20 px y sin indicador de foco de teclado (22 interruptores en Reglas de detección; también los de los diálogos de Integraciones)
Severidad: Medium
Regla: WCAG 2.2 2.5.8 (tamaño mínimo 24×24 px) y 2.4.7 (foco visible); DESIGN.md § Accesibilidad («Foco: `:focus-visible` con outline 2px … aplicado de forma consistente»; «Targets táctiles de 44×44 px en mobile»); components/AGENTS.md (arreglar en el primitivo)
Rutas: `/combustibles/ajustes/reglas` (22 filas), `/combustibles/ajustes/integraciones` (interruptor «Actualización diaria» dentro de «Configurar Copec/VisionLink», `components/admin/integration-settings-dialog.tsx:180-185`); el primitivo lo usa además cualquier pantalla que importe `components/ui/switch.tsx` (no verificadas fuera de esta área)
Archivo: `components/ui/switch.tsx:21-45` (`<label className="… h-5 w-9 …">` con `<input className="sr-only">`, sin `focus-within`/`has-[:focus-visible]`; es un `checkbox`, sin `role="switch"`)
Evidencia: [ejecución] en `/combustibles/ajustes/reglas`, medido con Playwright: tamaño del `label` = 36×20 px; con el `input` enfocado por teclado (`:focus-visible` verdadero) `outlineStyle = "none"` y `boxShadow = "none"` en el `label`. El `input` es `sr-only` (1 px), así que su contorno no se ve.
Impacto: al pasar con Tab por la lista de 22 reglas no se ve cuál está enfocada; en el teléfono el interruptor de 20 px de alto se acierta mal (y, según CMB1-03/04, una pulsación errónea desactiva una regla de detección sin confirmación).
Corrección: en `Switch`, `has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--color-primary)]` y un área táctil de ≥ 44 px bajo `sm` (padding o `min-h-11`) con la pista visual de 36×20 dentro; exponerlo como `role="switch"` con `aria-checked`.
Novedad: Nuevo

### CMB1-23 — Importador de histórico de sellos: cajas de resumen y zona de carga propias, selectores de 36 px en móvil y mensajes de error genéricos
Severidad: Low
Regla: AGENTS.md raíz («Reuse Before Creating»: `FileDropzone`, `KpiCard`/`SummaryBar`); interfaces de terreno/móvil (blancos ≥ 44 px, DESIGN.md `Button`/`Select` móvil `h-11`); A6 (cifras en es-CL con `formatQty`)
Rutas: `/combustibles/fuentes/agregar/sellos` (y su puente `/combustibles/tae/importar`)
Archivo: `app/(app)/combustibles/fuentes/agregar/sellos/tae-import-report-form.tsx:109-124` (`<label>` + `<input className="sr-only">`, tercera copia local de zona de carga; ésta sí pinta el foco), `:124-127,132,185-186` (`PreviewMetric` local con `toLocaleString("es-CL")`), `:148` (`SelectTrigger className="h-9 min-w-64"` pisa el alto móvil `h-11`), `:65,89` (`catch { toast.error("No se pudo generar el reporte") }` / «No se pudo importar el histórico» sin distinguir red de rechazo)
Evidencia: [sólo estático] el `h-9` (36 px) se aplica también bajo `sm`; `PreviewMetric` repite el `Stat` de `lib/combustibles/wizard-helpers.tsx` con otra caja. Lo que sí está bien: exige decidir cada identidad dudosa y una casilla de confirmación antes del botón «Importar histórico definitivamente» y muestra después la comparación «previsto → importado».
Impacto: en un teléfono, cada una de las identidades pendientes (puede ser decenas) se resuelve con un selector de 36 px; si cae la red al importar, el aviso no dice si el archivo llegó.
Corrección: `className="h-11 sm:h-9 min-w-64"` o la altura por defecto del `SelectTrigger`; `FileDropzone` compartido (CMB1-11); `formatQty` y el `Stat`/`SummaryBar` común; distinguir el fallo de red («Sin conexión: el archivo no se envió») como hace `useOperation`.
Novedad: Nuevo
