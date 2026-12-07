# UIUX-15 — TB4: el primitivo `RowActions` que exigen las reglas no existe y cada lista arma su propio menú «⋯» o repite 2–6 botones iguales por fila

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1103-1250._

---

#### UIUX-15 — TB4: el primitivo `RowActions` que exigen las reglas no existe y cada lista arma su propio menú «⋯» o repite 2–6 botones iguales por fila

**Severidad:** Medium

**Regla incumplida:** app/(app)/AGENTS.md TB4; components/AGENTS.md («per-row actions repeated as several buttons → `RowActions` (`components/ui/row-actions.tsx`); never a page-local menu»); DESIGN.md/AGENTS.md vs código (discrepancia)

· TB4; components/AGENTS.md (primitivo único); DESIGN.md §Estados de UI

· TB4 («nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`)

· TB4 («Nunca tres botones iguales repetidos en cada fila»; editar/eliminar en `RowActions`); `components/AGENTS.md` (per-row actions → `RowActions`)

· TB4 («Editar, eliminar, duplicar… van en RowActions; Eliminar último, en text-danger, con ConfirmDialog»; «máximo una acción contextual por fila»)

· TB4 · components/AGENTS.md («per-row actions repeated as several buttons → RowActions; never a page-local menu») · TB1/TB6

· app/(app)/AGENTS.md TB4 («Nunca tres botones iguales repetidos en cada fila… el detalle se abre con clic en la fila o en la identidad, no con un botón «Ver»»), components/AGENTS.md («per-row actions … → `RowActions` (`components/ui/row-actions.tsx`)»)

· TB4 (acciones frecuentes a la vista, raras en el menú; historial va en `RowActions`) y «Nunca tres botones iguales repetidos en cada fila»

· TB4 (como máximo una acción contextual visible por fila; el detalle se abre desde la identidad; editar/anular van en `RowActions`)

· TB4 (como máximo una acción visible por fila, el resto en `RowActions` con `aria-label="Acciones de <identidad>"`)

· TB4, TB6

**Rutas afectadas:** `/admin/usuarios` (verificada: Editar · Desactivar · Eliminar visibles en cada fila), `/solicitudes` (icono «Eliminar» por fila), `/admin/faenas`, `/admin/trabajadores`, `/admin/proveedores`, `/admin/productos`, `/admin/equipos`, `/admin/centros-costo`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/entregas`, `/bodega`, `/ti/mantenciones`, `/ti/asignaciones`, `/prevencion/documentacion`, `/prevencion/capacitacion`, `/prevencion/inspecciones/plantillas`

Además (SCN-13): `/entregas`, `/bodega` (menú de fila de stock), `/ti/asignaciones`, `/ti/mantenciones`, `/prevencion/capacitacion`, `/prevencion/documentacion`, `/prevencion/inspecciones/plantillas`, `/facturacion/cobranza`, `/combustibles/fuentes`, `/admin/*` (catálogos con `CatalogRowActions`)

Además (SCN-37): `/admin/cargos` (4 por fila), `/admin/productos` (4), `/admin/usuarios` (3), `/admin/faenas` (3), `/admin/epps` y `/admin/productos/familias` (3), `/admin/inventario-faena` (3), `/entregas` (3); además `/admin/centros-costo`, `/admin/proveedores`, `/admin/trabajadores`, `/admin/equipos`, `/admin/tipos-activo`, `/admin/flota-catalogos/propietarios`, `/combustibles/vehiculos` y `/combustibles/proveedores-combustible` (2 por fila vía `CatalogRowActions`)

Además (ADM-11): /admin/usuarios (3), /admin/cargos (hasta 5), /admin/productos (4), /admin/productos/familias (3), /admin/faenas (3), /admin/trabajadores, /admin/proveedores, /admin/equipos, /admin/centros-costo, /admin/tipos-activo, /admin/flota-catalogos/vehiculos, /admin/flota-catalogos/proveedores-combustible, /admin/flota-catalogos/propietarios (2); /admin/escenarios-emergencia, /admin/flota-catalogos/tipos-equipo, …/productos-combustible (botones de texto «Editar»+«Desactivar» en el 100 % de las filas)

Además (ADQ-04): `/solicitudes`, `/compras` (registro de OC)

Además (ADQ-05): `/entregas`

Además (CMB1-06): `/combustibles/fuentes` (tabla «Archivos importados»), `/combustibles/fuentes/archivos`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/medios`

Además (CMB2-03): `/combustibles/cargas`

Además (OPE-07): `/control-operacional`, `/flota/turnos`, `/bodega/guias`, `/flota/traslados` (un «Anular» por fila), `/ti/mantenciones`

Además (PV1-07): /prevencion/pdtp/[programId]/editar

Además (PV2-28): /prevencion/coordinacion

**Archivo y líneas:**
components/ui/ (no hay `row-actions.tsx`; `ls components/ui | grep row` vacío); implementaciones locales: components/admin/catalog-row-actions.tsx:9-100 (dos o tres botones de icono siempre visibles), app/(app)/bodega/stock-row-menu.tsx:46, app/(app)/entregas/deliveries-table.tsx:60, app/(app)/ti/mantenciones/maintenance-table.tsx:88, app/(app)/ti/asignaciones/assignments-table.tsx:121, app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:95, app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:159, app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:452

Además (SCN-13): la regla está en `app/(app)/AGENTS.md:195-199` y `:245`, `components/AGENTS.md:33-34`, `DESIGN.md:478` y `:935` (`<ErrorState>`); no existe `components/ui/row-actions.tsx` ni `components/ui/error-state.tsx` (`ls`). Implementaciones locales: `app/(app)/entregas/deliveries-table.tsx:4`, `app/(app)/bodega/stock-row-menu.tsx:4`, `app/(app)/ti/asignaciones/assignments-table.tsx:5`, `app/(app)/ti/mantenciones/maintenance-table.tsx:161` (función local `RowActions`), `app/(app)/combustibles/fuentes/imported-files-table.tsx:93` (otra `RowActions` local), `app/(app)/prevencion/capacitacion/training-occurrence-list.tsx:12`, `app/(app)/prevencion/documentacion/documentacion-view-table-row.tsx:3`, `…/documentacion-view-folder-row.tsx:4`, `app/(app)/prevencion/inspecciones/plantillas/_components/template-actions.tsx:3`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:5`, `components/admin/catalog-row-actions.tsx`

Además (SCN-37): `components/admin/catalog-row-actions.tsx:38-100` (Editar + Activar/Desactivar como dos botones fijos, consumido por 10 listas: `supplier-table.tsx`, `vehicle-catalog-items.tsx`, `cost-center-list.tsx`, `product-list.tsx`, `owner-list.tsx`, `asset-type-list.tsx`, `faenas-list.tsx`, `worker-list.tsx`, `equipment-list.tsx`, `supplier-list.tsx`); `app/(app)/admin/usuarios/user-list.tsx:160-175`; `app/(app)/admin/cargos/catalog.tsx:119-135`

Además (ADM-11): components/admin/catalog-row-actions.tsx:38-100 (dos botones icónicos por fila: lápiz y toggle); app/(app)/admin/usuarios/user-list.tsx:151-184 (lápiz, toggle y papelera); app/(app)/admin/cargos/catalog.tsx:117-150 (Editar, Alias, Fusionar, Revisado, Desactivar); `ls components/ui/row-actions.tsx` → «No existe el fichero»

Además (ADQ-04): `app/(app)/solicitudes/request-list.tsx:76-115` (`DeleteRequestButton`, icono `Trash` ghost) y usos en `:223` (tarjeta) y `:309` (fila); `app/(app)/compras/oc-list-rows.tsx:112-171` (fila: badge + «Emitir OC» + botón `Trash` de 24 px) y `:269-306` (tarjeta: «Emitir OC» + «Eliminar OC»).

Además (ADQ-05): `app/(app)/entregas/deliveries-table.tsx:44-77` (`DeliveryRowActions`, `DropdownMenu` propio con un solo ítem), `:238-266` (celda «Comprobante»: botón «Comprobante» + botón «Archivo» + menú ⋯), `:120-126` y `:203-208` (`<a href="/bodega/trazabilidad/trabajador/…">`).

Además (CMB1-06): `app/(app)/combustibles/fuentes/imported-files-table.tsx:35-72` (función local **llamada `RowActions`**: `Ver` + `Rechazos` + `Revertir`), `:129`; `ajustes/mandantes/mandantes-table.tsx:95-104` y `ajustes/medios/supply-media-table.tsx:88-97` (`Editar` + `Desactivar` en cada fila)

Además (CMB2-03): `app/(app)/combustibles/cargas/bitacora-table.tsx:244`, `:255-266` (columna «Acciones» con `ReviewRequestControl` + Ficha del equipo + Fotos + Historial); `components/ui/row-actions.tsx` (primitivo no usado)

Además (OPE-07): `app/(app)/control-operacional/operational-assets-table.tsx:419-430` («Combustible» + «Ver» en cada fila, además del código ya enlazado en :285); `app/(app)/flota/turnos/shift-day-view.tsx:174-179,240,254` («Editar» + «Anular» secundarios en cada turno); `app/(app)/bodega/guias/guides-table.tsx:114-121` (botón «Ver» con ícono de camión, el número ya es enlace en :98); `app/(app)/flota/traslados/transfers-table.tsx:70-76` («Anular» como botón en cada fila vigente); `app/(app)/flota/turnos/shift-day-view.tsx:121` + `day-mark-control.tsx:64-68` («Marcar día» en las seis filas aunque ninguna tenga qué marcar); `app/(app)/ti/mantenciones/maintenance-table.tsx:58-95` (función local `RowActions`: «Editar» visible en cada fila + menú «⋯» sólo con «Anular»)

Además (PV1-07): app/(app)/prevencion/pdtp/[programId]/editar/tabs/actividades-tab.tsx:325-348 (↑ ↓ Duplicar [Adoptar revisión] Editar/Configurar Retirar), :327-328 (`aria-label="Subir"` / `aria-label="Bajar"`)

Además (PV2-28): app/(app)/prevencion/coordinacion/engagements-workbench.tsx:129-181 (`TableRoot` + `Table` con 8 columnas; «Agregar medida» y «Cerrar» en cada fila abierta, :180-181)

**Evidencia:** [ejecución + estático] `/admin/usuarios` a 1440 px: cada fila tiene 3 botones de 32×32 («Editar usuario X», «Desactivar usuario X» —`type=submit`—, «Eliminar usuario X»), 3 paradas de Tab por fila. Los nombres accesibles divergen: «Acciones de {x}», «Más acciones de {x}», «Acciones para {x}», «Acciones del folio {x}», «Más acciones» (sin identidad en `oc-actions.tsx:290`, `taxonomy-actions.tsx:50`, `pdtp/[programId]/page.tsx:266`, `asset-next-action.tsx:184`); tamaños: `size="icon-sm"` (30 px), `size="icon"` (34), `size="sm"`, `h-8 w-8`, `h-11 w-11 md:h-8 md:w-8`.

Evidencia adicional (SCN-13): [sólo estático]
```
$ ls components/ui/row-actions.tsx components/ui/error-state.tsx → No existe el fichero
rg '<RowActions' → 4 usos, ambos de funciones locales homónimas (ti/mantenciones, combustibles/fuentes)
```

Evidencia adicional (SCN-37): [ejecución] `crawl.ndjson` `tables[].maxActionsPerRow ≥ 3` y `rowActionMenus = 0` en esas 8 rutas (ej. `/admin/cargos` = 4, `/admin/productos` = 4).

Evidencia adicional (ADM-11): [ejecución] `crawl.ndjson` `maxActionsPerRow`: cargos 4, productos 4, faenas 3, usuarios 3, familias 3; las demás 2. El documento (TB4, `components/AGENTS.md`, `DESIGN.md`) exige `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`), pero el archivo no existe en el repo: `grep -rn "export function RowActions" components app` sólo halla copias locales (`entregas/deliveries-table.tsx`, `combustibles/fuentes/imported-files-table.tsx`). Las listas de admin importan `CatalogRowActions`, que no es ese primitivo. Captura: `qa/reports/uiux-2026-12-03/ADM-usuarios-acciones-fila-desktop.png`.

Evidencia adicional (ADQ-04): [sólo estático] El borrado es destructivo (solicitud con historia; OC con facturas) y hoy está a un clic, sin menú, en cada fila; en la lista de OC una misma celda «Estado» aloja badge + verbo + icono destructivo. `components/ui/row-actions.tsx` existe para esto y `app/(app)/AGENTS.md` TB4 lo prescribe. El `ConfirmDialog` sí está (bien), pero el blanco de 24 px (`size-6`, `oc-list-rows.tsx:129`) queda pegado al botón primario.

Evidencia adicional (ADQ-05): [ejecución] `crawl.ndjson` `/entregas` admin/escritorio: `maxActionsPerRow: 3` y la columna «Comprobante» repite el mismo botón en el 100 % de las filas (25 filas). [sólo estático] Una fila con adjunto muestra dos botones `secondary` casi idénticos (Comprobante / Archivo) y, con `deliveries:void`, un tercer control; el menú «Más acciones» no es `RowActions` (`aria-label` «Más acciones de la entrega X» en vez de «Acciones de …»). El nombre del trabajador enlaza con `<a>` (recarga completa) en vez de `Link`.

Evidencia adicional (CMB1-06): [ejecución] `crawl.ndjson` `/combustibles/fuentes/archivos` → `tables[0].maxActionsPerRow: 2`, `rowActionMenus: 0`, columna «Acciones» = «Ver Revertir» en las 25 filas; `/combustibles/ajustes/medios` → «Editar Desactivar» en las 6 filas; captura `qa/reports/uiux-2026-12-03/shots/admin-desktop/combustibles__ajustes__medios.jpg`. `components/ui/row-actions.tsx` **no existe** ni existió en el historial (`git log -- components/ui/row-actions.tsx` vacío): el contrato cita un archivo inexistente y por eso cada lista reimplementa el suyo (hay `components/admin/catalog-row-actions.tsx`, otra variante, y las 17 listas que dicen usar `RowActions`).

Evidencia adicional (CMB2-03): [ejecución + estático] el sondeo de `/combustibles/cargas?periodo=2026-10` cuenta hasta 5 controles en una fila (casilla + 4 íconos; `CMB2-cargas-nov-desktop.png` muestra «Pedir revisión» y «Ficha del equipo» en cada fila). La celda renderiza hasta cuatro `<Link>`/`<Button>` de 32 px (`h-8 w-8`) con ícono Flag/Truck/Camera/ClockCounterClockwise y nombre sólo en `aria-label`/`title`. En la tarjeta móvil sólo van «Pedir revisión» y «Abrir» (línea 289-292), es decir el mismo conjunto ya se reduce a 2 donde importa. Ninguna fila usa `RowActions`.

Evidencia adicional (OPE-07): [ejecución/estático] captura `OPE-turnos-desktop.png` (seis botones «Marcar día» idénticos) y `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (siete botones «Ver» iguales a la derecha de siete números ya enlazados); captura `OPE-traslados-desktop.png` (columna «Acciones» con «Anular» en cada fila vigente); en el panel operacional cada fila lleva `<Button variant="ghost">Combustible</Button><Button variant="ghost">Ver</Button>` y la identidad `VehicleIdentity … href` también enlaza a la ficha (tres entradas al mismo destino).
[ejecución] crawl propio de `/ti/mantenciones` (admin): la columna de acciones trae «Editar» en el 94 % de las filas; `/ti/asignaciones`: «Custodia = Vigente» 80 % y «Acuse = Con acuse» 80 % (también en el umbral de TB2). [estático] `AGENTS.md`/`app/(app)/AGENTS.md` TB4 y `components/AGENTS.md` citan `components/ui/row-actions.tsx`, pero ese […]

Evidencia adicional (PV1-07): [ejecución] tablas de /editar: cabeceras `Seleccionar|N°|Actividad|Guía de ejecución|Objetivo|Acciones`, 87 filas, columna «Acciones» idéntica en 100 % de las filas (`repeated: "↑ ↓ Duplicar Editar Retirar"`), `maxActionsPerRow=6`. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__pdtp-2026-v1__editar.jpg.
`<Button … aria-label="Subir">↑</Button>` (x87) — el lector de pantalla anuncia 87 veces «Subir», «Bajar», «Editar», «Retirar» sin decir de cuál actividad.

Evidencia adicional (PV2-28): [código] usa `TableRoot` (correcto) pero no `DataTable`/`renderMobileCard`; la fila trae asunto, contraparte, tipo, faena, medidas y estado, con dos botones secundarios de igual peso.

**Impacto concreto:** TB4 prohíbe «tres botones iguales repetidos en cada fila» y exige `aria-label="Acciones de <identidad>"`; sin un primitivo, cada pantalla lo decide: el lector no puede distinguir «Más acciones» de la fila 3 de la fila 4, y el objetivo táctil varía entre 30 y 44 px.

También (SCN-13): la regla TB4 («`aria-label="Acciones de <identidad>"`, Eliminar último en `text-danger` con confirmación») no tiene primitivo que la haga cumplir, de modo que cada tabla decide su orden, su rótulo accesible y si confirma; quien siga la guía busca un archivo que no existe y crea otro menú local. `ErrorState` tampoco existe: el patrón real es `EmptyState tone="danger"` […]

También (SCN-37): en filas de 20–59 registros hay 60–240 botones de ícono iguales (el nombre accesible sólo cambia por el sufijo); el toggle activa/desactiva sin confirmar (SCN-24) a un clic de la fila.

También (ADM-11): filas con iconos sin texto que significan acciones distintas (editar / alias / fusionar / activar) y de riesgo distinto sin jerarquía: se tocan por error y obligan a pasar el cursor para saber cuál es cuál (`title` sólo en escritorio).

También (ADQ-04): un clic accidental sobre un icono de 24 px junto a «Emitir OC» abre un diálogo destructivo en la lista que más se usa a diario; y la columna de acciones de cada módulo se comporta distinto (aquí icono, en Entregas menú, en Propuestas texto).

También (ADQ-05): la fila de historial es ancha, ruidosa y se lee distinto a las demás; el bodeguero ve dos botones iguales y debe adivinar cuál abre el PDF de la plataforma y cuál el archivo firmado; el enlace con recarga completa pierde el estado SPA (filtros, scroll).

También (CMB1-06): el detalle de un archivo importado sólo se abre con un botón «Ver» (la fila y el nombre del archivo no son clicables); «Revertir» —irreversible— queda al mismo nivel y al lado de «Ver» en cada fila; en móvil las tres acciones van en la tarjeta.

También (CMB2-03): en 50 filas hay 150-200 íconos idénticos; un supervisor no distingue «Fotos» de «Historial» sin pasar el puntero (en tablet táctil no hay `title`), y los blancos de 32 px quedan bajo 44 px en pantallas táctiles ≥ 768 px.

También (OPE-07): ruido repetido ×25 filas, columna «Acciones» que ensancha la tabla y, sobre todo, acciones destructivas (Anular turno, Anular traslado) al mismo nivel visual que «Editar».

También (PV1-07): hasta ~435 botones en el DOM (87 filas × 5); el mismo patrón de nombre repetido impide trabajar con teclado/lector; «Retirar» (acción con efecto legal sobre el programa) está a un clic de «Editar» sin separación. Mover una actividad de la 70 a la 3 obliga a 67 clics en ↑.

También (PV2-28): en el teléfono la tabla de 8 columnas se desplaza de lado; «Cerrar» (irreversible: no hay reabrir, COO-02) queda pegado a «Agregar medida».

**Corrección:** crear `components/ui/row-actions.tsx` (`DropdownMenu` + `Button size="icon-mobile"` con `DotsThree`, prop obligatoria `label` → `Acciones de ${label}`, ítems `danger` al final con `ConfirmDialog`) y migrar `CatalogRowActions` y los 8 menús citados; luego quitar la referencia fantasma en `app/(app)/AGENTS.md`/`components/AGENTS.md` o dejarla correcta.

Variante (SCN-13): crear `components/ui/row-actions.tsx` (DropdownMenu + `DotsThree`, props `label` = identidad, `items[]` con `destructive` y `onSelect`/`href`, `Eliminar` forzado al final con `ConfirmDialog`) y migrar las 10 filas; corregir DESIGN.md:478/935 para que digan `EmptyState tone="danger"`.

Variante (SCN-37): ver SCN-13: `RowActions` (menú ⋯) con «Editar» y «Desactivar» (éste con `ConfirmDialog`), y `CatalogRowActions` pasa a ser un envoltorio de ese menú para que las 10 listas cambien en un solo archivo.

Variante (ADM-11): crear `components/ui/row-actions.tsx` (menú «Acciones de <identidad>», «Eliminar/Desactivar» al final en `text-danger` con confirmación) y hacer que `CatalogRowActions` lo use; dejar a la vista, como máximo, una acción contextual. Corregir la documentación si se decide otra solución.

Variante (ADQ-04): sustituir ambos por `RowActions` con un solo ítem «Eliminar solicitud/OC» (último, `text-danger`, abre el `ConfirmDialog` ya existente) y dejar a la vista sólo la acción TB3 («Emitir OC», «Enviar»). Hacerlo en la tarjeta móvil también.

Variante (ADQ-05): un único `RowActions` por fila con «Ver comprobante», «Ver archivo adjunto» y «Anular entrega» (último, danger); la identidad (código) como enlace al comprobante; `Link` para el trabajador. Si el comprobante es lo frecuente, dejarlo como única acción visible y mover «Archivo» al menú.

Variante (CMB1-06): crear de verdad `components/ui/row-actions.tsx` (`DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, «Eliminar/Revertir» último en `text-danger`) o corregir la documentación a `CatalogRowActions`; en la tabla de archivos, hacer del nombre del archivo el enlace a la ficha (TB4) y dejar `Rechazos` y `Revertir` en el menú; en mandantes y medios, `Editar` por […]

Variante (CMB2-03): dejar a la vista como máximo la acción de TB3 (decidir/corregir) y mover Ficha del equipo, Fotos, Historial y «Pedir que la revisen» a `RowActions` (`aria-label="Acciones de <equipo>"`); la identidad (`VehicleIdentity href`) ya abre el detalle.

Variante (OPE-07): crear el primitivo `RowActions` que la regla ya da por existente (`components/ui/row-actions.tsx`, a partir de `CatalogRowActions` y `StockRowMenu`; `DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, blanco ≥ 44 px) y usarlo con «Ver combustible» / «Editar» / «Anular» (en `text-danger`, último, con el `ConfirmDialog` que ya existe); quitar el botón «Ver» […]

Variante (PV1-07): `RowActions` con «Editar/Configurar», «Duplicar», «Adoptar revisión», «Retirar» (último, `text-danger`); reordenar con «Mover a posición…» o arrastre; dejar visible sólo «Configurar». Nombre accesible con N° de actividad.

Variante (PV2-28): `DataTable` con `renderMobileCard` y una sola acción TB3 («Agregar medida» si falta, «Cerrar» cuando no quedan abiertas) con el resto en `RowActions`.

**Novedad:** Nuevo

**Origen:** PRI-07, SCN-13, SCN-37, ADM-11, ADQ-04, ADQ-05, CMB1-06, CMB2-03, OPE-07, PV1-07, PV2-28
