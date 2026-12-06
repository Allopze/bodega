# OPE — Bodega, TI, Flota y Control operacional (auditoría 2026-12-03)

Alcance: las 38 rutas de `areas/OPE.tsv` (ver `OPE-cobertura.tsv`). Entorno: `127.0.0.1:3180`, HEAD `51aa0747c`, base `bodega_uiux_audit`. Capturas en `qa/reports/uiux-2026-12-03/OPE-*.png`.
Método: lectura de `page.tsx`, componentes cliente y `actions.ts` de cada ruta; sondeo propio con Playwright (escritorio y móvil, `ope-crawl.ndjson`) porque el servidor de desarrollo estuvo saturado y el rastreo común no había llegado a estas rutas. Las autorizaciones de las server actions se revisaron una por una (ver OPE-INFO-1). Los hallazgos marcados `[sólo estático]` no se reprodujeron en la app.
Novedad: se buscó por archivo y componente (adjust-panel, discard-panel, physical-inventory, fleet-table, fleet-filters, status-pills, bodega-view-tabs, traslados, turnos, shift-day-view, ranked-list, stock-table, documents-table, guide-form, guides-table, operational-assets-table, contract-cost, RowActions, evidence-photos, assignment-sheet, day-control, stock-row-menu, `useActionState`, «Failed to fetch») en los nueve documentos de auditorías previas del encargo. Las únicas coincidencias son de otros defectos (`physical-inventory.ts` por orden de bloqueos y año del código en `AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md`; `useActionState` en el formulario de OT de Mantención en `AUDITORIA_UI_MANTENCION_2026-11-28.md:2000`; `print-trigger` de la OT en `…:1399`; `loading.tsx` del breadcrumb de TI en `AUDITORIA_MODULO_TI_2026-11-08.md` U4; fotos huérfanas en D15). Por eso todos los hallazgos van como «Nuevo».

### OPE-01 — Los formularios `useActionState` no atrapan el rechazo de la acción: sin conexión, el error boundary descarta la pantalla con lo tecleado (ajuste, baja y conteo de bodega incluidos)
Severidad: High
Regla: Prioridad: integridad de datos / UX en mala conectividad (BRIEF §8: «que no se pierda lo tecleado al fallar la red»); contrato de `useOperation` (`lib/hooks/use-operation.ts`)
Rutas: `/bodega` (hoja «Registrar movimiento»: Ajuste, Baja o merma, Conteo físico), `/bodega/guias/[id]/editar`, `/ti/asignaciones`, `/ti/activos`, `/ti/activos/[id]`, `/ti/bajas`, `/ti/mantenciones`, `/ti/licencias`, `/ti/accesos`, `/ti/garantias`, `/ti/tickets/[id]`, `/flota/conductores`, `/flota/[id]/flota` (vencimientos, contrato, uso personal, documentos), `/flota/monitoreo` (OnWay)
Archivo: `app/(app)/bodega/adjust-panel.tsx:42-54`; `app/(app)/bodega/discard-panel.tsx:49-60`; `app/(app)/bodega/physical-inventory-panel.tsx:57-71`; `app/(app)/bodega/guias/guide-form.tsx:72`; `app/(app)/ti/asignaciones/assignment-sheet.tsx:82-96`; `app/(app)/ti/asignaciones/return-sheet.tsx:64`; `app/(app)/ti/asignaciones/transfer-sheet.tsx:69`; `app/(app)/ti/bajas/retirement-sheet.tsx:75`; `app/(app)/ti/mantenciones/maintenance-sheet.tsx:54`; `app/(app)/ti/activos/asset-form-sheet.tsx:42`; `app/(app)/ti/licencias/license-sheet.tsx:64`; `app/(app)/flota/conductores/driver-license-sheet.tsx:170`; `app/(app)/flota/[id]/vehicle-expiries-sheet.tsx:79`; `app/(app)/flota/[id]/flota/change-contract-sheet.tsx:59`; `app/(app)/flota/[id]/flota/personal-use-sheet.tsx:48` (15 verificados; `grep -rl useActionState` lista 29 archivos en las cuatro áreas y ninguno tiene `try/catch` alrededor de la acción)
Evidencia: [sólo estático]
```
// adjust-panel.tsx:42-43 (igual en las otras 14)
const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, formData) => {
  const result = await adjustStockAction(prev, formData)   // sin try/catch
```
El propio repositorio documenta el defecto y lo resolvió sólo en `useOperation`: `use-operation.ts:82` «el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito». Las acciones de arriba no pasan por ese hook.
Impacto: el bodeguero en faena (señal intermitente) que pulsa «Registrar ajuste», «Registrar baja» o «Cerrar conteo» y pierde la red en ese instante recibe la pantalla de error de la página, no un aviso en la hoja. En el conteo físico (hasta cientos de cantidades tecleadas en estado local) se pierde todo lo contado desde el último «Guardar borrador»; en TI se pierde un acta de entrega con fotos ya subidas (que además se descartan, ver OPE-14).
Corrección: capa compartida. Un hook `useFormAction` (o extender `useOperation` con una variante para `<form action>`) que envuelva la acción en `try/catch`, devuelva `{ ok:false, offline:true, message:"Sin conexión…" }` y deje el formulario montado; reemplazar el `useActionState(async …)` crudo en los 29 archivos. Mientras tanto, cada panel de bodega debe atrapar el rechazo igual que lo hace `run()`.
Novedad: Nuevo

### OPE-02 — Un envío rechazado por el servidor vacía los campos no controlados: el motivo, las notas y las observaciones tecleadas vuelven a su valor inicial (sólo Mesa de ayuda lo corrigió)
Severidad: High
Regla: Prioridad: integridad / UX de formularios (BRIEF §8: «que no se pierda lo tecleado»); DESIGN.md «Estados de UI»
Rutas: `/bodega` (Ajuste, Baja o merma, Conteo físico), `/bodega/guias/[id]/editar`, `/ti/asignaciones`, `/ti/activos`, `/ti/activos/[id]`, `/ti/mantenciones`, `/ti/bajas`, `/ti/licencias`, `/ti/accesos`, `/flota/[id]/flota`
Archivo: `app/(app)/bodega/adjust-panel.tsx:155-174` (motivo y notas sin `value`); `app/(app)/bodega/discard-panel.tsx:109-143` (cantidad, motivo y notas sin `value`); `app/(app)/bodega/physical-inventory-panel.tsx:221-228` (notas); `app/(app)/bodega/guias/guide-form.tsx:402-410` (observaciones); `app/(app)/ti/asignaciones/assignment-sheet.tsx:283` (observaciones; trabajador y faena son `Select name=…` sin `value`, líneas 160-172); `app/(app)/ti/asignaciones/return-sheet.tsx:179`; `app/(app)/ti/asignaciones/transfer-sheet.tsx:128,171`; `app/(app)/ti/bajas/retirement-sheet.tsx:195-198`; `app/(app)/ti/mantenciones/maintenance-sheet.tsx:130-155` (cinco textareas largas con `defaultValue={editMaintenance?.… ?? ""}`); `app/(app)/ti/activos/asset-form-sheet.tsx:81-180` (más de 15 inputs con `defaultValue`); `app/(app)/ti/licencias/license-sheet.tsx:95-140`; `app/(app)/ti/accesos/access-sheets.tsx:172`; `app/(app)/flota/[id]/flota/personal-use-sheet.tsx:107`; `app/(app)/flota/[id]/fleet-documents-panel.tsx:209-214` (el archivo elegido en «Subir documento»: `FileInput name="file"` no controlado, el navegador no permite repoblarlo, así que un rechazo del servidor obliga a elegir el PDF de nuevo)
Evidencia: [sólo estático] React 19 reinicia los campos no controlados de un `<form action>` cuando la acción termina, aunque devuelva `{ ok:false }`. El repo lo sabe: `app/(app)/ti/tickets/ticket-sheet.tsx:100-103` «Lo escrito antes de un envío fallido vuelve como valor inicial: los campos no controlados se reinician al terminar la acción y vaciaban el formulario» y `app/(app)/ti/tickets/actions.ts:51-56` devuelve `data.values`. `SubmitButton` (`components/ui/submit-button.tsx`) documenta además el camino alternativo (`onSubmit` + `pending`). Ninguno de los otros formularios aplica una de las dos soluciones (`grep "data?.values"` sólo encuentra tickets).
Impacto: si el servidor rechaza (stock que cambió, activo ya entregado, validación de negocio), la persona ve el aviso de error pero el motivo del ajuste, el estado en que recibió el equipo o las cinco narrativas de una mantención correctiva desaparecen (en edición vuelven al valor guardado, que parece «mi cambio no se hizo»). Hay que reescribir todo; en un alta de activo son ~20 campos.
Corrección: en la capa compartida (mismo hook de OPE-01): enviar por `onSubmit` con `startTransition` y `pending` (patrón ya soportado por `SubmitButton`) o devolver `values` desde `actionErrorResult` y que `Field`/`Input` usen `defaultValue={kept[name]}`. Aplicarlo primero a bodega (Ajuste, Baja, Conteo) y a las hojas de TI con texto largo.
Novedad: Nuevo

### OPE-03 — «Baja o merma» saca stock sin confirmación ni vista previa de la consecuencia
Severidad: Medium
Regla: Checklist: destructive-action confirmation; BRIEF «movimientos de stock y ajustes (confirmación y consecuencia dicha en palabras)»
Rutas: `/bodega` (hoja «Registrar movimiento» › Baja o merma; también desde el menú de fila «Dar de baja»)
Archivo: `app/(app)/bodega/discard-panel.tsx:99-122,152-159`
Evidencia: [sólo estático]
```
{selected && ( <p …>Stock actual: <span …>{formatQty(selected.quantity, selected.unitOfMeasure)}</span></p> )}
<Input id="discardQuantity" type="number" name="quantity" … />      // no controlado: no hay «quedarán X»
<SubmitButton label="Registrar baja" … />                          // envía directo
```
El Ajuste de al lado sí dice «Stock actual 12 → 9 (−3) · se restan 3 un.» (`adjust-panel.tsx:128-146`) y el Conteo pide confirmar con resumen (`physical-inventory-panel.tsx:263-312`); la baja, que es irreversible (movimiento `egreso_desecho` con folio), no muestra cuánto sale ni cuánto queda.
Impacto: un dedo en el campo equivocado en el teléfono (p. ej. «12» en vez de «1») retira 12 unidades de EPP sin otra oportunidad de verlo; el único remedio es un ajuste manual posterior.
Corrección: controlar `quantity` y mostrar, como en `AdjustPanel`, «Saldrán 3 un. de «Guante …»; quedarán 9»; para bajas de más de la mitad del saldo, o al enviar, pedir confirmación con `ConfirmDialog` que repita producto, cantidad y saldo resultante.
Novedad: Nuevo

### OPE-04 — «Registrar movimiento» muestra el error crudo del navegador («Failed to fetch») y no ofrece reintentar al cargar los productos de la faena
Severidad: Medium
Regla: BRIEF §8 (mala conectividad; lenguaje claro); DESIGN.md «Estados de UI» (Error = causa + reintentar)
Rutas: `/bodega`
Archivo: `app/(app)/bodega/movement-sheet.tsx:144-164,320-324`
Evidencia: [sólo estático]
```
.catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : "No se pudieron cargar las opciones") })
…
{error && ( <p …><Warning size={14} aria-hidden /> {error}</p> )}
```
Sin red, `fetch` rechaza con `TypeError: Failed to fetch` y ese texto en inglés es lo que se pinta; no hay botón «Reintentar» (hay que volver atrás y elegir otra vez la tarea, o cerrar y reabrir la hoja). Hoy `err.message` también deja pasar el mensaje del servidor tal cual.
Impacto: el bodeguero no entiende qué falló ni qué hacer; sin señal, abre y cierra la hoja repetidamente.
Corrección: mapear el rechazo de red a «Sin conexión: no se pudieron cargar los productos de {faena}. Revisa la señal e inténtalo de nuevo.» con un botón `Reintentar` (que repita el `fetch` sin cambiar de tarea); reutilizar el detector `isOfflineFailure` de `use-operation.ts`.
Novedad: Nuevo


### OPE-05 — `/flota`: cuatro de las siete columnas repiten el mismo valor en 84–97 % de las filas (TB2); lo mismo en el panel operacional y en «Turnos y ralentí»
Severidad: Medium
Regla: TB2 (`app/(app)/AGENTS.md`: valor repetido en ≥ 80 % de las filas no es columna)
Rutas: `/flota`, `/control-operacional` (tabla «Vehículos y estado operacional»), `/flota/turnos` (vista Día, tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»)
Archivo: `app/(app)/flota/monitoreo/fleet-gps-table.tsx:55-115` («Fuente» = «OnWay · medidor OnWay» 93 %, «Velocidad» = «0 km/h» 80 %, botón «Mapa» en el 100 % de las 46 filas, medido con el crawl propio de `/flota/monitoreo`); `app/(app)/flota/fleet-table.tsx:109-122,166-168,172-190`; `app/(app)/control-operacional/operational-assets-table.tsx:77-80,101-103,290-292`; `app/(app)/flota/turnos/shift-day-view.tsx:78-122`
Evidencia: [ejecución] `ope-crawl.ndjson` (admin, 1440 px, primeras 25 filas de `/flota`): Estado = «Operativo» 96 %; Gasto combustible (12 m) = «—» 92 %; OT abiertas = «0» 88 %; Lectura (km u h) = «—» 84 %. [BD] `select operational_status, count(*) from fuel_vehicles` → operativo 157, mantencion 4 (97,5 %). Captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la columna «Estado» es una fila de pastillas verdes «Operativo» idénticas. El código ya aplica la lógica a medias: `showResponsible`/`showOwner` ocultan la columna sólo si *ninguna* fila tiene dato (`fleet-table.tsx:103-106`), no con el umbral de 80 %.
Impacto: quien busca el equipo con problema (taller, baja, documento vencido, sin lectura) tiene que leer 25 filas de pastillas «Operativo» y ceros para encontrar las 4 que no lo son; las columnas ensanchan la tabla (`min-w-[760px]`) a costa del dato que sí varía (vencimiento, faena). En el panel operacional (BD: 155 de 159 activos «operativo», 97,5 %) y en «Equipos del día» pasa igual: [ejecución] crawl propio de `/flota/turnos` (admin, 6 filas, captura `OPE-turnos-desktop.png`): «Estado del equipo» = «Operativo» 100 %, «Marca del día» = «—» 100 %, «Turnos» = «0» 100 %, «Motor h» = «0,0» 100 % y «Acciones» = «Marcar día» 100 %.
Corrección: en `FleetTable`/`OperationalAssetsTable`/`EquipmentDayTable`, quitar las columnas «Estado», «OT abiertas», «Gasto» y «Lectura» como columnas fijas; mostrar `StateBadge entity="fleet"` sólo cuando el estado NO es `operativo` junto a `VehicleIdentity`, un `Badge` «N OT abiertas» / «En taller» sólo si N > 0, y el gasto y la lectura como dato secundario de la identidad cuando existen. Mantener el filtro «Estado» de la barra. Idealmente una utilidad compartida `columnIsInformative(rows, accessor, 0.8)` que decida si la columna se dibuja.
Novedad: Nuevo

### OPE-06 — `/flota/traslados`: la tabla promete la búsqueda de la barra superior, pero la barra no existe en esa ruta
Severidad: Medium
Regla: app/AGENTS.md regla 1 (búsqueda sólo en el TopBar; si se oculta, la página debe traer la propia); UI Audit Checklist «duplicated/missing text search»
Rutas: `/flota/traslados` (misma causa en cualquier ruta nueva de un solo segmento bajo `/flota/`)
Archivo: `components/layout/top-bar.tsx:99-104` (regex `OWN_SEARCH_PATTERNS`: `/^\/flota\/(?!conductores$|monitoreo$)[^/]+$/` oculta el input de la shell en `/flota/traslados`, `/flota/turnos`, `/flota/indicadores` y en cualquier otra); `app/(app)/flota/traslados/transfers-table.tsx:59-60,94` («La búsqueda es la de la barra superior (DataTable se conecta sola)»; `searchKeys={["search"]}` sin `disableInternalSearch`); `components/layout/top-bar-own-search.test.ts:36-39` (el test sólo prueba `/flota`, `/flota/veh-1`, `/flota/conductores` y `/flota/monitoreo`)
Evidencia: [ejecución] crawl propio, admin 1440 px, `/flota/traslados`: `topbarSearch: 0`, `mainSearch: []` (ningún input de búsqueda en pantalla). Captura `qa/reports/uiux-2026-12-03/OPE-traslados-desktop.png`: sólo el selector «Todas las faenas». El texto buscable (folio, código, patente, motivo, autorizó) se arma en `searchTextOf` (`transfers-table.tsx:33-38`) y nadie puede escribirlo.
Impacto: quien debe encontrar «el traslado de la KA-108» o «TR-0005» tiene que hojear la lista completa del período; la regla del repo dice que el filtro está en la barra y la pantalla lo ofrece sólo en apariencia (código muerto + comentario falso).
Corrección: acotar el patrón de la ficha a identificadores reales (`/^\/flota\/(?!conductores$|monitoreo$|traslados$|turnos$|indicadores$)[^/]+$/`, o mejor listar las rutas de lista en un `Set`) y añadir `/flota/traslados` a los casos del test `top-bar-own-search.test.ts`.
Novedad: Nuevo

### OPE-07 — Filas de lista con dos botones visibles o con un «Ver» redundante (TB4): panel operacional, turnos, guías, mantenciones TI; y el primitivo `RowActions` que la regla cita no existe
Severidad: Medium
Regla: TB4 (como máximo una acción contextual visible por fila; el detalle se abre desde la identidad; editar/anular van en `RowActions`)
Rutas: `/control-operacional`, `/flota/turnos`, `/bodega/guias`, `/flota/traslados` (un «Anular» por fila), `/ti/mantenciones`
Archivo: `app/(app)/control-operacional/operational-assets-table.tsx:419-430` («Combustible» + «Ver» en cada fila, además del código ya enlazado en :285); `app/(app)/flota/turnos/shift-day-view.tsx:174-179,240,254` («Editar» + «Anular» secundarios en cada turno); `app/(app)/bodega/guias/guides-table.tsx:114-121` (botón «Ver» con ícono de camión, el número ya es enlace en :98); `app/(app)/flota/traslados/transfers-table.tsx:70-76` («Anular» como botón en cada fila vigente); `app/(app)/flota/turnos/shift-day-view.tsx:121` + `day-mark-control.tsx:64-68` («Marcar día» en las seis filas aunque ninguna tenga qué marcar); `app/(app)/ti/mantenciones/maintenance-table.tsx:58-95` (función local `RowActions`: «Editar» visible en cada fila + menú «⋯» sólo con «Anular»)
Evidencia: [ejecución/estático] captura `OPE-turnos-desktop.png` (seis botones «Marcar día» idénticos) y `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (siete botones «Ver» iguales a la derecha de siete números ya enlazados); captura `OPE-traslados-desktop.png` (columna «Acciones» con «Anular» en cada fila vigente); en el panel operacional cada fila lleva `<Button variant="ghost">Combustible</Button><Button variant="ghost">Ver</Button>` y la identidad `VehicleIdentity … href` también enlaza a la ficha (tres entradas al mismo destino).
[ejecución] crawl propio de `/ti/mantenciones` (admin): la columna de acciones trae «Editar» en el 94 % de las filas; `/ti/asignaciones`: «Custodia = Vigente» 80 % y «Acuse = Con acuse» 80 % (también en el umbral de TB2). [estático] `AGENTS.md`/`app/(app)/AGENTS.md` TB4 y `components/AGENTS.md` citan `components/ui/row-actions.tsx`, pero ese archivo nunca existió (`git log --all -- components/ui/row-actions.tsx` vacío; sólo hay `components/admin/catalog-row-actions.tsx` y menús propios en `stock-row-menu.tsx`, `ti/asignaciones/assignments-table.tsx:106-137`, `ti/mantenciones/maintenance-table.tsx:62-100`).
Impacto: ruido repetido ×25 filas, columna «Acciones» que ensancha la tabla y, sobre todo, acciones destructivas (Anular turno, Anular traslado) al mismo nivel visual que «Editar».
Corrección: crear el primitivo `RowActions` que la regla ya da por existente (`components/ui/row-actions.tsx`, a partir de `CatalogRowActions` y `StockRowMenu`; `DropdownMenu` con `DotsThree`, `aria-label="Acciones de <identidad>"`, blanco ≥ 44 px) y usarlo con «Ver combustible» / «Editar» / «Anular» (en `text-danger`, último, con el `ConfirmDialog` que ya existe); quitar el botón «Ver» (la identidad es el enlace). Dejar fuera del menú sólo la acción TB3 que corresponda al estado de la fila.
Novedad: Nuevo

### OPE-08 — «Documentos de bodega» muestra el producto sin talla y repite la clave React `productName` en el detalle del conteo
Severidad: Medium
Regla: Prioridad: integridad de datos / trazabilidad; consistencia con `/bodega` (`sizedName`); clave de lista única
Rutas: `/bodega/documentos`
Archivo: `app/(app)/bodega/documentos/documents-table.tsx:98-99,128-130,181`; `lib/services/stock-documents.ts:175,206` (`product_name` crudo); `app/(app)/bodega/documentos/page.tsx:60-72` (no aplica `getProductAttributesByIds`/`formatVariantProductName`, que sí aplican `bodega/page.tsx:302-309` y la trazabilidad por trabajador)
Evidencia: [BD+estático] `select name,count(*) from products group by name having count(*)>1` → 42 nombres con variantes (p. ej. «Botín VFlex V81 Evalight» ×22, «Botin V-Flex Mujer Nobuck» ×13). `documents-table.tsx:128`: `<TableRow key={item.productName} …>`.
Impacto: un ajuste, baja o conteo de una familia con tallas se lee «Botín VFlex V81 Evalight · dañado en faena» sin decir qué talla salió del stock; en el detalle de un conteo, 22 filas con el mismo nombre comparten `key` (aviso de React y filas que se re-usan mal al reordenar) y no se distingue cuál difiere.
Corrección: resolver el nombre con talla en el servicio (`listStockDocuments`/`getStockCountDetail` → `formatVariantProductName`) igual que el resto de Bodega, y usar `productId` como clave.
Novedad: Nuevo

### OPE-09 — Kardex y Documentos muestran las cantidades sin formato es-CL: «-0.06» y «201.94» junto a «201,94» de Stock
Severidad: Low
Regla: DESIGN.md «Tipografía» (cifras formateadas es-CL con `formatQty`); consistencia entre vistas de una misma pantalla
Rutas: `/bodega?vista=kardex`, `/bodega/documentos`
Archivo: `app/(app)/bodega/kardex-table.tsx:171,176-179` (`{m.quantity > 0 ? "+" : ""}{m.quantity}`, `{m.stockBefore} →`, `{m.stockAfter}`) y 220,230 (tarjeta móvil); `app/(app)/bodega/documentos/documents-table.tsx:108,145,187` (`${doc.quantity}`, `{item.difference}`)
Evidencia: [BD+estático] hay movimientos con decimales reales (`inventory_movements`: cantidad -0.06, saldo 201.94, tipo `egreso_entrega`); `stock-table.tsx:630` y `guias/[id]/page.tsx:277` usan `formatQty` (coma decimal, separador de miles). Captura `OPE-kardex-desktop.png` (si se generó; ver cobertura).
Impacto: la misma cifra se lee «201,94» en Stock y «201.94» en Movimientos; sin miles (`1234.5`) y con ruido de coma flotante posible (`0.30000000000000004`) porque el valor se imprime tal cual.
Corrección: pasar cantidad, saldo y diferencia por `formatQty` (con signo explícito) en las cuatro celdas/tarjetas.
Novedad: Nuevo


### OPE-10 — Vehículos armados a mano fuera de `VehicleIdentity`: orden placa·código invertido, tarjeta sin enlace a la ficha y alertas con sólo la patente
Severidad: Medium
Regla: TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)
Rutas: `/bodega/guias/[id]/editar`, `/bodega/guias/[id]`, `/flota/turnos`, `/flota/monitoreo`, `/control-operacional`
Archivo: `app/(app)/bodega/guias/guide-form.tsx:106-110` (opción del combo «patente · código»: placa primero) y `:363-382` (ficha con «Patente:», «Código:», «Marca/Modelo:»); `app/(app)/bodega/guias/[id]/page.tsx:179-192` («<mono>patente</mono> · código» + marca); `app/(app)/flota/turnos/shift-day-view.tsx:229` (tarjeta móvil: `<p className="font-mono …">{row.vehicleCode}</p>` sin enlace ni patente) y `:101,245` + `equipment-grid-view.tsx:141` (`VehicleIdentity code=… ` sin `plate`/`type`: la fila sólo dice «KA-86», mientras `/flota` dice «Camión · BFPP-86»); `app/(app)/flota/monitoreo/fleet-gps-workspace.tsx:130` (alerta: `<strong>{alert.plate}</strong>`); `app/(app)/flota/monitoreo/gps-device-links.tsx:79,115` («patente · código»); `app/(app)/control-operacional/page.tsx:249-254` (el aviso de discrepancia lista seis códigos como texto plano, sin enlace)
Evidencia: [estático] El primitivo fija «código interno primero (mono), patente y tipo debajo» (`components/fleet/vehicle-identity.tsx:1-12,30-37`); los sitios de arriba lo contradicen. En `shift-day-view.tsx:229` la tarjeta de turno (la unidad principal en el teléfono) no lleva `href`: desde el móvil no hay forma de abrir la ficha del equipo.
Impacto: un mismo camión se lee «CA-100 · VPTR-69» en una lista y «VPTR-69 · CA-100» en el combo de la guía; quien cruza un aviso con la lista busca por el código y encuentra la placa; en la tarjeta móvil de turnos el equipo no es navegable.
Corrección: usar `VehicleIdentity` (o `vehicleIdentityParts` para el texto del combo) en cada sitio; pasar `plate` y `type` desde el servicio de turnos (`ShiftRow`/`EquipmentDayRow`) y enlazar la identidad en la tarjeta móvil; en el callout del panel operacional, `VehicleIdentity` inline con `href`.
Novedad: Nuevo

### OPE-11 — `/flota/turnos` (vista Día) y `/flota/monitoreo` sin tarjeta móvil: tablas de 860–1040 px que desplazan en horizontal
Severidad: Medium
Regla: TB6 («en móvil la fila es una tarjeta… en vistas de faena la tarjeta es la unidad principal»)
Rutas: `/flota/turnos` (tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»), `/bodega/guias/[id]` (tablas «Elementos» y «Movimientos de bodega»)
Archivo: `app/(app)/flota/turnos/shift-day-view.tsx:78-122` (`<TableRoot><Table className="min-w-[860px]">` sin `renderMobileCard`); `app/(app)/flota/monitoreo/fleet-gps-table.tsx:50-121` (8 columnas en `TableRoot`); `app/(app)/bodega/guias/[id]/page.tsx:259-290,305-347` (`<div className="overflow-x-auto"><Table>` de 7 y 6 columnas)
Evidencia: [ejecución] jefe de mantención, 390×844, `/flota/turnos`: `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png` — sólo «Equipo» y «Ralentí del día» caben; «Motor h», «Turnos», «Estado del equipo» y «Marca del día» quedan fuera de pantalla (crawl: 0 `article`, tabla de 7 columnas, enlaces «Ver ficha de CR-51» de 40×19 px). `/flota/monitoreo` (admin, 390 px): 46 filas en una tabla de 8 columnas, 0 `article`, y 40 enlaces «Ver ficha de KA-106» de 85–116×19 px; `/bodega/guias/[id]` (admin, 390 px): tablas de 22 filas × 7 columnas y 44 filas × 6 columnas sin tarjeta (enlaces OC/REC/SOL de 56–91×16 px). [estático] el código de las otras tablas. El resto de la vista Día (la tabla de turnos) sí define `renderMobileCard` (`shift-day-view.tsx:224-241`), pero la primera tabla de la pantalla —la que dice cómo estuvo cada equipo— no.
Impacto: en el teléfono la primera sección es una tabla que hay que arrastrar de lado para ver el ralentí y la marca del día; en la guía, el bodeguero que confirma recepción debe desplazar horizontalmente para comparar despachado y recibido.
Corrección: pasar estas tablas a `DataTable` con `renderMobileCard` (identidad `VehicleIdentity` + ralentí/estado + como mucho dos datos) o, en la guía, tarjetas por línea («Producto · Despachada 10 · Recibida 8 · Dif. 2»).
Novedad: Nuevo

### OPE-12 — `/flota`: tres avisos apilados antes del filtro, filtro «Vencimiento» duplicado por los avisos, «Responsable» vacío y «Buscar» con rótulo encima
Severidad: Low
Regla: A5 (una dimensión = una representación), A2 / DESIGN.md «Reglas de densidad» (controles de la barra sin eyebrow encima; no ofrecer filtros vacíos), test de los 5 segundos
Rutas: `/flota`
Archivo: `app/(app)/flota/page.tsx:138-164` (SummaryBar + `CoverageNotice` + dos `Callout`); `app/(app)/flota/fleet-filters.tsx:58-66` (`<Field label="Buscar">` con el rótulo visible sobre el input; los otros cinco controles no lo llevan), `:146-157` («Responsable»), `:172-181` («Ubicación» como select de una sola opción útil)
Evidencia: [ejecución] captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la primera fila de la tabla empieza a y≈485 de 900 px (KPI 3 celdas + aviso de cobertura + callout rojo «22 vehículos con documentos vencidos» + callout ámbar «12 por vencer» + filtros); «Buscar» aparece como etiqueta suelta y desalinea el input respecto de los cinco selects. [BD] `fuel_vehicles.responsible_user_id` es nulo en 161/161 equipos: el select «Responsable» sólo ofrece «Todos los responsables». Las tres cifras de `SummaryBar` no son enlaces (A1: cada cifra accionable).
Impacto: lo primero que se ve es una pared de avisos; los callouts son un segundo control del mismo filtro «Vencimiento» (A5), y un select vacío invita a probar algo que no existe.
Corrección: fundir los dos callouts en una sola línea de `SummaryBar` con enlaces («22 vencidos · 12 por vencer»), mover «Ubicación» a «Más filtros (N)», ocultar «Responsable» cuando no hay opciones (como ya se hace con la columna) y quitar el rótulo visible de «Buscar» (usar `aria-label`, como el resto de la barra).
Novedad: Nuevo

### OPE-13 — Cabecera de la ficha del equipo: 3–4 botones para editar la misma entidad y «Dar de baja» en una franja aparte (sólo en Resumen)
Severidad: Low
Regla: app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca barra intermedia); test de los 5 segundos
Rutas: `/flota/[id]` (Resumen), `/flota/[id]/flota`, `/flota/[id]/mantencion`, `/flota/[id]/combustible`
Archivo: `app/(app)/flota/[id]/_estado/vehicle-estado-control.tsx:35-46` (franja `<div className="mb-3 flex …">` con «Dar de baja»/«Reactivar equipo» fuera del `PageHeader`); `app/(app)/flota/[id]/page.tsx:78-80` (la franja sólo se monta aquí); `app/(app)/flota/[id]/_ficha/ficha-chrome.tsx:73-75` («Propietario y ubicación» + «Editar vehículo»); `app/(app)/flota/[id]/flota/page.tsx:98` (+ «Cambiar faena» + insignia)
Evidencia: [estático] (no se pudo ver en ejecución: la BD de auditoría no tiene las filas `flota:decommission` ni `flota:reactivate` en `permissions`, y en `OPE-ficha-resumen-desktop.png` el administrador ve sólo «Propietario y ubicación» y «Editar vehículo»). `grep VehicleFichaEstado` → una sola página lo renderiza (`flota/[id]/page.tsx`); `openVehicleFicha` redirige a la pestaña única cuando `ctx.areas.length === 1` (`page.tsx:62`), así que un usuario con `flota:decommission` y una sola área nunca ve «Dar de baja»; en las otras tres pestañas tampoco está aunque «Historial de estado operacional» (`flota/page.tsx:243`) vive en la pestaña Flota.
Impacto: acciones de la misma entidad repartidas entre tres diálogos y una franja; la baja (la más grave) es la menos descubrible y depende de la pestaña por la que se entró.
Corrección: llevar «Dar de baja»/«Reactivar» al menú de acciones del `PageHeader` de todas las pestañas (un solo `RowActions`-like «Más acciones» con Propietario, Editar, Cambiar faena, Dar de baja) y dejar la línea de estado sólo como texto.
Novedad: Nuevo

### OPE-14 — Evidencia fotográfica de TI: cerrar la hoja (clic fuera / Esc) borra sin aviso las fotos ya subidas y un fallo de subida no se puede reintentar
Severidad: Medium
Regla: BRIEF §8 (mala conectividad: que no se pierda lo tecleado/capturado; estados de error con reintento); Checklist: mutation success/error feedback
Rutas: `/ti/asignaciones` (Nueva entrega, Devolver, Transferir), `/ti/activos/[id]` (pestaña Asignaciones)
Archivo: `app/(app)/ti/asignaciones/assignment-sheet.tsx:77-80,119` (`onOpenChange={(v) => { if (!v) closeSheet() … }}` → `evidence.discardAll()`); `app/(app)/ti/asignaciones/evidence-photos.tsx:55-61,73-103` (`discardAll` hace `DELETE /api/ti/photos/:id` de cada foto; en el `catch` de `upload` sólo `toast.error("No se pudo subir la fotografía")` sin nombre de archivo ni reintento)
Evidencia: [sólo estático]
```
function closeSheet() { evidence.discardAll(); setOpen(false) }
<Sheet open={open} onOpenChange={(v) => { if (!v) closeSheet(); else openSheet() }}>
```
Impacto: quien fotografió pantalla, tapa, teclado y cargador del equipo con señal débil y toca fuera de la hoja (o presiona Esc/atrás) pierde las fotos subidas sin confirmación; el acta se firma sin evidencia. Si una subida falla, el toast no dice cuál de las fotos faltó y hay que volver a elegirla.
Corrección: pedir confirmación («Hay N fotos subidas; si cierras se descartan») cuando `photos.length > 0` y el cierre no viene de «Cancelar»; mantener en la lista las fotos que fallaron con «Reintentar» y su nombre.
Novedad: Nuevo

### OPE-15 — Primitivos reimplementados localmente: pastillas de estado de Mesa de ayuda, pestañas de Bodega y selector Por faena/Por producto
Severidad: Low
Regla: AGENTS.md «Reuse Before Creating»; `components/AGENTS.md` (arreglar en la capa compartida); DESIGN.md «Período: tres patrones» (enlace que sólo cambia la consulta usa `replace` + `scroll={false}`)
Rutas: `/ti/tickets`, `/bodega`, `/bodega/documentos`
Archivo: `app/(app)/ti/tickets/status-pills.tsx:36-72` (pastillas con contador = `StageTabs`, pero con `<Link scroll={false}>` sin `replace`: cada pastilla agrega una entrada al historial); `app/(app)/bodega/bodega-view-tabs.tsx:56-96` (tira de pestañas hecha a mano); `app/(app)/bodega/stock-table.tsx:392-410` («Agrupar stock» = `SegmentedControl` hecho a mano, `min-h-11 … sm:min-h-7`)
Evidencia: [estático] `components/ui/stage-tabs.tsx` (contadores, `historyMode="replace"`, borde de scroll en móvil), `components/ui/segmented-control.tsx` y `components/ui/section-nav.tsx` ya existen y se usan en Solicitudes, Compras, Licencias y Turnos.
Impacto: «Atrás» en Mesa de ayuda recorre cada filtro de estado que se probó en vez de salir de la lista; tres estilos de pestañas en el mismo módulo.
Corrección: `StageTabs historyMode="replace"` para las pastillas de estado (con `countTone` para los vencidos), `SectionNav`/`StageTabs` para las vistas de Bodega y `SegmentedControl` para «Agrupar»; borrar los tres componentes locales.
Novedad: Nuevo

### OPE-16 — «Exportar Excel» de Stock y Movimientos vive en la cabecera de la tabla, no en `PageHeader.actions`
Severidad: Low
Regla: app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, nunca en una toolbar dentro del componente de lista); A6 «Exportar»
Rutas: `/bodega`, `/bodega?vista=kardex`
Archivo: `app/(app)/bodega/stock-table.tsx:411-414` (`StockExportButton` en la cabecera de la sección); `app/(app)/bodega/kardex-table.tsx:122` (`KardexExportButton`); `app/(app)/bodega/page.tsx:500-514` (`PageHeader.actions` sólo trae «Registrar movimiento»)
Evidencia: [estático] En `/flota`, `/flota/traslados` y `/ti/activos` el botón sí está en `PageHeader.actions` (`flota/page.tsx:124`, `traslados/page.tsx:63`, `activos/page.tsx:138-140`).
Impacto: la acción se desplaza con la tabla y cambia de sitio según la pestaña; en móvil queda dentro de la tarjeta de la tabla.
Corrección: levantar el `ExportDialog` al `PageHeader.actions` de `BodegaPage` (una sola entrada que exporta la vista activa: stock o movimientos).
Novedad: Nuevo

### OPE-17 — `/bodega/guias`, `/bodega/guias/[id]` y `/editar` no tienen `loading.tsx`: heredan el esqueleto de Stock con el título «Bodega»
Severidad: Low
Regla: DESIGN.md «Estados de UI» (carga inicial = `loading.tsx` por ruta); app/AGENTS.md regla 2 (el título del TopBar lo pone el `PageHeader`)
Rutas: `/bodega/guias`, `/bodega/guias/[id]`, `/bodega/guias/[id]/editar`
Archivo: `app/(app)/bodega/loading.tsx:5-19` (PageHeader «Bodega» + `SkeletonPage`); ausencia de `app/(app)/bodega/guias/loading.tsx`
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` (admin, 390 px, `/bodega/guias`): mientras la ruta carga la pantalla dice «Bodega» con un esqueleto de filas de stock, y el crawl propio leyó `h1 = «Bodega»` en `/bodega/guias` y en `/bodega/guias/[id]`. [estático] `find app/(app)/bodega -type d` sin `loading.tsx`: `bodega/guias`, `bodega/guias/[id]`, `bodega/guias/[id]/editar` (las otras subcarpetas de `ti/` y `flota/` sí lo tienen).
Impacto: mientras carga una guía (la conexión de faena es lenta) el TopBar dice «Bodega» y el esqueleto es de la lista de stock; al llegar la página el título cambia.
Corrección: `loading.tsx` con `PageHeader title="Guías de despacho"` (y uno propio para el detalle).
Novedad: Nuevo

### OPE-18 — Resumen de TI: el tile «Tickets abiertos» lleva a la lista sin filtrar y Mesa de ayuda no ofrece «Requiere tu atención»
Severidad: Low
Regla: A1 (cada tile enlaza a su subconjunto, no al total); TB5
Rutas: `/ti`, `/ti/tickets`
Archivo: `app/(app)/ti/page.tsx:119-127` (`href="/ti/tickets"` con la cifra `counts.openTickets`); `app/(app)/ti/tickets/page.tsx:69,76-79` (`status = single(sp.estado) || undefined`: sin `estado` lista todos, incluidos cerrados)
Evidencia: [BD] `it_tickets`: abiertos (nuevo 3, asignado 2, en_diagnóstico 2, en_progreso 2, esperando_usuario 1, esperando_proveedor 2) = 12; cerrados 106; resueltos 2. El tile dice 12 y el enlace abre la lista con «Todos (120)» activo (106 «Cerrado»); el orden «Más urgentes primero» sube los abiertos, pero la cifra y la lista no cuentan lo mismo (captura `qa/reports/uiux-2026-12-03/OPE-tickets-desktop.png`).
Impacto: quien hace clic en «12 tickets abiertos» llega a «Todos (120)», una lista donde 106 filas están cerradas, y no hay un filtro de un clic para «lo que me toca»; al paginar (25 por página) los cerrados aparecen mezclados.
Corrección: enlazar el tile a `/ti/tickets?estado=abiertos` (grupo de estados abiertos) y añadir `Todos · Requiere tu atención (N)` (`SegmentedControl`, TB5) como primer filtro, con la cuenta calculada en servidor.
Novedad: Nuevo

### OPE-19 — Guías por confirmar: la fila dice «Despachada hace N días» pero no ofrece la acción, y la fecha relativa no lleva la absoluta en `title`
Severidad: Low
Regla: TB3 (la alerta es la acción que la resuelve: «Confirmar recepción»), TB7 (relativa con `title` absoluto), TB6 (blanco ≥ 44 px, la tarjeta es la unidad principal en faena)
Rutas: `/bodega/guias`
Archivo: `app/(app)/bodega/guias/guides-table.tsx:35-43,63-94`
Evidencia: [ejecución] crawl propio `/bodega/guias` (admin): la celda «Estado» de 5 de 7 filas es «DespachadaDespachada hace 43 días» (insignia «Despachada» + el mismo texto debajo; captura `shots/admin-desktop/bodega__guias.jpg`). [estático] `WaitingSince` pinta `Despachada {formatDateRelative(since)}` en `text-[var(--color-signal-ink)]` sin `title`; la tarjeta móvil y la fila no tienen botón de acción: confirmar exige abrir la guía (tarjeta → detalle → «Confirmar recepción» → diálogo).
Impacto: el supervisor en faena, cuya tarea principal es confirmar lo que llegó, necesita tres pasos desde la lista y no ve la fecha real de salida sin entrar.
Corrección: en las guías `dispatched`/`partially_received`, mostrar el verbo «Confirmar recepción» como acción de la fila (enlace al detalle con el diálogo abierto) y poner `title={formatDateTime(since)}` al texto relativo.
Novedad: Nuevo

### OPE-20 — `bodega/page.tsx` calcula la ventana de 30 días con `toISOString()` (UTC)
Severidad: Low
Regla: AGENTS.md «Date Formatting» (el día de hoy sale de `todayInChile()`)
Rutas: `/bodega`
Archivo: `app/(app)/bodega/page.tsx:74-78,177,510`
Evidencia: [estático]
```
function daysAgoIso(days: number): string {
  const date = new Date(); date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}
```
La regla ESLint sólo marca `new Date().toISOString().slice(…)` encadenado; este equivalente sobre una variable no se marca.
Impacto: entre las 20:00 y la medianoche chilena la ventana «Movimientos · 30 d» (cifra y enlace `desde=`) empieza un día después del que muestra.
Corrección: `addDays(todayInChile(), -MOVEMENT_WINDOW_DAYS)` (ya importado en el archivo).
Novedad: Nuevo


### OPE-21 — Conteo físico: la cifra que se teclea en el teléfono mide 32 px (la regla es ≥ 44 px) porque la clase local pisa el alto del primitivo
Severidad: Medium
Regla: TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil); WCAG 2.2 2.5.8 (mínimo 24 px, aquí cumple) y objetivo de faena de 44 px
Rutas: `/bodega` (Registrar movimiento › Conteo físico)
Archivo: `app/(app)/bodega/physical-inventory-panel.tsx:140` (buscador `className="h-8 pl-8 text-xs"`) y `:192-202` (`<Input … name="countedQuantity" className="h-8 text-right tabular-nums" />`); `components/ui/input.tsx:25` (el primitivo es `h-11 sm:h-[34px]`)
Evidencia: [estático] `className="h-8 text-right tabular-nums"` sin prefijo `sm:` → `twMerge` deja ganar `h-8` en todos los anchos. El conteo repite este input por cada producto (decenas por faena) en una grilla `grid-cols-[minmax(0,1fr)_92px_72px]`.
Impacto: la tarea más repetitiva del bodeguero —tocar una fila y teclear la cantidad contada— se hace con un campo de 32 px de alto y 92 px de ancho, con guantes o con el teléfono en la otra mano; los toques caen en la fila vecina.
Corrección: `h-11 sm:h-8` en ambos (el patrón que ya usan `BodegaFilters` y `GuideFilters`: `h-11 … sm:h-8`) y `inputMode="decimal"` según `quantityStep`.
Novedad: Nuevo

### OPE-22 — Código y nombre en dos columnas contiguas que enlazan a lo mismo (TB1): Inventario TI y Mesa de ayuda
Severidad: Low
Regla: TB1 (columnas que se leen juntas van en una celda)
Rutas: `/ti/activos`, `/ti/tickets`
Archivo: `app/(app)/ti/activos/asset-table.tsx:20-23,63-71` (columnas «Código» y «Activo» —marca/modelo y serie—); `app/(app)/ti/tickets/tickets-table.tsx:43-45,100-108` (columnas «Código» y «Asunto», ambas con `<Link href=/ti/tickets/{id}>`)
Evidencia: [estático] La tabla de Bajas hace lo correcto: código, marca y modelo en una celda (`ti/bajas/retirement-table.tsx:97-105`).
Impacto: dos celdas, dos enlaces al mismo destino y una columna de ancho fijo (`w-32`) que sólo sostiene un código; el ojo tiene que unir el código con su descripción.
Corrección: una sola celda de identidad (código en mono arriba, marca/modelo o asunto debajo en `text-xs text-subtle`), con el otro dato en `searchKeys`.
Novedad: Nuevo


### OPE-23 — Filtros con `Select` crudo en `/flota`: antes de hidratar son cuadrados vacíos con una flecha, y después se apilan con anchos desiguales (el `w-full` del trigger no se aplica)
Severidad: Low
Regla: A2 / UI Audit Checklist «discoverability of active filters»; `components/AGENTS.md` (arreglar en el primitivo)
Rutas: `/flota` (verificado); mismo patrón sin verificar en `/flota/conductores`, `/ti/bajas`, `/ti/mantenciones`, `/ti/garantias`, `/ti/asignaciones`, `/ti/accesos`, `/ti/activos` y `/bodega?vista=kardex` (hijos directos de `FilterToolbar`)
Archivo: `components/ui/filter-toolbar.tsx:79` (`[&>button]:w-auto [&>button]:max-w-full`); `components/ui/select.tsx:109-116` (trigger `w-full` con el texto en un `span` que sólo se llena al montar); `app/(app)/flota/fleet-filters.tsx:123,136,150,163,176` (`className="w-full text-xs sm:w-56"`)
Evidencia: [ejecución] (1) `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png` (jefe de mantención, 390 px, captura a los 2,5 s del `DOMContentLoaded`, con el servidor de desarrollo cargado) y `OPE-kardex-desktop.png` (1440 px, `/bodega?vista=kardex`): los selects son cuadrados de ~52×44 px con sólo el chevrón, sin «Todas las faenas»; (2) ya hidratada (`OPE-flota-filtros-mobile.png`, sonda propia): los cinco triggers miden 136, 144, 172, 178 y 163 px —no ancho completo— y quedan en tres filas desiguales (2+2+1) bajo el buscador; en escritorio también miden 137–184 px, no los 224/192 px de `sm:w-56`/`sm:w-48`.
Impacto: con la señal débil de una faena (JS tardío) el supervisor ve cinco botones mudos y sin valor visible durante varios segundos; ya cargado, el `w-full` y el `sm:w-56` de cada trigger son inertes (los pisa la barra), lo que explica los anchos irregulares.
Corrección: en el primitivo, que `SelectValue` pinte el rótulo de la opción elegida en el servidor (pasar `label` o renderizar `<SelectItemText>` del valor actual) para que el HTML inicial ya diga «Todas las faenas»; y que `FilterToolbar` use una grilla `grid-cols-2 sm:flex` en móvil en vez de `[&>button]:w-auto`. Quitar de `FleetFilters` las clases de ancho que no se aplican.
Novedad: Nuevo

### OPE-24 — Tarjetas móviles con 4–7 datos y botones «Ver ficha»/«Combustible» en vez de identidad enlazada (TB6): `/flota` y `/control-operacional`
Severidad: Medium
Regla: TB6 (identidad + señal/acción + como mucho dos datos; blanco ≥ 44 px), TB4 (el detalle se abre desde la identidad)
Rutas: `/flota`, `/control-operacional`, `/ti/apps/[appId]` (6 datos por teléfono)
Archivo: `app/(app)/flota/fleet-table.tsx:135-157` (Faena, Propietario, Responsable, Próximo vencimiento, Costo por km u hora, OT abiertas, Lectura + botón «Ver ficha»; la identidad `VehicleIdentity` va sin `href`); `app/(app)/control-operacional/operational-assets-table.tsx:213-279` (Faena, Contrato, Próximo vencimiento, OT abiertas, Casos abiertos, Litros, Rendimiento + dos botones «Combustible» y «Ver ficha»; el comentario del código dice «la identidad, el estado y siete datos»); `app/(app)/ti/apps/[appId]/devices-table.tsx:131-148`
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/OPE-flota-mobile.png`: la primera tarjeta (GR-04) ya muestra cuatro datos (Faena, Próximo vencimiento, OT abiertas, Lectura) más el botón de ancho completo; con propietario, responsable y costo llega a siete.
Impacto: en el teléfono cada vehículo ocupa más de una pantalla; con 25 tarjetas por página el supervisor no compara equipos, y la señal que importa (estado distinto de operativo, documento vencido) se pierde entre datos que casi nunca varían (OPE-05).
Corrección: tarjeta = `VehicleIdentity` con `href` (la identidad es el enlace) + `StateBadge` sólo si no es operativo + la señal TB3 («Documento vencido: renovar») + dos datos (faena y próximo vencimiento); el resto queda en la ficha.
Novedad: Nuevo

### OPE-25 — «Costo por contrato»: una tabla por faena con la cabecera repetida y columnas que no se alinean entre tablas
Severidad: Low
Regla: DESIGN.md «Table / DataTable» y el precedente del propio repo (`stock-table.tsx:529-531`: «Una sola `<table>` para todas las faenas: con una por faena, cada una calculaba sus anchos `auto` por separado y las cantidades quedaban desalineadas entre grupos»)
Rutas: `/control-operacional`
Archivo: `app/(app)/control-operacional/contract-cost-section.tsx:94-121` (un `<TableRoot><Table>` con `<TableHeader>` por cada faena)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/OPE-co-desktop.png`: «Mandante» arranca en x=533 en la primera tabla y en x=591 en la segunda; «Equipos», «Combustible» y «Compras» también se corren ~35 px. El crawl cuenta 10 tablas con la misma cabecera (`Contrato|Mandante|Equipos|Combustible|Compras|Total`) antes de «Vehículos y estado operacional», que es la lista de la página.
Impacto: dos tablas seguidas con el mismo encabezado cuyas cifras no caen bajo la misma columna impiden comparar contratos entre faenas; la lista de vehículos queda más de dos pantallas abajo.
Corrección: una sola `<table>` con fila de agrupación por faena (como `StockTable`) y `colgroup` con anchos fijos; plegar por faena.
Novedad: Nuevo

### OPE-26 — Stock y detalle de guía: columnas que repiten «—» o «Sin consumo» en casi todas las filas (TB2)
Severidad: Low
Regla: TB2
Rutas: `/bodega`, `/bodega/guias/[id]`
Archivo: `app/(app)/bodega/guias/[id]/page.tsx:262-270,273-288` («Recibida», «Diferencia» y «Observación» = «—» en el 100 % de las 22 líneas de una guía despachada; «Unidad» = «unidad» 95 %; crawl propio de `/bodega/guias/J9jp1…`); `app/(app)/bodega/stock-table.tsx:358-360,538-547,560-568,633-637`; `app/(app)/bodega/page.tsx:312-342`
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega.jpg`: en la tabla «Stock por faena» las columnas «Reservado OT» y «Libre» sólo traen «—» en todas las filas visibles (aparecen porque `hasSpareParts` se enciende con una sola línea de repuesto, aunque sea una «por recibir»); «Cobertura» dice «Sin consumo» o «—» en la mayoría (la tira de arriba cuenta 109 de 134 líneas «Sin consumo» y 10 «Datos insuficientes»: 89 % sin cifra). [BD] ninguna línea de `worksite_stock` con saldo > 0 es repuesto.
Impacto: tres de las seis columnas numéricas no dicen nada en la mayoría de las filas y comprimen el nombre del producto (que ya ocupa tres o cuatro líneas por la talla/modelo/color).
Corrección: mostrar «Reservado OT»/«Libre» sólo como dato secundario del producto cuando es repuesto (dentro de la celda del nombre) y «Cobertura» como insignia sólo en las filas con cifra o en riesgo (TB3: «Pedir» / «Revisar consumo»).
Novedad: Nuevo

### OPE-27 — «Cuánto tardan los destinos en confirmar»: el marcador P90 de `RankedList` cruza el texto del detalle
Severidad: Low
Regla: DESIGN.md «Gráficos» (la respuesta se lee sin obstáculos; tokens/legibilidad); `components/AGENTS.md` (primitivo compartido)
Rutas: `/bodega/guias`
Archivo: `app/(app)/bodega/guias/guide-charts.tsx:88-105` (`RankedList mode="share"` con `detail`); `components/ui/ranked-list.tsx:205-217,221-226` (la barra `absolute` con `border-r-2` cuando `fraction ≥ 0.25` se dibuja detrás de toda la fila, también detrás de valor y `detail`, alineados a la derecha)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega__guias.jpg` (recorte a 2×): en la fila «Cholguan - Arauco» el borde derecho de la barra (`border-r-2`, visible desde `fraction ≥ 0.25`) atraviesa «n = 7 · P9|0 desde 10 guías»; en «Biodiversa» la barra mínima toca la «B» del rótulo.
Impacto: el detalle (la base «n = 7») es justo la salvedad estadística que el diseño exige leer; con la línea encima se lee «P9 0».
Corrección: en `RankedList`, dibujar la barra en una pista propia bajo el texto (o limitar el ancho de la barra al ancho de la columna de rótulo) y reservar una columna aparte para `detail`.
Novedad: Nuevo


### OPE-28 — «Descargar PDF» (guía de despacho y acta de TI) muestra «Error 500» o «Failed to fetch» entre paréntesis
Severidad: Low
Regla: DESIGN.md «Estados de UI» (error = causa + reintentar, en lenguaje de usuario); BRIEF §8 (lenguaje claro)
Rutas: `/bodega/guias/[id]/print`, `/ti/actas/[assignmentId]/print`
Archivo: `app/(print)/bodega/guias/[id]/print/print-trigger.tsx:33,50`; `app/(print)/ti/actas/[assignmentId]/print/print-trigger.tsx:41,56`
Evidencia: [sólo estático]
```
throw new Error(`Error ${response.status}`)  …  setError(cause instanceof Error ? cause.message : "No se pudo generar el PDF")
… No se pudo generar el PDF ({error}). Intenta nuevamente.
```
Sin red el `fetch` lanza `TypeError: Failed to fetch` y la barra dice «No se pudo generar el PDF (Failed to fetch)».
Impacto: quien imprime el acta de entrega o la guía en faena ve un texto técnico en inglés y ningún botón de reintento (debe volver a pulsar «Descargar PDF», que sí sigue activo).
Corrección: mapear a «Sin conexión: no se pudo generar el PDF. Revisa la señal y vuelve a intentarlo» / «El servidor no pudo generar el PDF (código 500)» y dejar el botón con rótulo «Reintentar»; compartir el detector `isOfflineFailure` de `use-operation.ts`.
Novedad: Nuevo

### OPE-29 — Tablas y pastillas armadas a mano en lugar de `TableRoot`/`Badge`: hoja de vida EPP del trabajador, corridas de integraciones, «Más filtros» del kárdex
Severidad: Low
Regla: AGENTS.md «Reuse Before Creating»; DESIGN.md «Table / DataTable» (`TableRoot` trae marco `rounded-2xl`); «Field» para rótulos de campo
Rutas: `/bodega/trazabilidad/trabajador/[workerId]`, `/ti/integraciones`, `/bodega?vista=kardex` (hoja «Más filtros»)
Archivo: `app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:198` (`<div className="… rounded-lg border …"><Table>` en vez de `TableRoot`: marco de 8 px entre tarjetas de 20 px) y `:228-230,278-281` (`<span className="rounded-[var(--radius-full)] bg-[var(--color-surface-2)] px-2 py-0.5 text-2xs …">Anulada</span>` en vez de `Badge`/`MetaBadge`); `app/(app)/ti/integraciones/page.tsx:127-147` (`<table className="w-full text-sm">` con `<thead>/<tbody>` y clases propias, dentro de un `<details>`); `app/(app)/bodega/bodega-filters.tsx:127-139` (`<span className="text-xs font-medium …">Movimientos desde</span>` sobre un `DatePicker`, sin `Field`)
Evidencia: [estático] los tres sitios tienen el primitivo equivalente ya importado en archivos hermanos (`documents-table.tsx` usa `TableRoot framed={false}`; `MetaBadge` se usa 10 líneas más arriba en la misma página del trabajador).
Impacto: radios, bordes y estados que no cambian cuando cambia el primitivo (el «Anulada» no usa el tono `neutral`/`danger` del resto de la plataforma); rótulo de fechas no asociado al control para lectores de pantalla.
Corrección: `TableRoot` (con `framed={false}` dentro de la `<details>`), `MetaBadge meta={{label:"Anulada", variant:"neutral"}}` y `Field label="Movimientos desde"` con el `DatePicker`.
Novedad: Nuevo

### OPE-30 — Bodega en el teléfono: pestañas de 35 px, chips de cobertura de 32 px, menú de fila de 22–41 px de ancho y nombre del producto de 19 px de alto
Severidad: Medium
Regla: TB6 / DESIGN.md «Accesibilidad» (blancos táctiles ≥ 44×44 px en móvil; vistas de faena: la tarjeta es la unidad principal); WCAG 2.2 2.5.8
Rutas: `/bodega`, `/bodega/documentos` (las pestañas), `/bodega?vista=kardex`
Archivo: `app/(app)/bodega/bodega-view-tabs.tsx:76-81` (`px-3.5 pb-2.5 pt-1 text-sm`, sin `min-h-11`); `components/charts/share-bar.tsx:97` (`min-h-8` sin variante móvil: leyenda «7 a 30 días 1», «Sin consumo 109»…, usada por `stock-coverage-strip.tsx:94`); `app/(app)/bodega/stock-row-menu.tsx:41-48` (`h-11 w-11` sin `shrink-0` dentro de `flex items-start justify-between` con un bloque `min-w-0`); `app/(app)/bodega/stock-table.tsx:276-292` (`ProductName`: enlace `inline-flex … text-sm` sin altura mínima)
Evidencia: [ejecución] crawl propio, admin 390×844, `/bodega` (237 blancos < 44 px): `Stock 57x35`, `Movimientos724 125x35`, `Documentos 98x35`; `7 a 30 días1 94x32`, `Más de 30 días14 122x32`, `Datos insuficientes10 143x32`, `Sin consumo109 119x32`; `Acciones para Filtro Activex… 22x44`, `… 24x44`, `… 41x44` (el botón «⋯» se encoge hasta el ancho del ícono); nombre del producto `Barbiquejo Gancho Plastico C/Mentonera 238x19`, `Guante Cabritilla Activex con Forro 204x19`; en el kárdex móvil (`/bodega?vista=kardex`, 25 tarjetas) el enlace al documento `EntregaENT-2026-0240 106x31`, `RecepciónREC-2026-0099 106x31`, `Guía de despachoGDI-000053 108x31` (`kardex-table.tsx:46-79`).
Impacto: en la bodega el teléfono es el dispositivo; el menú «⋯» de cada producto (Ajustar, Dar de baja, Entregar, Ver movimientos) mide 22–41 px de ancho y el enlace que lleva al kárdex del producto 19 px de alto: con guantes se falla y se abre otra fila. Las pestañas Stock/Movimientos/Documentos, que cambian de vista, miden 35 px.
Corrección: `min-h-11 sm:min-h-0` en las pestañas y en el `itemClass` de `ShareBar` (primitivo compartido; arregla Panel, Guías y Stock), `shrink-0` en el botón del menú de fila y `min-h-11 inline-flex items-center` en `ProductName` bajo `md`.
Novedad: Nuevo

### OPE-31 — «Turnos y ralentí» en el teléfono: el selector de día se apila en tres filas porque el `DatePicker` ocupa todo el ancho
Severidad: Low
Regla: app/AGENTS.md regla 2/5 (acciones de página compactas en `PageHeader.actions`); test de los 5 segundos en móvil
Rutas: `/flota/turnos` (vista Día)
Archivo: `app/(app)/flota/turnos/day-control.tsx:33-40` (`<DatePicker … className="min-w-40" />` entre dos `Button size="icon"` de `h-11 w-11`); `components/ui/page-header.tsx:96-103` (`[&>div]:flex-wrap` en el contenedor móvil de `actions`)
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png`: «‹», «03-12-2026» (256 px) y «›» ocupan tres líneas (~140 px de alto) antes de las pestañas; en escritorio (`OPE-turnos-desktop.png`) van en una fila.
Impacto: en el teléfono, antes de ver el primer equipo hay que pasar el título, la descripción y 140 px de selector de fecha; navegar día a día exige tres toques en tres filas distintas.
Corrección: `className="w-40 flex-none"` (o `w-auto`) en el `DatePicker` de `DayControl`, de modo que ‹ fecha › quepan en una fila bajo `[&>div]:flex-wrap`; o un `PeriodControl` en modo día.
Novedad: Nuevo

### OPE-32 — `/bodega/guias`: en el teléfono la primera guía por confirmar queda a 1.158 px, bajo dos gráficos de análisis y tres filas de filtros
Severidad: Medium
Regla: A3 (la página es la lista), test de los 5 segundos, TB6 (en vistas de faena la tarjeta es la unidad principal)
Rutas: `/bodega/guias`
Archivo: `app/(app)/bodega/guias/page.tsx:148-163,165-188` (`GuideFilters` → `GuideCharts` → tabla); `app/(app)/bodega/guias/guide-charts.tsx:70-130`
Evidencia: [ejecución] admin, 390×844, `qa/reports/uiux-2026-12-03/OPE-guias-mobile.png` y sonda propia (`article` de la primera guía: `top = 1158 px`, viewport 844): título, descripción de 3 líneas, buscador, tres selects/fechas en 3 filas, el gráfico «Cuánto tardan los destinos en confirmar» (~480 px) y «Antigüedad de las guías por confirmar» ocupan toda la primera pantalla y media. En escritorio (`shots/admin-desktop/bodega__guias.jpg`) la tabla arranca a y=553.
Impacto: la tarea del supervisor de faena es confirmar lo que llegó; abre la pantalla y no ve ninguna guía hasta desplazar ~1,4 pantallas. Los gráficos (mediana y P90 por destino) son para la oficina.
Corrección: en móvil poner la lista antes que los gráficos (o plegar «Análisis» en un `<details>` cerrado) y dejar la tira de antigüedad como filtro de la lista; mantener el orden actual desde `lg`.
Novedad: Nuevo

### OPE-INFO-1 — Las 38 rutas pasan la revisión de autorización de acciones (UI vs servidor); la BD de auditoría tiene `supervisor_faena` sin permisos `warehouse:*`
Severidad: Informational
Regla: Prioridad: autorización y privacidad (la UI no es frontera de seguridad)
Rutas: todas las de Bodega, TI, Flota y Control operacional
Archivo: `app/(app)/{bodega,ti,flota,control-operacional}/**/actions.ts`, `app/api/bodega/opciones/route.ts`, `lib/services/ti/*.ts`
Evidencia: [estático + BD] Cada `export async function` de los `actions.ts` (79 funciones inspeccionadas con un script propio: 65 con guardia directa y 14 con guardia en un helper —`requireGpsManager` en monitoreo y el envoltorio de `ti/tickets/actions.ts:64-79`—, revisadas a mano) pide permiso antes de leer el `FormData`: `flota:transfer`/`flota:export` (traslados), `flota:decommission`/`flota:reactivate` (baja y reactivación, con `canAccessWorksite` del equipo), `flota:manage_gps` (monitoreo), `ti:manage_assets|licenses|maintenance|access|reverse_retirement|export` y `ti:manage_tickets` (con `assertTiGlobalAccess` en los servicios de alcance global), `warehouse:adjust_stock|dispatch_guide|receive_guide|cancel_guide|create_guide`. Los botones ocultos con `can(...)` en el cliente (TransferButton, «Dar de baja», «Anular», «Revocar», «Nueva licencia», «Registrar movimiento») tienen su control equivalente en el servidor. Hallazgo de entorno: en `bodega_uiux_audit` el rol `supervisor_faena` sólo tiene 3 permisos (`prevention:*`) frente a los ~20 del manifiesto (`modules/*/manifest.ts`); con `uiux-faena` `/bodega` y `/bodega/guias` responden `/forbidden` (crawl propio), así que la vista de faena de Bodega se auditó con `admin` en móvil; además `permissions` no contiene `flota:decommission` ni `flota:reactivate` (la baja de equipos no se puede ejercer ni ver en esa BD).
Impacto: ninguno en el código; la verificación de móvil de faena queda con el rol global. Si producción tuviera el mismo desvío de roles, los supervisores de faena no podrían confirmar guías.
Corrección: correr `db:sync-rbac` en la BD de auditoría antes de repetir la matriz de roles; mantener la prueba de paridad ruta/permiso/manifiesto.
Novedad: Nuevo
