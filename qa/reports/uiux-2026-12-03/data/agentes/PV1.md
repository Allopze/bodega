# PV1 — Prevención: PDTP, PPA, Campañas, Capacitación, Constancias, Evaluaciones SST, EPP, Trabajador, Inspecciones, MIPER, Permisos

Alcance: rutas de `areas/PV1.tsv`. Entorno: `127.0.0.1:3180` (admin escritorio; servidor muy lento por el rastreo concurrente, ver cobertura). Capturas propias en `qa/reports/uiux-2026-12-03/pv1/` (17 archivos). El servidor :3180 se saturó con los rastreos concurrentes y dejó de responder durante buena parte de la sesión: varias rutas se auditaron sólo por código (ver cobertura).
Hallazgos descartados tras verificar: los «botones sin nombre» y «selects sin rótulo» que el rastreador marca en `/prevencion/pdtp/[programId]/editar` e `/inspecciones/[runId]` son falsos positivos (`innerText` vacío en filas con `content-visibility`; los botones sí traen texto: «Editar», «Eliminar», «Agregar objetivo»).

### PV1-01 — El input «Filtrar en esta página…» del TopBar aparece en 11 pantallas PDTP/Permisos donde ninguna lista lo lee
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Search architecture» (el TopBar sólo se muestra donde algo lo consume); Checklist: duplicated/ineffective text search
Rutas: /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/aprobaciones, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas, /prevencion/pdtp/programas, /prevencion/pdtp/cierres (y /[programId]/cierres), /prevencion/pdtp/[programId], /prevencion/permisos/[permitId] (todas con `topbarSearch=true` en mi ejecución); además /prevencion/evaluaciones (`EvaluationList` es una `TableRoot` propia, no `DataTable`, sin `searchQuery`), /prevencion/campanas, /prevencion/trabajador/[workerId] y /prevencion/[id] (SST), por lectura de código sin consumidor. Verificado estático que no consumen: reporte y ejecución.
Archivo: components/layout/top-bar.tsx:58-58 (ROUTES_WITH_OWN_SEARCH sin rutas PDTP), components/layout/top-bar.tsx:68-110 (OWN_SEARCH_PATTERNS), components/layout/top-bar.tsx:119-124 (hidesShellSearch); consumidores reales en el área: sólo pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx, pdtp/acciones/acciones-table.tsx (DataTable), miper-home.tsx, epp-gap-list.tsx, constancias-workbench.tsx, permisos/work-permit-list.tsx (DataTable)
Evidencia: [ejecución] `res-admin-desktop.ndjson`: topbarSearch=true en /prevencion/pdtp, /actividades (87 actividades, `PdtpSheetTable` no lee `searchQuery`), /aprobaciones, /cierres, /cobertura, /plantillas, /programas, /[programId]. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp.jpg: la caja «Filtrar en esta página…» sobre un panel de tiles y gráficos, sin nada que filtrar. `grep useSafeShellHeader|searchQuery pdtp/` → sólo habilitacion.
Impacto: la persona escribe en la caja, no pasa nada y concluye que la búsqueda está rota; en /pdtp/actividades (87 filas, 30 por página) es la búsqueda que más hace falta y no existe. Mismo defecto ya corregido para el tablero (TRV-04) y para Inspecciones (UX-I-12) pero no para PDTP.
Corrección: en la capa compartida, que `TopBar` muestre el input sólo si hay un consumidor montado (patrón de `useWorksiteFilterPresence`: `DataTable`/`useSafeShellHeader` registran presencia) en vez de mantener listas de rutas; mientras, agregar patrones para `/prevencion/pdtp/*` sin lista. Para /pdtp/actividades, darle a `PdtpSheetTable` un `searchKeys` (N°, actividad, responsables) alimentado por el TopBar.
Novedad: Nuevo (relacionado: AUDITORIA_UI_UX_INSPECCIONES UX-I-12 ya cerrado para Inspecciones)

### PV1-02 — Pantallas PDTP que exigen «programa activo» son callejones sin salida cuando existe un borrador; el CTA «Crear programa» lleva a «El programa 2026 ya existe»
Severidad: High
Regla: A4 (EmptyState con CTA real que resuelve), 5-second test, Checklist: empty state + real CTA
Rutas: /prevencion/pdtp/acciones, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas (acción de cabecera «Crear programa» con un programa del año ya existente), /prevencion/constancias (`EmptyState «No hay un programa activo»` sin botón: constancias-workbench.tsx:62-64), /prevencion/pdtp/obligaciones (ver PV1-15), /prevencion/pdtp/nuevo (callout de destino)
Archivo: app/(app)/prevencion/pdtp/acciones/page.tsx:102-103; app/(app)/prevencion/pdtp/aplicabilidad/page.tsx:49-54; app/(app)/prevencion/pdtp/cobertura/page.tsx:33-42; app/(app)/prevencion/pdtp/plantillas/page.tsx:34; app/(app)/prevencion/pdtp/nuevo/create-form.tsx:104-113
Evidencia: [ejecución] BD: un único programa `pdtp-2026-v1` en `draft` (el mismo estado que la auditoría funcional documenta en producción, PDTP-00). Capturas: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg → sólo `<p>` «No hay un programa PDTP activo para 2026.» (sin EmptyState ni botón); qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aplicabilidad.jpg → «Sin programa preventivo activo para 2026 / Crear programa». Ese botón apunta a `/prevencion/pdtp/nuevo`, cuyo formulario responde `Callout «El programa 2026 ya existe»` (create-form.tsx:105).
`acciones/page.tsx:103: <p className="text-sm text-(--color-text-muted)">No hay un programa PDTP activo para {year}.</p>`
Impacto: hoy en producción tres de los ítems del menú PDTP (Medidas, Aplicabilidad, Cobertura MIPER y legal) muestran «no hay programa» o mandan a crear uno que ya existe; la jefatura no encuentra que lo que falta es **activar** el borrador (su acción real está en /pdtp/[programId]). Un prevencionista entiende «Medidas = 0».
Corrección: un solo componente compartido `PdtpNoActiveProgramState` que reciba el estado del año (ninguno / borrador / en revisión) y diga «El programa 2026 (v1) está en borrador y aún no se activa» con CTA «Abrir el programa» (`/prevencion/pdtp/${id}`) para quien puede gestionarlo; «Crear programa» sólo cuando no existe ninguno. Usarlo en las cuatro rutas; en `acciones/page.tsx` reemplazar el `<p>` por `EmptyState`.
Novedad: Nuevo (la causa funcional es AUDITORIA-FUNCIONAL-PREVENCION PDTP-00; el callejón de la interfaz no está descrito)

### PV1-03 — Tres tokens de color que no existen en el tema (`--color-surface-1`, `--color-surface-hover`, `--color-surface-muted`) dejan fondos transparentes
Severidad: Medium
Regla: DESIGN.md «Tokens, no hardcodes» / «Reglas de uso» (sólo tokens del tema); Checklist: responsive/visual defects
Rutas: /prevencion/permisos/[permitId] (rejilla de datos), /prevencion/ppa (tarjetas móviles), /prevencion/ppa/[id] (botones de decisión), /prevencion/campanas, /prevencion/pdtp/aplicabilidad, /prevencion/capacitacion (celda neutra), componentes `components/prevention/program-slot-list.tsx`. Fuera de mi alcance pero con el mismo defecto: components/ui/file-dropzone.tsx:73 (primitivo compartido), app/(public)/layout.tsx:29, emergencias/[planId], cphs/[committeeId], faenas/[worksiteId], higiene/grupos|programas.
Archivo: app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:211; app/(app)/prevencion/ppa/ppa-list.tsx:323; app/(app)/prevencion/ppa/[id]/review-panel.tsx:178-179; app/(app)/prevencion/campanas/campanas-client.tsx:158 (`--color-surface-hover`); app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198 (`--color-surface-muted`); app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573; components/prevention/program-slot-list.tsx:244; app/globals.css (no define ninguno de los tres: `grep -- "--color-surface-1" app/globals.css` → 0)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: la rejilla «Estado / Tipo / Faena / Lugar / Supervisor…» sale como un bloque gris sólido (las celdas `bg-[var(--color-surface-1)]` quedan transparentes sobre el `bg-[var(--color-border)]` del contenedor `gap-px`). `permit-detail.tsx:211: <div key={fact.label} className="bg-[var(--color-surface-1)] px-4 py-3">`. Barrido de tokens no definidos sobre los archivos del área: sólo esos tres.
Impacto: la ficha del permiso de trabajo —documento de seguridad crítico— abre con una franja gris plana que no se parece al resto de la plataforma; en PPA las opciones de decisión desactivadas pierden su fondo de «deshabilitado»; las tarjetas móviles del PPA quedan sin fondo.
Corrección: definir los alias en `@theme` (o reemplazar por `--color-surface`/`--color-surface-2`) y agregar una guarda tipo `design-tokens-contrast.test.ts` que falle cuando un `var(--color-*)` no exista en `app/globals.css`.
Novedad: Ya reportado (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30, marcado resuelto sólo para Inspecciones) — sigue vigente en las rutas listadas

### PV1-04 — /prevencion/pdtp/actividades abre con cinco filas de controles antes de la primera actividad (muro de filtros)
Severidad: Medium
Regla: A2 (4–6 filtros primarios + «Más filtros»), 5-second test; DESIGN.md A2 (controles con rótulo adentro, nunca eyebrow encima)
Rutas: /prevencion/pdtp/actividades (también /prevencion/pdtp/[programId], que repite Hoja/Faena/Vista y los chips por faena)
Archivo: app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:127-262; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:406-444; app/(app)/prevencion/pdtp/actividades/page.tsx:220-228; app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg (1440×900): fila 1 Faena · Período · Hoja · «Más filtros» · Vista; fila 2 seis píldoras informativas por faena («Biodiversa: Plan 319 · ejecutado 409 (exigible)»); fila 3 siete chips de estado (incluidos «No realizadas 0» y «En cero 0») + conmutador de densidad + «Cifras: Histórico completo | Exigible desde activación»; fila 4 «Ver todos los meses (2/12)»; fila 5 párrafo explicativo. La primera actividad empieza en y≈487 de 900. Las píldoras por faena parecen filtros pero no son interactivas.
Impacto: la persona que debe registrar una ejecución (supervisor/jefe) llega a la tabla tras ~10 controles; 2 de los 7 chips muestran 0 y «En cero» se superpone con Pendientes + Atrasadas (el contador no suma a «Todas»), lo que obliga a razonar para entender las cifras.
Corrección: dejar como primarios Faena, Período, Hoja y el segmentado de estado reducido (Todas · Pendientes · Atrasadas · Ejecutadas, con contador) —A5—; mover densidad, «Cifras» y meses a un menú «Opciones de tabla»/«Más filtros (N)»; convertir las píldoras por faena en una columna o en el detalle expandible de cada fila; ocultar chips con 0 o agruparlos en «Otros».
Novedad: Nuevo

### PV1-05 — Controles hechos a mano en lugar de `SegmentedControl`, con eyebrow «Vista» encima, y dos implementaciones paralelas de los mismos pickers
Severidad: Low
Regla: Método 6 (primitivos compartidos), DESIGN.md A2 («nunca un eyebrow encima»), components/AGENTS.md (arreglar en la capa compartida)
Rutas: /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/programas, /prevencion/pdtp/[programId]
Archivo: app/(app)/prevencion/pdtp/pdtp-sheet-table-ui.tsx:138-209 (`PdtpActivitySummary`, botones `aria-pressed` propios), :283-319 (`PdtpPlanViewToggle`, mismo patrón), :456-459 (`eyebrow="Vista"`), :365-424/:633-683 (pickers con `<span className="text-eyebrow">` al costado); app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:428-434 (botón «Colapsar meses» propio); app/(app)/prevencion/pdtp/actividades/pdtp-activities-filters.tsx:186-195 (`eyebrow="Vista"`) y :266-294 (`LabelledSelect`, copia de los pickers)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__actividades.jpg: «Vista» flota arriba del segmentado mientras «Faena», «Período» y «Hoja» van en línea a la izquierda; la fila de chips de estado, el conmutador «Cifras» y «Ver todos los meses» usan tres estilos de botón distintos. El propio comentario del archivo reconoce la duplicación (pdtp-activities-filters.tsx:12-37: «Existe en vez de reusar los `Pdtp*Picker`…»).
Impacto: tres sub-sistemas de controles en una pantalla; cada cambio de estilo hay que repetirlo en dos copias; los chips propios miden unos 24 px de alto en móvil (estimado por sus clases `px-2.5 py-1 text-2xs`; no medido).
Corrección: `SegmentedControl` tiene modo `onClick` (segmented-control.tsx:9-35): usarlo para estado, «Cifras» y meses; quitar `eyebrow` de los controles de barra (rótulo adentro o `aria-label`); unificar `Pdtp*Picker` y `LabelledSelect` en un único `LabelledSelect` compartido que mute la URL con `useUrlFilters`.
Novedad: Nuevo

### PV1-06 — Estados vacíos armados a mano, sin CTA, en el PDTP (A4)
Severidad: Medium
Regla: A4 (EmptyState con qué significa + qué hacer + CTA real), Checklist: empty state + real CTA
Rutas: /prevencion/pdtp, /prevencion/pdtp/programas, /prevencion/pdtp/actividades, /prevencion/pdtp/[programId]/editar (pestaña Actividades), /prevencion/pdtp/acciones (ver PV1-02)
Archivo: app/(app)/prevencion/pdtp/page.tsx:311-365 (tres `<div className="rounded-xl border … text-center">`); app/(app)/prevencion/pdtp/programas/page.tsx:87-98; app/(app)/prevencion/pdtp/pdtp-sheet-table.tsx:447-460 y :614-620 («Sin resultados para este filtro / Prueba seleccionando “Todas”», sin botón); app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:271-274 («Sin actividades. Agrega una actividad…», sin botón)
Evidencia: [sólo estático] el resto de las pantallas del módulo usa `EmptyState` (pdtp/actividades/page.tsx:74, aplicabilidad, cobertura). Ejemplo: `pdtp-sheet-table.tsx:456: <p className="font-medium …">Sin resultados para este filtro</p>` + `Prueba seleccionando “Todas”` como texto pegado, no botón.
Impacto: mensajes inconsistentes (con y sin borde, con y sin botón); «Prueba seleccionando Todas» obliga a buscar el chip de arriba en vez de ofrecer «Ver todas».
Corrección: reemplazar por `EmptyState` (con `action` = «Ver todas las actividades» que limpia `estado`, «Agregar actividad», «Crear programa para {año}» según permiso). El panel del PDTP y el de programas deberían compartir el componente de PV1-02.
Novedad: Nuevo

### PV1-07 — Editar programa › Actividades: 5–6 botones por fila × 87 filas, sin identidad en el nombre accesible (TB4)
Severidad: Medium
Regla: TB4 (como máximo una acción visible por fila, el resto en `RowActions` con `aria-label="Acciones de <identidad>"`)
Rutas: /prevencion/pdtp/[programId]/editar
Archivo: app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:325-348 (↑ ↓ Duplicar [Adoptar revisión] Editar/Configurar Retirar), :327-328 (`aria-label="Subir"` / `aria-label="Bajar"`)
Evidencia: [ejecución] tablas de /editar: cabeceras `Seleccionar|N°|Actividad|Guía de ejecución|Objetivo|Acciones`, 87 filas, columna «Acciones» idéntica en 100 % de las filas (`repeated: "↑ ↓ Duplicar Editar Retirar"`), `maxActionsPerRow=6`. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1__editar.jpg.
`<Button … aria-label="Subir">↑</Button>` (x87) — el lector de pantalla anuncia 87 veces «Subir», «Bajar», «Editar», «Retirar» sin decir de cuál actividad.
Impacto: hasta ~435 botones en el DOM (87 filas × 5); el mismo patrón de nombre repetido impide trabajar con teclado/lector; «Retirar» (acción con efecto legal sobre el programa) está a un clic de «Editar» sin separación. Mover una actividad de la 70 a la 3 obliga a 67 clics en ↑.
Corrección: `RowActions` con «Editar/Configurar», «Duplicar», «Adoptar revisión», «Retirar» (último, `text-danger`); reordenar con «Mover a posición…» o arrastre; dejar visible sólo «Configurar». Nombre accesible con N° de actividad.
Novedad: Nuevo

### PV1-08 — PPA: la tira de pestañas mezcla dos dimensiones (resultado y estado) y los contadores no suman; dos pestañas sin contador
Severidad: Medium
Regla: A5 (una dimensión = una representación; los contadores van sobre las pestañas), A6 (abreviaturas)
Rutas: /prevencion/ppa
Archivo: app/(app)/prevencion/ppa/ppa-list.tsx:23-32 (QUICK_FILTERS), :149-186 (pestañas `aria-pressed` hechas a mano)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: «Todos 211 · Por revisar 5 · Detenidos 20 · Autorizados 3 · Rechazados 2 · Aprob. auto 191 · En corrección · Cerrados». 5+20+3+2+191 = 221 ≠ 211: «Detenidos» (resultado) se solapa con Por revisar/Autorizados/Cerrados (la tabla muestra filas «Detenido» con estado «Cerrado»). «En corrección» y «Cerrados» no tienen contador; «Aprob. auto» es una abreviatura sin `title`.
Impacto: la cifra de la pestaña no responde «cuántos hay en este estado»; quien suma las pestañas no cuadra con «Todos». El tile «Tasa de detención 20 de 211» y la pestaña «Detenidos 20» repiten además la misma cifra.
Corrección: dejar una sola dimensión en las pestañas (estado del flujo: Por revisar · En corrección · Autorizados · Rechazados · Cerrados · Aprobados automáticamente) con contador en todas, y «Detenidos» como filtro aparte («Sólo trabajos detenidos») en la barra; escribir «Aprobados automáticamente» o poner `title`. Evaluar usar `StageTabs`/`Tabs` de `components/ui/` en vez de botones propios.
Novedad: Nuevo (A5 cita esta pantalla como referencia: la referencia misma incumple)

### PV1-09 — PPA: «Resultado» y «Estado» repiten el mismo dato en 90 % de las filas (TB2) y cada fila son seis enlaces idénticos
Severidad: Medium
Regla: TB2, TB4 («el detalle se abre con clic en la fila o en la identidad»), WCAG 2.2 2.4.4 / 1.3.1 (enlaces redundantes)
Rutas: /prevencion/ppa
Archivo: app/(app)/prevencion/ppa/ppa-list.tsx:272-307 (seis `<Link href={href} className="block">`, una por celda), :296-302 (columna Resultado), :303-307 (columna Estado)
Evidencia: [ejecución] `tables[2]`: `Resultado = «Sin detención»` en 90 % de 20 filas y `Estado = «Aprob. auto»` en 90 % (`repeated` del rastreo); `maxActionsPerRow=5` (+ el enlace de la primera celda = 6 destinos por fila, mismo `href`).
Impacto: dos columnas casi idénticas (sin detención ⇒ aprobado automático) ocupan ~20 % del ancho y esconden las pocas filas que importan (Detenido); 20 filas × 6 = 120 paradas de Tab en una página para el mismo destino, y el lector de pantalla anuncia seis enlaces por fila.
Corrección: una sola columna «Estado» que sólo marca la excepción («Detenido», «Por revisar») y deja en blanco/atenuado lo normal; el enlace único en «Trabajador» (identidad) y la fila clicable por CSS/`onClick` con foco, sin repetir `<Link>`.
Novedad: Nuevo

### PV1-10 — PPA: los filtros de la lista usan `router.replace` sin `{ scroll: false }` y la lista queda más de 1.000 px bajo los gráficos
Severidad: Low
Regla: app/AGENTS.md «Navigation and scroll preservation» (checklist: ¿se pasa `{ scroll: false }`?); A3 (la página es la lista)
Rutas: /prevencion/ppa
Archivo: app/(app)/prevencion/ppa/ppa-list.tsx:121 (`router.replace(buildPpaListHref(filterState, page))`); app/(app)/prevencion/ppa/page.tsx:100-140 (orden: tira → gráfico mensual → dos rankings → lista → ranking de tareas)
Evidencia: [sólo estático] el scroll no pudo reproducirse en mi prueba (el servidor tardó >25 s en resolver el `replace`; `scrollTop` seguía en 1000 y la URL no había cambiado). Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: la barra de pestañas está en y≈1125 (1440×900), el «ranking de tareas» queda debajo de la lista.
Impacto: el filtrado ocurre en la parte baja de una página larga; si Next resetea el scroll, la persona pierde la lista tras cada pestaña o cada tecla (el buscador dispara `replace` con rebote de 250 ms más una segunda llamada a `listPpaAction`).
Corrección: `router.replace(url, { scroll: false })` (o `useUrlFilters`); subir la lista sobre los rankings o pasar los gráficos a un colapsable; un solo camino de datos (URL → servidor) en vez de URL + acción de servidor.
Novedad: Nuevo

### PV1-11 — Permisos de trabajo (lista): tiles por estado y Select de estado representan la misma dimensión; columna LOTO vacía en 95 %
Severidad: Medium
Regla: A5, A1 (tiles accionables con primitivo compartido), TB2, TB5
Rutas: /prevencion/permisos
Archivo: app/(app)/prevencion/permisos/work-permit-list.tsx:101-143 (4 `<button>` armados a mano), :151-157 (Select «Estado del permiso»), :77-78 (columnas Acuses/LOTO), :175-196 (tarjeta móvil con botón «Ver permiso»)
Evidencia: [ejecución] `tables[0]`: columna `LOTO` = «—» en 95 % de 20 filas. Código: tiles «Vigentes en terreno / Esperando aprobación / Suspendidos» (estado) más `<Select aria-label="Estado del permiso">` con los mismos estados; los conteos de los tiles se calculan sobre todos los permisos y no sobre la lista filtrada.
Impacto: dos controles para la misma pregunta y cifras que no cuadran con la lista cuando hay filtro de faena; falta «Requiere tu atención» (aprobar, acusar, verificar) que es lo accionable; la columna LOTO ocupa espacio para «—».
Corrección: `SummaryBar`/`KpiCard` (con `href`) en lugar de botones propios y quitar el Select de estado, o pestañas por estado con contador (A5); filtro `Todos · Requiere tu atención (N)` calculado en servidor (TB5); la columna LOTO pasa a insignia «LOTO abierto» en la columna Estado sólo cuando aplica; quitar el botón «Ver permiso» de la tarjeta móvil (el código ya enlaza).
Novedad: Nuevo

### PV1-12 — Permisos: cuatro `datetime-local` nativos en lugar de `DateTimePicker`
Severidad: Low
Regla: A6 (fechas con el selector del sistema, no el nativo), AGENTS.md «Date Formatting»
Rutas: /prevencion/permisos (diálogo «Nuevo permiso»), /prevencion/permisos/[permitId] (Extender, Registrar medición)
Archivo: app/(app)/prevencion/permisos/permit-dialogs.tsx:252-255; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568; app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:861
Evidencia: [sólo estático] `<Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />`; existe `components/ui/date-time-picker.tsx`.
Impacto: el formato depende del locale del navegador del teléfono del supervisor; la ventana de un permiso (hora de inicio/término) es dato legal.
Corrección: `DateTimePicker` del sistema en los cuatro campos.
Novedad: Nuevo

### PV1-13 — Ficha de permiso: botones de fila con el mismo nombre, jerarquía invertida en la cabecera y «Estado» duplicado
Severidad: Medium
Regla: TB4 (nombre con identidad), WCAG 2.2 2.4.6/4.1.2, A5 (misma dimensión dos veces), DESIGN.md Button (primary para la acción que crea trabajo)
Rutas: /prevencion/permisos/[permitId]
Archivo: app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:684 («Verificar» ×N), :765 («Aplicar» ×N), :787 («Retirar» ×N), :195 (hecho «Estado» en la rejilla) y la insignia de estado bajo la rejilla
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: «Verificar» ×4, «Aplicar» ×2, «Enlace de acuse (sin cuenta)» ×2 sin nombre de control/candado/persona; «Pendiente de aprobación» aparece en la rejilla y otra vez como insignia; en la cabecera «Aprobar» es un botón contorno junto a «Rechazar» y «Cancelar» (los dos rojos), de modo que la acción positiva pesa menos que las destructivas.
`<DialogTrigger asChild><Button size="sm" variant="secondary">Verificar</Button></DialogTrigger>` (sin `aria-label`).
Impacto: un lector de pantalla no distingue qué control se verifica; el supervisor ve dos botones rojos de igual peso antes que el verde.
Corrección: `aria-label={\`Verificar ${control.description}\`}` (y análogos); quitar «Estado» de la rejilla (queda la insignia); «Aprobar» `variant="primary"`, «Rechazar»/«Cancelar» en menú o `secondary` con confirmación.
Novedad: Nuevo

### PV1-14 — Diálogo «AST / JSA»: formulario propio con `max-h-[75vh] overflow-y-auto`; cabecera y botón Guardar se van con el scroll
Severidad: Low
Regla: DESIGN.md «Modales multivista» / Dialog (el cuerpo scrollea, el pie queda), UX-I-34 (pie persistente en móvil), components/AGENTS.md (no resolver con `max-h` local)
Rutas: /prevencion/permisos/[permitId]
Archivo: app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:612 (`<form … className="max-h-[75vh] space-y-4 overflow-y-auto">` que contiene `DialogHeader`, campos y `DialogFooter` en :658)
Evidencia: [sólo estático]. Cada paso agrega Descripción + Peligros + Controles + Riesgo residual; con 4–5 pasos el botón «Guardar AST/JSA» queda bajo el pliegue y el título sube.
Impacto: en el teléfono del supervisor de faena (paso previo a habilitar el permiso) el botón de guardar no se ve; sin guardado parcial, cerrar el diálogo pierde lo tecleado.
Corrección: dejar el scroll al `DialogContent` (pie fijo) y sacar `max-h` local; confirmar el cierre si hay pasos sin guardar.
Novedad: Nuevo

### PV1-15 — «A demanda y por evento»: el tile «Vencidas 6» contradice la lista vacía, dos tiles muestran «0» pelado y el botón primario está deshabilitado sin explicar por qué
Severidad: Medium
Regla: A1 («un tile en estado vacío muestra la acción… nunca “0” pelado»), A4, A5 (tiles por estado + Select de estado), Checklist: real CTA
Rutas: /prevencion/pdtp/obligaciones
Archivo: app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:92 (`disabled={activities.length === 0 || worksites.length === 0}`), :106-108 (tiles Pendientes/Vencidas/Por aprobar), :137 (EmptyState sin acción)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__obligaciones.jpg: «Pendientes 0 · Vencidas 6 · Por aprobar 0» sobre un estado vacío «No hay actividades operables por evento / Activa un programa…»; «Registrar necesidad o evento» aparece en verde apagado (deshabilitado) sin texto ni tooltip; el estado vacío no trae botón (el programa existe en borrador, ver PV1-02). Además hay un Select «Trabajo abierto» que repite la dimensión de los tiles.
Impacto: la jefatura ve seis obligaciones vencidas que no puede abrir ni registrar; no sabe si es un error o falta una acción previa.
Corrección: calcular tiles y lista sobre el mismo conjunto (o decir «6 vencidas de programas anteriores/no vigentes»); tiles en 0 → texto de estado («Sin pendientes») con `valueKind: "text"`; botón deshabilitado con motivo visible («Activa el programa para registrar eventos») y `EmptyState.action` hacia el programa en borrador; quitar el Select de estado o los tiles (A5).
Novedad: Nuevo

### PV1-16 — Constancias, Obligaciones y Permisos repiten el patrón «tiles por estado + Select de estado» con tiles `<button>` propios
Severidad: Low
Regla: A5; components/AGENTS.md («fix at the correct layer»); Método 6
Rutas: /prevencion/constancias, /prevencion/pdtp/obligaciones, /prevencion/permisos (ver PV1-11 para Permisos)
Archivo: app/(app)/prevencion/constancias/constancias-workbench.tsx:66-92 (tiles «Pendientes/Vencidas» y Select «Estado» con «Todas las deudas / Pendientes / Vencidas»), :34-37 (filtros en `useState`, no en la URL); app/(app)/prevencion/permisos/work-permit-list.tsx:129-143; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:106-108
Evidencia: [sólo estático] mismo bloque de clases `border-r … aria-pressed:bg-[var(--color-primary-tint)]` copiado en tres archivos; en Constancias el Select de estado repite exactamente los dos tiles. `/prevencion/constancias` además muestra `EmptyState title="No hay un programa activo"` sin botón (constancias-workbench.tsx:62-64).
Impacto: tres implementaciones de la misma tira filtrable que ya existe como `SummaryBar` con `href`/`onClick`; el estado de Constancias no sobrevive a recargar ni a «atrás».
Corrección: una variante filtrable de `SummaryBar` (o `StageTabs` con contador) y filtros en la URL (`useUrlFilters`); en el estado vacío de Constancias, CTA al programa en borrador (PV1-02).
Novedad: Nuevo

### PV1-17 — Capacitación: cada tarjeta repite las mismas tres líneas («0 evidencias activas», «Requiere registro del prevencionista de faena», «Dirigido a todo el personal») y las páginas miden ~3.600 px
Severidad: Low
Regla: TB2 (lo que se repite en casi todas las filas no es columna), TB6 (tarjeta = identidad + señal + dos datos), A2/DESIGN (controles sin eyebrow encima)
Rutas: /prevencion/capacitacion
Archivo: app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:126-133 (texto de evidencias), :513 (`<span>Requiere registro del prevencionista de faena</span>`), :232 (`<Field label="Faena">` con rótulo encima del Select)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__capacitacion.jpg: 12 de 12 tarjetas visibles con el mismo pie «0 evidencias activas / Requiere registro del prevencionista de faena»; los títulos largos de «charlas 1 a 5 de 5» son idénticos entre faenas; tarjetas de ~180 px cada una (en 3.200 px de captura caben 12). Las pestañas con contador (Pendientes 3328 · Hechas 597 · No hechas 0 · No aplican 0 · Todas 3925) cumplen A5.
Impacto: lo que distingue una tarjeta de otra (faena, mes/semana, N° de charla) queda en una línea gris entre bloques idénticos; el prevencionista recorre 3.300 pendientes sin filtro por mes ni por actividad (sólo faena y texto).
Corrección: mostrar el pie sólo cuando el usuario NO puede registrar (o una vez por lista) y el contador de evidencias sólo cuando > 0; agrupar por actividad y semana; filtro «Requiere tu atención» (TB5) con el alcance del usuario.
Novedad: Nuevo

### PV1-18 — Evaluaciones SST (checklist): botones de respuesta propios de 32 px con borde hairline, mientras la captura de Inspecciones ya usa `ChoiceCardGroup` de 44 px
Severidad: Medium
Regla: DESIGN.md Accessibility («targets táctiles de 44×44 px en móvil»), WCAG 2.2 2.5.8, 1.4.11 (borde de control ≥ 3:1), Método 8 (interfaces de faena), Método 6
Rutas: /prevencion/[id] (evaluación SST), /prevencion/nueva
Archivo: app/(app)/prevencion/[id]/checklist-section-item.tsx:17-58 (`StatusButton`: `h-8 px-3 text-xs`, `border-(--color-border)`, `shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]`), :133-148 (botón «Agregar nota» `h-8`), :309-324 (opciones multiselect `h-8`); referencia correcta: app/(app)/prevencion/inspecciones/[runId]/_components/item-answer-control.tsx:67-77
Evidencia: [ejecución] viewport móvil 390×844 (admin): 21 blancos < 44 px en la primera sección; «Cumple» 66×32, «No cumple» 81×32, **«N/A» 46×32**, «Agregar nota» 110×32 px (medidos con getBoundingClientRect). Escritorio: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg. `const base = "h-8 px-3 text-xs font-semibold rounded-(--radius) border …"`.
Impacto: la evaluación de un trabajador se llena en terreno, con guantes y de pie; los botones de 32 px con contorno `--color-border` (hairline decorativa, no de control) fallan el blanco táctil y el contraste de contorno; la misma tarea en Inspecciones ya se resolvió.
Corrección: usar `ChoiceCardGroup variant="compact"` (con `stableHeight`/44 px móvil) en `ItemField`; «Agregar nota» como `Button size="sm"` (h-11 móvil); borde `--color-border-control`.
Novedad: Nuevo

### PV1-19 — Evaluaciones SST: «Cumplimiento 100.0 %» junto a «Avance 48 %», decimales con punto y pluralización «ítem(s)»/«brecha(s)»
Severidad: Medium
Regla: A5/UX-I-15 (el denominador debe decirse), DESIGN.md Tipografía («formateadas en es-CL»), A6 (vocabulario)
Rutas: /prevencion/[id], /prevencion/trabajador/[workerId] (tarjetas), EPP /prevencion/epp-preventivo
Archivo: app/(app)/prevencion/[id]/evaluation-detail/evaluation-info-section.tsx:116 y :128 (`toFixed(0)`, `toFixed(1)`), :148 («ítem(s) obligatorio(s)»); app/(app)/prevencion/[id]/evaluation-detail/evaluation-acta-section.tsx:53; app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:77; app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:83,102; epp-requirement-list.tsx:43; coverage-data-health.tsx:30,34
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg: «Avance 48 % · 13/27 ítems respondidos» y «Cumplimiento 100.0 % · 13 cumple, 0 no cumple», con «Cierre bloqueado: faltan 14 ítem(s) obligatorio(s)». El PPA, en cambio, muestra «9,5 %».
`evaluation-info-section.tsx:128: Cumplimiento {compliance.percentage.toFixed(1)}%`
Impacto: «100 %» de cumplimiento sobre la mitad de la lista se lee como «aprobado»; el punto decimal y los plurales con paréntesis rompen el lenguaje de la plataforma.
Corrección: rotular «Cumplimiento sobre lo respondido (13 de 27)» o no mostrarlo hasta cerrar la sección; `formatQty`/`Intl es-CL` para porcentajes; `countOf` para los plurales.
Novedad: Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-15 para Inspecciones; no cubierto en SST) — sigue vigente en SST

### PV1-20 — EPP: la brecha muestra la fecha de última entrega cruda y «—» donde el Excel dice «Nunca»; tabla sin tarjeta móvil
Severidad: Low
Regla: AGENTS.md «Date Formatting» / TB7 (`formatDate`), TB6, Método 6 (`TableRoot`)
Rutas: /prevencion/epp-preventivo
Archivo: app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:165-176 (`{gap.lastDeliveredAt ?? "—"}`), :146-148 (`<div className="overflow-x-auto rounded-lg border …"><Table>` en vez de `TableRoot`/`DataTable`); lib/services/epp-coverage-export.ts:48 (`g.lastDeliveredAt ? formatDate(g.lastDeliveredAt) : "Nunca"`)
Evidencia: [sólo estático] (la BD de auditoría no tiene requisitos de EPP: `prevention_epp_requirements` = 0 filas). `lastDeliveredAt` es `string | null` (lib/prevention/epp.ts:88): se imprime ISO `AAAA-MM-DD`, y una brecha «sin entrega» muestra «—» en pantalla pero «Nunca» en el Excel.
Impacto: en una brecha de EPP lo importante es «nunca se entregó»; la pantalla lo esconde en un guion y la fecha no sigue el formato del resto.
Corrección: `formatDate` y «Nunca entregado» en la celda; pasar la lista a `DataTable` con `renderMobileCard`.
Novedad: Nuevo

### PV1-21 — Formularios PDTP: `<input>` crudos dentro de `Field` (sin foco/error del primitivo, sin mensaje por campo) y un diálogo de motivo que reimplementa `ConfirmDialog`
Severidad: Medium
Regla: AGENTS.md «Form standards» (`Field` + `Input`), Método 6, components/AGENTS.md
Rutas: /prevencion/pdtp/actividades (Registrar ejecución), /prevencion/constancias, /prevencion/pdtp/[programId] (ciclo de vida), /prevencion/epp-preventivo (nuevo requisito), /prevencion/trabajador/[workerId] (diálogo «Iniciar evaluación»)
Archivo: app/(app)/prevencion/pdtp/pdtp-execution-form.tsx:224-237 (`<input name="executedQuantity" … className="h-9 rounded-md border …" aria-label="Cantidad">`) y :255-265 (`<input name="evidenceText" …>`; `state.fieldErrors` sólo alimenta `aria-invalid`, nunca `Field error`), :275-279; app/(app)/prevencion/pdtp/[programId]/program-lifecycle-controls.tsx:396-427 (`<label>` + `Textarea` + párrafo «Mínimo 10 caracteres», cuando `ConfirmDialog` ya trae `reasonLabel`/umbral único); app/(app)/prevencion/epp-preventivo/epp-dialogs.tsx:122 (`<input name="scopeValue" … className="h-10 … bg-transparent">`); app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-create-dialog.tsx:140,151,246,260 (cuatro `<input>` con las clases de `Input` copiadas a mano, dos de ellos `disabled` con `opacity-70`)
Evidencia: [sólo estático] (no se enviaron formularios). `pdtp-execution-form.tsx:226: <input id="exec-qty" name="executedQuantity" type="number" … className="h-9 rounded-md border border-[var(--color-border-control)] bg-[var(--color-surface)] px-2 text-sm …" aria-invalid={!!state?.fieldErrors?.executedQuantity} />`. El `Field` envolvente no recibe `error`, de modo que una cantidad inválida marca `aria-invalid` sin texto ni borde rojo.
Impacto: quien registra una ejecución con cantidad fuera de rango sólo ve el mensaje genérico de abajo (o un toast) y ningún campo marcado; el input crudo no muestra foco/error con los tokens del sistema; la altura fija (h-9/h-10) tampoco sube a 44 px en móvil.
Corrección: `Input` + `Field error={state.fieldErrors?.executedQuantity?.[0]}`; `ConfirmDialog` con `reasonLabel` en lugar de `ReasonDialog`; `Input`/`Combobox` de cargos en EPP.
Novedad: Nuevo

### PV1-22 — Revisión de un PPA: la decisión se pide al final, después de cinco campos que no aplican si se rechaza
Severidad: Low
Regla: Método 8 / 5-second test; DESIGN.md Field
Rutas: /prevencion/ppa/[id]
Archivo: app/(app)/prevencion/ppa/[id]/review-panel.tsx:107-156 (Acción correctiva, Responsable, Rol, Plazo, Prioridad, Nota), :158-190 (Decisión al final; «Definir corrección» deshabilitada hasta completar), :149-156
Evidencia: [sólo estático]. Para rechazar el inicio el usuario recorre acción/responsable/rol/plazo/prioridad (irrelevantes) hasta llegar a «Decisión» y escribir el motivo; la opción «Definir corrección» queda bloqueada con el texto «Completa los datos de la acción para habilitar».
Impacto: más pasos y confusión en una revisión que detiene un trabajo en terreno; el campo «Responsable» es texto libre aunque exista «Rol responsable».
Corrección: decisión primero (SegmentedControl/ChoiceCardGroup), campos de CAPA sólo para «Definir corrección», motivo sólo para «Rechazar».
Novedad: Nuevo

### PV1-23 — Nombres distintos para lo mismo: «Matriz IPER» (menú), «Matriz de riesgos»/«MIPER RE-04» (páginas) y «Medidas»/«Acciones pendientes»/«Hallazgo»/«Acciones correctivas» en PDTP
Severidad: Low
Regla: Checklist: terminology consistency
Rutas: /prevencion/miper, /prevencion/miper/[id], /prevencion/pdtp, /prevencion/pdtp/acciones
Archivo: app/(app)/prevencion/miper/miper-home.tsx:238 («Matriz de riesgos», «MIPER · RE-04»); app/(app)/prevencion/miper/[id]/miper-workspace.tsx:161-166; app/(app)/prevencion/pdtp/acciones/page.tsx:91-98 (título «Medidas del programa», migas «Medidas»); app/(app)/prevencion/pdtp/acciones/acciones-table.tsx:106 («Acciones correctivas PDTP»), :113 («Sin acciones»); app/(app)/prevencion/pdtp/page.tsx:411 (tile «Acciones pendientes»); breadcrumb de acciones omite «Prevención» (acciones/page.tsx:94-98) a diferencia de /pdtp
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-miper-ws.jpg: menú «Matriz IPER» activo, título «Matriz de riesgos · Biodiversa 2026», miga «MIPER»; qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__acciones.jpg: menú «Medidas», título «Medidas del programa», migas «Inicio / Programa de trabajo / Medidas» (sin «Prevención»).
Impacto: quien busca «acciones correctivas» en PDTP no sabe que son «Medidas»; «IPER» y «MIPER» parecen dos documentos.
Corrección: un solo término por concepto en menú, título, miga y tile (p. ej. «Matriz de riesgos (MIPER)», «Acciones correctivas»).
Novedad: Nuevo

### PV1-24 — PPA: la tira de cifras no dice su ventana («Total 211», «9,5 %») mientras los gráficos son «últimos 12 meses»
Severidad: Low
Regla: DESIGN.md Gráficos («una base de fecha por magnitud, dicha en pantalla»; «una tasa nunca va sin su n»)
Rutas: /prevencion/ppa
Archivo: app/(app)/prevencion/ppa/ppa-metric-bar.tsx:34-47; app/(app)/prevencion/ppa/page.tsx:50-60
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: tira «Total PPA 211 · Tasa de detención 9,5 % (20 de 211)» vs. gráfico «14 de 181 PPA detenidos entre enero y noviembre: 7,7 %» y ranking «últimos 12 meses». Las tres cifras de «tasa» difieren (9,5 / 7,7 / 10 %) sin que la pantalla diga que miden períodos distintos.
Impacto: la jefatura compara 9,5 % y 7,7 % y concluye que el sistema se contradice.
Corrección: rotular la ventana en cada cifra («Histórico», «Últimos 12 meses») o usar la misma ventana en toda la pantalla.
Novedad: Nuevo

### PV1-25 — Ficha del programa PDTP: seis bloques apilados antes de las actividades, jerga de sistema («Libro de cumplimiento», «reintento», mensaje de error crudo) y título largo que trunca la miga
Severidad: Medium
Regla: 5-second test, A3, A4/lenguaje de usuario, DESIGN.md TopBar (miga legible)
Rutas: /prevencion/pdtp/[programId]
Archivo: app/(app)/prevencion/pdtp/[programId]/page.tsx (bloques: preparación, toma de conocimiento, libro de cumplimiento, estado del programa, hoja/faena/vista, control de cambios); app/(app)/prevencion/pdtp/[programId]/fulfillment-backlog-panel.tsx
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1.jpg (1440×900): la primera pantalla muestra «Actividades listas para ejecutar 80 de 82» y «Toma de conocimiento» (7 filas «0 de N»); «Libro de cumplimiento: 751 hechos esperando que el programa esté vigente · 40 eventos pendientes de reintento» con «Último error: Sin programa PDTP vigente que cubra la faena Santa Fe para higiene y vigilancia del 26-10-2026…»; el estado «Enviar a revisión» deshabilitado aparece recién en el cuarto bloque; la miga queda como «In… / Preven… / Programa de t… / Programa de Trabajo Preventivo S…» por el título largo más tres acciones.
Impacto: la jefatura que debe activar el programa no ve cuál es el siguiente paso; el mensaje de error técnico se expone sin acción; la miga es ilegible a 1440 px.
Corrección: abrir con «Estado del programa» + una sola acción siguiente; plegar Toma de conocimiento, Libro y Control de cambios; traducir el error a «Hay 751 hechos guardados que se acreditarán al activar el programa»; título de página corto (el nombre completo va en la descripción).
Novedad: Nuevo

### PV1-26 — Aprobaciones PDTP: cuatro secciones, cuatro estados vacíos con estilos distintos
Severidad: Low
Regla: A4, 5-second test, TB5, Método 6
Rutas: /prevencion/pdtp/aprobaciones
Archivo: app/(app)/prevencion/pdtp/aprobaciones/page.tsx:165-216; app/(app)/prevencion/pdtp/aprobaciones/review-requests-section.tsx; not-applicable-review-section.tsx; weekly-scheduled-section.tsx
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__aprobaciones.jpg: la primera sección es una caja con «Sin pendientes» y sin título; las otras tres usan `EmptyState` compacto centrado con su cabecera; ninguna ofrece CTA («Ir a Actividades»).
Impacto: con la bandeja al día la pantalla es un muro de cuatro «Sin…»; el patrón de la primera difiere del resto.
Corrección: una sola cabecera «Para aprobar (N)» con secciones colapsadas cuando están en 0 y un único estado vacío con enlace a Actividades.
Novedad: Nuevo

### PV1-27 — Aplicabilidad por faena: texto «&lt;» literal en la insignia, botones de ícono sin etiqueta y columna «Estado faena» repetida
Severidad: Medium
Regla: Método 10 (errores de sintaxis de la UI), TB2, TB4, WCAG 2.2 2.5.3 / 4.1.2
Rutas: /prevencion/pdtp/aplicabilidad
Archivo: app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:213 (`label: "No aplica (&lt;25 trab.)"`), :251-268 (dos `Button size="icon"`/`size="sm"` con sólo `title`), :209-219 y :238-247 (columnas «Estado faena» = «Aplica» y «Asignada a» = «Todo el cargo responsable» en casi todas las filas), :198 (`--color-surface-muted`, ver PV1-03), :131 (`<label className="text-eyebrow">`)
Evidencia: [sólo estático] (con el programa en borrador la tabla no se dibuja, ver PV1-02). `pdtp-aplicabilidad-client.tsx:213: <MetaBadge meta={{ label: "No aplica (&lt;25 trab.)", variant: "warning" }} title="Auto-excluida por CPHS < 25 trabajadores (R4)" />`: en una cadena JS la entidad no se decodifica, así que la insignia mostrará «&lt;» tal cual.
Impacto: en las faenas de menos de 25 trabajadores (6 de las 8 con dotación: Teno 3, Horcones 5, Oficina Central 8, Masisa 19, Biodiversa 20, Santa Fe 21) la insignia sale con el texto «No aplica (&lt;25 trab.)»; los íconos ⚙ y ✕/✓ no tienen nombre visible (sólo `title`, inaccesible al tacto) y ✕ excluye una actividad de la faena; «Aplica» ocupa una columna para decir lo normal.
Corrección: `label: "No aplica (menos de 25 trabajadores)"`; `RowActions` («Configurar parámetros», «Excluir de esta faena») con `aria-label="Acciones de N°{n}"`; la columna de estado sólo marca excepciones (TB2); «R1/R2» con tooltip o renombrar.
Novedad: Nuevo

### PV1-28 — El espacio de trabajo MIPER cae al error genérico «Algo salió mal» con una ronda de revisión malformada, sin migas ni salida al módulo
Severidad: Low
Regla: DESIGN.md «Estados de UI» (Error → ErrorState con causa + reintentar), Método 10; «verificar con datos»
Rutas: /prevencion/miper/[id]
Archivo: lib/services/miper/queries.ts:128-131 (`diffSnapshots(baseline, round.snapshot as MiperSnapshot)`), lib/prevention/miper/snapshot.ts:93-100 (`for (const current of after.entries)`)
Evidencia: [ejecución] 2 de las 3 matrices de la BD de auditoría (`riskmatrix-XgYPFRBJpFZ9MhBC9jzMW`, `riskmatrix-yPjYVrnN_9x6phcfu39QR`) abren «Algo salió mal»; consola: `TypeError: after.entries is not iterable at diffSnapshots`. Causa: sus `prevention_risk_review_rounds.snapshot` son `{"matriz": …, "origen": "dev-seed"}` (datos sembrados, sin `entries`). La tercera matriz (sin ronda) abre bien. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__miper__riskmatrix-XgYPFRBJpFZ9MhBC9jzMW.jpg: sin título, sin migas, botones «Intentar de nuevo / Reportar error / Volver al inicio».
Impacto: en datos reales los snapshots salen de la aplicación, así que el riesgo es bajo, pero un solo registro dañado deja inutilizable todo el espacio de trabajo (matriz, plan, historial) y la salida es el Inicio de la plataforma, no MIPER.
Corrección: validar la forma del snapshot antes de diferenciar (y degradar sólo el panel de revisión); en el `error.tsx` de `prevencion/miper/[id]` conservar el `PageHeader` con miga y un «Volver a MIPER».
Novedad: Nuevo

### PV1-29 — Plantillas PDTP: la descripción expone un hash SHA-256 completo, el nombre de un .xlsx y jerga («planificación P»)
Severidad: Low
Regla: A4 («qué significa… sin jerga de modelo de datos»), DESIGN.md (lenguaje de usuario)
Rutas: /prevencion/pdtp/plantillas
Archivo: app/(app)/prevencion/pdtp/plantillas/page.tsx (tarjeta «Base preventiva 2026»; descripción de la plantilla viene de la fila de catálogo)
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__plantillas.jpg: «Revisión inmutable normalizada desde PROGRAMA_ACTIVIDADES_DEFINITIVO.xlsx. SHA-256: 8ad52fe16ba12a1514d6af2bb6601bb44627f4020bb95907b93e6a162ad46fd2. Contiene solo planificación P y cero ejecuciones.»; la fila «Versión 1» repite «Huella 978c50295758…» en mono; debajo «0 programas fijados a esta versión» aunque existe el programa 2026 (en borrador) y la cabecera ofrece «Crear programa».
Impacto: el texto no dice qué es la plantilla ni qué hacer con ella; el hash completo y el nombre de archivo son ruido para un prevencionista.
Corrección: título/descripción en lenguaje de usuario («Base oficial 2026, publicada el 30-07-2026, 87 actividades»); el hash en un `title`/detalle «Ver huella». 
Novedad: Nuevo

### PV1-30 — Descripciones de página que pasan de 100 caracteres y se cortan con «…» en el TopBar
Severidad: Low
Regla: DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres», `line-clamp-2`)
Rutas: /prevencion/pdtp/[programId]/cierres (206 caracteres), /prevencion/constancias (140), /prevencion/epp-preventivo (140), /prevencion/permisos (111), /prevencion/pdtp/obligaciones (106)
Archivo: app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:75 (`description="Cada cierre guarda una copia del programa tal como estaba al terminar el mes: el documento RE-36, los indicadores, los desvíos y el avance por objetivo. Esa copia no cambia aunque después cambien los datos."`); app/(app)/prevencion/constancias/constancias-workbench.tsx:58; app/(app)/prevencion/epp-preventivo/page.tsx:52; app/(app)/prevencion/permisos/page.tsx:65; app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:90
Evidencia: [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__cierres.jpg: la descripción termina en «…Esa copia…» (la frase que explica la garantía del cierre queda cortada). Longitudes medidas sobre las cadenas del código.
Impacto: la línea que responde «qué es esto» se trunca justo en lo importante; en móvil la descripción ocupa el bloque de cabecera completo.
Corrección: ≤ ~90 caracteres en la descripción y el resto en un `EmptyState`/texto de ayuda de la propia pantalla.
Novedad: Nuevo

### PV1-31 — Tarjeta de evaluación SST del trabajador: píldora de estado semanal hecha a mano, «Desb.» sin título y miga que apunta al Inicio de Prevención
Severidad: Low
Regla: A6 (estados con `Badge`; abreviaturas con `title`), Método 6
Rutas: /prevencion/trabajador/[workerId]
Archivo: app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:103-118 (`<span className="inline-block px-1.5 py-0.5 rounded-full text-2xs … ${statusColor}">` con `text-[var(--color-success)]` y `bg-[var(--color-border)]`), :119-121 («Desb. {fecha}»); app/(app)/prevencion/trabajador/[workerId]/page.tsx:113 (`{ label: "Evaluaciones SST", href: "/prevencion" }`), :59-61 (`redirect("/prevencion")` sin aviso cuando el trabajador no existe)
Evidencia: [sólo estático] (captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__trabajador__wrk-20-928-485-5.jpg). Las tres semanas de acompañamiento usan tres combinaciones de color propias en lugar de `MetaBadge`; «Evaluaciones SST» enlaza a `/prevencion` mientras el ítem de menú homónimo va a `/prevencion/evaluaciones`.
Impacto: inconsistencia visual y de navegación menor; un enlace roto de un trabajador borrado devuelve a otra pantalla sin explicación.
Corrección: `MetaBadge`; «Desbloqueo» completo; migas hacia `/prevencion/evaluaciones`; `notFound()` o aviso en vez de `redirect` silencioso.
Novedad: Nuevo

### PV1-32 — Panel de seguimiento del PPA: las validaciones se avisan sólo con toast (sin `Field error`) y con umbrales de 3/5 caracteres distintos del umbral único del repositorio
Severidad: Medium
Regla: AGENTS.md «Form standards» (`Field` con `error`), Checklist: mutation success/error feedback, `lib/validation/reason-thresholds.ts` (umbral único)
Rutas: /prevencion/ppa/[id]
Archivo: app/(app)/prevencion/ppa/[id]/ppa-workflow-panel.tsx:96-100 (referencia ≥ 3), :115-117, :127-135 (≥ 5), :155-160 (≥ 5), :163-168 (≥ 5), sin ningún `error=` en el archivo (`grep error= → 0`); comparar con review-panel.tsx:82-84 (`isValidReason` + `Field error`)
Evidencia: [sólo estático] `if (!capa || evidenceReference.trim().length < 3) { toast.error("Indica una referencia verificable para la evidencia."); return }`; `cancelPpaAction` exige «al menos 5 caracteres» mientras el panel de revisión usa `isValidReason` (10).
Impacto: el aviso desaparece a los pocos segundos y no marca el campo; en una cancelación o cierre de un trabajo detenido, quien escribe 4 caracteres no ve cuál campo falla; el criterio de motivo cambia entre pantallas del mismo flujo.
Corrección: `Field error` + `aria-invalid` por campo y `isValidReason`/`reasonRequiredMessage` en todos los motivos del flujo.
Novedad: Nuevo

### PV1-33 — Evaluaciones SST (lista): corta en 50 trabajadores sin avisar ni paginar, la búsqueda del TopBar no filtra y no hay tarjeta móvil
Severidad: Medium
Regla: A2/Search architecture (filtro o búsqueda real en listas largas), TB5, TB6, Método 6 (`DataTable`), Checklist: loading/limits visibles
Rutas: /prevencion/evaluaciones
Archivo: app/(app)/prevencion/evaluations-page.tsx:25 (`listEvaluationsGroupedByWorker(worksiteIds, 50, 0)`), app/(app)/prevencion/evaluation-list.tsx:48-58 (`TableRoot` con 6 columnas, sin `renderMobileCard`, sin filtros), :69-80 (fila `role="link"` con `onClick` + `<Link>` interno), :52-53 y :114-136 («Pendiente» como texto plano en cada rol sin evaluación), :54 (`ADMIN_CONTRATO_DEFAULT_LABEL` fijo en la cabecera)
Evidencia: [sólo estático] el límite 50 y el offset 0 están fijos en la página; no existe «Ver más», paginación ni contador. La lista no usa `DataTable`, así que el input «Filtrar en esta página…» (visible en la ruta) no filtra nada. En la ficha del trabajador la etiqueta del segundo rol sale por faena (`adminContratoLabel(worker.adminContratoLabel)`), mientras la cabecera de la lista usa siempre el rótulo por defecto.
Impacto: con más de 50 trabajadores evaluados el prevencionista no encuentra a los restantes ni sabe que existen (la búsqueda no los alcanza porque nunca se cargan); en el teléfono la tabla de 6 columnas obliga a desplazarse; «Pendiente» en las tres columnas de estados no distingue «sin iniciar» de «no aplica a su cargo».
Corrección: `DataTable` con `searchKeys` (nombre, RUT, faena), paginación de servidor o «Cargar más» con total visible, `renderMobileCard` (trabajador + RUT, faena, siguiente evaluación pendiente), filtro «Requiere tu atención» (TB5); cabecera con el rótulo de la faena o «Supervisor / Administrador de contrato»; «Pendiente» como `MetaBadge` sólo cuando la evaluación corresponde al cargo.
Novedad: Nuevo

### PV1-34 — Reporte de gestión PDTP: cada fila trae el mismo botón «Ver registros» al mismo destino, sin filtrar por la actividad
Severidad: Low
Regla: TB4 (el detalle se abre con clic en la fila o la identidad, no con «Ver»), WCAG 2.2 2.4.4/2.4.9 (enlaces con el mismo nombre y mismo destino), TB6
Rutas: /prevencion/pdtp/[programId]/reporte
Archivo: app/(app)/prevencion/pdtp/[programId]/reporte/page.tsx:176-180 (`<Link href={\`/prevencion/pdtp/${programId}?faena=${selectedWorksiteId}#registros-pdtp\`}>Ver registros</Link>`), :141-185 (`TableRoot` de 9 columnas sin tarjeta móvil)
Evidencia: [sólo estático] el `href` no incluye N° de actividad, así que las N filas (87 actividades) llevan al mismo bloque «registros» de la ficha, que lista todas las ejecuciones de la faena (`[programId]/page.tsx:449`). No se pudo cargar la ruta en el navegador (la primera visita tardó 2,7 min por compilación y venció mi tiempo de espera).
Impacto: quien ve una actividad «En desviación» pulsa «Ver registros» esperando los de esa actividad y aterriza en la lista general de la faena; en lector de pantalla son 87 enlaces idénticos.
Corrección: el enlace de la identidad (N° + actividad) hacia la lista de actividades filtrada por esa actividad (`/prevencion/pdtp/actividades?...&actividad=N`), sin botón «Ver» por fila; tarjeta móvil con identidad + estado + avance.
Novedad: Nuevo

### PV1-35 — Acta imprimible de inspección: quien tiene sesión pero no el permiso es enviado a `/login`
Severidad: Low
Regla: Estados de UI («Sin permisos → `/forbidden`»), DESIGN.md Estados de UI
Rutas: /prevencion/inspecciones/[runId]/print
Archivo: app/(print)/prevencion/inspecciones/[runId]/print/page.tsx:30-38 (`try { requirePermission(...) } catch { return "sin-acceso" }`), :50 (`if (data === "sin-acceso") redirect("/login")`)
Evidencia: [sólo estático] el mismo `catch` cubre «sin sesión» y «sin permiso»: ambos van a `/login`; la sesión existente hace que el login rebote al inicio sin explicar por qué no se abrió el acta.
Impacto: un jefe de faena que abre el enlace del acta en una faena fuera de su alcance (o sin `prevention:inspections:view`) ve cómo la pantalla «parpadea» entre login e Inicio; no entiende que no tiene acceso (la autorización sí se aplica en servidor: no es un problema de seguridad).
Corrección: distinguir `UnauthorizedError` (→ `/login?next=…`) de `ForbiddenError` (→ `/forbidden?desde=…`), como hacen las demás pantallas de Prevención.
Novedad: Nuevo
