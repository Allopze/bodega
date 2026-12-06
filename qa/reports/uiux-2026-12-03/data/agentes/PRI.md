# PRI — Capa compartida (primitivos, shell, gráficos)

Auditoría de solo lectura sobre `fix/ci-verde` (HEAD `51aa0747c`), app en `http://127.0.0.1:3180`. Los hallazgos con `[ejecución]` se reprodujeron con Playwright (scripts en `scratchpad/pri/`, capturas `PRI-*` en `qa/reports/uiux-2026-12-03/`). El servidor estuvo bajo carga (load average 11–25 por el rastreo y otras sesiones), por eso algunas pruebas se limitaron a rutas ya compiladas.

### PRI-01 — «Columnas» de `DataTable` es un `DropdownMenu` con casillas dentro: el teclado no puede marcar ninguna
Severidad: High
Regla: WCAG 2.2 2.1.1 Teclado (A) y 4.1.2; Checklist: keyboard accessibility and visible focus
Rutas: `/solicitudes` (verificada en ejecución); mismo código en `/compras`, `/control-operacional` (tabla de activos), `/ti/bajas`, `/ti/tickets`, `/ti/mantenciones`, `/ti/asignaciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/desviaciones`, `/admin/taxonomia-sst` (por `grep enableColumnToggle`, sólo estático)
Archivo: components/ui/data-table.tsx:340-375 (casillas en 348-358); components/ui/dropdown-menu.tsx:29-55
Evidencia: [ejecución] En `/solicitudes` se abrió «Columnas»: `menu.querySelectorAll('[role=menuitem]').length === 0`, 9 `input[type=checkbox]`, `document.activeElement` = `DIV[role=menu]`. Tras 6 × Tab y 4 × ArrowDown el foco sigue en `DIV:menu` (nunca llega a una casilla). Captura `qa/reports/uiux-2026-12-03/PRI-columnas-menu-desktop.png`.
```
<DropdownMenuContent align="start" className="max-h-80 overflow-y-auto p-2">
  <div className="space-y-1.5">{columns.filter(...).map((column) => (
    <Checkbox key={column.key} id={`col-${column.key}`} label={...} checked={...} onChange={() => toggleColumn(column.key)} />
```
Radix `Menu` navega con flechas sólo entre `role=menuitem*` y bloquea Tab dentro del contenido; las casillas nativas quedan fuera de ambos mecanismos.
Además la lista incluye la columna de acciones con su clave interna: `label={column.label || column.key}` (data-table.tsx:354) pinta «_actions» como una casilla más (visible en la captura), porque el consumidor no marcó `toggleable: false`.
Impacto: quien usa teclado o lector de pantalla no puede mostrar ni ocultar columnas en 11 listados (p. ej. una jefatura que quiere ver «Faena» en Solicitudes). La preferencia de columnas es además la única forma de ver datos ocultos por defecto (`defaultVisible: false`). Con puntero funciona, por eso no lo detecta la E2E.
Corrección: en `data-table.tsx` excluir del selector las columnas sin `label` (la de acciones) y reemplazar el contenido por `DropdownMenuCheckboxItem` (agregarlo a `components/ui/dropdown-menu.tsx`, con `onSelect={(e) => e.preventDefault()}` para que no cierre) o por un `Popover` con las casillas (Tab funciona dentro de un `Popover`). Agregar un test de teclado a `e2e/` que abra «Columnas» y marque una con Space.
Novedad: Nuevo

### PRI-02 — El cajón de navegación móvil no es un modal: sin rol, sin foco dentro, Esc no lo cierra y el Tab recorre la página que queda detrás
Severidad: High
Regla: WCAG 2.2 2.1.1, 2.4.3 Orden del foco, 4.1.2; app/AGENTS.md regla 7 (menú); DESIGN.md § Mobile («drawer»)
Rutas: todas las del shell `(app)` a < 1024 px (verificada `/admin/usuarios` a 390×844; el cajón es el mismo en todas)
Archivo: components/layout/app-shell.tsx:97-125 (cajón y overlay); components/layout/top-bar.tsx:198-212 (botón hamburguesa); components/layout/mobile-nav.tsx:56
Evidencia: [ejecución] Tras pulsar «Abrir menú»: `role=null`, `aria-modal=null`, sin `aria-label`; `activeInDrawer=false` (el foco queda en el botón que ahora se llama «Cerrar menú», detrás del overlay); `main` sin `inert` ni `aria-hidden`. Esc: el cajón sigue abierto (`still open: true`). Orden de Tab con el cajón abierto: `OUT:Ir a… · OUT:Notificaciones · OUT:Nuevo usuario · OUT:Invitar · OUT:Editar usuario…` (todo fuera del cajón: el cajón va antes de la barra en el DOM, así que Tab hacia adelante desde el botón nunca entra en él; sólo Shift+Tab). Captura `qa/reports/uiux-2026-12-03/PRI-drawer-usuarios-mobile.png`.
```
<div className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden bg-(--color-chrome) border-r ...">
  <MobileNav .../>      // sin role="dialog", sin trampa de foco, sin onKeyDown Escape
```
Impacto: en el teléfono —el dispositivo de la faena— quien navega con teclado externo, lector de pantalla o conmutador no tiene salida con Esc, y el lector recorre el contenido tapado por el overlay (acciones como «Eliminar usuario» quedan activables mientras el menú «está abierto»). 
Corrección: en `app-shell.tsx` montar el cajón con `DialogPrimitive` de Radix (da `role=dialog`, `aria-modal`, trampa de foco, Esc y retorno de foco) estilizado como cajón lateral —`SheetContent` hoy sólo tiene la variante centrada/pantalla completa— o, como mínimo, `role="dialog" aria-modal="true" aria-label="Menú de navegación"`, `onKeyDown` Esc → `closeDrawer`, `inert` sobre el resto del shell y devolver el foco a `onMenuToggle`. Ajustar `top-bar.tsx:198` para que `aria-controls` apunte al cajón.
Novedad: Nuevo

### PRI-03 — En el teléfono no existe ningún buscador de página: el filtro del TopBar es `hidden sm:flex`
Severidad: Medium
Regla: app/AGENTS.md regla 1 («el TopBar ya renderiza el input en toda ruta»); DESIGN.md § TopBar (Mobile); Checklist: duplicated text search / responsive
Rutas: toda lista que filtra en cliente con el input del shell, es decir, toda ruta que NO está en `ROUTES_WITH_OWN_SEARCH`/`OWN_SEARCH_PATTERNS` y no es de formulario: verificada `/admin/usuarios` a 390 px (26 usuarios en el clon, 2 páginas de 20); aplica igual a `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, `/flota/monitoreo`, `/bodega/*` sin buscador propio, `/mantencion/equipos/incorporar`, etc.
Archivo: components/layout/top-bar.tsx:327-360 (`<div className="relative hidden sm:flex items-center">`); components/ui/data-table.tsx:196-201 (`currentSearch` viene sólo del contexto del shell)
Evidencia: [ejecución] `/admin/usuarios` a 390×844 (`isMobile`): el único `input[type=search]` ("Filtrar en esta página") tiene `vis:false` (display none); `DataTable` no dibuja búsqueda propia sin la prop `search`. No hay ningún otro campo de texto en la pantalla.
Impacto: un usuario en teléfono (supervisor de faena, solicitante) que abre una lista de 100–400 filas no puede encontrar una fila por texto: sólo paginar de a 20. La regla «nunca agregues un buscador propio» deja sin buscador a todo el móvil.
Corrección: en `top-bar.tsx` mostrar el campo también bajo `sm` (por ejemplo una segunda fila bajo la cabecera, o un botón de lupa que despliega el campo a ancho completo con `h-11`); o, en `DataTable`, mostrar un `Input` propio sólo bajo `lg` cuando `useSafeShellHeader` tiene contexto y la ruta no oculta el del shell (`hidesShellSearch`). Mantener un solo buscador por viewport (A2/regla 1).
Novedad: Nuevo (AUDITORIA_UI_UX_INSPECCIONES.md:442 pide «búsqueda … disponible en móvil» sólo para esa bandeja)

### PRI-04 — `Select` abre siempre con un buscador interno que roba el foco (13 px) aunque la lista tenga 4 opciones
Severidad: Medium
Regla: WCAG 2.2 3.2.2 (cambio de contexto inesperado)/2.4.3; DESIGN.md § Input/Select («Select (Radix): content con animación…», sin buscador por defecto) vs `searchable` opt-in; iOS: Input.tsx:28-35 (16 px en móvil)
Rutas: toda pantalla con `Select`/`SelectTrigger` (verificada `/solicitudes`: «Filtrar por urgencia» con 4 opciones; el mismo primitivo está en `ExportDialog`, filtros de Compras, Bodega, Flota, etc.)
Archivo: components/ui/select.tsx:212-228 (buscador dentro de `SelectContent` cuando no hay `searchable`), 183-188 (`handleContentFocus` mueve el foco al buscador), 225 (`text-sm` = 13 px), 264 (`SelectItem` `py-1.5 text-sm`)
Evidencia: [ejecución] `/solicitudes`, desktop: tras abrir «Filtrar por urgencia» → `activeElement = INPUT "Buscar en opciones"`, `font-size: 13px`, `nOpts: 4`, alto de opción 31 px; ArrowDown recién entonces pasa el foco a `DIV[role=option]`. A 390×844 (`isMobile`, `hasTouch`) idéntico: `INPUT:Buscar en opciones`, `fs: 13px`, 4 opciones de 31 px. Capturas `qa/reports/uiux-2026-12-03/PRI-select-abierto-desktop.png` y `PRI-select-abierto-mobile.png`.
```
{!searchCtx && (
  <div className="sticky top-0 z-10 flex items-center gap-2 border-b ...">
    <input ref={searchInputRef} ... placeholder="Buscar..." aria-label="Buscar en opciones"
      className="h-5 w-full bg-transparent text-sm ... outline-none" />
```
Impacto: un lector de pantalla anuncia un cuadro de texto «Buscar en opciones» en vez de la lista; en el teléfono cada apertura de un `Select` de 3–4 opciones levanta el teclado virtual y, como el campo mide 13 px (< 16 px), iOS hace zoom de la página (el mismo defecto que `Input` evita con `text-[1rem]`). El gesto «abrir y elegir» sufre un paso extra de foco.
Corrección: en `select.tsx` mostrar el buscador interno sólo con `searchable` (ya existe la ruta `SelectSearchableContext`) o con más de N opciones (p. ej. > 8), dejar el foco en el ítem seleccionado al abrir (comportamiento nativo de Radix) y, cuando el buscador exista, `text-[1rem] sm:text-sm` y `h-9`.
Novedad: Nuevo

### PRI-05 — `ConfirmDialog` con motivo: textarea crudo con borde de 1,25:1, 13 px, y el diálogo se puede cerrar con la acción en curso
Severidad: Medium
Regla: DESIGN.md § Input (borde `--color-border-control`, WCAG 1.4.11); AGENTS.md raíz («ALWAYS use `Field`»); components/AGENTS.md (Field/Textarea compartidos); Prioridad: integridad de datos (cerrar mientras `loading`)
Rutas: todo `ConfirmDialog` con `reasonLabel` (anular OT y registros de Mantención, anulaciones de OC/guía, bajas); componente en `components/ui/confirm-dialog.tsx`
Archivo: components/ui/confirm-dialog.tsx:113-133 (motivo), 104-105 (`Dialog` con `onOpenChange` sin guarda), 136-150 (pie)
Evidencia: [sólo estático]
```
<textarea id="confirm-reason" rows={3} ...
  className="w-full rounded-(--radius-md) border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-sm" />
{!reasonOk && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Mínimo {REASON_MIN_LENGTH} caracteres.</p>}
<Dialog open={open} onOpenChange={onOpenChange}> ... <Button variant="secondary" disabled={loading}>
```
`--color-border` mide 1,25:1 sobre blanco (calculado desde los tokens; el control exige ≥ 3:1: `--color-border-control` 3,37:1). `text-sm` (13 px) en móvil dispara el zoom de iOS; el aviso de mínimo no está enlazado por `aria-describedby` ni el campo trae `aria-invalid`. «Cancelar» se deshabilita con `loading` pero Esc, el overlay y la X siguen llamando a `onOpenChange(false)`.
Impacto: el campo donde se escribe el motivo de un acto irreversible es el menos visible de la pantalla (sin borde legible) y en el teléfono salta de zoom; cerrar con Esc mientras la mutación corre deja a la persona sin saber si la anulación se aplicó (el toast llega con el diálogo ya cerrado).
Corrección: en `confirm-dialog.tsx` sustituir el `<label>/<textarea>` por `Field` + `Textarea` (`helper` «Mínimo {n} caracteres.» visible, `error` cuando corresponda; hereda borde de control, 16 px móvil y `aria-describedby`), y pasar `onOpenChange={(next) => { if (!loading) onOpenChange(next) }}` con `onEscapeKeyDown`/`onInteractOutside` en `preventDefault` mientras `loading`.
Novedad: Ya reportado (AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md SIM-TRV-6, sólo el uso de `<label>/<textarea>` crudo y el aviso «Mínimo»; sigue vigente). Nuevo: borde 1,25:1, 13 px en móvil y cierre durante `loading`.

### PRI-06 — `DataTable`: una columna `sortable` cuya `key` no es un campo de la fila ordena al azar y anuncia `aria-sort` falso
Severidad: Medium
Regla: DESIGN.md § Accesibilidad (`aria-sort` en cabeceras ordenables); WCAG 2.2 4.1.2; Checklist: console errors
Rutas: `/admin/roles` («Alcance» `scope`, verificada en ejecución), `/admin/productos` («Referencia» `referencePrice`, «Activo» `isActive`), `/admin/trabajadores` («Nombre» `name`) — avisos de consola del rastreo (`crawl.ndjson`, admin escritorio); sólo se había recorrido `/admin/*` al cierre de esta auditoría, el patrón vale para las demás tablas (248 columnas `sortable: true` en el repo, 193 sin `sortValue` en la misma línea)
Archivo: components/ui/data-table.tsx:163-176 (la advertencia sólo existe fuera de producción), 229-245 (orden por `row[sortKey]`), 398 y 401-417 (el botón y `aria-sort` se pintan igual); ejemplo: app/(app)/admin/roles/role-list.tsx:15
Evidencia: [ejecución] `/admin/roles`, clic en «Ordenar por Alcance»: columna «Alcance» antes `Global,Faena,Faena,Faena,Global,Global,Global,Faena,Global,Faena,Faena,Global`; tras «ascendente» `Global,Faena,Faena,Faena,Global,Faena,Global,Faena,Faena,Global,Faena,Global` (no queda agrupada) con `th[aria-sort]="ascending"` y nombre «Ordenar por Alcance (ascendente)»; tras «descendente» vuelve exactamente al orden original con `aria-sort="descending"`. Consola: `[DataTable] "Roles": la columna ordenable "scope" no existe en la fila. Declara `sortValue` o usa como `key` el campo real: si no, el orden es arbitrario y `aria-sort` miente.` (y el equivalente para productos y trabajadores en `crawl.ndjson`).
```
col.sortable ? <button aria-label={`Ordenar por ${col.label}...`}>...  // se muestra aunque row[col.key] sea undefined
const cmp = av == null ? -1 : bv == null ? 1 : ...   // dos undefined: orden inestable
```
Impacto: la persona pulsa «Ordenar por Alcance» y las filas no se ordenan (o se reordenan sin criterio) mientras el lector anuncia «orden ascendente»; el aviso sólo lo ve quien tiene la consola abierta en desarrollo.
Corrección: en `data-table.types.ts` tipar `ColumnDef` para que `sortable: true` exija `sortValue` salvo que `key` sea `keyof T`, y en `data-table.tsx` no pintar el botón de orden (ni `aria-sort`) cuando `!col.sortValue && !(col.key in rows[0])`; corregir las 4 columnas citadas (`sortValue: (r) => …`).
Novedad: Nuevo

### PRI-07 — `RowActions` (TB4) no existe: 17 listados arman su propio menú «⋯» o su fila de iconos, con nombres y tamaños distintos
Severidad: Medium
Regla: app/(app)/AGENTS.md TB4; components/AGENTS.md («per-row actions repeated as several buttons → `RowActions` (`components/ui/row-actions.tsx`); never a page-local menu»); DESIGN.md/AGENTS.md vs código (discrepancia)
Rutas: `/admin/usuarios` (verificada: Editar · Desactivar · Eliminar visibles en cada fila), `/solicitudes` (icono «Eliminar» por fila), `/admin/faenas`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/productos`, `/admin/equipos`, `/admin/centros-costo`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/entregas`, `/bodega`, `/ti/mantenciones`, `/ti/asignaciones`, `/prevencion/documentacion`, `/prevencion/capacitacion`, `/prevencion/inspecciones/plantillas`
Archivo: components/ui/ (no hay `row-actions.tsx`; `ls components/ui | grep row` vacío); implementaciones locales: components/admin/catalog-row-actions.tsx:9-100 (dos o tres botones de icono siempre visibles), app/(app)/bodega/stock-row-menu.tsx:46, app/(app)/entregas/deliveries-table.tsx:60, app/(app)/ti/mantenciones/maintenance-table.tsx:88, app/(app)/ti/asignaciones/assignments-table.tsx:121, app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:95, app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:159, app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:452
Evidencia: [ejecución + estático] `/admin/usuarios` a 1440 px: cada fila tiene 3 botones de 32×32 («Editar usuario X», «Desactivar usuario X» —`type=submit`—, «Eliminar usuario X»), 3 paradas de Tab por fila. Los nombres accesibles divergen: «Acciones de {x}», «Más acciones de {x}», «Acciones para {x}», «Acciones del folio {x}», «Más acciones» (sin identidad en `oc-actions.tsx:290`, `taxonomy-actions.tsx:50`, `pdtp/[programId]/page.tsx:266`, `asset-next-action.tsx:184`); tamaños: `size="icon-sm"` (30 px), `size="icon"` (34), `size="sm"`, `h-8 w-8`, `h-11 w-11 md:h-8 md:w-8`.
Impacto: TB4 prohíbe «tres botones iguales repetidos en cada fila» y exige `aria-label="Acciones de <identidad>"`; sin un primitivo, cada pantalla lo decide: el lector no puede distinguir «Más acciones» de la fila 3 de la fila 4, y el objetivo táctil varía entre 30 y 44 px.
Corrección: crear `components/ui/row-actions.tsx` (`DropdownMenu` + `Button size="icon-mobile"` con `DotsThree`, prop obligatoria `label` → `Acciones de ${label}`, ítems `danger` al final con `ConfirmDialog`) y migrar `CatalogRowActions` y los 8 menús citados; luego quitar la referencia fantasma en `app/(app)/AGENTS.md`/`components/AGENTS.md` o dejarla correcta.
Novedad: Nuevo (UI-/SIM- de Mantención sólo tratan filas de su módulo; ver AUDITORIA_UI_MANTENCION_2026-11-28.md UI-TRV-*, no el primitivo)

### PRI-08 — El buscador por URL (`FilterSearchInput`, 25 pantallas) y la búsqueda de `DataTable` pisan los 16 px móviles de `Input` con `text-xs`
Severidad: Medium
Regla: components/ui/input.tsx:28-35 (comentario: «iOS Safari hace zoom automático al enfocar un input con font-size menor a 16px (rompe el layout en mobile)»); DESIGN.md § Input/Select/Textarea; components/AGENTS.md (arreglar en la capa correcta)
Rutas: `/solicitudes` (verificada a 390 px), y todas las que usan `FilterSearchInput`: `/aprobaciones`, `/compras`, `/recepcion`, `/pendientes`, `/entregas`, `/bodega`, `/bodega/guias`, `/bodega/documentos`, `/soporte`, `/ti/tickets`, `/ti/activos`, `/combustibles/cargas`, `/combustibles/pagos`, `/mantencion/ot|registros|equipos|notas-pedido` (lista por `grep -rl FilterSearchInput`, 25 archivos); `DataTable` con búsqueda explícita (`data-table.tsx:312`)
Archivo: components/ui/filter-search-input.tsx:35 (`className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs"`); components/ui/data-table.tsx:312 (`className="h-11 text-xs sm:h-8 sm:max-w-xs"`); app/(app)/combustibles/cargas/cargas-filters.tsx:117
Evidencia: [ejecución] `/solicitudes` a 390×844: `SMALLFONTINPUTS [{"t":"search","fs":12,"n":"Buscar"}]` (el único campo de texto visible mide 12 px; `Input` base trae `text-[1rem] sm:text-xs`, y `twMerge` deja ganar el `text-xs` local).
```
className = "h-11 sm:h-8 w-full sm:w-64 pl-8 text-xs",   // filter-search-input.tsx:35
```
Impacto: al tocar el buscador en un iPhone el navegador amplía la página y descuadra el layout (el defecto que el propio `Input` documenta); es el campo de búsqueda de las listas más usadas en terreno (Solicitudes, Bodega, Entregas, Recepción).
Corrección: en `filter-search-input.tsx` y `data-table.tsx` usar `text-[1rem] sm:text-xs` (o quitar la clase y dejar el tamaño base de `Input`); en `input.tsx` mover el tamaño de fuente fuera del alcance de `className` (p. ej. variante `size`) para que un override local no pueda volver a romperlo; revisar los otros `<Input className="… text-xs|text-sm">` de la lista (`grep`: cargas-filters, rule-form, legal-requirements-workbench…).
Novedad: Nuevo

### PRI-09 — Cada tabla es una parada de Tab y un landmark «Tabla con desplazamiento horizontal» aunque no desborde
Severidad: Low
Regla: WCAG 2.2 2.4.3/2.4.1 (landmarks únicos, bloques repetidos); Checklist: keyboard accessibility; axe `landmark-unique`
Rutas: toda tabla de `DataTable`/`TableRoot`: `/solicitudes` (1 región, `overflowing: 0`), `/admin/usuarios` (región de 1128×1602 px enfocable), todas las rutas con tablas; las pantallas con varias tablas repiten el mismo nombre
Archivo: components/ui/table.tsx:88-114 (`tabIndex={0}`, `role="region"`, `aria-label="Tabla con desplazamiento horizontal"` fijos)
Evidencia: [ejecución] `/solicitudes` desktop: `{"count":1,"overflowing":0,"visible":1,"visibleOverflowing":0}`; en la secuencia de Tab la región aparece como parada 12 («Tabla con desplazamiento hor…», 1128×1600 px) con anillo de 2 px alrededor de toda la tabla. `/admin/usuarios`: ídem, parada propia antes de los botones de orden.
```
tabIndex={0}  role="region"  aria-label="Tabla con desplazamiento horizontal"
```
Impacto: una persona con teclado tabula por una «región» que no desplaza nada; el lector anuncia el mismo nombre en cada tabla (y `caption` de `DataTable`, que ya es el nombre real, no se usa). Con 3–4 tablas por pantalla (Panel, Control operacional) son 3–4 paradas y landmarks idénticos.
Corrección: en `table.tsx` activar `tabIndex`/`role="region"` sólo cuando `scrollWidth > clientWidth` (ResizeObserver en el cliente; el primer pintado va sin) y tomar el nombre de una prop (`aria-label` ya se puede sobrescribir) que `DataTable` rellene con `caption`.
Novedad: Nuevo

### PRI-10 — Blancos táctiles por debajo de 44 px en el cajón de navegación, las opciones de `Select`, el calendario y la casilla
Severidad: Medium
Regla: DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile»), § Button (`h-11` móvil); WCAG 2.2 2.5.8 (24 px, cumple) y 2.5.5 (44 px, criterio del proyecto)
Rutas: cajón móvil en todas las del shell `(app)` (verificado `/admin/usuarios` 390 px); `Select` en `/solicitudes`, `/compras`, filtros de Bodega/Flota, `ExportDialog`; `DatePicker` en formularios (`/entregas`, `/combustibles/*`, `/prevencion/*`); `Checkbox` en `/aprobaciones` y selección en lote de `/admin/trabajadores`
Archivo: components/layout/nav-rows.tsx:30 (`min-h-10`) y 173 (`min-h-9`); components/layout/mobile-nav.tsx:149 (`min-h-10`); components/ui/select.tsx:264 (`SelectItem py-1.5 text-sm`); components/ui/date-picker.tsx:165 y 171 (`h-7 w-7`) y 183 (`h-10 w-10`); components/ui/checkbox.tsx:26-35 y 42 (`min-h-6`, casilla `h-4 w-4`)
Evidencia: [ejecución] cajón a 390 px: filas «Inicio», «Catálogos», «Usuarios»… = 239×40 y 235×40 px (sin fila ≥ 44); `SelectItem` = 31 px de alto (4 opciones medidas a 390 px y a 1440 px; el primitivo no tiene variante móvil). [sólo estático] el calendario (flechas de mes 28×28, días 40×40) y la casilla (16×16 con etiqueta de 24 px; con `labelHidden`, 16×24).
```
const rowBase = "group relative flex min-h-10 items-center gap-3 rounded-xl px-3 py-1.5 text-sm font-medium ..."   // nav-rows.tsx:30
"flex min-h-9 items-center rounded-xl px-2.5 text-sm ..."                                                 // nav-rows.tsx:173 (subítems)
```
Contra-ejemplo medido: `GroupDisclosure` ya usa `min-h-11 lg:min-h-9` (nav-rows.tsx:239) y `Button`/`Input`/`Tabs`/`Pagination` cumplen 44 px bajo `sm`; en `/solicitudes` a 390 px sólo fallan 3 controles (summary de ayuda 32 px y «Cerrar ayuda» 44×32).
Impacto: con guantes o al sol (usuarios de faena) el menú principal —que se usa en cada pantalla— tiene filas de 36–40 px, las opciones de un `Select` miden 31 px y las flechas del calendario 28 px; los toques erran al elemento vecino.
Corrección: `nav-rows.tsx`/`mobile-nav.tsx`: `min-h-11 lg:min-h-10` en `rowBase`, `AreaAccordion` y subítems (`min-h-11 lg:min-h-9`); `select.tsx`: `SelectItem` con `py-2.5 sm:py-1.5` y `DropdownMenuItem` igual (`py-2.5 sm:py-2`); `date-picker.tsx`: flechas `h-11 w-11 sm:h-7 sm:w-7` y días `h-11 w-11 sm:h-10 sm:w-10` (cuidando el ancho de 7 columnas en 390 px); `checkbox.tsx`: `min-h-11 sm:min-h-6` en la etiqueta.
Novedad: Nuevo

### PRI-11 — Los tamaños «de escritorio» se activan por ancho (`sm`, 640 px), no por tipo de puntero: tablets y teléfonos en horizontal reciben controles de 28–34 px
Severidad: Medium
Regla: DESIGN.md § Button («móvil-first `h-11` → `sm:`»); WCAG 2.2 2.5.8; Checklist: responsive overflow and clipping
Rutas: todas las pantallas del shell en un viewport ≥ 640 px con pantalla táctil (tableta de faena, teléfono en horizontal 844×390)
Archivo: components/ui/button.tsx:55-61 (`sm:h-[30px]`, `sm:h-[34px]`, `sm:h-[38px]`, `sm:w-[34px]`…); components/ui/input.tsx:25 (`sm:h-[34px]`); components/ui/select.tsx:109 (`sm:h-9`); components/ui/pagination.tsx:102 y server-pagination.tsx:85 (`sm:h-7 sm:min-w-7`); components/layout/notification-bell.tsx:26-29 (campana `h-8 w-8` desde `sm`)
Evidencia: [ejecución] `/solicitudes` en 844×390 con `hasTouch` e `isMobile` (`matchMedia('(pointer: coarse)').matches === true`): paginación «Ir a página 1/2/3» = 28×28 px, `Select` «Filtrar por urgencia/faena» = 160×32 px, campana = 32×32 px, «Cerrar ayuda» 44×32. En 1440 px se midió además 30×30 («Eliminar solicitud») y 24 px de alto en el orden de cabecera. `grep -rn "pointer: coarse\|any-pointer" app components` → vacío. Captura `qa/reports/uiux-2026-12-03/PRI-landscape-solicitudes.png`.
```
sm:        "h-11 px-2.5 text-xs sm:h-[30px]",     // button.tsx:55
"h-11 min-w-11 sm:h-7 sm:min-w-7 ..."             // pagination.tsx:102
```
Impacto: la tableta y el teléfono horizontal son justo los dispositivos con los que se opera en terreno; ahí la paginación (28 px), la campana (32 px) o «Eliminar» (30 px) quedan en tamaño de ratón.
Corrección: en `button.tsx`/`input.tsx`/`select.tsx`/paginación sustituir el prefijo `sm:` de los tamaños compactos por una variante propia (`@custom-variant fine (@media (pointer: fine))` en `globals.css`, igual que `board-compact`) y usar `fine:h-[34px]`; mantener `h-11` para `pointer: coarse` en cualquier ancho.
Novedad: Nuevo

### PRI-12 — El ⓘ de glosario de `KpiCard` es un `<span>` sin foco ni nombre dentro de un `Tooltip`: el teclado, el tacto y el lector nunca leen la definición
Severidad: Medium
Regla: WCAG 2.2 1.4.13 Contenido en hover/foco (AA), 2.1.1 Teclado (A), 4.1.2; app/(app)/AGENTS.md A6 (siglas con `title`/Tooltip)
Rutas: `/analitica` (verificada en ejecución), `/dashboard` (vistas Resumen, Adquisiciones, Finanzas, Gobernanza, Prevención: por código) — 13 usos de `glossary=` (`grep -rn "glossary=" app components`)
Archivo: components/ui/kpi-card-glossary.tsx:20-29; components/ui/tooltip.tsx:48-79 (`TooltipTrigger asChild` sobre el hijo, `delayDuration` 400 ms); components/ui/kpi-card.tsx:111 (monta `KpiCardGlossary`)
Evidencia: [ejecución] `/analitica`: los 4 `.cursor-help` de la pantalla son `SPAN` de 14×14 px con `tabindex=null`, `role=null`, `aria-label=null` y `element.tabIndex < 0` (no enfocables). Código:
```
<Tooltip content={content} side="top">
  <span className="inline-flex cursor-help items-center text-[var(--color-text-subtle)] ..." suppressHydrationWarning>
    <Info size={14} />          // sin tabIndex, sin role, sin aria-label
```
Un `span` no recibe foco, así que `Tooltip` (que abre con hover o foco) sólo abre con un puntero fino; Radix no abre tooltips con un toque. La definición («Cantidad de órdenes de compra emitidas en el período, sin borradores…») no existe en el árbol de accesibilidad hasta que se abre, y el ícono no tiene nombre.
Impacto: la explicación de qué mide una cifra de gerencia sólo la lee quien usa ratón; en el teléfono y con teclado o lector de pantalla no hay forma de saber, p. ej., que «Gasto» incluye IVA e IEC o excluye borradores (se pierde la salvaguarda A6 y el criterio de «una cifra se lee sola»).
Corrección: en `kpi-card-glossary.tsx` hacer el disparador un `<button type="button" aria-label="Qué mide «{label}»">` (como ya hace `ChartDescriptionTip`, que sí es un botón con nombre) y, para el tacto, abrir con `Popover` (clic/tap) en vez de `Tooltip`; opcionalmente exponer el texto con `aria-describedby` en el tile.
Novedad: Nuevo

### PRI-13 — `Dialog`/`Sheet` no tienen guarda de cambios sin guardar: 313 de 317 modales se cierran con un clic en el fondo o Esc y pierden lo tecleado
Severidad: Medium
Regla: Prioridad: integridad de datos (pérdida de captura); Checklist: mutation success/error feedback; DESIGN.md § Modales multivista (los modales aguantan datos)
Rutas: cualquier modal con formulario: 182 archivos con `Dialog`/`Sheet` que contienen `<form>`/`Input`/`Textarea` (p. ej. `/admin/usuarios` «Nuevo usuario», `/solicitudes/nueva`, `/ti/tickets` «ticket-sheet», `/mantencion/ot` «Nueva OT»); en móvil `SheetContent` es `inset-0` y se cierra con Esc/botón Atrás, en escritorio el overlay está a la vista
Archivo: components/ui/dialog.tsx:56-86 (`DialogContent` sin `onInteractOutside`/`onPointerDownOutside`; sólo reenvía `onEscapeKeyDown` tras `escapeClosesComboboxFirst`); components/ui/sheet.tsx:73-113 (ídem); sólo 4 llamadores protegen el cierre: documentacion/document-viewer-modal.tsx:66, equipment-detail-view.tsx:84, ot-actions.tsx:272, ot-record-sheet.tsx:193
Evidencia: [ejecución + estático] `grep -rn "<SheetContent\|<DialogContent" app components` = 317; `grep -rn "onInteractOutside\|onPointerDownOutside"` = 4 (uno es de sólo lectura, el visor de documentos). La causa raíz está descrita en AUDITORIA_UI_MANTENCION_2026-11-28.md (UI-OT-6: «Un clic fuera del modal o un Esc accidental borra la descripción, hasta 24 líneas de trabajos…», reproducido por esa auditoría) y en SIM-TRV-6 («Descartar cambios tiene 4 implementaciones»). [ejecución] Reproducido en `/admin/usuarios`: «Nuevo usuario» → se tecleó «QA dirty close» en «Nombre» (`inputValue` = «QA dirty close») → un clic en el overlay cerró el diálogo (`[role=dialog]` pasó de 1 a 0) sin confirmación; con Esc, igual (0). No se envió el formulario. Captura previa al cierre: `qa/reports/uiux-2026-12-03/PRI-dialog-con-datos-desktop.png`.
Impacto: un toque fuera del cuadro mientras se llena una solicitud, un ticket o un usuario en una conexión lenta borra la captura sin aviso; en faena equivale a repetir el trabajo.
Corrección: en `dialog.tsx` y `sheet.tsx` agregar una prop `dirty?: boolean` (o `confirmClose`) que, cuando es `true`, hace `preventDefault` en `onInteractOutside`/`onEscapeKeyDown` y abre el `ConfirmDialog` de descarte (el patrón `useDiscardGuard`/`DiscardConfirm` de Mantención pasa a `components/ui`); migrar primero los formularios largos. Los llamadores sólo pasan `dirty={isDirty}`.
Novedad: Ya reportado (AUDITORIA_UI_MANTENCION_2026-11-28.md UI-OT-6 y UI-PAU-6, AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md SIM-TRV-6) para las pantallas de Mantención; sigue vigente y es una causa raíz del primitivo que afecta a los otros 300+ modales (Nuevo)

### PRI-14 — La paleta de comandos (Ctrl K) mueve un resaltado que ningún lector de pantalla percibe: sin `combobox`, `listbox` ni `aria-activedescendant`
Severidad: Medium
Regla: WCAG 2.2 4.1.2 Nombre, función, valor; 1.3.1; 4.1.3 Mensajes de estado; DESIGN.md § Accesibilidad
Rutas: todas (la paleta se monta en `AppShell`; `Ctrl K` o el botón «Ir a…» de la TopBar)
Archivo: components/layout/command-palette.tsx:186-196 (input con sólo `aria-label`), 203-226 (`<ul>` de `<button>` con `data-active`), 200-201 («Sin resultados» como `<p>`), 163-167 (Enter ejecuta `results[active]`)
Evidencia: [ejecución] `/admin/usuarios`, Ctrl K: el diálogo abre con 98 `li`; `input` con `role=null`, `aria-expanded=null`, `aria-controls=null`, `aria-activedescendant=null`; `ul` sin `role`; tras ArrowDown ×2 la fila activa (`data-active=true`, «Solicitudes · Adquisiciones») no trae `aria-selected`; al escribir «zzzzqq» el `<p>` «Sin resultados» no tiene `role` ni está en una región viva. Captura `qa/reports/uiux-2026-12-03/PRI-paleta-comandos-desktop.png`. Código:
```
<input autoFocus value={query} onKeyDown={onInputKey} aria-label="Buscar páginas" .../>   // sin role/aria-expanded/aria-controls/aria-activedescendant
<button type="button" data-active={isActive} onMouseMove={() => setActive(i)} ...>      // el resaltado es un data-attribute
<p className="px-4 py-8 text-center ...">Sin resultados para “{query}”.</p>              // sin role="status"
```
El proyecto ya tiene el patrón correcto: `Combobox` usa `useComboboxListbox` con `role="listbox"`/`option` y `aria-activedescendant` (components/ui/combobox.tsx:204-212).
Impacto: quien usa lector de pantalla escribe, baja con la flecha y pulsa Enter sin saber qué destino quedó activo; no se anuncia el número de resultados ni «Sin resultados». Es la vía rápida de navegación a folios (`OT-`, `NP-`, `SOL-`).
Corrección: en `command-palette.tsx` darle al input `role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={`cmd-${active}`}`, al `<ul>` `role="listbox"` y a cada fila `role="option" id aria-selected` (o reutilizar `useComboboxListbox`), y un `role="status"` con «N resultados» / «Sin resultados».
Novedad: Nuevo

### PRI-15 — Los errores salen en toasts de 5 s (349 llamadas a `toast.error`) y desaparecen sin que quien opera con guantes o en el teléfono los haya leído
Severidad: Medium
Regla: WCAG 2.2 2.2.1 Tiempo ajustable (A), 3.3.1 Identificación de errores; Checklist: mutation success/error feedback; interfaces de faena (mala conectividad)
Rutas: toda pantalla con acciones (349 `toast.error` en `app/`, `components/` y `lib/`; p. ej. `compras/[id]/invoices-section.tsx` ×8, `combustibles/import-fuel-modal.tsx` ×8, `prevencion/capa/[id]/capa-controls.tsx` ×7)
Archivo: lib/toast.ts:9 y 19 (`DEFAULT_TOAST_DURATION = 5000`, «Los toasts de error se cierran automáticamente»); components/ui/app-toaster.tsx:39 (`duration: 4000`) y 52-56 (botón de cerrar)
Evidencia: [sólo estático] `const duration = options?.duration ?? DEFAULT_TOAST_DURATION` — no hay variante persistente para errores; el patrón alterno (`useOperation` con `feedback: "message"`, mensaje en línea) es el predeterminado del hook pero no se usa en los 349 sitios.
Impacto: un fallo de guardado (red caída, validación del servidor) se informa 5 s en una esquina; si la persona miraba el teclado o la máquina, cree que se guardó. Es justo el caso que el contrato de «mala conectividad» pide evitar.
Corrección: en `lib/toast.ts` hacer que `toast.error` sea persistente (`duration: Infinity`, con el botón de cierre que ya existe) o de ≥ 15 s, y que pause con foco/puntero (Sonner lo hace con hover; agregar `pauseWhenPageIsHidden`); los errores que pertenecen a un formulario deben ir además en línea con `role="alert"` (el patrón de `ConfirmDialog.error`).
Novedad: Nuevo

### PRI-16 — `ROUTES_WITH_OWN_SEARCH` no coincide con las rutas que de verdad tienen buscador: una con dos buscadores y varias listas de 20–25 filas sin ninguno
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Routes that own their search»; app/(app)/AGENTS.md A2; Checklist: duplicated text search
Rutas: `/admin/contenedores` (dos buscadores); `/combustibles/fuentes/archivos` (25 filas, sin buscador), `/combustibles/ajustes/familias` (20), `/combustibles/ajustes/reglas` (22 y 22) — datos de `crawl.ndjson` (admin escritorio, 220 filas cuando se leyó; el rastreo de Flota/Mantención/Prevención quedó sin completar por caídas del servidor)
Archivo: components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH`, incluye el prefijo `/combustibles` entero), 68-110 (`OWN_SEARCH_PATTERNS`), 119-124 (`hidesShellSearch`); app/(app)/admin/contenedores/container-list.tsx:78-83 (`<Input aria-label="Filtrar contenedores">`)
Evidencia: [ejecución, rastreo] `/admin/contenedores`: `topbarSearch:true` y `searchInMain:[{"placeholder":"Filtrar por código o ubicación…","aria":"Filtrar contenedores"}]` → el filtro del shell y el de la página conviven. `/combustibles/fuentes/archivos`: `topbarSearch:false`, `searchInMain:[]`, `tables:[{"rows":25,"headers":7}]`; `/combustibles/ajustes/familias`: 20 filas; `/combustibles/ajustes/reglas`: 22 filas. El comentario de `top-bar.tsx:31-34` ya advierte: «Al ocultar el de la shell en todo el módulo, una DataTable sin `search` propio se quedaba sin filtro; si se agrega una tabla nueva, tiene que traerlo».
```
const ROUTES_WITH_OWN_SEARCH = ["/solicitudes", ..., "/combustibles", ...]   // top-bar.tsx:58 — prefijo que cubre 25+ subrutas
```
Impacto: en `/admin/contenedores` la persona ve dos cajas de búsqueda con semánticas distintas (el filtro del shell no hace nada: la lista usa el suyo); en Combustible, una lista de 25 archivos importados o 22 reglas se pagina de a 20 sin forma de buscar un archivo o una regla.
Corrección: en `top-bar.tsx` sacar el prefijo ancho `/combustibles` y listar sólo las superficies que traen su buscador (`/combustibles/cargas`, `/pagos`, `/revisar`, `/fuentes/archivos` tras agregarle uno), o bien volver a mostrar el del shell donde no hay buscador propio; agregar `/admin/contenedores` a la lista o quitar su `Input` local (A2: un solo buscador). Un test unitario (`top-bar-own-search.test.ts` ya existe) debería fallar si una ruta de la lista no contiene `FilterSearchInput`/`search=` o si una ruta con `<Input type=search>` no está en la lista.
Novedad: Nuevo

### PRI-17 — Los atajos de una sola tecla (`/` y `n`) no se pueden apagar y `n` sólo existe en la rama «lista vacía» de Solicitudes
Severidad: Low
Regla: WCAG 2.2 2.1.4 Atajos de teclado de un carácter (A)
Rutas: todas (`/` en `TopBar`); `n`: `/solicitudes` y `/compras`
Archivo: components/layout/top-bar.tsx:144-156 (`/` enfoca el filtro); components/ui/page-header.tsx:40-53 (`n` navega a `newShortcutHref`); app/(app)/solicitudes/page.tsx:203-204 (único `newShortcutHref`, dentro de `if (pageRequests.length === 0)`) frente a la cabecera de la lista con filas en :285-296 (sin `newShortcutHref`); app/(app)/compras/page.tsx:354
Evidencia: [sólo estático]
```
if (event.key !== "n" || event.metaKey || event.ctrlKey || event.altKey) return   // page-header.tsx:44
if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return            // no cubre button/combobox/[role=dialog]
```
Los dos listeners son de `window`, no se activan «sólo con foco en el componente» ni hay forma de desactivarlos o reasignarlos. La guarda sólo excluye `INPUT/TEXTAREA/SELECT`: con el foco en un `button` (p. ej. un `Select` de Radix, que es `button[role=combobox]`) o dentro de un diálogo, la tecla `n` sigue navegando (no se logró reproducir el choque con el typeahead de Radix en ejecución por la saturación del servidor).
Impacto: quien usa dictado por voz o tiene un teclado accesible dispara navegación sin querer al decir/teclear «n» o «/»; además el atajo `n` de Solicitudes desaparece justo cuando hay solicitudes (el caso normal), por lo que el documento de la regla M-13 no se cumple.
Corrección: en `page-header.tsx`/`top-bar.tsx` exigir foco dentro de `main`/`body` y excluir `[role=dialog]`, `button`, `[role=combobox]` y `[contenteditable]`; ofrecer un interruptor «Atajos de teclado» en el menú de usuario (WCAG 2.1.4) y, en `solicitudes/page.tsx`, pasar `newShortcutHref` también en la cabecera de la lista con filas.
Novedad: Nuevo

### PRI-18 — `Combobox` (48 usos) dibuja su campo con el borde de hairline (1,25:1) y 32 px, distinto de `Input` y `Select`
Severidad: Medium
Regla: WCAG 2.2 1.4.11 Contraste no textual (borde de control ≥ 3:1); DESIGN.md § Input/Select («Borde `--color-border-control` (no `--color-border`, reservado a hairlines decorativas)»; alturas 34/36 px)
Rutas: todo formulario con `Combobox`: `/solicitudes/nueva` (editor de ítems), `/bodega/guias/*`, `/combustibles/pagos` y `pagos/nueva`, `/ti/tickets`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`… (48 usos en `grep -rn "<Combobox"`)
Archivo: components/ui/combobox.tsx:143 (`border border-(--color-border)`, `sm:h-8`, `rounded-(--radius-sm)`)
Evidencia: [sólo estático; contraste calculado con los tokens de `globals.css`] `--color-border` oklch(0.925) sobre blanco = 1,25:1; `--color-border-control` = 3,37:1; `Input` = `sm:h-[34px]`, `SelectTrigger` = `sm:h-9`, `Combobox` = `sm:h-8`.
```
"h-11 sm:h-8 w-full rounded-(--radius-sm) border border-(--color-border) bg-(--color-surface) pl-7 pr-7 text-[1rem] sm:text-sm",
```
(el comentario de las líneas 141-142 dice «igual que Input/Select»: en móvil —44 px y 16 px— sí, desde `sm` no).
Impacto: el selector de trabajador o equipo —el control más usado en los formularios de terreno— casi no se distingue del fondo blanco (el límite del campo no cumple 3:1) y desalinea la fila de controles (32 vs 34 vs 36 px).
Corrección: `combobox.tsx:143` → `border-(--color-border-control) hover:border-(--color-border-control-hover) sm:h-[34px] rounded-(--radius-md)` y comprobar el borde de error (`aria-invalid` del `Field` ya no se aplica: agregar `error` como `Input`).
Novedad: Nuevo

### PRI-19 — `StateBadge`/`MetaBadge` muestran el valor crudo del enum cuando el estado no está en el mapa
Severidad: Low
Regla: app/(app)/AGENTS.md A6 («nunca muestres el valor crudo de enum (`SUBMITTED`)»); Checklist: terminology consistency
Rutas: toda pantalla con `StateBadge`/`MetaBadge`/`metaFor` (≈ 30 archivos); el rastreo no encontró casos en las 220 rutas leídas (`rawEnums` sólo trae variables de entorno y `HISTORICAL_UNSPECIFIED` en `/admin/flota-catalogos/productos-combustible`, que no es un badge)
Archivo: components/states/state-badge.tsx:262-269 (`?? { label: state, variant: "default", family: "neutral" }` en cada rama de `getStateMeta`), 320 (`metaFor`: `map[state] ?? { label: state, variant: "default" }`)
Evidencia: [sólo estático]
```
default: return ITEM_STATE_META[state as ItemStatus] ?? { label: state, variant: "default", family: "neutral" }
```
Un estado nuevo en el esquema (`pending_review`, `PARTIALLY_RECEIVED`) se pinta tal cual como texto gris sin aviso ni test que lo detecte; además las descripciones largas de cada estado van sólo en `title` (no accesibles por teclado ni táctiles).
Impacto: la próxima migración que agregue un estado deja una insignia con el identificador interno en pantalla hasta que alguien lo note; el glosario por `title` no llega al teléfono.
Corrección: en `state-badge.tsx` el fallback debe humanizar (`state.replace(/_/g, " ")` en caja de oración) y registrar un `console.warn` fuera de producción; un test que recorra los enums de `lib/validation` contra `*_STATE_META` (como `modal-alto-estable.test.ts`); la descripción larga a `Tooltip` con botón enfocable o al texto secundario de la fila.
Novedad: Nuevo

### PRI-20 — `app/global-error.tsx` usa un token inexistente y no tiene el estilo de la plataforma
Severidad: Low
Regla: DESIGN.md § Color («Nunca hardcodear… siempre `var(--color-*)` del tema»); WCAG 2.2 1.4.3/2.5.8
Rutas: cualquier ruta si el layout raíz falla (no reproducible sin forzar el error)
Archivo: app/global-error.tsx:22 (`background: "var(--color-neutral-100)"`), 18-25 (botón de 0,5 rem × 1,25 rem, 14 px), 47-61
Evidencia: [sólo estático] `grep -rn "neutral-100" app components lib` → sólo esa línea; `--color-neutral-100` no existe en `app/globals.css` (el tema define `--color-surface-2/3`, no `neutral-*`). La declaración es inválida en tiempo de cálculo: el botón queda sin fondo. El componente reemplaza al layout raíz, así que además `next/font` (Exo/Myriad) no se aplica (usa `system-ui`) y no hay `<h1>`: el título es un `<p>`.
Impacto: la pantalla de «error crítico» —la única que ve quien no puede ni cargar el shell— muestra un botón «Recargar» sin relleno, de ≈ 34 px de alto (bajo 44 px en teléfono) y sin encabezado para el lector.
Corrección: `global-error.tsx` → fondo `var(--color-surface-2)` (o un hex documentado si el CSS global no se carga aquí), `minHeight: 44`, `<h1>` en lugar del `<p>` del título y `role="alert"` en el contenedor. El texto ya dice «recarga la página»; ver también UI-TRV-4 (AUDITORIA_UI_MANTENCION_2026-11-28.md) por el contenido.
Novedad: Nuevo (UI-TRV-4 sólo trata el contenido del mensaje)

### PRI-21 — `ExportDialog` usa el ícono de filtro (`Funnel`) en «Descargar» y rótulos locales en vez de `Field`
Severidad: Low
Regla: AGENTS.md raíz («ALWAYS use `Field`…»; `EXPORT_ICON` único: DESIGN.md § Exportar, UX-08); app/(app)/AGENTS.md A6 (exportar: ícono `EXPORT_ICON`)
Rutas: toda pantalla con `ExportDialog` (Bodega, Entregas, Compras, Facturación…)
Archivo: components/export-dialog.tsx:4 (`import { Funnel }`), 189-193 (botón «Descargar» con `<Funnel size={13}>`), 149-151 y 163-165 (`<label className="text-xs font-medium text-[var(--color-text-subtle)]">`)
Evidencia: [sólo estático]
```
<a href={buildUrl()} download><Funnel size={13} className="mr-1.5" />Descargar</a>
```
El disparador del diálogo sí usa `EXPORT_ICON` (línea 123); el botón que descarga lleva un embudo (ícono de «filtrar»). Los rótulos de «Faena» y «Estado» son `<label>` crudos en `text-subtle` de 12 px, no `Field`; el `Select` de estado además se nombra «Filtrar por estado» (`aria-label`), distinto del rótulo visible «Estado» (WCAG 2.5.3).
Impacto: el ícono de la acción final no corresponde a lo que hace (descargar un Excel) y el diálogo no hereda helper/error de `Field`.
Corrección: `export-dialog.tsx` → `<EXPORT_ICON/>` en «Descargar», `Field label="Faena"`/`"Estado"` con `htmlFor`, y quitar el `aria-label` del `SelectTrigger` (o hacerlo coincidir con el rótulo).
Novedad: Nuevo

### PRI-22 — La campana de notificaciones muestra «Sin notificaciones» cuando la consulta falla y revierte en silencio «Marcar todas leídas»
Severidad: Low
Regla: DESIGN.md § Estados de UI (Error: «causa + reintentar»); interfaces de faena: mala conectividad (estados pendiente/error/reintento); Checklist: mutation success/error feedback
Rutas: todas las del shell `(app)` (la campana está en la `TopBar`)
Archivo: components/layout/notification-bell.tsx:13 (`const { data, isLoading } = useNotifications()`, sin `isError`) y 139-143 (`isLoading ? "Cargando..." : "Sin notificaciones"`); lib/hooks/use-notifications.ts:25-29 (`throw new Error("Error al cargar notificaciones")`), 70-74 y 104-108 (`onError` sólo restaura el caché)
Evidencia: [sólo estático]
```
{!data || data.items.length === 0 ? ( ... <p>{isLoading ? "Cargando..." : "Sin notificaciones"}</p>
onError: (_err, _vars, context) => { if (context?.prev) queryClient.setQueryData([NOTIFICATIONS_KEY], context.prev) }   // sin toast
```
Con `/api/notifications` caído (`!res.ok` o sin red) `data` es `undefined` y el panel afirma que no hay notificaciones; «Marcar todas leídas» baja el contador a 0 de inmediato y, si la acción falla, lo devuelve sin ningún aviso.
Impacto: en una faena con señal intermitente la persona lee «Sin notificaciones» en vez de «No se pudo cargar», y puede creer que marcó como leídas notificaciones que siguen pendientes (aprobaciones, avisos de recepción).
Corrección: en `notification-bell.tsx` leer `isError` y mostrar «No se pudieron cargar las notificaciones» con un botón «Reintentar» (`refetch`); en `use-notifications.ts` llamar a `toast.error` en los dos `onError`. El panel (desktop y móvil) comparte `NotificationPanel`, así que se arregla una vez.
Novedad: Nuevo

### PRI-23 — Primitivos documentados que no existen o no hacen lo que dice la documentación (`ErrorState`, `RowActions`, `icon-mobile`)
Severidad: Low
Regla: components/AGENTS.md («Fix Shared UI Problems at the Correct Layer»); DESIGN.md § Componentes, § Estados de UI, § Button
Rutas: no aplica (documentación); consecuencia en las pantallas que debían usar los primitivos (ver PRI-07 para `RowActions`)
Archivo: DESIGN.md (tabla «Estados de UI»: «Error | `<ErrorState>` (causa + reintentar)»; § Componentes: «EmptyState / ErrorState»; § Button: «`icon-mobile`/`icon-mobile-sm` (fuerzan el tamaño táctil también en desktop)», «6 variantes + 7 tamaños»; «Componentes (`components/ui/`, 50)»); components/ui/button.tsx:20-52 (7 variantes: existe `ghost-danger`) y 60-61; ls components/ui
Evidencia: [ejecución de `grep`/`ls`, estático]
- `grep -rn "ErrorState" app components lib` → sin definición ni uso; `ls components/ui | grep -i error` vacío. Un error de carga de una lista o de un panel no tiene componente compartido: la única salida es `error.tsx` de ruta.
- `components/ui/button.tsx:60-61`: `"icon-mobile": "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0"` e `"icon-mobile-sm": "h-11 w-11 sm:h-[30px] sm:w-[30px] p-0"` son idénticos a `icon` e `icon-sm`: no «fuerzan el tamaño táctil también en desktop».
- `components/ui/` tiene 83 `.tsx` sin contar pruebas (DESIGN.md dice 50) y `Pagination` (cliente) convive con `ServerPagination`, mientras DESIGN.md afirma «Pagination: componente compartido único».
```
"icon-mobile":    "h-11 w-11 sm:h-[34px] sm:w-[34px] p-0",   // = "icon"
```
Impacto: quien confía en la documentación usa `icon-mobile` creyendo obtener 44 px en escritorio (documentación y cobranza lo usan para `⋯`), busca un `ErrorState` que no existe y termina armando un aviso local; los agentes que siguen AGENTS.md citan `RowActions` y `ErrorState` como si existieran.
Corrección: o se crean (`ErrorState` con título, causa y `onRetry`; `RowActions`, ver PRI-07) o se quitan de DESIGN.md/AGENTS.md; en `button.tsx` dar a `icon-mobile`/`icon-mobile-sm` `sm:h-11 sm:w-11` (o eliminarlos y documentar `icon`); actualizar el conteo y la nota de paginación.
Novedad: Nuevo

### PRI-24 — Estados compartidos silenciosos: la carga de `DataTable`, el cambio de página y el error de ruta no se anuncian
Severidad: Low
Regla: WCAG 2.2 4.1.3 Mensajes de estado (AA); DESIGN.md § Estados de UI («Carga parcial: Skeleton / loading en DataTable»; «Error: causa + reintentar»); ya cubierto en `SkeletonPage` (`role="status"`, UI-TRV-3)
Rutas: toda tabla (`DataTable`), toda paginación cliente, cualquier ruta que caiga en `app/(app)/error.tsx`
Archivo: components/ui/data-table.tsx:426-433 y 463-466 (skeleton sin `aria-busy` ni texto); components/ui/pagination.tsx:34-41 (`<div>`, no `<nav>`; sin región viva para «21 – 40 de 163») frente a components/ui/server-pagination.tsx:17-20 (`<nav aria-label="Paginación">`); app/(app)/error.tsx:23-44 (`EmptyState as="h1"` sin `role="alert"` ni foco)
Evidencia: [sólo estático] `grep -n "aria-busy\|role=\"status\"" components/ui/data-table.tsx components/ui/pagination.tsx components/ui/empty-state.tsx "app/(app)/error.tsx"` → vacío. El `EmptyState` de «Sin resultados» (cuando el filtro del TopBar vacía la tabla) tampoco se anuncia. `error.tsx` además pasa `icon={<Warning size={24} />}` a una prop que ya no se pinta.
Impacto: con lector de pantalla, filtrar una tabla, paginar o llegar a «Algo salió mal» no produce ningún anuncio, y el foco se queda en un control que desapareció (queda en `body`).
Corrección: `DataTable`: `aria-busy={loading}` en el contenedor y un `<span className="sr-only" role="status">` con «Cargando…», `role="status"` en el contador de filas/`EmptyState`; `pagination.tsx`: `<nav aria-label="Paginación">` y `aria-live="polite"` en el rango; `error.tsx`: `role="alert"` y enfocar el título al montar.
Novedad: Nuevo

### PRI-25 — La barra superior mezcla alturas de 28, 30, 32 y 34 px y la miga de pan sólo existe desde 1280 px
Severidad: Low
Regla: DESIGN.md § TopBar («Desktop: el breadcrumb lo pasa cada página…») y A2 («los controles de la barra miden lo mismo, 34 px desde `sm`»); Checklist: terminology/control consistency
Rutas: todas las del shell a ≥ 1024 px (medido `/admin/usuarios` a 1440 px); miga: toda pantalla con `breadcrumb` (detalles: `/compras/[id]`, `/solicitudes/[id]`, `/mantencion/equipos/[id]`…)
Archivo: components/layout/top-bar.tsx:232-236 (`<div className="hidden min-w-0 xl:block …">` para el `breadcrumb`), 316-326 («Ir a…» `sm:h-[34px]`), 342 (búsqueda `h-[34px]`); components/ui/page-header.tsx:80-108 (el `breadcrumb` sólo va al contexto, el bloque local nunca lo dibuja); components/layout/notification-bell.tsx:29 y app-launcher.tsx:87 (`h-8 w-8`); acciones de página con `Button size="sm"` (30 px)
Evidencia: [ejecución] `/admin/usuarios` a 1440 px, medidas por Tab: «Nuevo usuario» 120×30 y «Invitar» 75×30 (`size="sm"`), «Ir a…» 130×34, «Filtrar en esta página» 224×34, «Apps» y «Notificaciones» 32×32; los enlaces de la miga miden 28×16 y 78×16. [estático] la miga se pinta sólo desde `xl` (≥ 1280 px) y nunca bajo `lg`.
Impacto: una fila con cuatro alturas distintas parece desalineada; entre 1024 y 1279 px (el ancho de un laptop con el menú abierto) y en el teléfono no hay miga ni «Volver» en las pantallas de detalle, que DESIGN.md dice mostrar «en Desktop».
Corrección: `top-bar.tsx`: miga desde `lg` (con `[&_a]:truncate` ya presente) o documentar `xl` en DESIGN.md; llevar las acciones de página a `size="default"` (34 px) dentro de la TopBar o unificar `Apps`/campana a 34 px (`h-[34px] w-[34px]`); en móvil, dibujar el penúltimo nivel como un enlace «‹ {nivel}» en el bloque local de `PageHeader`.
Novedad: Nuevo

### PRI-26 — El filtro de la TopBar muestra dos «×» (la nativa de Chrome y la propia) y la propia mide 16×16 px
Severidad: Low
Regla: WCAG 2.2 2.5.8 Tamaño del objetivo (mínimo 24 px; la excepción «Equivalente» no aplica: el campo no ofrece otro control de 24 px); Checklist: duplicated text search / terminology consistency
Rutas: todas las que muestran el filtro del shell (≥ 640 px): `/admin/*` catálogos, `/ti/licencias`, `/flota/conductores`, etc. (medido en `/admin/usuarios`)
Archivo: components/layout/top-bar.tsx:330-358 (`<input type="search">` más un `<button aria-label="Limpiar filtro" className="… h-4 w-4 …">` propio en 350-357); app/globals.css (sin regla `::-webkit-search-cancel-button`: `grep -n "search-cancel" app/globals.css` vacío)
Evidencia: [ejecución] `/admin/usuarios` a 1440 px, tras escribir «ale»: `button[aria-label="Limpiar filtro"]` = 16×16 px y, junto a él, la «×» azul nativa de Chrome para `type=search`. Captura `qa/reports/uiux-2026-12-03/PRI-topbar-search-clear-desktop.png`.
```
<input type="search" ... />          // Chrome dibuja su propio cancelar
{searchQuery && <button ... className="absolute right-1.5 flex h-4 w-4 ..." aria-label="Limpiar filtro"><X size={11} /></button>}
```
Impacto: dos controles que hacen lo mismo, uno azul y fuera del sistema de colores, y el propio de 16 px (difícil de acertar con ratón o trackpad); el foco por teclado ya limpia con Esc, pero eso no se anuncia.
Corrección: en `top-bar.tsx` ocultar la nativa con `[&::-webkit-search-cancel-button]:appearance-none` (o una regla global en `globals.css`) y llevar el botón propio a ≥ 24 px (`h-6 w-6`, ícono de 12 px).
Novedad: Nuevo

### PRI-27 — En el teléfono «Columnas» sigue visible y no cambia nada: las tarjetas móviles ignoran la visibilidad de columnas
Severidad: Low
Regla: app/(app)/AGENTS.md TB6 (la tarjeta móvil es la unidad principal); Checklist: responsive overflow and clipping / control que no hace nada
Rutas: `/solicitudes` (verificada a 390 px) y las otras 10 listas que combinan `enableColumnToggle` con `renderMobileCard`: `/compras`, `/control-operacional` (activos), `/ti/bajas`, `/ti/tickets`, `/ti/asignaciones`, `/ti/mantenciones`, `/ti/activos`, `/prevencion/pdtp/acciones`, `/admin/taxonomia-sst`, `/admin/desviaciones`
Archivo: components/ui/data-table.tsx:285-301 (la barra con «Columnas» sólo se oculta bajo `sm` cuando `!enableColumnToggle`, línea 300), 340-375 (el menú actúa sobre `visibleKeys`), 382 (`TableRoot … className="hidden md:block"` cuando hay `renderMobileCard`), 456-482 (las tarjetas las emite `renderMobileCard` sin `visibleKeys`)
Evidencia: [ejecución] captura `qa/reports/uiux-2026-12-03/PRI-audit-solicitudes-mobile.png`: a 390 px el botón «Columnas» (con engranaje) aparece sobre la lista de tarjetas; la tabla está oculta, así que marcar o desmarcar columnas no modifica ninguna tarjeta.
```
onlyTableControls && !enableColumnToggle && "max-sm:hidden",     // con enableColumnToggle la fila se queda en móvil
<TableRoot ... className={renderMobileCard ? "hidden md:block" : undefined}>
```
Impacto: en el teléfono hay un control con aspecto de configuración que no tiene efecto; se suma a la fila de filtros (más alto que el resto) y confunde a quien espera ocultar datos de la tarjeta.
Corrección: en `data-table.tsx` ocultar el selector de columnas y la densidad bajo `md` cuando hay `renderMobileCard` (`max-md:hidden` sobre el contenedor de «Columnas»); el resto de la fila (buscador, acciones) sigue.
Novedad: Nuevo

