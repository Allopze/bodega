# UIUX-19 — TB2: columnas que repiten el mismo valor en ≥ 80 % de las filas («Activo», «—», «Operativo», «0») en listas de Administración, Flota, Bodega, Cobranza, Combustibles y Mantención

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1554-1697._

---

#### UIUX-19 — TB2: columnas que repiten el mismo valor en ≥ 80 % de las filas («Activo», «—», «Operativo», «0») en listas de Administración, Flota, Bodega, Cobranza, Combustibles y Mantención

**Severidad:** Medium

**Regla incumplida:** TB2 («lo que se repite en casi todas las filas no es columna»; «Activo», «Vigente»)

· TB2; A5 (en `/admin/trabajadores` la pestaña «Activos» ya dice el estado)

· TB2 (`app/(app)/AGENTS.md`: valor repetido en ≥ 80 % de las filas no es columna)

· TB2

· TB2 («lo que se repite en casi todas las filas no es columna; sólo se marca la que se sale») · TB3 · A2 (listas largas con filtros y paginación)

· app/(app)/AGENTS.md TB2 (valor en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)

· TB2 (lo que se repite en ≥ 80 % de las filas no es columna; sólo se marca la fila que se sale)

· TB2 (≥ 80 % de filas iguales ⇒ no es columna) · A5 (una dimensión = una representación)

· TB2 (el ejemplo de la regla es literalmente «Sin observaciones») · A5

· TB2 (valor repetido ≥ 80 % no es columna; sólo se marca lo que se sale) · TB4 (acciones raras en `RowActions`, nunca botones iguales repetidos en cada fila) · TB6 (tarjeta móvil)

**Rutas afectadas:** (columna → % en la ejecución, mock = clon de producción): `/admin/cargos` Estado=Activo 100 %, `/admin/equipos` Estado=Activo 100 % y N° de serie «—» 100 %, `/admin/faenas` Estado=Activa 100 %, `/admin/trabajadores` Estado=Activo 100 %, `/admin/proveedores` Estado=Activo 100 %, `/admin/tipos-activo` Estado=Activo 100 %, `/admin/usuarios` Estado=Activo 88 %, `/admin/productos` Estado=Activo 100 %, `/admin/escenarios-emergencia` Estado=Activo 100 %, `/admin/flota-catalogos/tipos-equipo` Estado=Activo 100 %, `/admin/flota-catalogos/vehiculos` Estado=Activo 100 % y Operativo 96 %, `/admin/flota-catalogos/productos-combustible` Unidad=Litro 100 %, `/combustibles/ajustes/medios` Estado=Activo 100 %, `/admin/epps` y `/admin/productos/familias` Marca/Modelo/Certificación «—» 100 % y Vida útil «Sin definir» 100 %, `/combustibles/ajustes/reglas` y `/combustibles/anomalias/reglas` «Casos este mes=0» 100 %, `/combustibles/ajustes/puntos-de-carga` «Enlaces activos=0» 100 %, `/admin/inventario-faena` Estado=Operativo 95 %, `/control-operacional` Estado=Operativo 96 %; e importaciones: `/combustibles/fuentes`, `/combustibles/configuracion`, `/combustibles/importar`, `/combustibles/control/importar`, `/combustibles/fuentes/archivos` Estado=Importado 100 %

Además (ADM-12): /admin/cargos (Estado Activo 100 %), /admin/equipos (N° de serie «—» 100 %, Estado 100 %), /admin/escenarios-emergencia (Estado 100 %), /admin/faenas (Estado 100 %), /admin/flota-catalogos/tipos-equipo (Estado 100 %), …/productos-combustible (Unidad «Litro» 100 %, Estado 80 %), /admin/flota-catalogos/vehiculos (Responsable «—» 100 %, Estado operacional «Operativo» 96 %, Estado «Activo» 100 %), /admin/inventario-faena (Estado «Operativo» 95 %), /admin/productos (Estado 100 %, Categoría 96 %), /admin/productos/familias (Marca, Modelo, Certificación «—» 100 %; Vida útil «Sin definir» 100 %), /admin/proveedores (Estado 100 %, Pago «—» 83 %), /admin/tipos-activo (Estado 100 %), /admin/trabajadores (Estado 100 %), /admin/usuarios (Estado «Activo» 88 %), /admin/folios (Última actualización «—» 100 %)

Además (OPE-05): `/flota`, `/control-operacional` (tabla «Vehículos y estado operacional»), `/flota/turnos` (vista Día, tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»)

Además (OPE-26): `/bodega`, `/bodega/guias/[id]`

Además (ADQ-22): `/facturacion/cobranza`, `/compras` (cola «Pendientes de orden de compra»)

Además (CMB1-15): `/combustibles/ajustes/medios`, `/combustibles/ajustes/mandantes`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/ajustes/reglas`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes`

Además (CMB2-04): `/combustibles/cargas` («Cómo llegó», «Estado», «Pendiente»), `/combustibles/pagos` («Estado»), `/combustibles/cargas/tarjetas` («Mes», «Tarjetas»), `/combustibles/cuadratura/sellos?vista=detalle` («Cadena de sellos»)

Además (MAN-11): `/mantencion/ot?estado=asignada|en_ejecucion|trabajo_terminado|recepcionada|cerrada|anulada`

Además (MAN-18): `/mantencion/registros/[id]` (preventivas), y el mismo bloque en `/mantencion/registros/[id]/print`

Además (MAN-14): `/mantencion/catalogos` (las cinco pestañas: Marcas, Talleres, Conductores, Tipos de trabajo, Aceites)

**Archivo y líneas:**
contratos de columnas compartidos `app/(app)/admin/trabajadores/catalog-contract.ts:6`, `app/(app)/admin/productos/catalog-contract.ts:7`; `app/(app)/combustibles/fuentes/imported-files-table.tsx` (tabla de importación compartida por las 5 rutas)

Además (ADM-12): p. ej. app/(app)/admin/equipos/catalog-contract.ts:6-7 (N° de serie y Estado), app/(app)/combustibles/vehiculos/vehicle-catalog-items.tsx:38-41 (Responsable/Estado operacional/Estado), app/(app)/admin/productos/familias/epp-family-list.tsx:42-43 (Marca, Modelo, …), app/(app)/admin/trabajadores/catalog-contract.ts:6 + worker-list.tsx:94-96,156-157 (las pestañas Activos/Inactivos ya filtran por `isActive` y la columna `isActive` sigue en ambas tablas)

Además (OPE-05): `app/(app)/flota/monitoreo/fleet-gps-table.tsx:55-115` («Fuente» = «OnWay · medidor OnWay» 93 %, «Velocidad» = «0 km/h» 80 %, botón «Mapa» en el 100 % de las 46 filas, medido con el crawl propio de `/flota/monitoreo`); `app/(app)/flota/fleet-table.tsx:109-122,166-168,172-190`; `app/(app)/control-operacional/operational-assets-table.tsx:77-80,101-103,290-292`; `app/(app)/flota/turnos/shift-day-view.tsx:78-122`

Además (OPE-26): `app/(app)/bodega/guias/[id]/page.tsx:262-270,273-288` («Recibida», «Diferencia» y «Observación» = «—» en el 100 % de las 22 líneas de una guía despachada; «Unidad» = «unidad» 95 %; crawl propio de `/bodega/guias/J9jp1…`); `app/(app)/bodega/stock-table.tsx:358-360,538-547,560-568,633-637`; `app/(app)/bodega/page.tsx:312-342`

Además (ADQ-22): `app/(app)/facturacion/cobranza/page.tsx:151-158,208-229` (columnas «Situación», «Última gestión», «Responsable»), `app/(app)/compras/pending-purchase-list.tsx:34-45,236` (columna «Estado» con `StateBadge` de la solicitud).

Además (CMB1-15): `app/(app)/combustibles/ajustes/medios/supply-media-table.tsx:70,85` (columna «Estado»), `ajustes/mandantes/mandantes-table.tsx:75,92`, `ajustes/puntos-de-carga/loading-points-panel.tsx:104,130` («Enlaces activos»), `ajustes/reglas/rule-catalog.tsx:67-68,84-86` («Casos este mes» y «Activa»), `fuentes/imported-files-table.tsx:112,128` («Estado»)

Además (CMB2-04): `app/(app)/combustibles/pagos/invoices-table.tsx:108`, `:142`; `app/(app)/combustibles/cuadratura/sellos/detail-section.tsx:58`, `:84-89`; `app/(app)/combustibles/cargas/bitacora-table.tsx:125-127`; `app/(app)/combustibles/consumption-detail-table.tsx:100-101`, `:115-116`

Además (MAN-11): `components/mantencion/jefatura/ot/ot-table.tsx:133-137,231,268,82-94`

Además (MAN-18): `components/mantencion/jefatura/registros/record-sections.tsx:171-196`

Además (MAN-14): `components/mantencion/jefatura/catalogos/catalogs-workbench.tsx:28-36,76-86,131,143`

**Evidencia:** [ejecución] `crawl.ndjson` `tables[].repeated` con `share ≥ 0,8` y ≥ 5 filas: 37 rutas con al menos una columna; los porcentajes son los de arriba. Caveat de datos: es el clon de producción más `mock-*`; «Cuándo» y «Quién» constantes en las tablas de importación son artefacto del seed (un solo usuario/hora) y NO se reportan; el resto refleja el uso normal (catálogos casi todos activos).

Evidencia adicional (ADM-12): [ejecución] `tables[].repeated` de `crawl.ndjson` (base = clon de producción) con las cuotas indicadas arriba. La base de auditoría es el clon de producción más filas `mock-*`.

Evidencia adicional (OPE-05): [ejecución] `ope-crawl.ndjson` (admin, 1440 px, primeras 25 filas de `/flota`): Estado = «Operativo» 96 %; Gasto combustible (12 m) = «—» 92 %; OT abiertas = «0» 88 %; Lectura (km u h) = «—» 84 %. [BD] `select operational_status, count(*) from fuel_vehicles` → operativo 157, mantencion 4 (97,5 %). Captura `qa/reports/uiux-2026-12-03/OPE-flota-desktop.png`: la columna «Estado» es una fila de pastillas verdes «Operativo» idénticas. El código ya aplica la lógica a medias: `showResponsible`/`showOwner` ocultan la columna sólo si *ninguna* fila tiene dato (`fleet-table.tsx:103-106`), no con el umbral de 80 %.

Evidencia adicional (OPE-26): [ejecución] `qa/reports/uiux-2026-12-03/shots/admin-desktop/bodega.jpg`: en la tabla «Stock por faena» las columnas «Reservado OT» y «Libre» sólo traen «—» en todas las filas visibles (aparecen porque `hasSpareParts` se enciende con una sola línea de repuesto, aunque sea una «por recibir»); «Cobertura» dice «Sin consumo» o «—» en la mayoría (la tira de arriba cuenta 109 de 134 líneas «Sin consumo» y 10 «Datos insuficientes»: 89 % sin cifra). [BD] ninguna línea de `worksite_stock` con saldo > 0 es repuesto.

Evidencia adicional (ADQ-22): [ejecución] `crawl.ndjson` (admin/escritorio) `tables[].repeated`: Cobranza (131 filas) → «Situación = Pendiente de pago» 97 %, «Última gestión = Sin gestión registrada» 96 %, «Responsable = Sin asignar» 100 %; Compras (cola, 6 filas) → «Estado = Aprobada» 100 %, «Ítems por comprar = 1» 83 %. La captura `shots/admin-desktop/facturacion__cobranza.jpg` muestra la tabla completa en ≈ 5.600 px, sin paginación ni límite (`view.rows` entero, `cobranza/page.tsx:63`).

Evidencia adicional (CMB1-15): [ejecución] `crawl.ndjson` `tables[].repeated` con `share: 1`: medios `Estado=Activo` (6/6), puntos `Enlaces activos=0` (14/14), reglas `Casos este mes=0` (22/22), archivos `Estado=Importado` (25/25); además 11 de 14 puntos repiten bajo el `Select` el mismo texto largo «Sin este enlace, lo que se entrega aquí no se descuenta del saldo de ningún estanque» (`loading-points-panel.tsx:128`) y 13 de 22 reglas dicen «Siempre que ocurre.». Datos de la base mock (clon de prod): verificar con datos de producción.

Evidencia adicional (CMB2-04): [ejecución] sondeo del DOM de la página 1 (50 filas) con `?periodo=2026-10`: Cargas → «Cómo llegó» = «Registrada en la app» en el 94 %, «Estado» = «Por validar» en el 94 %, «Pendiente» = «—» en el 92 %; Facturas (34 filas) → «Estado» = «Registrado» en el 100 %; Tarjetas Copec (50 filas) → «Mes» = «Octubre 2026» en el 100 % y «Tarjetas» = «1» en el 100 %. [ejecución, base `bodega_uiux_audit`, consultas de sólo lectura] `fuel_loads`: 210 de 210 filas en estado `registered` (100 %, todos los meses). Cadena de sellos, octubre-2026: 287 de 287 `ok` (100 %); en todo el histórico 3.395 de 3.440 (98,7 %), 2 `mismatch`. Cargas, octubre-2026 (340 filas): 287 llegaron por «Registrada en la app» (84 %); septiembre-2026: 255 de 256 cargas de terreno `validated` (99,6 %), es decir «Estado» = «Validada» en casi toda fila de un mes cerrado (octubre aún tiene 97 «Por validar»: el estado sólo se reparte […]

Evidencia adicional (MAN-11): [ejecución parcial] `/mantencion/ot?estado=en_ejecucion` (admin, 1440): 4 filas, cada una con la insignia «En taller»; la pestaña activa dice «En taller 4». Capturas: `qa/reports/uiux-2026-12-03/MAN-ot-taller-desktop.png`. Estructural: cada pestaña filtra por exactamente un estado (`listWorkOrders` por `status`).
```
if (tab === "solicitada") return { showStatus: false, ... }                 // :134 (único caso que oculta «Estado»)
if (tab === "asignada") return { showStatus: true, showAssignee: true, ... } // :135
return { showStatus: true, showAssignee: true, showWorkshop: true, ... }     // :136
```
`UI-OT-13` quitó «Estado» sólo de «Por asignar»; el resto quedó con la columna.

Evidencia adicional (MAN-18): [ejecución] `/mantencion/registros/mock-mant-rec-00020`: 6 sistemas, «Detalle» = «Sin novedad» en 6 de 6. Captura: `qa/reports/uiux-2026-12-03/MAN-registro-detalle-desktop.png`.
```
{missing.length === 0 && skipped.length === 0 && warned.length === 0 && "Sin novedad"}      // :193
```

Evidencia adicional (MAN-14): [verificado con datos] `select count(*) filter (where is_active), count(*) from <tabla>` en `bodega_uiux_audit`: `mant_brands` 15/16 (94 %), `mant_workshops` 10/10, `mant_drivers` 27/27, `mant_work_types` 4/4, `mant_oils` 4/4.
```
{ key: "isActive", label: "Estado", sortable: true, ... },                            // :31 columna de estado
<TableCell>{row.isActive ? <Badge variant="success">Activa</Badge> : <Badge variant="neutral">Inactiva</Badge>}</TableCell>   // :131
<Button variant="ghost" size="sm" ...>Renombrar</Button> ... <Button ...>Desactivar</Button>   // :78-82, en cada fila y en cada tarjeta móvil
```

**Impacto concreto:** cada una de esas tablas gasta una columna en repetir «Activo» y empuja los datos que distinguen filas; con el estado raro (Inactivo) perdido entre 20 «Activo».

También (ADM-12): cada fila repite «Activo» (o guion) y la señal que importa —la fila inactiva o incompleta— no destaca; en tarjetas móviles ocupa líneas.

También (OPE-05): quien busca el equipo con problema (taller, baja, documento vencido, sin lectura) tiene que leer 25 filas de pastillas «Operativo» y ceros para encontrar las 4 que no lo son; las columnas ensanchan la tabla (`min-w-[760px]`) a costa del dato que sí varía (vencimiento, faena). En el panel operacional (BD: 155 de 159 activos «operativo», 97,5 %) y en «Equipos del día» pasa […]

También (OPE-26): tres de las seis columnas numéricas no dicen nada en la mayoría de las filas y comprimen el nombre del producto (que ya ocupa tres o cuatro líneas por la talla/modelo/color).

También (ADQ-22): la fila que de verdad requiere gestión (la que tiene compromiso o disputa) queda enterrada entre 120 filas idénticas; tres columnas de ancho completo dicen «sin gestión / sin asignar» en cada línea; en la cola de Compras «Aprobada» está implícito (la cola son aprobadas sin OC) y consume 128 px de una tabla de 10 columnas.

También (CMB1-15): ruido que oculta la fila que sí requiere acción (el punto sin estanque, la regla apagada, el archivo revertido).

También (CMB2-04): columnas de ancho completo dicen lo mismo en casi toda fila y empujan a la derecha las que sí informan (Pendiente, Cadena rota, Total); en Facturas la columna «Estado» gasta ancho en una tabla de 13 columnas que ya desborda (ver CMB2-20).

También (MAN-11): ruido en cada fila de la lista más usada de Mantención; lo único que informa la celda son las marcas de excepción («Devuelta 1 vez», «Esperando repuesto»), que el diseño de TB2 pide dejar junto a la identidad.

También (MAN-18): una pauta completa (el caso habitual) llena una columna con la misma frase y obliga a leerla para encontrar la excepción; las excepciones («No realizado: …», «No aplica: …») son lo único que la columna aporta.

También (MAN-14): 27 filas «Activa · [Renombrar] [Desactivar]» obligan a leer la columna entera para encontrar la única entrada que no está activa; en el teléfono cada tarjeta carga el estado, el uso y dos botones de ancho completo para una acción que se usa pocas veces al año.

**Corrección:** quitar la columna Estado (y las constantes «—») de los contratos compartidos y marcar sólo la fila inactiva con `Badge`/`StateBadge` junto a la identidad (TB2); mantener el filtro Activos/Inactivos como pestañas (ya existen en trabajadores y productos).

Variante (ADM-12): quitar la columna y marcar sólo la excepción con `StateBadge`/`Badge` junto a la identidad («Inactivo», «Por completar»); en `/admin/trabajadores` quitar `isActive` de las tablas de las pestañas Activos/Inactivos; «Marca/Modelo/Certificación» pasan a texto secundario de la celda de la familia (TB1).

Variante (OPE-05): en `FleetTable`/`OperationalAssetsTable`/`EquipmentDayTable`, quitar las columnas «Estado», «OT abiertas», «Gasto» y «Lectura» como columnas fijas; mostrar `StateBadge entity="fleet"` sólo cuando el estado NO es `operativo` junto a `VehicleIdentity`, un `Badge` «N OT abiertas» / «En taller» sólo si N > 0, y el gasto y la lectura como dato secundario de la identidad cuando […]

Variante (OPE-26): mostrar «Reservado OT»/«Libre» sólo como dato secundario del producto cuando es repuesto (dentro de la celda del nombre) y «Cobertura» como insignia sólo en las filas con cifra o en riesgo (TB3: «Pedir» / «Revisar consumo»).

Variante (ADQ-22): quitar las tres columnas de Cobranza y mostrar sólo la excepción junto a la identidad («Comprometido para el 12-12», «Asignada a Ana»), con el estado en el `title`; paginar la lista en servidor (`ServerPagination`) y ordenar por atraso; en la cola de Compras quitar «Estado» y marcar sólo las filas que no sean «Aprobada» (parcial, en revisión).

Variante (CMB1-15): quitar las columnas y marcar sólo la excepción con `Badge`/`StateBadge` junto a la identidad («Inactivo», «Revertido», «Sin estanque» con la acción «Vincular estanque»), como pide TB2/TB3.

Variante (CMB2-04): quitar la columna y marcar sólo la excepción (`Badge` junto a `VehicleIdentity` o en la columna de alertas: «Anulada», «Cadena rota»); el estado queda como filtro, que ya existe en la barra de Cargas y de Facturas. En Cargas, «Estado» y «Cómo llegó» sólo si el período es el actual o el reparto es parejo.

Variante (MAN-11): `columnsFor` con `showStatus: tab === "abiertas"`; en las demás pestañas, las marcas de excepción pasan a la celda del equipo (o a una columna «Avisos» sólo cuando alguna fila la tiene).

Variante (MAN-18): quitar la columna cuando no hay excepciones (dejar sólo «Sistema» y «Realizados») o mostrar la frase sólo en las filas que la tienen, con la excepción en `Badge` («1 no realizado») junto al sistema; la línea de resumen de la tarjeta («26 realizados · 0 no realizados · 0 no aplica») ya dice que no hubo novedad.

Variante (MAN-14): quitar la columna «Estado» y marcar con `Badge` «Inactiva» junto al nombre sólo la fila que lo esté (el filtro «Activos/Inactivos» como pestañas, A5, ya existe en Repuestos); acciones en `RowActions` (`aria-label="Acciones de <nombre>"`, «Renombrar», «Desactivar/Activar» último y con confirmación, que ya existe).

**Novedad:** Ya reportado en parte — MAN-11: Ya reportado en parte (`AUDITORIA_UI_MANTENCION_2026-11-28.md` UI-OT-13: sólo «Por asignar»/«Asignadas»); el resto de las pestañas: Nuevo. El resto: Nuevo.

**Origen:** SCN-36, ADM-12, OPE-05, OPE-26, ADQ-22, CMB1-15, CMB2-04, MAN-11, MAN-18, MAN-14
