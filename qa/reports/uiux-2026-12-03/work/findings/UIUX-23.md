# UIUX-23 — TB1: un equipo se pinta de seis maneras distintas fuera de `VehicleIdentity` (patente y código en columnas separadas, orden invertido, nombre duplicado cuando código = patente)

Severidad: Medium · Área: Combustibles (resto)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1912-1981._

---

#### UIUX-23 — TB1: un equipo se pinta de seis maneras distintas fuera de `VehicleIdentity` (patente y código en columnas separadas, orden invertido, nombre duplicado cuando código = patente)

**Severidad:** Medium

**Regla incumplida:** TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano») y `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)

· app/(app)/AGENTS.md TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»), TB2, A2/búsqueda propia (`ROUTES_WITH_OWN_SEARCH`)

· TB1 («para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); `components/AGENTS.md` («a vehicle shown with a different identifier or order than in the next screen»)

· TB1 («Para vehículos se usa `VehicleIdentity`, nunca una celda armada a mano»); components/AGENTS.md (vehículo con el mismo identificador en todas las pantallas)

· TB1 / `components/AGENTS.md` (identidad de vehículo única); DESIGN.md § terminología

**Rutas afectadas:** `/combustibles/revisar` (3 vistas), `/combustibles/cuadratura/sellos` (detalle, historial, justificaciones), `/combustibles/cuadratura/tarjeta-y-terreno`, `/combustibles/cuadratura/estanques` (movimientos), `/combustibles/consumo/motor-en-vacio` (2 tablas), `/combustibles/pagos/estados/[id]` y `/combustibles/cargas/factura/[id]` (opciones de equipo del formulario)

Además (CMB1-08): `/combustibles/fuentes/archivos/[tipo]/[id]` (tipos `tarjeta`, `planilla` y `sellos`)

Además (OPE-10): `/bodega/guias/[id]/editar`, `/bodega/guias/[id]`, `/flota/turnos`, `/flota/monitoreo`, `/control-operacional`

Además (ADM-23): /admin/flota-catalogos/vehiculos (comparte página con /combustibles/vehiculos)

Además (CMB2-29): `/combustibles/cargas/[origen]/[id]` (título, migas y datos), `…/historial`, `/combustibles/pagos` (selector de equipo), `/combustibles/revisar` (fila y hoja), `/combustibles/pagos/nueva`, `/combustibles/cargas?equipo=…` (chip)

**Archivo y líneas:**
`components/combustibles/inbox/inbox-list.tsx:118`; `components/combustibles/inbox/case-group-list.tsx:154`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:72-74`; `app/(app)/combustibles/cuadratura/sellos/history-section.tsx:89-90`; `app/(app)/combustibles/cuadratura/sellos/supervisors-section.tsx:121`; `app/(app)/combustibles/cuadratura/tarjeta-y-terreno/coverage-table.tsx:59-60`; `app/(app)/combustibles/cuadratura/estanques/estanques-sections.tsx:281`; `app/(app)/combustibles/consumo/motor-en-vacio/top-equipment-table.tsx:40-41`; `app/(app)/combustibles/consumo/motor-en-vacio/equipment-month-table.tsx:53`; `app/(app)/combustibles/cuenta-corriente/[id]/statement-detail.tsx:162`; `app/(app)/combustibles/[id]/edit-fuel-load-form.tsx:224`

Además (CMB1-08): `app/(app)/combustibles/fuentes/archivos/[tipo]/[id]/tarjeta-detail.tsx:138-151` (`{record.patente}` y `{record.vehicle?.plate ?? <Badge>Sin vincular</Badge>}`), `planilla-detail.tsx:160-174` (idem con `record.plate`), `sellos-detail.tsx:165` (`code · plate` armado a mano); `tarjeta-detail.tsx:34` (carga todos los `records` del lote, sin límite)

Además (OPE-10): `app/(app)/bodega/guias/guide-form.tsx:106-110` (opción del combo «patente · código»: placa primero) y `:363-382` (ficha con «Patente:», «Código:», «Marca/Modelo:»); `app/(app)/bodega/guias/[id]/page.tsx:179-192` («<mono>patente</mono> · código» + marca); `app/(app)/flota/turnos/shift-day-view.tsx:229` (tarjeta móvil: `<p className="font-mono …">{row.vehicleCode}</p>` sin enlace ni patente) y `:101,245` + `equipment-grid-view.tsx:141` (`VehicleIdentity code=… ` sin `plate`/`type`: la fila sólo dice «KA-86», mientras `/flota` dice «Camión · BFPP-86»); `app/(app)/flota/monitoreo/fleet-gps-workspace.tsx:130` (alerta: `<strong>{alert.plate}</strong>`); `app/(app)/flota/monitoreo/gps-device-links.tsx:79,115` («patente · código»); `app/(app)/control-operacional/page.tsx:249-254` (el aviso de discrepancia lista seis códigos como texto plano, sin enlace)

Además (ADM-23): app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:36-37 (`<TableCell className="font-mono text-sm font-semibold">{vehicle.plate}</TableCell>` y `{vehicle.equipmentTypeName}` en otra celda), 47-48 (tarjeta móvil armada a mano); app/(app)/combustibles/vehiculos/vehicle-table.tsx:112 (cabecera «Sel.»)

Además (CMB2-29): `lib/combustibles/fuel-log-detail.ts:179-183` (`vehicleLabel`); `lib/combustibles/inbox/queries.ts:133-137` (`equipmentLabelOf`); `app/(app)/combustibles/pagos/invoice-params.ts:62-65` (`invoiceEquipmentLabel`); `lib/combustibles/fuel-log.ts:678` (columna «Equipo» del Excel); `lib/combustibles/tae-import-plan.ts:64`; `app/(app)/combustibles/cargas/page.tsx:165`

**Evidencia:** [ejecución] en `/combustibles/revisar` (`CMB2-revisar-desktop.png`) cada fila dice «KA-125 · JFDR-85» en sans seminegrita y la faena debajo; en `CMB2-sellos-det-oct-desktop.png` el mismo tipo de equipo sale como «CA-16» sobre «JGZH-29» en sans (código y patente en dos líneas, sin tipo); en Cargas el mismo equipo sale con el código en mono y «Tipo · patente» debajo (`VehicleIdentity`). Formatos hallados en código: `código · patente` (bandeja, estados), `código` y `patente` en dos líneas (sellos detalle, tarjeta y terreno), `código (patente)` en una línea (historial de sellos), sólo `código ?? patente` (estanques), sólo el nombre (motor en vacío), `patente (tipo)` (edición de factura). `VehicleIdentity` sí se usa en Cargas, Facturas, Tarjetas Copec y Rendimiento.

Evidencia adicional (CMB1-08): [sólo estático + crawl] cuando el equipo está vinculado, la columna «Patente» (la del archivo) y la columna «Equipo» (`vehicle.plate`) dicen lo mismo; sólo difieren en las filas «Sin vincular». `tarjeta-detail` pinta `batch.records` completo (hasta una fila por patente y mes de Copec) en una tabla sin buscador: `/combustibles` está en `ROUTES_WITH_OWN_SEARCH` (`components/layout/top-bar.tsx:58`) y el buscador de la barra no aparece (`crawl.ndjson` `topbarSearch:false`, `searchInMain:[]`). Sellos corta en 500 y avisa; tarjeta y planilla no.

Evidencia adicional (OPE-10): [estático] El primitivo fija «código interno primero (mono), patente y tipo debajo» (`components/fleet/vehicle-identity.tsx:1-12,30-37`); los sitios de arriba lo contradicen. En `shift-day-view.tsx:229` la tarjeta de turno (la unidad principal en el teléfono) no lleva `href`: desde el móvil no hay forma de abrir la ficha del equipo.

Evidencia adicional (ADM-23): [sólo estático + crawl] Columnas: `Sel.|Patente|Tipo|Faena|Responsable|Estado operacional|Estado`; `grep -rn VehicleIdentity "app/(app)/combustibles/vehiculos"` → sin resultados.

Evidencia adicional (CMB2-29): [ejecución] `qa/reports/uiux-2026-12-03/CMB2-carga-terreno-desktop.png`: título «Carga de GR-08 · GR-08», migas «… / GR-08 · GR-08» y hecho «Equipo: GR-08 · GR-08»; título de tarjeta móvil de `/combustibles/pagos` (mismo `invoiceEquipmentLabel` que alimenta el selector de equipo): «TO-34 · TO-34». En la base `bodega_uiux_audit`, 13 de 161 vehículos tienen código = patente. `vehicleIdentityParts` (`components/fleet/vehicle-identity.tsx:34-40`) sí lo resuelve («la patente no se repite abajo»), pero los seis armadores de texto de este módulo hacen `[code, plate].filter(Boolean).join(" · ")` sin comparar.

**Impacto concreto:** el mismo camión se ve distinto al saltar de una pantalla a otra (incluso en pestañas hermanas de Sellos: detalle e historial), no se puede escanear por código y la fila no abre la ficha con la misma convención.

También (CMB1-08): la persona que revisa un reporte con 150 patentes no puede buscar una ni ve el código interno del equipo (el que usa en el resto de Combustible).

También (OPE-10): un mismo camión se lee «CA-100 · VPTR-69» en una lista y «VPTR-69 · CA-100» en el combo de la guía; quien cruza un aviso con la lista busca por el código y encuentra la placa; en la tarjeta móvil de turnos el equipo no es navegable.

También (ADM-23): el mismo equipo se ve distinto aquí que en Flota y Mantención (código interno / «Tipo · patente»), y la cabecera «Sel.» es una abreviatura sin nombre accesible visible.

También (CMB2-29): en el 8 % de la flota el título de la ficha, el Excel exportado y las opciones de equipo repiten el mismo identificador, lo que se lee como dato duplicado o roto.

**Corrección:** usar `VehicleIdentity` (con `href` a la ficha donde hoy hay `Link`) en estas 11 celdas; para los selects de equipo, un formateador común `código · patente` (ya existe `invoiceEquipmentLabel` en `pagos/invoice-params.ts`) en lugar de `${plate} (${type})`.

Variante (CMB1-08): una sola celda `VehicleIdentity` (código · patente, y el rótulo «Sin vincular» como `Badge` junto a la patente del archivo); `DataTable` con `searchKeys` o `FilterSearchInput` + paginación servidor como `fuentes/archivos`.

Variante (OPE-10): usar `VehicleIdentity` (o `vehicleIdentityParts` para el texto del combo) en cada sitio; pasar `plate` y `type` desde el servicio de turnos (`ShiftRow`/`EquipmentDayRow`) y enlazar la identidad en la tarjeta móvil; en el callout del panel operacional, `VehicleIdentity` inline con `href`.

Variante (ADM-23): celda única con `VehicleIdentity` (código interno en mono, «Tipo · patente» debajo) y `StateBadge entity="fleet"` para el estado operacional; cabecera de la casilla con `aria-label="Seleccionar"`/`sr-only`.

Variante (CMB2-29): un único `equipmentText({ code, plate })` en `lib/combustibles` basado en `vehicleIdentityParts` (devuelve «GR-08» cuando coinciden) y usarlo en los seis sitios; ya hay un patrón equivalente propuesto para Mantención en AUDITORIA_SIMPLIFICACION_UI_MANTENCION_2026-11-30.md (S «un solo equipmentText»).

**Novedad:** Nuevo

**Origen:** CMB2-05, CMB1-08, OPE-10, ADM-23, CMB2-29
