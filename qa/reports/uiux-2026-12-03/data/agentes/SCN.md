# SCN — Escaneos transversales de todo el repo (UI/UX 2026-12-03)

Alcance: `app/`, `components/`, `lib/` (lo que toca UI) y `app/globals.css`. Se excluyen tests (`*.test.*`, `__tests__`, `e2e/`), `scripts/`, `components/pdf`, `app/(print)`, `app/(mecanico)` y `components/mantencion/app` cuando la regla los exceptúa. Universo: 1.784 `.tsx` de UI y 4.139 `.ts/.tsx` en total. Los escaneos son reproducibles con: `rg` (con las exclusiones anteriores) y scripts de `node` (AST con el `typescript` del repo) guardados en `/tmp/claude-1000/s/959155867736/scratchpad/scn/` (`s.sh` = búsqueda base; `cls.mjs`, `handcard.mjs`, `tablewrap.mjs`, `dt-scan.mjs`, `pages.mjs`, `loading.mjs`, `destructive.mjs`, `a11y.mjs`, `iconbtn.mjs`, `submit.mjs`, `utc-today.mjs`, `kpi-scan.mjs`, `classtokens.mjs`, `pageactions.mjs`).

Cada coincidencia se verificó en contexto (comentarios y falsos positivos descartados). Lo que NO resultó hallazgo (verificado limpio) está en la tabla final «Escaneos sin hallazgo».

---

## Escaneo 1 — Fechas (A6, AGENTS.md §Date formatting)

### SCN-01 — Ocho `<input type="datetime-local">` nativos en Prevención en vez de `DateTimePicker`
Severidad: Medium
Regla: A6 (fechas: `DatePicker` del sistema, no nativo; el formato nativo depende del locale del navegador); AGENTS.md §Date formatting; Reuse Before Creating (`components/ui/date-time-picker.tsx` ya existe y lo usan 9 pantallas)
Rutas: `/prevencion/alcotest`, `/prevencion/cphs/[committeeId]` (reunión programada y «Realizada el»), `/prevencion/cphs` (diálogo de reunión realizada), `/prevencion/permisos` (diálogo de alta), `/prevencion/permisos/[permitId]` (ampliar y toma de lectura)
Archivo: `app/(app)/prevencion/alcotest/alcotest-workbench.tsx:397`; `app/(app)/prevencion/cphs/[committeeId]/committee-detail.tsx:436`, `:529`; `app/(app)/prevencion/cphs/cphs-dialogs.tsx:118`; `app/(app)/prevencion/permisos/permit-dialogs.tsx:252`, `:255`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:568`, `:861`
Evidencia: [ejecución] `/prevencion/permisos` como `admin` 1440×900 → «Nuevo» → «Permiso de trabajo»: el diálogo trae dos `input[type=datetime-local]` (`plannedStartAt` = `2026-12-03T23:50`, `plannedEndAt` = `2026-12-04T03:50`) que el navegador pinta como «03-12-2026, 11:50 p. m.» con el ícono de calendario nativo, distinto del `DatePicker` de las demás pantallas: `qa/reports/uiux-2026-12-03/SCN-01-permiso-datetime-local-desktop.png`. Los otros 6 sitios, sólo estático.
```
permit-dialogs.tsx:252  <Input name="plannedStartAt" type="datetime-local" required defaultValue={defaultStart} />
permit-dialogs.tsx:255  <Input name="plannedEndAt" type="datetime-local" required defaultValue={defaultEnd} />
alcotest-workbench.tsx:397  <Field label="Fecha y hora" required><Input type="datetime-local" value={performedAt} .../></Field>
```
Total: 8 (`rg -n 'type="datetime-local"' app components`). Los 9 usos de `DateTimePicker` están en `combustibles/cuadratura/estanques`, `combustibles/cargas/registrar/otro-dia`, `ti/asignaciones/*` (3), `prevencion/emergencias/[planId]`, `prevencion/cgrd`, RE-20 `fields.tsx`, y 3 diálogos de OT de mantención.
Impacto: el supervisor/prevencionista ve el calendario y el formato de hora del navegador (12 h con «a. m./p. m.» o 24 h según equipo; en Safari/Firefox escritorio ni siquiera hay selector). Son registros con valor legal (permisos de trabajo, reuniones de CPHS, alcotest) cuya fecha/hora se teclea en un control distinto al del resto de la plataforma.
Corrección: reemplazar cada `<Input type="datetime-local">` por `<DateTimePicker name=… defaultValue=… dateLabel timeLabel>` (mismo valor `YYYY-MM-DDTHH:mm`, no cambia las acciones); un ESLint `no-restricted-syntax` sobre `JSXAttribute[name=type][value=datetime-local|date]` fuera de `components/ui/date-*` impide reincidir.
Novedad: Nuevo

### SCN-02 — `<input type="time">` / `type="date"` nativos sin primitivo de hora; un formulario público con fecha nativa
Severidad: Low
Regla: A6 (controles consistentes); DESIGN.md §A6 («`DatePicker` del sistema, no `<input type="date">`»)
Rutas: `/combustibles/vehiculos` (horario de operación), `/prevencion/incidentes/reportar`, `/prevencion/incidentes/[id]` (RE-20 etapa preliminar, hora de turno), `/prevencion/incidentes` (reporte público embebido), y la ruta pública `/reportar-incidente`
Archivo: `app/(app)/combustibles/vehiculos/vehicle-form.tsx:498`, `:501`; `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:318`, `:325`; `app/(app)/prevencion/incidentes/[id]/re20/stages/preliminar.tsx:189`, `:190` (vía `Re20Text type="time"`, `re20/fields.tsx:46-60`); `app/(app)/prevencion/incidentes/public-report-actions.tsx:85`; `app/(public)/reportar-incidente/report-form.tsx:73` (`type="date"`)
Evidencia: [sólo estático]
```
report-form.tsx:73  <Field label="Cuándo ocurrió"><Input name="occurredAt" type="date" required /></Field>
vehicle-form.tsx:498 <Input id="v-operating-start" name="operatingStart" type="time" .../>
```
Total: 7 `type="time"` + 1 `type="date"` fuera del propio `DateTimePicker` (que usa `<input type="time">` en `components/ui/date-time-picker.tsx:99`, aceptado por diseño) y de la PWA del mecánico (exenta).
Impacto: no existe un `TimeField`; cada formulario inventa el suyo y el de `/reportar-incidente` (un reporte de seguridad que llena cualquier trabajador desde el celular) usa fecha nativa mientras el equivalente interno usa `DatePicker`.
Corrección: crear `TimeField` en `components/ui/` (Input `type=time` con `step`, `Field`-compatible) y usarlo en estos 7 sitios; en `/reportar-incidente` usar `DatePicker` (el teléfono ya muestra el selector del sistema dentro de un `Popover`).
Novedad: Nuevo

### SCN-03 — «Hoy» medido en UTC en variables que esquivan la regla ESLint (ventana de movimientos de Bodega y exportación de rotación)
Severidad: Medium
Regla: AGENTS.md §Date formatting («El día de HOY sale de `todayInChile()`»; `new Date().toISOString().slice(0,10)` mide en UTC); regla `no-restricted-syntax` de `eslint.config.mjs:286-305`
Rutas: `/bodega` (kardex/series: ventana de movimientos), `/api/reportes/export` tipo rotación de bodega (Reportes), `/prevencion/incidentes/[id]` (fecha objetivo por defecto)
Archivo: `app/(app)/bodega/page.tsx:74-78` (usada en `:177` y `:510`); `lib/reports/export-module/bodega-rotacion.ts:19-24` y `:85-87`; `app/(app)/prevencion/incidentes/[id]/page.tsx:166`
Evidencia: [sólo estático] El selector del lint (`eslint.config.mjs:289`) sólo calza `new Date().toISOString().slice(0,10)` con `new Date()` inline; guardar la fecha en una variable (`const date = new Date(); date.setUTCDate(...)`) lo esquiva.
```
bodega/page.tsx:74   function daysAgoIso(days: number): string {
bodega/page.tsx:75     const date = new Date()
bodega/page.tsx:76     date.setUTCDate(date.getUTCDate() - days)
bodega/page.tsx:77     return date.toISOString().slice(0, 10)
bodega-rotacion.ts:85  const deadCutoff = new Date(); deadCutoff.setUTCDate(deadCutoff.getUTCDate() - DEAD_STOCK_DAYS)
incidentes/[id]/page.tsx:166  new Date(new Date(incident.updatedAt).getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
```
Escaneo AST `node utc-today.mjs`: 6 apariciones, todas en estos 3 archivos; el resto de las 66 `toISOString().slice(0,10)` del repo opera sobre fechas ya normalizadas con `Date.UTC(...)` (correcto).
Impacto: entre las 20:00 y la medianoche de Chile el servidor (UTC) ya está en el día siguiente: la ventana de movimientos de `/bodega` arranca un día más tarde (se pierde el movimiento más antiguo de la ventana), la exportación de rotación calcula «stock muerto» con un corte desplazado y la fecha objetivo por defecto de una medida de incidente sale +1 día. Es el mismo defecto que AGENTS.md documenta, fuera de la guarda.
Corrección: usar `trailingDaysRange(days)` / `addDaysToPlainDate(todayInChile(), -days)` de `@/lib/utils` en los 3 sitios; endurecer la regla ESLint para que también marque `setUTCDate` sobre una variable inicializada con `new Date()` (selector sobre `VariableDeclarator[init.callee.name=Date][init.arguments.length=0]` + uso de `toISOString().slice`).
Novedad: Nuevo

### SCN-04 — Relojes de fecha locales: `new Date()` del navegador/servidor como «hoy», año o mes, y reimplementaciones de `todayInChile()`
Severidad: Low
Regla: AGENTS.md §Date formatting; TB7 (el «hoy» sale de `todayInChile()`)
Rutas: `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/propuestas`, `/facturacion/sincronizacion`, `/admin/dte` (selectores de período), `/prevencion/cphs/[committeeId]/programa` y `/certificacion`, `/pendientes`, `/compras/dte`, `/prevencion/incidentes/reportar`
Archivo: `components/ui/period-picker.tsx:31-36` (`recentPeriods`, con `now.getFullYear()/getMonth()`); `app/(app)/prevencion/cphs/[committeeId]/programa/program-panel.tsx:280` y `:349`; `app/(app)/prevencion/cphs/[committeeId]/certificacion/certification-panel.tsx:286`; `app/(app)/pendientes/work-queue-workbench.tsx:44-47` (`chileToday()` con `toLocaleDateString("en-CA", …)`); `app/(app)/compras/dte/page.tsx:102-104` (`Intl.DateTimeFormat` + `slice(0,7)`); `app/(app)/prevencion/incidentes/reportar/page.tsx:17`; `components/ui/period-picker.tsx:46` (`toLocaleDateString("es-CL")` en un `.tsx`)
Evidencia: [sólo estático]
```
period-picker.tsx:31  const now = new Date()
period-picker.tsx:33    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - index, 1))
program-panel.tsx:349 const [month, setMonth] = React.useState(String(new Date().getMonth() + 1))
```
Impacto: `recentPeriods()` alimenta 5 selectores de período (Facturación y DTE); el «mes actual» sale de la zona horaria de quien renderiza (servidor en Chile, navegador en la del usuario), así que un usuario con otra zona o un render cerca del cambio de mes ve el mes siguiente/anterior y puede disparar el desajuste de hidratación. Los demás son relojes que ya fijan la zona de Chile pero duplican `todayInChile()`/`formatDate`.
Corrección: `recentPeriods` debe partir de `todayInChile().slice(0,7)` (como `recentMonths` en `combustibles/pagos/estados/new-statement-dialog.tsx:34-40`), los defaults de año/mes de CPHS de `codeYear()`/`todayInChile()`, y `period-picker.tsx:46` de `formatDate`-equivalente de mes en `lib/utils`.
Novedad: Nuevo

### SCN-05 — Huecos de las guardas ESLint de fecha y tipografía (inventario de `eslint-disable`)
Severidad: Informational
Regla: AGENTS.md §Date formatting; app/(app)/AGENTS.md A6 (Tipografía)
Rutas: transversal
Archivo: `eslint.config.mjs:199` (`TYPE_SCALE_TOKEN`), `:286-305` (`UTC_TODAY_RESTRICTIONS`), `:394-408` (`files: ["**/*.tsx"]`)
Evidencia: [sólo estático] Inventario de `eslint-disable` en código de producto (excluye `react-hooks/exhaustive-deps` y `@next/next/*`): 25 líneas; `no-restricted-syntax`: 0; `local/no-string-kpi-value`: 0; `local/ui-type-scale`: 3, las tres con justificación escrita («normaliza el dato, no es un rótulo»): `app/(app)/dashboard/today-block.tsx:217`, `app/(app)/admin/cargos/position-form.tsx:103`, `app/(app)/combustibles/consumption-filters.tsx:116`.
Impacto: ninguna regla está apagada con excusa, pero tres clases escapan por diseño: (1) la guarda UTC no ve la fecha en variable (SCN-03); (2) `ui-type-scale` sólo mira `.tsx`, un `className` armado en `.ts` pasa; (3) sólo prohíbe `uppercase` y `text-[9|10px]`, no `text-[13px]`/`text-[1.375rem]` (SCN-06).
Corrección: ampliar `TYPE_SCALE_TOKEN` a `text-\[\d+(\.\d+)?(px|rem)\]` salvo `1rem` (zoom de iOS, `components/ui/input.tsx:31`); aplicar la regla también a `**/*.ts` bajo `components/` y `lib/`; ver SCN-03 para la de fechas. El `first-letter:uppercase` de `today-block.tsx:218` se resuelve en origen (el título llega en minúscula) y no con una excepción.
Novedad: Nuevo

---

## Escaneo 2 — Tipografía (A6 / DESIGN.md §Tipografía)

Resultados limpios (sin hallazgo): `uppercase` en clases: 3 (todas con `eslint-disable` justificado, ver SCN-05); `text-[9px]`/`text-[10px]`: 0; `tracking-wider|widest`: 0; `italic`: 0; `font-extrabold|black|[700+]`: 0; `font-mono` sobre rótulos o insignias de palabra: 0 de 975 usos (los pills con mono llevan cifras: `nav-rows.tsx:19`, `saved-views.tsx:45`); `value={String(n)}` en `KpiCard|SummaryBar|HeroKpiCard`: 0 (los 14 valores no numéricos que reciben formatean con `formatCLP/formatQty/formatPercent`); `text-transform`/`letter-spacing`/`font-weight: 700` en `app/globals.css`: 0.

### SCN-06 — Tamaños de texto literales fuera de la escala (`text-[13px]`, `text-[28px]`, `text-[1.375rem]`…)
Severidad: Low
Regla: DESIGN.md §Escala tipográfica (`text-sm`=13 px, `text-xs`=12 px, `text-xl`=22 px, `text-2xl`/`text-display`=28 px); app/(app)/AGENTS.md A6
Rutas: `/dashboard`, `/flota/indicadores`, `/prevencion/pdtp`, `/prevencion/documentacion`, `/reportes`, `/bodega`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles` y las piezas compartidas de gráficos/KPI
Archivo: `components/charts/chart-frame.tsx:53`, `components/charts/debt-aging-chart.tsx:199`, `components/dashboard/board-scope.tsx:44`, `components/layout/command-palette.tsx:195`, `components/ui/kpi-card.tsx:128`, `components/ui/summary-bar-stat-cell.tsx:40`, `components/prevention/document-tile.tsx:116`, `app/(app)/flota/indicadores/gps-charts.tsx:105`, `app/(app)/bodega/bodega-sections.tsx:83`, `:96`, `app/(app)/reportes/reports-scope-controls.tsx:48`, `app/(app)/dashboard/views/resumen-view.tsx:258`, `app/(app)/dashboard/recent-activity.tsx:47`, `app/(app)/dashboard/dashboard-control-center.tsx:239`, `app/(app)/dashboard/today-block.tsx:222`, `:226`, `app/(app)/dashboard/pdtp-compliance-card.tsx:114`, `app/(app)/dashboard/dashboard-scope-controls.tsx:89`, `:113`, `app/(app)/prevencion/pdtp/pdtp-indicators-panel.tsx:99`, `:131`, `:268`, `app/(app)/prevencion/incidentes/[id]/re20/stages/investigacion/causal-diagram.tsx:127`, `:131`
Evidencia: [sólo estático] 24 usos en 18 archivos: `text-[13px]`×12, `text-[28px]`×4, `text-[1.375rem]`×4, `text-[12px]`×2, `text-[17px]`, `text-[15px]` (comando: `rg -o 'text-\[[0-9.]+(px|rem)\]' | grep -v 1rem`). Excluidos: `text-[1rem]` (5, a propósito para que iOS no haga zoom, `components/ui/input.tsx:31-34`).
Impacto: el piso (11 px) y los tamaños de la escala no se pueden cambiar en un solo lugar; las cifras de KPI se declaran con tres literales distintos (`28px`, `1.375rem`, `17px`) que se desalinean con `KpiCard`/`SummaryBar` si cambia el token.
Corrección: `text-[13px]`→`text-sm`, `text-[12px]`→`text-xs`, `text-[15px]`→`text-base`, `text-[17px]`→`text-lg`, `text-[1.375rem]`→`text-xl`, `text-[28px]`→`text-2xl`/`text-display`; las cifras de KPI deben salir de `KpiCard numerals`/`SummaryBarStatCell`, no de un literal local (`gps-charts.tsx:105`, `pdtp-compliance-card.tsx:114`, `pdtp-indicators-panel.tsx:99,131,268`).
Novedad: Nuevo

### SCN-07 — Peso 700, `tracking-*` e itálica fuera del sistema en superficies sueltas
Severidad: Low
Regla: DESIGN.md §Reglas de tipografía («Pesos 400–600. El 700 queda para la marca»; «Sin itálica»; `text-eyebrow` sin tracking)
Rutas: `/reportar-incidente` (pública), `/prevencion/capacitacion`, `/prevencion/pdtp` (diálogo de importación)
Archivo: `app/(public)/reportar-incidente/page.tsx:31` (`font-bold tracking-tight` en el `<h1>`); `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:429` (`font-mono … font-semibold tracking-wide` en un código); `app/(app)/prevencion/pdtp/pdtp-import-excel-dialog.tsx:61` (tres `<em>`)
Evidencia: [sólo estático]
```
reportar-incidente/page.tsx:31  <h1 className="text-xl font-bold tracking-tight">Reportar un incidente</h1>
pdtp-import-excel-dialog.tsx:61 (hojas <em>PDTP GENERAL</em>, <em>CPHS</em>, <em>PRF y Adm. de contrato</em>, etc.)
```
(`font-bold` en `components/layout/brand-mark.tsx:54,59` es la marca y está permitido.)
Impacto: tres excepciones silenciosas al sistema tipográfico; los `<em>` del diálogo se pintan en cursiva (los nombres de hoja de Excel parecen una cita).
Corrección: `<h1 className="text-h1">`; quitar `tracking-wide`; reemplazar los `<em>` por `<code>`/`<strong class="font-semibold">`.
Novedad: Nuevo

---

## Escaneo 3 — Tokens, color y superficies

### SCN-08 — Doce `var(--color-*)` y un `--shadow-modal` que no existen: texto ilegible, tarjetas grises y hover/foco que no se aplican
Severidad: High
Regla: DESIGN.md §Reglas de uso («Siempre `var(--color-*)` del tema»), app/AGENTS.md regla 8 (cita justamente `--color-primary-contrast` como el peor bug de contraste), WCAG 2.2 1.4.3
Rutas: chip activo de `HeaderSignals` (sólo las 3 que pasan `active`: `/solicitudes?…urgencia`, `/compras?factura=pendiente`, `/mantencion/notas-pedido`; las otras 5 que lo usan —`/admin/faenas`, `/admin/equipos`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/notificaciones`— nunca lo activan), `/prevencion/faenas/[worksiteId]`, `/prevencion/cphs/[committeeId]`(+`/certificacion`), `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/permisos/[permitId]`, `/prevencion/emergencias/[planId]`, `/prevencion/ppa`, `/ppa` (pública), `/admin/backups`, `/admin/suplencias`, `/prevencion/campanas`, `/admin/plantillas`, `/facturacion` y `/facturacion/cobranza`, `/soporte/[id]`
Archivo (token → usos; todos verificados con `rg -n -e '--color-<token>\b'`):
- `--color-primary-foreground`: `components/ui/header-signals.tsx:70`
- `--color-surface-1` (17): `app/(public)/layout.tsx:29`; `app/(public)/ppa/ppa-form-steps.tsx:75`; `app/(public)/ppa/ppa-form-sino.tsx:32`; `components/ui/file-dropzone.tsx:73`; `app/(app)/prevencion/faenas/[worksiteId]/worksite-profile.tsx:74`; `…/higiene/programas/[programId]/program-detail.tsx:81`; `…/higiene/grupos/[groupId]/group-detail.tsx:95`; `…/cphs/[committeeId]/committee-detail.tsx:143`; `…/cphs/[committeeId]/certificacion/certification-panel.tsx:164`; `…/permisos/[permitId]/permit-detail.tsx:211`; `…/emergencias/[planId]/plan-detail.tsx:120`; `…/ppa/ppa-list.tsx:323`; `…/ppa/[id]/review-panel.tsx:178`, `:179`; `app/(app)/admin/productos/epp-variant-preview.tsx:44`
- `--color-surface-hover`: `app/(app)/admin/suplencias/suplencias-client.tsx:191`; `app/(app)/prevencion/campanas/campanas-client.tsx:158`
- `--color-surface-muted`: `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:573`; `components/prevention/program-slot-list.tsx:244`; `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:198`
- `--color-warning-border`: `app/(app)/admin/suplencias/suplencias-client.tsx:154`; `app/(app)/facturacion/page.tsx:339` (este con `var(--color-border)` de respaldo)
- `--color-warning-soft`: `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:270` (con respaldo)
- `--color-text-secondary`: `app/(app)/admin/backups/backup-settings-form.tsx:129`
- `--color-focus-ring`: `app/(app)/admin/backups/backup-settings-form.tsx:147`; `…/backup-destinations-form.tsx:96`
- `--color-bg-subtle`: `app/(app)/soporte/[id]/page.tsx:88`
- `--color-primary-shade`: `app/(app)/admin/plantillas/template-list.tsx:200`
- `--color-neutral-100`: `app/global-error.tsx:22`
- `--shadow-modal`: `app/(app)/admin/folios/sequence-list.tsx:143`
- Clase sin token: `stroke-muted` en `app/(app)/combustibles/fuel-charts.tsx:57`, `:101`
Evidencia: [ejecución] (1) `/compras?factura=pendiente` como `admin` 1440×900: el chip activo «17 Facturación pendiente» tiene `color: lab(5.25 …)` (= el texto heredado, casi negro) sobre `background-color: lab(33.4 -34 8.9)` (#005c3f): contraste calculado 2,32:1 (AA exige 4,5:1). Captura: `qa/reports/uiux-2026-12-03/SCN-07-header-signals-active-desktop.png`. (2) `/prevencion/faenas/faLSIoq49ZGIcNokdzZ6s`: las 4 celdas de datos clave miden `background-color: rgba(0, 0, 0, 0)` dentro de `bg-[var(--color-border)] gap-px`, así que toda la franja se pinta como una losa gris en vez de cuatro celdas blancas con línea fina: `qa/reports/uiux-2026-12-03/SCN-07-surface-1-faena-desktop.png`. Comando de reproducción: extraer todos los `var(--color-*)` usados (`rg -o 'var\((--color-[a-z0-9-]+)'`) y restarle los `--color-*:` de `app/globals.css`.
Impacto: el chip de filtro activo de ~8 bandejas (el que dice «Quitar filtro») es casi ilegible para quien acaba de aplicarlo; 7 fichas de Prevención muestran sus datos clave como una losa gris sin separaciones; el hover de filas de Suplencias y Campañas no existe; el borde de advertencia de Suplencias cae a `currentColor`; los campos de Backups pierden su estado de foco; el botón «Guardar» de Plantillas pierde su hover.
Corrección: (1) `header-signals.tsx:70` → `text-white` (o `<Button variant="primary">` como pide la regla 8); (2) sustituir `--color-surface-1` por `--color-surface` (celdas blancas) o declarar el token en `@theme`; `surface-hover`/`surface-muted`/`bg-subtle`/`neutral-100`/`primary-shade` → `--color-surface-2`/`--color-surface-3`/`--color-primary-strong`; `warning-border`/`warning-soft` → `--color-warning-line`/`--color-warning-tint`; `text-secondary` → `--color-text-muted`; `focus-ring` → `--color-primary`; `--shadow-modal` → `--shadow-lg`; `stroke-muted` → `[&_line]:stroke-[var(--color-border)]`; (3) test que falle cuando un `var(--color-…)`/`--shadow-…` usado no esté definido (como `design-tokens-contrast.test.ts` para los pares): hoy el escaneo da 12 + 1, cualquiera nuevo debe romper el CI.
Novedad: Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-30 línea 398, sólo `--color-surface-1` en Inspecciones, «sigue vigente» y ampliado a 17 usos); el resto Nuevo

### SCN-09 — Íconos y texto de estado con `--color-warning` base (2,5:1) en vez de `-ink`
Severidad: Medium
Regla: app/AGENTS.md regla 8 («Color de texto: siempre tokens `-ink`»); WCAG 2.2 1.4.3 / 1.4.11
Rutas: `/admin/productos` (lista y familias EPP), `/admin/productos/familias`, `/admin/usuarios` (invitaciones), `/prevencion/epp-preventivo`, `/prevencion/[id]` (checklist de evaluación)
Archivo: `app/(app)/admin/productos/familias/epp-family-list.tsx:207` (texto) y `:245`; `app/(app)/admin/productos/product-list.tsx:233`, `:236`, `:315`, `:318`; `app/(app)/admin/usuarios/user-invite-form-pending.tsx:48`; `app/(app)/prevencion/epp-preventivo/coverage-data-health.tsx:27`; `app/(app)/prevencion/[id]/checklist-section.tsx:39` (texto «Pendiente de respuesta»)
Evidencia: [sólo estático; contraste calculado] `--color-warning` ≈ #d49824: 2,53:1 sobre blanco y 2,31:1 sobre `--color-warning-tint`.
```
epp-family-list.tsx:207  <li key={warning} className="flex items-start gap-1.5 text-xs text-(--color-warning)">
checklist-section.tsx:39  answered ? "text-text-subtle" : "text-(--color-warning)"
product-list.tsx:233     <Warning size={14} weight="fill" className="text-warning" alt={warningsFor(p).join(" · ")} />
```
Impacto: las advertencias de un producto/familia EPP y el «Pendiente de respuesta» de cada ítem del checklist son texto de 12 px que no alcanza contraste; los íconos de advertencia comunican estado y quedan bajo 3:1.
Corrección: `text-(--color-warning-ink)` en los dos textos y en los íconos (`text-warning-ink`); añadir al test `ui-primitives-no-literal-colors` una búsqueda de `text-(warning|signal|accent)` sin `-ink` (hoy 9 coincidencias, el barrido de 2026-08-05 debía dejarlo en 0).
Novedad: Nuevo

### SCN-10 — Paleta Tailwind por defecto, `bg-white` y variantes `dark:` en pantallas de la app
Severidad: Low
Regla: DESIGN.md §Navegación («Sin paleta `slate-*` ni colores literales»); regla 8 de app/AGENTS.md; DESIGN.md §Dirección visual («no hay dark mode»)
Rutas: `/admin/inventario-faena`, `/admin/inventario-faena/[id]`, `/admin/contenedores/[id]`, `/modulo-inactivo`, `/combustibles` (diálogo de importación), rutas públicas `/tae` y `/ppa` (pantalla «no disponible»)
Archivo: `app/(app)/admin/inventario-faena/inventory-list.tsx:96` (incluye `hover:border-slate-300`), `:177`, `:196`; `app/(app)/admin/inventario-faena/[id]/page.tsx:140`, `:193`, `:241`; `app/(app)/admin/contenedores/[id]/page.tsx:48`, `:80`; `app/(app)/modulo-inactivo/page.tsx:18`; `app/(app)/combustibles/import-fuel-modal-upload.tsx:68` (`bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`); `app/(public)/tae/layout.tsx:18-20`; `app/(public)/ppa/layout.tsx:30-32`
Evidencia: [sólo estático] 20 clases de paleta por defecto (`rg '\b(bg|text|border)-(slate|gray|red|amber|blue|emerald|rose…)-\d{2,3}\b'`); `border-slate-200/70 bg-white shadow-xs` aparece en 9 superficies de `(app)`. Origen: `app/AGENTS.md:132` prescribe literalmente «`bg-[#f8fafc]` … `bg-white border border-slate-200/70 rounded-2xl p-6 shadow-xs`», contradiciendo a DESIGN.md y a `components/__tests__/ui-primitives-no-literal-colors.test.ts`.
Impacto: esas pantallas no siguen el borde/superficie del resto (`--color-border`, `--color-surface`) y las clases `dark:` no hacen nada (no hay dark mode); la guía interna manda copiar el literal.
Corrección: reemplazar por `<Card>` (o `border-[var(--color-border)] bg-[var(--color-surface)]`), quitar las variantes `dark:`, y corregir la frase de `app/AGENTS.md:132` para que cite `Card`/tokens (si no, el próximo agente la repite).
Novedad: Nuevo

### SCN-11 — Colores literales en `lib/prevention/file-icon.ts` (30 `oklch(...)`) y en el mapa GPS
Severidad: Low
Regla: DESIGN.md §Reglas de uso («Nunca hardcodear `oklch()` en componentes»); DESIGN.md §Gráficos («No hay hex»)
Rutas: `/prevencion/documentacion` (vista de lista, cuadrícula, papelera), `/flota/monitoreo`
Archivo: `lib/prevention/file-icon.ts:38-204` (30 literales; consumido por `components/prevention/document-tile.tsx:112`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:60`, `app/(app)/prevencion/documentacion/papelera/papelera-view.tsx:166`); `app/(app)/flota/monitoreo/fleet-gps-map.tsx:27-30`, `:167`, `:173` (hex `#005c3f`, `#475569`, `#64748b`, `#ffffff`)
Evidencia: [sólo estático]
```
file-icon.ts:38  return { Icon: FilePdf, label: "PDF", color: "oklch(0.55 0.18 27)" }
file-icon.ts:71  return { Icon: FileTs,  label: "TypeScript", color: "oklch(0.55 0.13 240)" }
fleet-gps-map.tsx:28  const POINT_OFF = "#475569"
```
Impacto: un arcoíris de íconos por tipo de archivo (incluidos TypeScript/CSS/JS que un documento de prevención nunca es) fuera de la paleta; los colores del mapa (MapLibre pide literales) no pasan por `lib/chart-palette.ts`.
Corrección: `file-icon.ts` devuelve token (`var(--color-danger)`, `var(--color-info)`, `var(--color-text-muted)`…) con 4 familias (documento, hoja, imagen, otro); el mapa lee los tokens con `getComputedStyle` una vez al montar.
Novedad: Nuevo

### SCN-12 — Superficies tipo tarjeta escritas a mano (137) en vez de `Card`; tres convenciones de borde/sombra
Severidad: Low
Regla: Reuse Before Creating; components/AGENTS.md (capa correcta); DESIGN.md §Radios y sombras (radios anidados)
Rutas: transversal, concentrado en `/prevencion/*` (incidentes, cgrd, pdtp, capacitación), `/ti/*`, `/admin/inventario-faena`
Archivo: lista completa en `/tmp/claude-1000/s/959155867736/scratchpad/scn/handcards-ast.txt` (comando `node handcard.mjs`); ejemplos: `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:186`, `:217`, `:268`, `:315`, `:364`, `:404` (`rounded-xl border … bg-[var(--color-surface)] p-4`); `app/(app)/ti/accesos/access-matrix.tsx:105`, `…/access-systems-panel.tsx:102`, `…/checklists-panel.tsx:172`, `…/inactive-access-review.tsx:46` (`rounded-2xl … shadow-xs`); `app/(app)/prevencion/pdtp/page.tsx:276`, `:312`, `:333`, `:358`; `components/prevention/pdtp-scheduled-activity-panel.tsx:172`, `:183`
Evidencia: [sólo estático] 137 `className` con (`rounded-xl|2xl` + `border` + `bg-surface|white`) fuera de `components/ui/card.tsx`; por etiqueta: `<section>` 63, `<div>` 37, `<details>` 10, `<article>` 8, `<Link>` 5. Conviven `Card` (borde, sin sombra, `rounded-2xl`), `Card variant="feature"` (`rounded-xl` + sombra) y la versión a mano (`rounded-xl|2xl` + `shadow-xs`, con radios 12 y 20 px mezclados).
Impacto: el radio y la sombra de una misma «tarjeta» cambian entre módulos (12 vs 20 px, con/sin sombra); cualquier ajuste del sistema exige tocar ~137 sitios.
Corrección: `Card` (y `CardHeader/CardContent`) en los 137; si hace falta la sombra de `app/AGENTS.md` regla 7, expresarla como `variant="floating"` de `Card` y no en cada pantalla.
Novedad: Nuevo

---

## Escaneo 4 — Primitivos reimplementados

### SCN-13 — `RowActions` (`components/ui/row-actions.tsx`) y `ErrorState` están en las reglas pero no existen; hay ≥ 10 menús de fila armados a mano
Severidad: Medium
Regla: TB4; components/AGENTS.md (primitivo único); DESIGN.md §Estados de UI
Rutas: `/entregas`, `/bodega` (menú de fila de stock), `/ti/asignaciones`, `/ti/mantenciones`, `/prevencion/capacitacion`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`, `/facturacion/cobranza`, `/combustibles/fuentes`, `/admin/*` (catálogos con `CatalogRowActions`)
Archivo: la regla está en `app/(app)/AGENTS.md:195-199` y `:245`, `components/AGENTS.md:33-34`, `DESIGN.md:478` y `:935` (`<ErrorState>`); no existe `components/ui/row-actions.tsx` ni `components/ui/error-state.tsx` (`ls`). Implementaciones locales: `app/(app)/entregas/deliveries-table.tsx:4`, `app/(app)/bodega/stock-row-menu.tsx:4`, `app/(app)/ti/asignaciones/assignments-table.tsx:5`, `app/(app)/ti/mantenciones/maintenance-table.tsx:161` (función local `RowActions`), `app/(app)/combustibles/fuentes/imported-files-table.tsx:93` (otra `RowActions` local), `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:12`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:3`, `…/documentacion-view-folder-row.tsx:4`, `app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:3`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:5`, `components/admin/catalog-row-actions.tsx`
Evidencia: [sólo estático]
```
$ ls components/ui/row-actions.tsx components/ui/error-state.tsx → No existe el fichero
rg '<RowActions' → 4 usos, ambos de funciones locales homónimas (ti/mantenciones, combustibles/fuentes)
```
Impacto: la regla TB4 («`aria-label="Acciones de <identidad>"`, Eliminar último en `text-danger` con confirmación») no tiene primitivo que la haga cumplir, de modo que cada tabla decide su orden, su rótulo accesible y si confirma; quien siga la guía busca un archivo que no existe y crea otro menú local. `ErrorState` tampoco existe: el patrón real es `EmptyState tone="danger"` (`app/(app)/error.tsx:25-31`).
Corrección: crear `components/ui/row-actions.tsx` (DropdownMenu + `DotsThree`, props `label` = identidad, `items[]` con `destructive` y `onSelect`/`href`, `Eliminar` forzado al final con `ConfirmDialog`) y migrar las 10 filas; corregir DESIGN.md:478/935 para que digan `EmptyState tone="danger"`.
Novedad: Nuevo

### SCN-14 — `Field` reimplementado cinco veces (Facturación y Admin) y ≥ 50 `<label>` sueltos
Severidad: Medium
Regla: AGENTS.md §Form standards («ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers»); Reuse Before Creating
Rutas: `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/facturas/[id]`, `/facturacion/sincronizacion`, `/admin/flota-catalogos/estanques-combustible`, `/perfil`, `/admin/folios`, `/compras/[id]`, `/combustibles/fuentes`, `/prevencion/pdtp/[programId]/editar`
Archivo: `app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-389`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-306`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-334` (tres copias idénticas de `function Field({label,hint,required,children})`), `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290`, `app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:109`; `<label>` sueltos: `app/(app)/perfil/password-change-form.tsx:24`, `:40`, `:57`; `app/(app)/facturacion/sincronizacion/sync-controls.tsx:161`, `:172`, `:186`; `app/(app)/facturacion/propuestas/proposal-actions.tsx:157`, `:200`; `app/(app)/admin/folios/sequence-list.tsx:165`, `:177`; `app/(app)/compras/[id]/oc-actions.tsx:140`, `:206`; `app/(app)/prevencion/pdtp/[programId]/editar/apply-preset-dialog.tsx:100`, `:111`, `:125`, `:134`, `:431`, `:445`
Evidencia: [sólo estático]
```
proposal-dialog.tsx:371  function Field({ label, hint, required, children }: {…}) {
proposal-dialog.tsx:380    <label className="block"><span className="mb-0.5 block text-xs font-medium …">{label}{required && …
```
Las 5 copias envuelven el control en `<label>` sin `aria-describedby` ni `role="alert"` para errores, con rótulo `text-xs` (el `Field` oficial usa `text-sm`). `rg '<label\b'`: 113 (fuera de `components/ui`, ≈ 54 con clases de rótulo a mano).
Impacto: formularios de Facturación (cobranza, propuestas, contratos) que no anuncian errores de campo al lector de pantalla y no comparten tipografía de rótulo con el resto; un error de validación del servidor no se asocia al campo.
Corrección: reemplazar las 5 funciones locales por `import { Field } from "@/components/ui/field"` (mismas props `label/hint/required`; `htmlFor` o control único), y cada `<label>`+`<Input>` por `Field`; la regla `no-restricted-imports` ya prohíbe `form-kit`: añadir una `no-restricted-syntax` sobre `FunctionDeclaration[id.name=/^(Field|FormField)$/]` fuera de `components/ui/field.tsx`.
Novedad: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `copec-sync-status.tsx`, `vehicle-form.tsx`, `tae-import-report-form.tsx`, `transfer-equipment-list.tsx`; «sigue vigente»); las 5 copias de `Field` y el resto Nuevo

### SCN-15 — 43 tablas montadas en un `div overflow-x-auto rounded-lg border` a mano en vez de `TableRoot`/`DataTable`
Severidad: Medium
Regla: DESIGN.md §Table («`TableRoot` es la superficie, radio `2xl`»); components/AGENTS.md (`framed={false}`); TB6
Rutas: 36 en `/prevencion/*` (permisos, emergencias, cphs, higiene, indicadores, capa, privacidad…), 4 en `/admin/*`, 2 en `/combustibles`, 1 en `/bodega/trazabilidad/trabajador/[workerId]`
Archivo: `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:169`, `:200`, `:231`, `:276`, `:323`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:292`, `:334`, `:388`, `:426`; `app/(app)/prevencion/cphs/committee-list.tsx:136`, `:187`, `:235`; `app/(app)/prevencion/higiene/hygiene-dashboard.tsx:182`, `:239`, `:286`; `app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:142`, `:155`, `:159`; `app/(app)/prevencion/capa/capa-list.tsx:205`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:33`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/admin/inventario-faena/inventory-list.tsx:177`, `:196`; `app/(app)/combustibles/import-fuel-modal-preview.tsx:204`; `app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:199`; (lista de 43 con `node tablewrap.mjs`)
Evidencia: [sólo estático]
```
capa-list.tsx:205  <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>…
```
Impacto: el radio de la tabla es 8 px (`rounded-lg`) en lugar del 20 px de `TableRoot`; sin `scrollHint`, sin `stickyHeader` y, en `admin/flota-catalogos/*`, con bordes cuadrados (sin radio); dentro de una `Card` producen el marco doble que `framed={false}` evita. En Prevención hay tablas con dos radios distintos en la misma pantalla.
Corrección: `<TableRoot>` (o `framed={false}` cuando ya hay superficie) en vez del `div` a mano; si la tabla necesita más de 5 columnas añadir `scrollHint`. Con `TableRoot` pasan a heredar la pista de scroll y la cabecera pegajosa.
Novedad: Nuevo

### SCN-16 — `<table>` crudo (13 fuera de las matrices de gráfico) y tablas de «Ver datos» duplicadas
Severidad: Low
Regla: DESIGN.md §Table; Reuse Before Creating
Rutas: `/ti/apps/[appId]`, `/ti/integraciones`, `/prevencion/documentacion/[id]`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles/cargas/[origen]/[id]/historial`, `/prevencion/pdtp/[programId]/habilitacion`, `/analitica`, `/ti`
Archivo: `app/(app)/ti/apps/[appId]/page.tsx:248`, `:329`, `:383`, `:411`; `app/(app)/ti/integraciones/page.tsx:127`; `app/(app)/prevencion/documentacion/[id]/riohs-rollout-card.tsx:111`; `app/(app)/prevencion/incidentes/[id]/re20/conflict-dialog.tsx:183`; `app/(app)/prevencion/incidentes/[id]/re20/stages/difusion/one-page-preview.tsx:39`; `app/(app)/combustibles/cargas/[origen]/[id]/historial/page.tsx:71`; `app/(app)/prevencion/pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx:260`; `app/(app)/analitica/lead-time-slowest.tsx:42` y `app/(app)/ti/ti-charts-inner.tsx:56` (copias de `components/charts/chart-data-table.tsx:57`)
Evidencia: [sólo estático] 22 `<table` totales; 9 son matrices semánticas de gráficos (`compliance-calendar`, `risk-matrix`, `work-matrix`, `schedule-matrix`, `access-matrix`) y quedan fuera.
Impacto: sin `th-type`, sin hover de fila y sin `caption`/`TableRoot`; `/ti/apps/[appId]` tiene 4 tablas con estilos propios.
Corrección: `Table`/`TableRoot` (o `ChartDataTable` para las dos alternativas textuales).
Novedad: Nuevo

### SCN-17 — 103 archivos con `<Table>` directo sin vista móvil (TB6) y 5 `DataTable` sin `renderMobileCard`
Severidad: Medium
Regla: TB6, DESIGN.md §Guía para contribuir 8 («`renderMobileCard` en tablas con `DataTable`»)
Rutas: por módulo (archivos con `<Table>` sin `DataTable` ni `md:hidden`/`ResponsiveDataList`): `/prevencion/*` 41, `/combustibles/*` 24, `/admin/*` 13, `/facturacion/*` 7, `/flota/*` 4, `components/mantencion/jefatura` 3, `/compras/*` 3, `/seguimiento/*` 2, 1 en `/soporte`, `/recepcion`, `/control-operacional`, `/bodega`, `/analitica`; `DataTable` sin tarjeta: `/ti` (`ti-charts-inner.tsx` ×2), `/prevencion/miper` (importar y factores), `/admin/talana`
Archivo: lista completa en `/tmp/claude-1000/s/959155867736/scratchpad/scn/table-nomobile.txt` (`node` en esta sesión); `DataTable` sin `renderMobileCard`: `app/(app)/ti/ti-charts-inner.tsx:106`, `:150`; `app/(app)/prevencion/miper/import-dialog.tsx:317`; `app/(app)/admin/talana/talana-view.tsx:360`; `app/(app)/prevencion/miper/factores/risk-factors-admin.tsx:48`
Evidencia: [sólo estático; pendiente de contrastar con las filas móviles de `crawl.ndjson` — ver SCN-3x] Heurística: el archivo importa `<Table`/`<TableRoot` y no contiene `DataTable`, `ResponsiveDataList`, `renderMobileCard`, `md:hidden|sm:hidden|lg:hidden`. `DataTable`: 75 usos, 70 con `renderMobileCard`.
Impacto: en el teléfono esas tablas se leen con scroll horizontal (`TableRoot overflow-x-auto`), no como tarjeta con identidad + señal + dos datos; en Prevención y Combustibles (uso en faena) es la unidad principal.
Corrección: `DataTable`+`renderMobileCard` o `ResponsiveDataList` en las listas principales de cada módulo (las tablas anidadas en fichas pueden quedarse con scroll, pero con `TableRoot scrollHint`).
Novedad: Nuevo

### SCN-18 — Botones primarios y chips de selección armados a mano en vez de `Button` / `SegmentedControl`
Severidad: Low
Regla: DESIGN.md §Button; app/AGENTS.md regla 8 («Botones primarios: usa `<Button variant="primary">`»); components/AGENTS.md
Rutas: `/bodega`, `/admin/plantillas`, `/admin/backups`, `/admin/folios`, `/prevencion/privacidad/auditoria`, `/ti/tickets`, `/ti/garantias`
Archivo: `app/(app)/bodega/bodega-sections.tsx:83`, `:96` (`<Link>` con `bg-[var(--color-primary)] … text-[13px] … text-white`); `app/(app)/admin/plantillas/template-list.tsx:200`; `app/(app)/admin/backups/backup-settings-form.tsx:156`; `app/(app)/admin/folios/sequence-list.tsx:213`; `app/(app)/prevencion/privacidad/auditoria/page.tsx:40`; pills: `app/(app)/ti/tickets/status-pills.tsx:63`, `app/(app)/ti/garantias/warranty-filters.tsx:55`
Evidencia: [sólo estático] 
```
status-pills.tsx:63  className={`inline-flex min-h-11 items-center rounded-full px-3 py-1 text-xs font-semibold … ${active ? "bg-[var(--color-primary)] text-white" : "bg-[var(--color-surface-2)] …"}`}
```
`SegmentedControl` ya acepta ítems con `href`/`scroll={false}` (`components/ui/segmented-control.tsx`).
Impacto: cinco botones con alto, radio y estados propios (`template-list.tsx:200` además usa el hover inexistente `--color-primary-shade`, SCN-08); los dos filtros de TI duplican el patrón de pestañas por estado de la plataforma.
Corrección: `<Button asChild variant="primary" size="sm"><Link …/></Button>` y `SegmentedControl items={[{label,count,href}]}`.
Novedad: Nuevo

### SCN-19 — Insignias de estado armadas a mano (`<span class="rounded-full bg-…-tint text-…-ink">`) en vez de `Badge`/`StateBadge`
Severidad: Low
Regla: DESIGN.md §Badge («un solo tratamiento tipográfico para todas las variantes»); `no-raw-badge-variant-map` (sólo mira `<Badge variant>`)
Rutas: `/compras` (lista), `/solicitudes/nueva` y edición (editor de ítems), `/seguimiento/[itemId]`, `/seguimiento`, `/admin/usuarios`, `/admin/productos`, `/prevencion/ppa/[id]`
Archivo: `app/(app)/compras/oc-list-rows.tsx:30`, `:33`, `:36`, `:172`; `app/(app)/solicitudes/item-editor.tsx:194`, `:270`; `app/(app)/solicitudes/request-form.tsx:277`; `app/(app)/seguimiento/[itemId]/trazabilidad-item-tables.tsx:364`, `:401`; `components/states/request-progress-panel.tsx:37`; `app/(app)/admin/usuarios/permission-section.tsx:45`; `app/(app)/admin/productos/epp-variant-preview.tsx:24`; `app/(app)/prevencion/ppa/[id]/revoke-token-button.tsx:19`
Evidencia: [sólo estático]
```
oc-list-rows.tsx:30  <span className="inline-flex items-center rounded-full bg-warning-tint px-2 py-0.5 text-xs font-medium text-warning-ink">Factura pendiente de conciliar</span>
oc-list-rows.tsx:172 <span className="… bg-signal-tint … text-signal-ink">Sin factura</span>
```
Impacto: la bandeja de Compras muestra «Sin factura», «Factura pendiente de conciliar», «Facturación parcial» y «Recepción pendiente» con pills propios (mismo tono que `Badge` hoy, pero ajustes de `Badge` —tamaño, punto, tono— no los alcanzan); el enlace entre estado y color lo decide cada archivo.
Corrección: `<Badge variant="warning|info|signal|neutral">` (o `StateBadge`); un `no-restricted-syntax` sobre `bg-*-tint`+`text-*-ink` en `span` fuera de `components/ui/badge.tsx`.
Novedad: Nuevo

### SCN-20 — Enlaces de descarga de Excel armados a mano (`<a download>` y Blob) con rótulos distintos
Severidad: Low
Regla: DESIGN.md §Exportar («No se arman enlaces de descarga a mano»; rótulo «Exportar Excel», ícono `EXPORT_ICON`, variante `secondary`); AGENTS.md §Export Pattern
Rutas: `/prevencion/epp-preventivo`, `/prevencion/documentacion/regularizacion`, `/prevencion/pdtp/[programId]/cierres` y `/cierres/[closureId]`, `/prevencion/miper/[id]`, `/combustibles/importar` (errores de importación)
Archivo: `app/(app)/prevencion/epp-preventivo/page.tsx:61` («Exportar cobertura Excel», `variant="secondary"`); `app/(app)/prevencion/documentacion/regularizacion/page.tsx:43` («Exportar hallazgos Excel», botón primario); `app/(app)/prevencion/pdtp/[programId]/cierres/[closureId]/page.tsx:76-80` («Descargar el Excel del cierre»); `app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:162`; `app/(app)/prevencion/miper/[id]/history-panel.tsx:59` («Descargar Excel», enlace subrayado); `app/(app)/prevencion/miper/[id]/workflow-bar.tsx:72`; `lib/combustibles/wizard-helpers.tsx:23-30` (Blob + `createObjectURL` + `link.click()`, sin `catch`)
Evidencia: [sólo estático] Exportación CSV: 0 (`rg -i 'text/csv|\.csv\b|toCsv'` sin coincidencias de exportación). 6 `<a href="/api/…/export" download>` y 1 descarga por Blob frente a 21 usos de `ExportLink`.
Impacto: la misma acción lleva 6 rótulos distintos y botón primario vs secundario según módulo; la descarga por Blob no muestra error si `writeBuffer` falla.
Corrección: `ExportLink href=… label=…` (el componente ya acepta calificativo) en los 6 sitios y `ExportButton` + acción de servidor para el Excel de errores de importación.
Novedad: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `wizard-helpers.tsx:22-29`, «sigue vigente»); los 6 enlaces Nuevo

### SCN-21 — Estados vacíos escritos a mano (≈ 90) en vez de `EmptyState` (A4)
Severidad: Low
Regla: A4 (qué significa + qué hacer + CTA real; `EmptyState`)
Rutas: transversal; los que son la pantalla entera: `/admin/flota-catalogos/estanques-combustible`, `/admin/flota-catalogos/tipos-equipo`, `/admin/flota-catalogos/productos-combustible`, `/combustibles/pagos/estados`, `/prevencion/pdtp`, `/combustibles/consumo/motor-en-vacio`
Archivo: `app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:67`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:35`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/combustibles/pagos/estados/page.tsx:126`; `app/(app)/prevencion/pdtp/page.tsx:333`, `:359`; `app/(app)/combustibles/consumo/motor-en-vacio/page.tsx:122`, `…/top-equipment-table.tsx:16`, `…/equipment-month-table.tsx:30`; `app/(app)/prevencion/cgrd/cgrd-workbench.tsx:244`, `:338`, `:370`, `:411`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:331`, `:385`, `:423`; `app/(app)/facturacion/sincronizacion/page.tsx:219`, `:322`; `app/(app)/ti/accesos/checklists-panel.tsx:193` (lista de 91 con el comando de abajo)
Evidencia: [sólo estático] `rg -n '<(p|div|td|li|span|TableCell)\b[^>]*>\s*(No hay|No se …|Sin resultados|Aún no|Todavía no|Sin …)'` → 91 coincidencias; `EmptyState` se usa 318 veces. Muchas son microcopias dentro de una ficha («Sin mediciones registradas»), pero 6 son la pantalla principal sin CTA.
```
storage-catalog.tsx:67  {rows.length === 0 && <p className="border border-dashed … p-8 text-sm …">Aún no hay estanques. Crea el primero para habilitar recepciones y entregas desde estanque.</p>}
```
Impacto: en las 6 pantallas sin lista el texto es un párrafo con borde discontinuo sin botón (el CTA «Crear el primero» está en otra parte de la página).
Corrección: `EmptyState compact` con `action` en las pantallas-lista; mantener la microcopia de ficha como texto `text-subtle`.
Novedad: Nuevo

### SCN-22 — Spinners propios y no `loading` de `Button`
Severidad: Low
Regla: DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»)
Rutas: `/compras/[id]` (facturas), `/combustibles/consumo` (filtros), `/bodega` (movimiento), `/tae` (pública), `/combustibles/cargas/registrar`
Archivo: `app/(app)/compras/[id]/invoices-section.tsx:894` (`animate-spin … border-t-transparent`), `app/(app)/combustibles/consumption-filters.tsx:130` (`SpinnerGap`), `app/(app)/bodega/movement-sheet.tsx:315` (`Spinner`), `app/(public)/tae/tae-form.tsx:161`, `app/(public)/tae/access/[accessToken]/access-activation.tsx:136`, `components/combustibles/field-load/field-load-wizard.tsx:336`
Evidencia: [sólo estático] `rg 'animate-spin'` → 17 usos; 3 son hijos de `Button` loading o íconos de refresco (aceptables).
Impacto: tres formas de spinner (`CircleNotch`, `SpinnerGap`, `Spinner`) y un `span` con borde; no heredan `aria-busy` ni el tamaño de `Button`.
Corrección: `<Button loading={pending}>` en los 3 botones, y un único `Spinner` en `components/ui` para los centrados.
Novedad: Nuevo

### SCN-23 — Dos modales armados a mano (`fixed inset-0`) sin `role="dialog"`, foco atrapado ni Escape
Severidad: Medium
Regla: Checklist «keyboard accessibility and visible focus»; WCAG 2.2 2.1.2/2.4.3/4.1.2; DESIGN.md §Dialog/Sheet
Rutas: `/combustibles/cargas/[origen]/[id]` (ampliar foto de evidencia), `/admin/folios` (Corregir folio)
Archivo: `components/combustibles/load-detail/evidence-thumbnail.tsx:47-72`; `app/(app)/admin/folios/sequence-list.tsx:138-175` (también `:143` con `--shadow-modal` inexistente)
Evidencia: [ejecución para `/admin/folios`, ver `qa/reports/uiux-2026-12-03/ADM-folios-modal-casero-desktop.png`; sólo estático para la evidencia de combustibles]
```
evidence-thumbnail.tsx:47  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setOpen(false)}>
sequence-list.tsx:139-141  <div aria-hidden={!sheetOpen} className={`fixed inset-0 z-50 … ${sheetOpen ? "" : "pointer-events-none opacity-0"} transition-opacity`}>
```
`rg 'role="(dialog|alertdialog)"'` fuera de Radix: 1 sólo (`indicator-denominator-dialog.tsx:227`, una barra, no modal).
Impacto: la foto ampliada y el diálogo de folio no atrapan el foco, no cierran con Escape ni devuelven el foco al disparador; en `sequence-list.tsx` el contenedor cerrado queda `aria-hidden` con inputs enfocables dentro (`aria-hidden` sobre elementos enfocables). El visor usa `bg-black/80` literal.
Corrección: `Dialog`/`DialogContent` de `components/ui/dialog.tsx` en ambos (visor: `Dialog` con `DialogContent className="max-w-[90vw]"`); `/admin/folios` ya usa `Sheet` en otras pantallas del módulo.
Novedad: Nuevo (el de folios también lo ve ADM)

### SCN-33 — Tabla enmarcada dentro de un `<details>` con borde (marco doble)
Severidad: Low
Regla: DESIGN.md §Table («`framed={false}`»); DESIGN.md §Radios anidados
Rutas: `/flota/monitoreo` (dispositivos GPS sin vincular)
Archivo: `app/(app)/flota/monitoreo/gps-device-links.tsx:178` (TableRoot sin `framed={false}` dentro del `<details … rounded-[var(--radius)] border … px-3 py-2>`)
Evidencia: [sólo estático] Escaneo AST de `DataTable|TableRoot` dentro de `Card|Section|details|DashboardPanel`: 1 caso real (los otros 7 candidatos usan un `Section` sin marco, falsos positivos). `className="rounded-none border-0"` sobre tablas: 0 en el repo.
Impacto: dos bordes concéntricos con radios 8 y 20 px.
Corrección: `framed={false}` en esa `TableRoot`.
Novedad: Nuevo

---

## Escaneo 5 — Layout y páginas

### SCN-28 — `/admin/contenedores`: dos buscadores (TopBar y propio) y el de la barra no filtra nada
Severidad: Medium
Regla: app/AGENTS.md regla 1 («NEVER add a standalone search input… the TopBar already provides one») y «Routes that own their search»
Rutas: `/admin/contenedores`
Archivo: `app/(app)/admin/contenedores/container-list.tsx:77-83` (input propio «Filtrar por código o ubicación…», sin `useSafeShellHeader`); `components/layout/top-bar.tsx:58` (`ROUTES_WITH_OWN_SEARCH` no incluye `/admin/contenedores`)
Evidencia: [ejecución] `crawl.ndjson` admin/desktop `/admin/contenedores`: `topbarSearch: true` y `searchInMain: [{placeholder: "Filtrar por código o ubicación…", aria: "Filtrar contenedores"}]` (ver también `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`). El resto de rutas con búsqueda propia (`/admin/taxonomia-sst`, `/aprobaciones`, `/bodega/*`, `/combustibles/*`) tienen `topbarSearch: false`.
Impacto: dos cajas «Filtrar…» en pantalla; la de la cabecera promete filtrar la página y no hace nada (la lista no lee `searchQuery`).
Corrección: o se añade `/admin/contenedores` a `ROUTES_WITH_OWN_SEARCH`, o (mejor, A2) se elimina el input propio y la lista usa `searchQuery` de `useSafeShellHeader()` (`DataTable` ya lo hace solo).
Novedad: Nuevo (también lo ve ADM)

### SCN-29 — Botón «Nuevo tipo» como barra de herramientas inline sobre la tabla
Severidad: Low
Regla: app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`)
Rutas: `/admin/flota-catalogos/tipos-equipo`
Archivo: `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31` (`<div className="mb-3 flex justify-end"><Button size="sm" onClick={create}>Nuevo tipo`); la página (`…/tipos-equipo/page.tsx:34`) pasa `PageHeader` sin `actions`
Evidencia: [sólo estático] Escaneo AST de botones «Nuevo/Crear/Agregar/Importar/Exportar» fuera de `PageHeader actions` y de diálogos: el resto son disparadores de `Sheet/Dialog` ubicados en `*-actions.tsx` que la página inyecta en `actions`.
Impacto: la creación de un tipo de equipo se hace desde una fila suelta que se va con el scroll; las otras 3 páginas de `flota-catalogos` sí usan el encabezado.
Corrección: mover el botón a `PageHeader actions` (elevando el estado `open` al componente que renderiza `PageHeader`, que aquí ya lo contiene).
Novedad: Nuevo

Resultados limpios del escaneo 5 (sin hallazgo): de 291 `page.tsx` de `app/(app)`, 53 son sólo `redirect()/notFound()`; las 238 restantes llegan a `PageHeader` y a `PageContainer` (directo o por un componente importado, profundidad ≤ 3): 0 sin cabecera, 0 sin contenedor. `<main>` anidado: 0. Wrapper con `p-*`/`py-*` alrededor de `PageContainer`: 0. `<h1>` propio: sólo `/forbidden`, `/compras/[id]` (OC eliminada) y `NotFoundPanel` (pantallas de estado, documentado en `forbidden/page.tsx:12-17`). Ancho de `PageContainer`: `workbench` 50, `form` 34, `wide` 19.

---

## Escaneo 6 — Navegación y scroll

### SCN-30 — Filtros que no usan `router.replace(url, {scroll:false})`: PPA (replace sin `scroll:false`) y Pendientes (paginación con `push`)
Severidad: Low
Regla: app/AGENTS.md «Navigation and scroll preservation pattern» §1
Rutas: `/prevencion/ppa`, `/pendientes`
Archivo: `app/(app)/prevencion/ppa/ppa-list.tsx:121` (`router.replace(buildPpaListHref(filterState, page))` sin opciones; además dispara `listPpaAction` en paralelo, `:122-130`); `app/(app)/pendientes/work-queue-workbench.tsx:99-106` (`router.push(…, { scroll: false })` en «Siguiente página»)
Evidencia: [sólo estático] 108 `router.replace(` en el repo; 8 sin `scroll:false`, de los cuales 6 son navegaciones tras una acción (correctas) y 1 es `useUrlFilters`, que lo pasa desde su parámetro `scroll = false` por defecto (`lib/hooks/use-url-filters.ts:13`). `<Link>` de paginación sin `scroll={false}`: 0; `router.push` con query en filtros: 1 (`pendientes`).
Impacto: en `/prevencion/ppa` cada cambio de filtro devuelve el scroll al inicio y pide los datos dos veces; en `/pendientes` cada página de la cola agrega una entrada de historial (Atrás recorre la paginación en vez de volver a la pantalla anterior).
Corrección: `router.replace(url, { scroll: false })` en los dos y, en PPA, que la URL sea la fuente (el `listPpaAction` redundante se elimina).
Novedad: Nuevo

---

## Escaneo 7 — Acciones y feedback

### SCN-24 — Acciones destructivas o irreversibles de un solo clic, sin `ConfirmDialog`
Severidad: Medium
Regla: Checklist «destructive-action confirmation»; TB4 («Eliminar … pide confirmación `ConfirmDialog`»)
Rutas: `/admin/notificaciones`, `/admin/usuarios`, `/admin/cargos`, `/admin/taxonomia-sst`, `/admin/pdtp-catalogos`, `/admin/productos/importar/[batchId]`, `/prevencion/capa/[id]`, `/prevencion/inspecciones/[runId]` (quitar desviación)
Archivo: `app/(app)/admin/notificaciones/notification-admin-list.tsx:64-68` («Purgar leídas antiguas»); `app/(app)/admin/usuarios/user-list.tsx:160-175`, `:237-252` (activar/desactivar usuario, ícono sin confirmación); `app/(app)/admin/cargos/alias-manager.tsx:52-57` (eliminar alias); `app/(app)/admin/taxonomia-sst/taxonomy-list.tsx:207-214`, `:259-266`, `:343-350`, `:425-432` (desactivar categoría/tipo); `app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294-299` («Cancelar importación», `<form action={cancelAction}>`); `app/(app)/prevencion/capa/[id]/capa-controls.tsx:221-223` («Cancelar CAPA», `variant="destructive"`, `onClick={() => transition("cancelled")}`) y `:218-220` («Reabrir», marca `effectivenessStatus: "ineffective"`); `app/(app)/prevencion/inspecciones/[runId]/_components/deviation-panels.tsx:329-341` («Quitar» llama `removeDeviationAction` directo, sólo `toast.success`)
Evidencia: [sólo estático] Escaneo AST `node destructive.mjs`: 151 botones de verbos destructivos, 30 dentro de un diálogo; los 61 restantes en archivos sin `ConfirmDialog` incluyen muchos falsos positivos («Quitar filtros», «Quitar selección»), de los cuales estos 7 sitios (por pantalla) escriben en el servidor sin confirmación. Se descartaron los «Liberar» de `admin/seguridad/rate-limit-list.tsx` (reversibles). `ConfirmDialog` se usa 115 veces en el resto.
```
capa-controls.tsx:222  <Button size="sm" variant="destructive" onClick={() => transition("cancelled")} loading={pending}>Cancelar CAPA</Button>
notification-admin-list.tsx:64  <form action={formAction}><Button type="submit" variant="secondary" size="sm"><Trash size={14} />Purgar leídas antiguas ({retentionDays}d)
```
Impacto: un clic accidental borra el histórico de notificaciones leídas, desactiva a un usuario, cancela una acción correctiva (terminal) o descarta un lote de importación de EPP sin posibilidad de deshacer; el botón «Cancelar CAPA» ya está en rojo pero no pregunta.
Corrección: `ConfirmDialog` (ya usado 115 veces) con el nombre del objeto afectado en cada uno; para los toggles de activar/desactivar, pedirlo sólo al desactivar. La regla lógica va en el primitivo `RowActions` de SCN-13.
Novedad: Ya reportado en parte (AUDITORIA-FUNCIONAL-PREVENCION-2026-11-30.md CAPA-11 línea 1507, «Cancelar CAPA sin diálogo», «sigue vigente»); el resto Nuevo

### SCN-25 — «Descartar» datos guardados sin enviar (cola offline) se ejecuta con un clic y sin confirmar
Severidad: Medium
Regla: Checklist «destructive-action confirmation»; DESIGN.md §Estados («que no se pierda lo tecleado al fallar la red», brief de interfaces de faena)
Rutas: `/prevencion/incidentes/reportar` (reporte guardado sin conexión), `/prevencion/inspecciones/[runId]` (conflicto de cambios y cierre guardado)
Archivo: `app/(app)/prevencion/incidentes/reportar/incident-report-form.tsx:266-285` (`discardQueuedIncidentReport` en el `onClick`, sólo `toast.success`); `app/(app)/prevencion/inspecciones/[runId]/_components/run-status.tsx:84`, `:128`, `:172` («Descartar mis cambios», «Descartar» y «Descartar» del cierre)
Evidencia: [sólo estático]
```
incident-report-form.tsx:273  onClick={async () => { try { await discardQueuedIncidentReport(userId, entry.id); await refreshLocalQueue(); toast.success("Reporte guardado descartado")
run-status.tsx:84  <Button type="button" size="sm" variant="ghost" disabled={resyncing} onClick={onDiscard}>Descartar mis cambios</Button>
```
Impacto: en terreno con mala señal, el botón «Descartar» está junto a «Recuperar»; un toque equivocado borra para siempre un reporte de incidente o un cierre de inspección que sólo existía en el teléfono (no hay copia en el servidor).
Corrección: `ConfirmDialog` («Se perderá el reporte guardado en este teléfono. No se puede deshacer») con blanco ≥ 44 px, y hacer «Recuperar» la acción primaria.
Novedad: Nuevo

### SCN-26 — Catálogo de estanques: el estado se cambia con una acción que descarta su resultado (sin pendiente, sin éxito/error, sin confirmación)
Severidad: Medium
Regla: Checklist «mutation success/error feedback» y «loading feedback»; AGENTS.md §Form pattern (el resultado se muestra); TB2 (estado en columna con texto plano en vez de `Badge`)
Rutas: `/admin/flota-catalogos/estanques-combustible`
Archivo: `app/(app)/admin/flota-catalogos/estanques-combustible/storage-catalog.tsx:59` (`onClick={async () => { await setFuelStorageLocationStatusAction(row.id, !row.isActive) }}`); la acción devuelve `{ok:false, message}` ante falta de permiso o fallo (`…/actions.ts:58-74`)
Evidencia: [sólo estático] Escaneo AST de `onClick/onChange` `async` en JSX: 8 en el repo, 3 sin manejo del resultado; éste es el único que además cambia el estado de un maestro.
Impacto: si el usuario no tiene `admin:fleet_catalog` o la actualización falla, el botón no hace nada visible; si funciona, tampoco hay aviso. Desactivar un estanque (que deja de ofrecerse en recepciones/entregas) ocurre sin pedir confirmación.
Corrección: `useOperation` con `toast`/`message`, `loading` en el botón y `ConfirmDialog` al desactivar; la columna Estado con `StateBadge`.
Novedad: Nuevo

### SCN-27 — Formularios `<form action>` con botón de envío sin `loading`/`disabled` (26 formularios, casi todos en Admin)
Severidad: Low
Regla: Checklist «loading feedback»; DESIGN.md §Estados de UI («Loading button: `loading` en `<Button>`»); AGENTS.md §Forms (`useActionState`/`SubmitButton`)
Rutas: `/admin/usuarios`, `/admin/seguridad`, `/admin/taxonomia-sst`, `/admin/pdtp-catalogos`, `/admin/cargos`, `/admin/notificaciones`, `/admin/productos/importar/[batchId]`, `/pendientes`, `/seguimiento`
Archivo: `app/(app)/admin/usuarios/user-list.tsx:160`, `:237`; `app/(app)/admin/usuarios/user-invitations-panel.tsx:177`, `:190`; `app/(app)/admin/seguridad/rate-limit-list.tsx:76`, `:98`, `:138`; `app/(app)/admin/taxonomia-sst/taxonomy-list.tsx:207`, `:259`, `:343`, `:425`; `app/(app)/admin/pdtp-catalogos/catalog-tabs.tsx:186`, `:236`, `:279`, `:332`, `:388`, `:483`; `app/(app)/admin/cargos/alias-manager.tsx:52`; `app/(app)/admin/notificaciones/notification-admin-list.tsx:64`; `app/(app)/admin/productos/importar/[batchId]/epp-import-review.tsx:294`, `:414`; `app/(app)/prevencion/pdtp/pdtp-override-form.tsx:77`
Evidencia: [sólo estático] 344 `<form>`; el AST (`node submit.mjs`) cuenta los que tienen un submit sin `loading`, `disabled`, `pending` ni `SubmitButton`: 26.
Impacto: doble clic reenvía la acción (en toggles idempotentes sólo duplica el toast; en «Purgar», «Cancelar importación» o «Revocar invitación» puede dar un segundo resultado confuso); no hay señal de que algo ocurre durante la espera del servidor.
Corrección: `<SubmitButton label=…>` (ya lee `useFormStatus`) en todos.
Novedad: Nuevo

### SCN-31 — Tarjeta clicable sin teclado y botón con `title` como único nombre
Severidad: Low
Regla: WCAG 2.2 2.1.1 y 4.1.2; Checklist «keyboard accessibility»
Rutas: `/mantencion/panel` (tablas preventivas en el teléfono), `/prevencion/pdtp/aplicabilidad`
Archivo: `components/mantencion/panel/looker/preventive-tables.tsx:136` (`<div onClick={href ? () => open(href) : undefined}>` sin `role`, `tabIndex` ni `onKeyDown`); `app/(app)/prevencion/pdtp/aplicabilidad/pdtp-aplicabilidad-client.tsx:249-256` (`<Button size="icon" title="Configurar parámetros R1/R2">` sin `aria-label`)
Evidencia: [sólo estático] Escaneos AST: 104 botones de sólo ícono (todos con `aria-label` salvo ése, que tiene sólo `title`); `<img>` sin `alt`: 0; `tabIndex` positivo: 0; `<a href="#">`: 0; `target="_blank"` sin `rel`: 1 (`re20-workspace-shell.tsx:66`, un `Link` de Next); `<select>` nativos: 0; `window.confirm/alert/prompt`: 0.
Impacto: quien navega con teclado no puede abrir la tarjeta del equipo; el lector de pantalla anuncia el botón de configuración sin nombre fiable.
Corrección: la tarjeta como enlace (`<Link>` con el `href`) y `aria-label="Configurar parámetros R1/R2 de <actividad>"`.
Novedad: Nuevo

---

## Escaneo 9 — Estados de UI

### SCN-32 — El módulo Facturación (7 rutas) no tiene ningún `loading.tsx`
Severidad: Medium
Regla: DESIGN.md §Estados de UI («Carga inicial: `loading.tsx` por ruta»); Checklist «loading feedback»
Rutas: `/facturacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/duplicados`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/sincronizacion` (también sin carga propia: `/combustibles` — resuelve con `Suspense` internos —, `/mantencion/ayuda`, `/mantencion/ir`, `/modulo-inactivo`, estáticas)
Archivo: no existe `app/(app)/facturacion/**/loading.tsx` (`find "app/(app)/facturacion" -name loading.tsx` → vacío); tampoco hereda de `app/(app)/loading.tsx` (no existe). Cadena de herencia real calculada con `node loading.mjs`.
Evidencia: [sólo estático] 238 páginas con UI: 205 con `loading.tsx` propio, 20 heredan del ancestro (p. ej. `/bodega/guias` → `app/(app)/bodega/loading.tsx`, `/prevencion/faenas` → `app/(app)/prevencion/loading.tsx`), 13 sin ninguno (9 de Facturación/Combustibles + 4 más). `<Suspense>` sin `fallback`: 0; `fallback={null}`: 5 (layouts y paneles auxiliares).
Impacto: cada navegación dentro de Facturación (consultas pesadas de DTE/facturas) deja la pantalla anterior congelada hasta que responde el servidor; sólo se ve la barra fina de `NavigationProgress`.
Corrección: `app/(app)/facturacion/loading.tsx` con el esqueleto de lista (heredado por las 9 rutas) y uno específico para `facturas/[id]`.
Novedad: Nuevo

---

## Escaneos sin hallazgo (verificados)

| Escaneo | Resultado |
|---|---|
| `uppercase` / `text-[9|10px]` / `tracking-wider|widest` / `italic` / peso ≥ 700 (excepto marca) | 0 incumplimientos (3 `uppercase` justificados) |
| `value={String(n)}` en `KpiCard`/`SummaryBar`/`HeroKpiCard` | 0 |
| `shadow-*` sobre bloques de tablero (`/dashboard`, Indicadores, Paneles) | 0 (1 comentario) |
| `className="rounded-none border-0"` sobre tablas | 0 |
| `window.confirm/alert/prompt`; `<select>` nativo; `form-kit` | 0 |
| Exportaciones CSV | 0 |
| `<img>` sin `alt`; `tabIndex` positivo; `<a href="#">` | 0 |
| `<main>` anidado; wrappers con padding alrededor de `PageContainer` | 0 |
| Páginas sin `PageHeader`/`PageContainer` (238 con UI) | 0 |
| Botones de sólo ícono sin nombre accesible (104) | 0 (1 sólo con `title`, SCN-31) |
| `Suspense` sin `fallback` | 0 |
| Celdas de vehículo armadas a mano (código + patente) | 2 archivos con columnas separadas (`fuentes/archivos/[tipo]/[id]/planilla-detail.tsx:160`, `tarjeta-detail.tsx:113`), tablas de archivo de proveedor; no se reportan |

---

## Escaneo 10 — Agregados de ejecución sobre `crawl.ndjson`

Cobertura al cierre (consultado 2 veces: al empezar y al terminar): 118 filas, todas `admin`/`desktop`, 118 rutas únicas (fase A del rastreo, aún en curso; `/facturacion` y `/facturacion/facturas` agotaron 150 s en la carga y quedaron sin fila útil). No había todavía filas de `faena`, `mecanico`, `solicitante`, `jefemant`, `prev` ni de móvil, de modo que `smallTargets` (sólo móvil) quedó sin datos y los agregados por rol/viewport NO se pudieron hacer: **cobertura de este escaneo: ejecución parcial (admin escritorio, 118 de 317 rutas)**. Script reproducible: `node /tmp/claude-1000/s/959155867736/scratchpad/scn/crawl-agg.mjs`.

Heurísticas con resultado cero en las 113 filas con dato: `axe` (0 violaciones), `focusNoIndicator` (0), `uppercaseText` (0), `tinyText` (0), `badValues` (0), `overflowers` (0), `docOverflowX/wellOverflowX` (0), `nativeDateInputs` (0), `failedRequests` (0), `httpErrors` (0). Resultados con falso positivo del rastreador (verificados en código): `unlabeledInputs` = 12 `select` ocultos de Radix (`aria-hidden`, no son controles); `unnamedControls` en `/analitica` (enlaces dentro de tablas «Ver datos» cerradas con texto) y los `combobox#copec-empty-channel/product` (tienen `<label for>` en `copec-sync-status.tsx:371,378`); consola `[storage/cloudreve] no se pudo descifrar…` (dato del entorno mock, no de la UI).

### SCN-34 — Error de React en consola: «Each child in a list should have a unique "key" prop» al abrir Fuentes de datos
Severidad: Low
Regla: Checklist «console errors»
Rutas: `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar` (las tres montan `CopecSyncStatus` desde `FuentesPage`)
Archivo: `app/(app)/combustibles/fuentes/copec-sync-status.tsx:155` (componente), `:408` (`{qualityExport}`) y `app/(app)/combustibles/fuentes/page.tsx:150-162`, `:158`
Evidencia: [ejecución] `crawl.ndjson` admin/desktop, mensaje idéntico en las 3 rutas: `error: Each child in a list should have a unique "key" prop … Check the render method of `CopecSyncStatus`. It was passed a child from FuentesPage.` Las `map` visibles del archivo (`:42`, `:355`) sí llevan `key`; el hijo sin clave es un elemento que `FuentesPage` pasa por prop (`qualityExport`, `:158`) o el fragmento `actions` (`:307-345`) y que el componente reparte dentro de una lista.
Impacto: ruido de error en la consola de la pantalla principal de Combustible; indica un hijo reutilizado sin clave estable (reordenar o actualizar la corrida puede remontar el botón de exportar y perder su estado `loading`).
Corrección: depurar con el stack de desarrollo y añadir `key` al elemento pasado (o evitar repartir `qualityExport` dentro de un arreglo); añadir esta consola a las comprobaciones de `e2e` de Fuentes (un `page.on('console')` que falle con «unique "key" prop»).
Novedad: Nuevo

### SCN-35 — Columnas «ordenables» cuyo campo no existe en la fila: el orden es arbitrario y `aria-sort` miente (Productos, Roles, Trabajadores)
Severidad: Medium
Regla: Checklist «keyboard accessibility» / A6 (controles que hacen lo que dicen); WCAG 2.2 4.1.2; contrato propio de `components/ui/data-table.types.ts:6-15` (`sortValue`)
Rutas: `/admin/productos`, `/admin/roles`, `/admin/trabajadores`
Archivo: `app/(app)/admin/productos/catalog-contract.ts:6-7` (`referencePrice`, `isActive`); `app/(app)/admin/roles/role-list.tsx:15` (`scope`, pero `RoleRow` sólo tiene `isGlobal`, `role-form.tsx:25-34`); `app/(app)/admin/trabajadores/catalog-contract.ts:2` (`name`) y `:6` (`isActive`)
Evidencia: [ejecución] Advertencias de `DataTable` (`components/ui/data-table.tsx:163-172`) en consola: `[DataTable] "Productos activos": la columna ordenable "referencePrice" no existe en la fila…` (repetida), `"isActive"`, `[DataTable] "Roles": … "scope"`, `[DataTable] "Trabajadores activos": … "name"`; el propio mensaje dice «el orden es arbitrario y `aria-sort` miente».
Impacto: el administrador pulsa «Alcance» en Roles o «Precio ref.» en Productos y la lista no se ordena por ese criterio, mientras el lector de pantalla anuncia «orden ascendente»; el encabezado «Trabajador» ordena por un campo inexistente.
Corrección: declarar `sortValue` en cada columna (`sortValue: (r) => r.isGlobal ? "Global" : "Faena"`, `r.fullName`, `r.referencePrice ?? -1`, `r.isActive ? 1 : 0`) o usar la clave real; que la advertencia de `DataTable` sea un error de prueba (`vitest` ya monta cada contrato) en vez de sólo `console.warn`.
Novedad: Nuevo

### SCN-36 — TB2: columna de estado/valor constante en ≥ 80 % de las filas (catálogos de Administración y tablas de importación)
Severidad: Low
Regla: TB2 («lo que se repite en casi todas las filas no es columna»; «Activo», «Vigente»)
Rutas (columna → % en la ejecución, mock = clon de producción): `/admin/cargos` Estado=Activo 100 %, `/admin/equipos` Estado=Activo 100 % y N° de serie «—» 100 %, `/admin/faenas` Estado=Activa 100 %, `/admin/trabajadores` Estado=Activo 100 %, `/admin/proveedores` Estado=Activo 100 %, `/admin/tipos-activo` Estado=Activo 100 %, `/admin/usuarios` Estado=Activo 88 %, `/admin/productos` Estado=Activo 100 %, `/admin/escenarios-emergencia` Estado=Activo 100 %, `/admin/flota-catalogos/tipos-equipo` Estado=Activo 100 %, `/admin/flota-catalogos/vehiculos` Estado=Activo 100 % y Operativo 96 %, `/admin/flota-catalogos/productos-combustible` Unidad=Litro 100 %, `/combustibles/ajustes/medios` Estado=Activo 100 %, `/admin/epps` y `/admin/productos/familias` Marca/Modelo/Certificación «—» 100 % y Vida útil «Sin definir» 100 %, `/combustibles/ajustes/reglas` y `/combustibles/anomalias/reglas` «Casos este mes=0» 100 %, `/combustibles/ajustes/puntos-de-carga` «Enlaces activos=0» 100 %, `/admin/inventario-faena` Estado=Operativo 95 %, `/control-operacional` Estado=Operativo 96 %; e importaciones: `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar`, `/combustibles/control/importar`, `/combustibles/fuentes/archivos` Estado=Importado 100 %
Archivo: contratos de columnas compartidos `app/(app)/admin/trabajadores/catalog-contract.ts:6`, `app/(app)/admin/productos/catalog-contract.ts:7`; `app/(app)/combustibles/fuentes/imported-files-table.tsx` (tabla de importación compartida por las 5 rutas)
Evidencia: [ejecución] `crawl.ndjson` `tables[].repeated` con `share ≥ 0,8` y ≥ 5 filas: 37 rutas con al menos una columna; los porcentajes son los de arriba. Caveat de datos: es el clon de producción más `mock-*`; «Cuándo» y «Quién» constantes en las tablas de importación son artefacto del seed (un solo usuario/hora) y NO se reportan; el resto refleja el uso normal (catálogos casi todos activos).
Impacto: cada una de esas tablas gasta una columna en repetir «Activo» y empuja los datos que distinguen filas; con el estado raro (Inactivo) perdido entre 20 «Activo».
Corrección: quitar la columna Estado (y las constantes «—») de los contratos compartidos y marcar sólo la fila inactiva con `Badge`/`StateBadge` junto a la identidad (TB2); mantener el filtro Activos/Inactivos como pestañas (ya existen en trabajadores y productos).
Novedad: Nuevo

### SCN-37 — TB4: 2 a 4 botones de ícono repetidos en cada fila (`CatalogRowActions` y copias locales), sin menú
Severidad: Low
Regla: TB4 («nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`)
Rutas: `/admin/cargos` (4 por fila), `/admin/productos` (4), `/admin/usuarios` (3), `/admin/faenas` (3), `/admin/epps` y `/admin/productos/familias` (3), `/admin/inventario-faena` (3), `/entregas` (3); además `/admin/centros-costo`, `/admin/proveedores`, `/admin/trabajadores`, `/admin/equipos`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` (2 por fila vía `CatalogRowActions`)
Archivo: `components/admin/catalog-row-actions.tsx:38-100` (Editar + Activar/Desactivar como dos botones fijos, consumido por 10 listas: `supplier-table.tsx`, `vehicle-catalog-items.tsx`, `cost-center-list.tsx`, `product-list.tsx`, `owner-list.tsx`, `asset-type-list.tsx`, `faenas-list.tsx`, `worker-list.tsx`, `equipment-list.tsx`, `supplier-list.tsx`); `app/(app)/admin/usuarios/user-list.tsx:160-175`; `app/(app)/admin/cargos/catalog.tsx:119-135`
Evidencia: [ejecución] `crawl.ndjson` `tables[].maxActionsPerRow ≥ 3` y `rowActionMenus = 0` en esas 8 rutas (ej. `/admin/cargos` = 4, `/admin/productos` = 4).
Impacto: en filas de 20–59 registros hay 60–240 botones de ícono iguales (el nombre accesible sólo cambia por el sufijo); el toggle activa/desactiva sin confirmar (SCN-24) a un clic de la fila.
Corrección: ver SCN-13: `RowActions` (menú ⋯) con «Editar» y «Desactivar» (éste con `ConfirmDialog`), y `CatalogRowActions` pasa a ser un envoltorio de ese menú para que las 10 listas cambien en un solo archivo.
Novedad: Nuevo

### SCN-38 — Campo «Notas (opcional)» de los importadores sin etiqueta asociada (sólo placeholder)
Severidad: Low
Regla: WCAG 2.2 1.3.1 / 3.3.2; AGENTS.md §Form standards (`Field` con `Label` accesible)
Rutas: `/combustibles/fuentes/agregar/planilla`, `/combustibles/fuentes/agregar/tarjeta` (importadores `/combustibles/importar`)
Archivo: `app/(app)/combustibles/importar/operations-import-wizard.tsx:225-226`; `app/(app)/combustibles/importar/import-wizard.tsx:242-243`
Evidencia: [ejecución] `crawl.ndjson` `unlabeledInputs`: `input.flex.h-11 type=text ph="Ej: consolidado octubre-junio"` y `ph="Ej: reporte semanal"`.
```
<Label className="text-xs">Notas (opcional)</Label>
<Input value={notas} onChange={…} placeholder="Ej: reporte semanal" />
```
Impacto: el `Label` no lleva `htmlFor` ni envuelve al `Input`: el lector de pantalla anuncia un campo de texto sin nombre (sólo el ejemplo del placeholder).
Corrección: `<Field label="Notas (opcional)"><Input … /></Field>` (genera la asociación).
Novedad: Nuevo

### SCN-39 — `/admin/dte` muestra códigos de error crudos (`DTE_TIMEOUT`, `DTE_RECONCILIATION_PENDING`) como texto de la fila
Severidad: Low
Regla: A6 («nunca muestres el valor crudo de enum; mapéalo a label en español»)
Rutas: `/admin/dte`
Archivo: `app/(app)/admin/dte/dte-sync-list.tsx:61` (`run.error`) y `:65` (`run.reconciliationError`)
Evidencia: [ejecución] `crawl.ndjson` `rawEnums` en `/admin/dte`: `p.mt-1.max-w-[40ch]: DTE_TIMEOUT`, `…: DTE_RECONCILIATION_PENDING` (dos celdas). Los `<code>` de `DTE_SETTINGS_KEYRING` / `GENERATED_DOCS_ARCHIVE_ENABLED` en `/admin/almacenamiento`, `/admin/correo-smtp` y `/admin/dte` son nombres de variable de entorno en una pantalla de administración y no se reportan.
Impacto: el administrador lee el código interno donde espera la causa («La conciliación del período sigue pendiente»).
Corrección: mapa `DTE_ERROR_LABELS` con la causa en español y la acción («Reintentar sincronización»), con el código en el `title`.
Novedad: Nuevo (el ítem lo cubre también ADM)

---

## Cierre de cobertura

- Rastreo: sólo `admin/desktop` disponible (118/317 rutas) al cerrar; ningún agregado por rol ni móvil. Los escaneos 1–9 son estáticos sobre todo el repo y no dependen del rastreo.
- Verificaciones en ejecución propias: contraste del chip activo de `HeaderSignals` y celdas transparentes de las fichas de Prevención (SCN-08); `datetime-local` nativo en el alta de permisos (SCN-01); doble buscador de `/admin/contenedores` (SCN-28, vía crawl); SCN-34 a SCN-39 salen del rastreo.
- Sin verificar en ejecución (sólo estático): SCN-17 (requiere las filas móviles del rastreo), SCN-23 (visor de evidencia; el de folios lo ve ADM en captura), SCN-24, SCN-25, SCN-26 y SCN-31. El servidor de desarrollo estuvo saturado por el rastreo (varias cargas agotaron 120–150 s), así que no se intentaron más recorridos con diálogos.
