# Hallazgos ADQ — Adquisiciones, Facturación, Reportes, Tablero y Autenticación (auditoría UI/UX 2026-12-03)

Alcance: `/solicitudes*`, `/aprobaciones`, `/compras*` (+DTE, print), `/recepcion*`, `/facturacion*`, `/entregas` (+print), `/seguimiento*`, `/trazabilidad*`, `/analitica`, `/reportes`, `/dashboard`, `/login`, `/recuperar*`, `/registro`, `/` y `/sst/[id]/print`.
Método: lectura de código de cada página y de sus componentes cliente (las 38 rutas de la lista), consultas de sólo lectura a `bodega_uiux_audit`, sondas Playwright puntuales sobre `:3180` (admin 390×844 y 1440×900) y las filas de `crawl.ndjson` disponibles al cierre (admin/escritorio: `/analitica`, `/aprobaciones`, `/compras`, `/compras/dte`, `/compras/nueva`, `/dashboard`, `/entregas`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/duplicados`; `/facturacion`, `/facturacion/facturas`, `/facturacion/pendientes` y `/facturacion/propuestas` salieron con timeout del rastreador, 150 s). El servidor de auditoría estuvo saturado (carga ≈ 19, memoria libre < 300 MB) y varias sondas propias vencieron; por eso la mayoría de las rutas quedan con evidencia `[sólo estático]`. No se pudo ejecutar la matriz de roles (faena, solicitante, prevención): todo lo ejecutado es admin, salvo una sonda móvil con `solicitante` sobre `/solicitudes` (lista vacía, sin información) y la respuesta anónima de `/login` y `/recuperar/[token]` por `curl`.
Convención de evidencia: `[ejecución]` = reproducido en la app o visto en captura/rastreo; `[sólo estático]` = deducido del código.

---

### ADQ-01 — Los enlaces «OC emitidas» del tablero, Analítica y Reportes aterrizan en una bandeja de Compras que no contiene esas OC
Severidad: High
Regla: A1 (cada tile lleva a su subconjunto, no al total) · DESIGN.md «Drill-down» («El gráfico cuenta lo mismo que lista la tabla») · Checklist: KPI count and actionability
Rutas: `/analitica`, `/dashboard` (vistas Resumen, Adquisiciones y Finanzas), `/reportes`, destino `/compras`
Archivo: `app/(app)/compras/list-scope.ts:33-38` (la bandeja sólo admite `draft`/`cancelled`, o `COMPLETED_RECEIPT_ORDER_STATUSES` con `factura=pendiente`); enlaces: `app/(app)/analitica/page.tsx:164,174` (tiles «Gasto total» y «Órdenes de compra» → `/compras` sin período), `app/(app)/analitica/page.tsx:96-101` (Pareto → `/compras?desde&hasta&proveedor`), `app/(app)/dashboard/sections/finance-section.tsx:293-300` (ranking de proveedores) y `:314` (ranking de faenas → `/compras?faena=`), `app/(app)/dashboard/sections/acquisitions-section.tsx:81` (tile «OC emitidas» → `/compras`), `app/(app)/dashboard/views/resumen-view.tsx:344,477` (`periodWindowHref(…, "/compras")`), `app/(app)/reportes/page.tsx:191` (tile «OC emitidas»).
Evidencia: [ejecución] En la base de auditoría las OC emitidas del período son `closed` (OC-2026-9082, 0058, 0061: son las 3 que cuenta Analítica). Con `proveedor=mock-mant-sup-2` (Hidráulica Concepción, $960.413 en el Pareto) `/compras?desde=2026-11-04&hasta=2026-12-03&proveedor=mock-mant-sup-2` responde «Sin solicitudes por comprar … No hay órdenes que coincidan con los filtros aplicados» en las dos secciones. Sin proveedor, `/compras?desde=2026-11-04&hasta=2026-12-03` lista dos OC **anuladas** (0062, 0059) —que la cifra no cuenta— y ninguna de las 3 emitidas. Captura: `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`. El comentario de `finance-section.tsx:291` afirma que «la lista reproduce exactamente el período que suma el ranking»; no es así.
Impacto: quien mira «OC emitidas: 3 · $1.073.106» y hace clic para ver cuáles son llega a una lista vacía (o a otra población) y concluye que la cifra está mal o que perdió datos; el camino para auditar el gasto desde el tablero está roto en 6 puntos de entrada. La cifra y la lista dicen cosas distintas.
Corrección: en la capa de destino, no en cada tile: que `/compras` reconozca el parámetro de período/proveedor/faena con una vista «Emitidas en el período» (p. ej. `?estado=emitidas`, tab propia con las OC `sent…closed` emitidas en la ventana, `issuedOrderPredicate`) o que los 6 enlaces apunten a la lista que sí contiene esas OC (`/recepcion?estado=<todas>` con `proveedor`/`faena`, o el detalle `/compras/[id]` cuando hay una sola). Añadir un test que asegure que el recuento del tile y el de la lista destino coinciden.
Novedad: Nuevo

### ADQ-02 — Las listas paginadas en servidor ordenan sólo la página cargada, pero la cabecera sugiere un orden global
Severidad: Medium
Regla: Checklist: «duplicate/consistent controls» · DESIGN.md Table («aria-sort miente») · app/AGENTS.md Search architecture (`disableInternalSearch` para listas de servidor)
Rutas: `/solicitudes`, `/compras` (registro de OC y cola de pendientes), `/recepcion`
Archivo: `app/(app)/solicitudes/request-list.tsx:43-55` (`sortable: true` en 7 columnas) + `components/ui/data-table.tsx:230-245` (el sort es `useMemo` sobre `rows`, que son sólo las filas de la página); `app/(app)/compras/oc-list.tsx:16-25`; `app/(app)/compras/pending-purchase-list.tsx:34-45`; `app/(app)/recepcion/recepcion-table.tsx:56-69`.
Evidencia: [sólo estático] `DataTable` ordena `filtered` (las filas recibidas) y pagina después; las tres pantallas pasan una sola página (`SOLICITUDES_PAGE_SIZE`, `ORDERS_PAGE_SIZE`, `RECEPCION_PAGE_SIZE`) y `ServerPagination` debajo, con `viewKey` que además persiste `sol_sort`/`oc_sort` en la URL. `components/ui/data-table.types.ts:81-84` documenta `disableSort` justamente porque «la tabla ordenaría solo la página cargada y contradiría el orden del servidor»; Entregas (`deliveries-table.tsx:30-44`, BOD-01) y TI (`asset-table.tsx:52`) ya lo apagaron; estas tres lo dejaron.
Impacto: con 163 solicitudes en 7 páginas, ordenar por «Fecha» o «Código» reordena 25 filas y deja la sensación de que ese es el orden de todo; quien busca «la más antigua» o «la de mayor monto» recibe una respuesta falsa sin aviso.
Corrección: en la capa compartida, hacer que `DataTable` reciba `serverPaginated` (o se derive de `disableInternalSearch` + `ServerPagination`) y quite `sortable`; para las columnas que sí interesen (Fecha, Urgencia, Total) añadir `?orden=` resuelto en SQL como propone BOD-01. Mientras tanto, `sortable: false` en estas columnas.
Novedad: Nuevo (el mismo defecto ya se corrigió en TI: docs/audits/AUDITORIA_MODULO_TI_2026-11-08.md R13, y en Entregas BOD-01)

### ADQ-03 — Las señales de cabecera («Urgencia crítica», «Facturación pendiente») no existen bajo 1024 px
Severidad: Medium
Regla: A1 (cifra accionable) · app/AGENTS.md regla 2 (`headerActions` sólo TopBar de escritorio) · TB6/faena (la tarjeta es la unidad principal)
Rutas: `/solicitudes`, `/compras`
Archivo: `app/(app)/solicitudes/page.tsx:213,294` y `app/(app)/compras/page.tsx:363` (`headerActions={<HeaderSignals …/>}`); `components/ui/page-header.tsx:96-104` (el bloque móvil sólo pinta `actions`, y es `lg:hidden`); `components/layout/top-bar.tsx:296-300` (`header.actions` en `hidden … lg:flex`); `components/ui/header-signals.tsx:33` («el cuerpo cubre los breakpoints menores»).
Evidencia: [ejecución] A 390 px, `/compras` (admin) no muestra ninguna señal (`signals: []`), mientras que a 1440 px muestra «17 Facturación pendiente». `/solicitudes` en 390 px tampoco muestra «Urgencia crítica» aunque la base tiene 4 solicitudes críticas. Capturas: `qa/reports/uiux-2026-12-03/ADQ-02-compras-mobile.png`, `…/ADQ-02-solicitudes-mobile.png`. El comentario de `header-signals.tsx` promete una cobertura que estas dos pantallas no implementan.
Impacto: en teléfono y tablet la persona de Compras no ve que hay 17 OC recibidas sin factura (el trabajo que la señal existe para empujar) ni la de Solicitudes que hay urgencias críticas; además `?factura=pendiente` queda sin ninguna vía de entrada visible salvo editar la URL.
Corrección: en la capa compartida: que `PageHeader` renderice `headerActions` también bajo `lg` (p. ej. fila bajo el título) cuando es `HeaderSignals`, o que `HeaderSignals` exporte una variante `inline` y las páginas la pongan en el cuerpo `lg:hidden`. Así deja de depender de que cada página recuerde duplicarla.
Novedad: Nuevo

### ADQ-04 — Eliminar es un botón visible en cada fila, no un ítem de `RowActions` (y en OC convive con «Emitir OC»)
Severidad: Medium
Regla: TB4 («Editar, eliminar, duplicar… van en RowActions; Eliminar último, en text-danger, con ConfirmDialog»; «máximo una acción contextual por fila»)
Rutas: `/solicitudes`, `/compras` (registro de OC)
Archivo: `app/(app)/solicitudes/request-list.tsx:76-115` (`DeleteRequestButton`, icono `Trash` ghost) y usos en `:223` (tarjeta) y `:309` (fila); `app/(app)/compras/oc-list-rows.tsx:112-171` (fila: badge + «Emitir OC» + botón `Trash` de 24 px) y `:269-306` (tarjeta: «Emitir OC» + «Eliminar OC»).
Evidencia: [sólo estático] El borrado es destructivo (solicitud con historia; OC con facturas) y hoy está a un clic, sin menú, en cada fila; en la lista de OC una misma celda «Estado» aloja badge + verbo + icono destructivo. `components/ui/row-actions.tsx` existe para esto y `app/(app)/AGENTS.md` TB4 lo prescribe. El `ConfirmDialog` sí está (bien), pero el blanco de 24 px (`size-6`, `oc-list-rows.tsx:129`) queda pegado al botón primario.
Impacto: un clic accidental sobre un icono de 24 px junto a «Emitir OC» abre un diálogo destructivo en la lista que más se usa a diario; y la columna de acciones de cada módulo se comporta distinto (aquí icono, en Entregas menú, en Propuestas texto).
Corrección: sustituir ambos por `RowActions` con un solo ítem «Eliminar solicitud/OC» (último, `text-danger`, abre el `ConfirmDialog` ya existente) y dejar a la vista sólo la acción TB3 («Emitir OC», «Enviar»). Hacerlo en la tarjeta móvil también.
Novedad: Nuevo

### ADQ-05 — Entregas: tres botones por fila y un menú local en lugar de `RowActions`; enlace al trabajador como `<a>` plano
Severidad: Medium
Regla: TB4 · components/AGENTS.md («per-row actions repeated as several buttons → RowActions; never a page-local menu») · TB1/TB6
Rutas: `/entregas`
Archivo: `app/(app)/entregas/deliveries-table.tsx:44-77` (`DeliveryRowActions`, `DropdownMenu` propio con un solo ítem), `:238-266` (celda «Comprobante»: botón «Comprobante» + botón «Archivo» + menú ⋯), `:120-126` y `:203-208` (`<a href="/bodega/trazabilidad/trabajador/…">`).
Evidencia: [ejecución] `crawl.ndjson` `/entregas` admin/escritorio: `maxActionsPerRow: 3` y la columna «Comprobante» repite el mismo botón en el 100 % de las filas (25 filas). [sólo estático] Una fila con adjunto muestra dos botones `secondary` casi idénticos (Comprobante / Archivo) y, con `deliveries:void`, un tercer control; el menú «Más acciones» no es `RowActions` (`aria-label` «Más acciones de la entrega X» en vez de «Acciones de …»). El nombre del trabajador enlaza con `<a>` (recarga completa) en vez de `Link`.
Impacto: la fila de historial es ancha, ruidosa y se lee distinto a las demás; el bodeguero ve dos botones iguales y debe adivinar cuál abre el PDF de la plataforma y cuál el archivo firmado; el enlace con recarga completa pierde el estado SPA (filtros, scroll).
Corrección: un único `RowActions` por fila con «Ver comprobante», «Ver archivo adjunto» y «Anular entrega» (último, danger); la identidad (código) como enlace al comprobante; `Link` para el trabajador. Si el comprobante es lo frecuente, dejarlo como única acción visible y mover «Archivo» al menú.
Novedad: Nuevo

### ADQ-06 — Las tarjetas móviles de las listas de Adquisiciones llevan 4 datos más estado, y su identidad es un blanco de 17 px
Severidad: Medium
Regla: TB6 («identidad + señal/acción TB3 + como mucho dos datos más; blanco ≥ 44 px») · WCAG 2.5.8
Rutas: `/solicitudes`, `/compras` (OC y cola de pendientes), `/entregas`
Archivo: `app/(app)/solicitudes/request-list.tsx:229-252` (Faena, Solicita, Ítems, Fecha + stepper), `app/(app)/compras/oc-list-rows.tsx:236-262` (Total, Ítems, Faena, Fecha + línea de factura + acciones) y `:226-231` (sólo el código es enlace), `app/(app)/compras/pending-purchase-list.tsx:272-284` (Faena, Ítems por comprar, Proveedor sugerido, Fecha + «Ver N ítems» + «Generar OC»), `app/(app)/entregas/deliveries-table.tsx:164-190` (Productos, Bodega origen, Fecha, Solicitud + 2 botones en el encabezado).
Evidencia: [ejecución] A 390 px `/compras`: el enlace `OC-2026-0062` de cada tarjeta mide 96×17 px y los de la cola de pendientes 37 px de alto (sonda Playwright); la tarjeta de OC no es clicable entera (a diferencia de `/solicitudes`, donde sí lo es, `request-list.tsx:198-210`). Capturas: `ADQ-02-compras-mobile.png`, `ADQ-02-solicitudes-mobile.png`.
Impacto: en terreno (guantes, sol) la acción de la tarjeta de OC exige acertar a un enlace de 17 px; y cada tarjeta ocupa ~330 px de alto, así que en una pantalla caben 1,5 tarjetas.
Corrección: dejar en cada tarjeta identidad, estado/acción y dos datos (Total y Faena en OC; Faena y Fecha en solicitudes; Proveedor y Fecha en pendientes), mover el resto al detalle; hacer la tarjeta de OC y de pendientes clicable entera como en `/solicitudes` y dar `min-h-11` al enlace de identidad.
Novedad: Nuevo

### ADQ-07 — «Filtrar en esta página…» del TopBar aparece en 8 pantallas donde no filtra nada, y falta en una lista de 300 filas
Severidad: Medium
Regla: app/AGENTS.md regla 1 y «Search architecture» (el input de la shell sólo donde alimenta un `DataTable`) · precedentes TRV-04 (Inicio) y TIUX-35 (TI), ya corregidos con `hidesShellSearch`
Rutas: `/analitica`, `/reportes`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/duplicados`, `/facturacion/sincronizacion`; inversa: `/compras/dte`
Archivo: `components/layout/top-bar.tsx:58-124` (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`: `/facturacion` exacto sí está, sus hijas no; `/analitica` y `/reportes` no están) frente a páginas que no usan `DataTable` ni `useSafeShellHeader` (`grep -rl "useSafeShellHeader|searchQuery" app/(app)/{analitica,reportes,facturacion}` → vacío); `app/(app)/compras/dte/page.tsx:53,247-286` (lista de hasta 300 DTE sin buscador propio, pero `/compras` es prefijo de `ROUTES_WITH_OWN_SEARCH` y oculta el de la shell).
Evidencia: [ejecución] `crawl.ndjson` admin/escritorio: `topbarSearch: true` en `/analitica`, `/facturacion/clientes`, `/facturacion/cobranza` y `/facturacion/duplicados`; la captura `shots/admin-desktop/analitica.jpg` muestra «Filtrar en esta página…» sobre un tablero sin lista filtrable, y `shots/admin-desktop/facturacion__cobranza.jpg` sobre una tabla de 131 filas que no lo consume. `/compras/dte` y `/compras/nueva`: `topbarSearch: false`. Simulación de `hidesShellSearch` con las listas del archivo: las 8 rutas de arriba devuelven «muestra».
Impacto: quien escribe un folio o un cliente en el cuadro esperando filtrar la lista de cobranza o de propuestas no ve ningún cambio y concluye que no existe el registro; en DTE, el mes con ~680 documentos (la propia nota del archivo) no se puede buscar por proveedor ni folio.
Corrección: añadir las 8 rutas a `OWN_SEARCH_PATTERNS` (o a una lista «sin lista filtrable») para ocultar el input; y para `/compras/dte` dar un buscador propio rotulado (`?q=` en el `WHERE`, igual que `/compras`) o excluirla del prefijo.
Novedad: Nuevo

### ADQ-08 — `DocumentChainStrip` (expediente) tiene objetivos táctiles de 17–21 px en las fichas de solicitud, OC y recepción
Severidad: Medium
Regla: WCAG 2.2 2.5.8 Target Size (Mínimo, 24 px) · app/(app)/AGENTS.md TB6 / DESIGN.md Accesibilidad («targets táctiles de 44×44 en mobile»)
Rutas: `/solicitudes/[id]`, `/compras/[id]`, `/recepcion/[id]`, `/seguimiento?tab=documento`
Archivo: `components/documents/document-chain-strip.tsx:77-79` (chip `px-1.5 py-0.5 font-mono text-2xs`), `:177-179` («Ver expediente» `text-2xs`, sin `min-h`).
Evidencia: [ejecución] Sonda Playwright a 390 px sobre `/compras/EzdPF1-79WLizRlb2SeED`: `REP-2026-0004` 103×21, `OC-2026-0060` 96×21, `REC-2026-0105` 103×21 y «Ver expediente» 72×17. Captura: `qa/reports/uiux-2026-12-03/ADQ-26-compras-detalle-mobile.png`.
Impacto: la tira es la forma de saltar entre solicitud → OC → recepción (la respuesta a «dónde está esto en el proceso»); en teléfono, con guantes, hay que acertar a un chip de 21 px o a un enlace de 17 px, y dos chips contiguos están a 4 px de separación.
Corrección: en el primitivo, `min-h-11 sm:min-h-6` + `px-2` en los chips y `inline-flex min-h-11 items-center sm:min-h-6` en «Ver expediente»; un cambio en una sola capa arregla las cuatro rutas.
Novedad: Nuevo

### ADQ-09 — La ficha de OC deja la acción siguiente (Emitir, Registrar recepción, Adjuntar factura) bajo todo el contenido en móvil
Severidad: Medium
Regla: Test de los 5 segundos / «qué acción se espera de él» · TB6 (vistas de faena)
Rutas: `/compras/[id]` (patrón compartido por `/recepcion/[id]`)
Archivo: `app/(app)/compras/[id]/page.tsx:644-855` (grid `lg:grid-cols-[minmax(0,1fr)_320px]`: en una columna el `<aside>` con `OcReceptionCta`, `OcInvoiceCta` y `OcActions` queda después de las pestañas); `app/(app)/recepcion/[id]/page.tsx:312-427` (idem).
Evidencia: [ejecución] A 390 px, la primera pantalla de una OC cerrada es: título, tira de expediente, «Seguimiento del pedido» con 5 etapas apiladas (≈330 px) y la lista de ítems; ni el estado de la OC (`StateBadge` vive en el aside, `page.tsx:780`) ni el CTA aparecen sin desplazarse. Captura: `ADQ-26-compras-detalle-mobile.png`. (El `RequestProgressPanel` ya acepta `action`: la ficha de solicitud sí pone ahí su CTA, `solicitudes/[id]/page.tsx:576`.)
Impacto: la persona de recepción en faena abre la OC desde `/recepcion` y tiene que desplazarse varias pantallas para encontrar «Registrar recepción»; con una OC en borrador, «Emitir OC» queda al final de una lista larga.
Corrección: pasar el CTA principal (`OcReceptionCta`/`OcInvoiceCta`) como `action` del `RequestProgressPanel` (como en la ficha de solicitud) o reordenar el aside antes de las pestañas bajo `lg`, y mostrar el `StateBadge` en `PageHeader.actions` (que sí se ve en móvil).
Novedad: Nuevo

### ADQ-10 — Un enlace de recuperación vencido o usado termina en el 404 en inglés de Next, sin salida
Severidad: Medium
Regla: Checklist: «empty state + real CTA», «mutation success/error feedback» · A4 · WCAG 3.3.1 (identificación del error) · idioma del producto (es-CL)
Rutas: `/recuperar/[token]`
Archivo: `app/(auth)/recuperar/[token]/page.tsx:20-21` (`if (!result.valid) notFound()`); no existe `app/not-found.tsx` ni `app/(auth)/not-found.tsx` (`find app -name not-found.tsx` → sólo `app/(app)/not-found.tsx`).
Evidencia: [ejecución] `GET /recuperar/token-invalido-123` → 404 con `<title>Plataforma Chome</title>` y cuerpo «404 / This page could not be found.» (estilos de sistema, blanco y negro, sin marca, sin enlace).
Impacto: el caso normal de este flujo (el enlace del correo dura poco o se abre dos veces) deja a la persona frente a un error en inglés que parece una caída del sitio; no sabe que debe pedir un enlace nuevo ni dónde.
Corrección: reemplazar `notFound()` por un estado propio dentro de `AuthShell` («El enlace venció o ya se usó» + botón «Pedir un enlace nuevo» → `/recuperar` y «Volver a iniciar sesión»), como ya hace `/registro` con `inviteError`; y añadir `app/not-found.tsx` en español para el resto de rutas públicas.
Novedad: Nuevo

### ADQ-11 — `/compras/dte`: la emisión sale como texto ISO, el filtro `tipo` no se ve ni se puede quitar y las filas «Sin vínculo»/«Discrepancia» no dicen qué hacer
Severidad: Medium
Regla: AGENTS.md «Date Formatting» (`formatDate`) · A2 (chips de filtros activos) · TB3 (una alerta dice qué hacer) · TB6/TB1
Rutas: `/compras/dte` (y su origen, el tile «Notas de crédito de combustible sin aplicar» de `/dashboard`)
Archivo: `app/(app)/compras/dte/page.tsx:267` (`{r.fechaEmision}` crudo en `TableCell`), `:185,217-224` (el aviso «Mostrando sólo…» existe sólo para `vinculo`, no para `tipo`), `:254-255,272-285` (columnas «Vínculo» y «Discrepancia» sólo con `Badge`, sin enlace a la OC ni acción), `:247-286` (tabla cruda: columnas ocultas bajo `md/lg`, sin `renderMobileCard`); `app/(app)/dashboard/sections/fleet-section.tsx:193-202` (tile «Notas de crédito de combustible sin aplicar» → `?tipo=61`, que lista todas las NC del mes, no las «sin aplicar»).
Evidencia: [sólo estático] (en la base de auditoría `/compras/dte` muestra «Sincronización DTE sin configurar», `shots/admin-desktop/compras__dte.jpg`, así que la tabla no se pudo ver en ejecución). `fechaEmision` es la cadena `YYYY-MM-DD` guardada: se pinta «2026-11-04» mientras el resto del módulo usa «04-11-2026» (`formatDate`). Con `?tipo=61` la lista queda filtrada sin ningún rótulo y el empty state sólo dice «Prueba quitando el filtro» sin un control para hacerlo.
Impacto: el contador del tablero («3 sin aplicar») y la lista que abre («17 notas de crédito») no cuadran; quien concilia ve una fecha en otro formato y no puede salir del filtro; para una fila «Sin vínculo» no hay camino directo a la OC donde se vincula.
Corrección: `formatDate(r.fechaEmision)`; chip «Tipo: Nota de crédito ✕» (mismo patrón que `vinculoLabel`) y el tile con `?tipo=61&vinculo=sin_oc`; en cada fila «Sin vínculo» un enlace «Buscar OC» (hacia `/compras?q=<RUT/folio>`) y en las discrepancias «Revisar factura»; mover la tabla a `DataTable` con `renderMobileCard`.
Novedad: Nuevo

### ADQ-12 — Siete pantallas de Facturación y Compras/DTE son tablas crudas sin tarjeta móvil: lo esencial queda fuera de pantalla y el enlace mide 13 px
Severidad: Medium
Regla: TB6 («en móvil la fila es una tarjeta») · DESIGN.md «Mobile: proveer renderMobileCard» · WCAG 2.5.8 · precedente UX-003 (auditoria/04-uiux/hallazgos.md: «48 de 50 tablas tienen vista móvil»; éstas ni siquiera usan `DataTable`)
Rutas: `/facturacion/facturas`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes` (contratos), `/facturacion/sincronizacion`, `/compras/dte`
Archivo: `app/(app)/facturacion/facturas/page.tsx:148-236`, `app/(app)/facturacion/cobranza/page.tsx:146-245`, `app/(app)/facturacion/pendientes/page.tsx:138-216`, `app/(app)/facturacion/propuestas/page.tsx:115-180`, `app/(app)/facturacion/clientes/page.tsx:118-158`, `app/(app)/facturacion/sincronizacion/page.tsx:222-302`, `app/(app)/compras/dte/page.tsx:247-286` (todas `TableRoot`/`Table` manual; ocultan columnas con `hidden lg:table-cell` y no declaran `renderMobileCard`).
Evidencia: [ejecución] A 390 px `/facturacion/facturas` (131 facturas): `cards: 0`, la tabla se desplaza horizontalmente (Total, Saldo y Estado quedan fuera; sólo se ve Documento/Cliente/Vencimiento cortado) y la sonda mide 51 objetivos táctiles <44 px, p. ej. «Factura 13579» 76×13 px; `/facturacion/cobranza`: 136 objetivos pequeños (los chips de grupo miden 33 px de alto). Captura: `qa/reports/uiux-2026-12-03/ADQ-07-facturas-mobile.png`. Las otras cinco: [sólo estático].
Impacto: quien revisa una factura o una cobranza desde el teléfono (jefatura en terreno) no ve el monto ni el estado sin desplazar de lado, y el único enlace de la fila (el folio) tiene 13 px de alto: se pulsa mal y a veces se abre la de al lado.
Corrección: migrar estas listas a `DataTable` con `renderMobileCard` (identidad = folio + cliente; señal = estado de pago/«Registrar gestión»; dos datos: vencimiento y saldo) o, como mínimo, dar a cada fila una tarjeta `md:hidden` y `min-h-11` al enlace de identidad; las columnas ocultas por `lg` pasan al detalle.
Novedad: Nuevo

### ADQ-13 — Los chips y rótulos de período de `ServerListFilters` muestran fechas ISO (`2026-11-04 → 2026-12-03`) en un producto que muestra `dd-mm-aaaa`
Severidad: Low
Regla: AGENTS.md «Date Formatting» (siempre `formatDate`) · TB7 · A6 (consistencia)
Rutas: `/solicitudes`, `/aprobaciones`, `/compras`, `/recepcion` (todas las que usan `ServerListFilters`)
Archivo: `components/ui/server-list-filters.tsx:94` (`displayValue: \`${desde || "…"} → ${hasta || "…"}\``).
Evidencia: [ejecución] Captura `qa/reports/uiux-2026-12-03/ADQ-01-compras-drilldown-desktop.png`: chip «Período: 2026-11-04 → 2026-12-03» sobre una tabla cuyas fechas son «09-11-2026». También `seguimiento` (`app/(app)/seguimiento/_components/consolidated-filters.tsx:145,148`, chips «Desde/Hasta» con el valor crudo).
Impacto: el mismo día aparece con dos formatos en una pantalla; al llegar desde un enlace de tablero (que siempre trae período) es lo primero que se lee.
Corrección: `formatDate(desde)`/`formatDate(hasta)` en el primitivo (acepta fechas planas) y en el chip de Seguimiento.
Novedad: Nuevo

### ADQ-14 — Aprobaciones: los formularios inline no anuncian el error, no usan `Field` y el campo de cantidad mide 28 px; un grupo de 1 ítem ofrece tres vías para aprobar
Severidad: Medium
Regla: AGENTS.md «ALWAYS use Field» (label accesible + `error` con `role="alert"`) · Checklist: «mutation success/error feedback», «destructive-action confirmation» · DESIGN.md Accesibilidad (`role="alert"` en errores) · TB4/A5 (una acción, un control)
Rutas: `/aprobaciones`
Archivo: `app/(app)/aprobaciones/approve-form.tsx:30,53` (`<label>` crudos), `:45` (`className="h-7 w-28"`), `:73` (`<p className="text-xs text-danger …">` sin `role`); `app/(app)/aprobaciones/reason-form.tsx:29,42` (idem); `app/(app)/aprobaciones/request-group.tsx:166-189` («Seleccionar todos» + «Aprobar todos (N)» por grupo) y `item-row.tsx:74-81,137-150` (casilla + «Aprobar» por ítem).
Evidencia: [ejecución] Captura `shots/admin-desktop/aprobaciones.jpg`: ocho solicitudes de 1 ítem muestran, cada una, «Seleccionar todos», «Aprobar todos (1)», una casilla del ítem y «Aprobar»/«Rechazar»: tres maneras de hacer lo mismo sobre un único registro. El `Input` de cantidad aprobada mide 28 px también en móvil, donde el resto de la plataforma usa 44. [sólo estático] los mensajes de error del servidor (`approveState.message`, `state.message`) se pintan en un `<p>` sin `role="alert"` ni `aria-live`.
Impacto: quien aprueba con un lector de pantalla o en un teléfono con conexión lenta no se entera de que el servidor rechazó la decisión (cantidad inválida, ítem ya decidido) y la fila se queda abierta sin explicación; el campo de 28 px en la acción irreversible de la bandeja es el que más se falla con el pulgar; la redundancia de controles hace dudar qué hace cada casilla.
Corrección: `Field` + `Input`/`Textarea` del sistema (hereda `role="alert"`, altura 44 px en móvil); `role="alert"` en los dos `<p>` de error; ocultar «Seleccionar todos» y «Aprobar todos» cuando el grupo tiene un único ítem (la barra en lote y el botón del ítem cubren el caso).
Novedad: Nuevo

### ADQ-15 — Contraseña con espacios al borde: el registro y el restablecimiento la aceptan y el inicio de sesión la recorta, así que la cuenta queda inaccesible
Severidad: Medium
Regla: Prioridad: datos/seguridad (integridad de la cuenta) · WCAG 3.3.1 (el sistema debe aceptar lo que el usuario puede volver a escribir)
Rutas: `/login`, `/registro`, `/recuperar/[token]`
Archivo: `app/(auth)/login/login-form.tsx:47` (`password = String(formData.get("password") ?? "").trim()`), `app/(auth)/registro/register-form.tsx:61-64` (credenciales del auto-login sin `trim`), `lib/validation/masters.ts:64` (`password: z.string().min(8, …)` sin `trim` ni rechazo de espacios), `app/(auth)/registro/actions.ts:92` (`bcrypt.hash(data.password, 12)` sobre el valor crudo).
Evidencia: [sólo estático] El registro hashea `"Clave2026 "` tal cual; el login envía `"Clave2026"`. El auto-login posterior al registro usa el valor sin recortar y entra, así que la cuenta parece funcionar hasta la siguiente sesión.
Impacto: un usuario cuyo gestor de contraseñas o teclado añade un espacio final queda bloqueado en el segundo ingreso, y el restablecimiento (`/recuperar/[token]`) tiene la misma regla, de modo que puede repetir el bloqueo. Soporte lo ve como «contraseña correcta que no entra».
Corrección: una sola regla compartida: o el login no recorta (la contraseña es opaca) o los esquemas (`registerUserSchema` y el de restablecimiento) rechazan/recortan los espacios al borde con un mensaje; añadir una prueba que haga ida y vuelta registro → login con un espacio final.
Novedad: Nuevo

### ADQ-16 — Autenticación: sin estado de envío en el registro, sin salida si falla el auto-login, política de contraseña sólo en el `placeholder` y enlace «¿La olvidaste?» de 16 px
Severidad: Low
Regla: Checklist: «loading feedback», «mutation success/error feedback» · DESIGN.md Estados de UI (Loading button) · WCAG 3.3.2 (instrucciones), 2.5.8 (objetivo mínimo)
Rutas: `/registro`, `/recuperar/[token]`, `/login`
Archivo: `app/(auth)/registro/register-form.tsx:27,147` (`useActionState` descarta `isPending`; el `Button` no tiene `loading`), `:36-45` (si `signIn` devuelve `!ok` no hay mensaje: la pantalla queda en «Iniciando sesión automáticamente…»), `:117` y `app/(auth)/recuperar/[token]/reset-form.tsx:51` (`placeholder="Mínimo 8 caracteres"` es la única mención de la regla), `app/(auth)/login/login-form.tsx:103` (`<Link … className="text-xs …">¿La olvidaste?</Link>`).
Evidencia: [sólo estático] `forgot-form.tsx` y `reset-form.tsx` sí pasan `loading={isPending}`; el registro no. El enlace de recuperación mide ~16 px de alto en una fila con `text-xs` (el resto de los controles del formulario miden 48 px).
Impacto: en conexión lenta (faena) un doble clic en «Crear cuenta» envía dos veces y la segunda respuesta («invitación ya utilizada») se lee como falla de la primera; si el auto-login falla la persona se queda esperando sin saber que debe iniciar sesión a mano (sólo el enlace pequeño de abajo); la regla de 8 caracteres desaparece al escribir.
Corrección: `const [state, formAction, isPending]` + `loading={isPending}`; `Callout` de error cuando `signIn` no entra con un botón «Ir a iniciar sesión»; `helper="Mínimo 8 caracteres"` en `Field` (en registro y restablecimiento); `min-h-11 inline-flex items-center` en «¿La olvidaste?».
Novedad: Nuevo

### ADQ-17 — Facturación reimplementa `Field` cuatro veces (y arma `<label>` a mano en otros siete formularios)
Severidad: Medium
Regla: AGENTS.md «Form Operation Pattern»: «ALWAYS use `Field`… Never create local `form-kit.tsx` files or unaccessible `<label>` wrappers» · components/AGENTS.md «Fix Shared UI Problems at the Correct Layer»
Rutas: `/facturacion/propuestas` (diálogo «Nueva propuesta» y Observar/Rechazar), `/facturacion/clientes`, `/facturacion/cobranza` (registrar gestión/pago, descartar sugerencia), `/facturacion/facturas/[id]`, `/facturacion/pendientes` (mismo diálogo), `/facturacion/sincronizacion`
Archivo: `app/(app)/facturacion/propuestas/proposal-dialog.tsx:371-391`, `app/(app)/facturacion/clientes/client-contract-manager.tsx:288-307`, `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:316-335`, `app/(app)/facturacion/facturas/[id]/internal-panel.tsx:283-290` (cuatro `function Field` locales casi idénticos: `<label className="block"><span>…</span>{children}</label>`); además `<label>` a mano en `propuestas/proposal-actions.tsx:157,200`, `cobranza/suggestions-panel.tsx:146`, `sincronizacion/sync-controls.tsx:161,172,186`, `propuestas/proposal-dialog.tsx:259-274`. Sólo `facturas/invoice-filters.tsx:9` y `sincronizacion/chipax-settings-dialog.tsx:18` importan el `Field` compartido.
Evidencia: [sólo estático] El `Field` local no soporta `error` con `role="alert"`, no enlaza `hint` por `aria-describedby`, y envuelve `Select`/`OptionSelect` (que son botones) en un `<label>`, con lo que el clic en la etiqueta no enfoca el control; `required` sólo pinta un asterisco sin `aria-required`. Los botones de envío también son `<button className={cn(buttonVariants(), "w-full")}>` (`propuestas/proposal-actions.tsx:163,208`), sin el estado `loading`/`aria-busy` de `Button`.
Impacto: cualquier mejora del `Field` compartido (mensajes de error, altura táctil en móvil, descripción accesible) no llega a los formularios de cobro, que son los que más datos financieros capturan (montos de pago, motivos de descarte); un error del servidor sale sólo como toast.
Corrección: borrar los cuatro `Field` locales y migrar a `@/components/ui/field` (`label`, `htmlFor`, `helper`, `error`, `required`); usar `Button loading` en los envíos. El arreglo es mecánico y va en la capa compartida de formularios.
Novedad: Nuevo

### ADQ-18 — Facturación: acciones por fila como 3–4 enlaces de texto `text-xs`, la acción de cobro oculta en un menú y los grupos de Cobranza como chips caseros que empujan historial
Severidad: Medium
Regla: TB4 («como máximo una acción contextual por fila; Anular/Rechazar al menú») · TB3 (la fila dice qué hacer) · WCAG 2.5.8 · app/AGENTS.md «Navigation and scroll» (`Link` de filtro con `replace`+`scroll={false}`) · components/AGENTS.md (no reimplementar tabs)
Rutas: `/facturacion/propuestas`, `/facturacion/cobranza`, `/facturacion/pendientes`
Archivo: `app/(app)/facturacion/propuestas/proposal-actions.tsx:95-127` (hasta Observar · Aprobar · Rechazar · Anular · Relacionar, cada uno `<button className="… text-xs …">` sin padding); `app/(app)/facturacion/cobranza/collection-action-dialog.tsx:93-100` (una sola acción de fila, pero tras un `⋯`: «Registrar gestión»/«Registrar pago»); `app/(app)/facturacion/cobranza/page.tsx:89-103,253-285` (`GroupChip` local: `<Link>` sin `replace` ni `scroll={false}`, descripción sólo en `title`); `app/(app)/facturacion/pendientes/page.tsx:183-209` (columna «Situación» = «Sin propuesta», sin verbo ni enlace «Crear propuesta» por fila).
Evidencia: [sólo estático] Una propuesta `in_review` con un usuario que puede revisar, aprobar y anular muestra cuatro verbos en una línea de 12 px (aprox. 16 px de alto) entre los que está «Anular», contiguo a «Aprobar». [ejecución] En `/facturacion/cobranza` a 390 px los chips de grupo miden 33 px de alto (`Todas131` 83×33, `Vencidas129…` 179×33) y la lista de 131 filas no tiene ningún verbo visible; la guía de qué hacer con cada grupo («Requiere resolución antes de insistir», «hay que hacer seguimiento») sólo está en `title`/bajo el chip activo.
Impacto: el aprobador de propuestas puede pulsar «Anular» creyendo pulsar «Aprobar» (blancos de 16 px y 12 px de separación); el cobrador no ve «Registrar gestión» en ninguna fila sin abrir un menú y tampoco qué corresponde (llamar, insistir) en cada situación; en Pendientes de facturar, cada línea acaba en «Sin propuesta» sin llevar a crearla (el botón único está en la cabecera, sin pre-llenar contrato ni período).
Corrección: `RowActions` con el resto de transiciones y una sola acción primaria visible según estado («Enviar a revisión», «Aprobar», «Registrar gestión»); `Link` del chip con `replace scroll={false}` o, mejor, `StageTabs`/`SegmentedControl` del sistema con los contadores sobre la pestaña; en Pendientes un «Crear propuesta» por fila que abra `ProposalDialog` con cliente/contrato/período cargados.
Novedad: Nuevo

### ADQ-19 — Facturación: token inexistente `--color-warning-border`, descripciones de cabecera de hasta 253 caracteres que el TopBar recorta y `recentPeriods` medido con el reloj del equipo
Severidad: Low
Regla: DESIGN.md §Color («tokens, no hardcodes») · DESIGN.md TopBar («la descripción… conviene que no pase de ~90 caracteres») · AGENTS.md «Date Formatting» (`todayInChile()`/`codeYear()` y no el reloj local)
Rutas: `/facturacion`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes`, `/facturacion/duplicados`, `/facturacion/sincronizacion`, `/facturacion/facturas`, `/facturacion/facturas/[id]`
Archivo: `app/(app)/facturacion/page.tsx:339` (`border-[var(--color-warning-border,var(--color-border))]`: `--color-warning-border` no existe en `app/globals.css`; el borde de la alerta «Facturas sin relación con la operación» cae al gris neutro); descripciones: `pendientes/page.tsx:78` (253 car.), `sincronizacion/page.tsx:102` (199), `facturacion/page.tsx:113` (187), `propuestas/page.tsx:86` (183), `duplicados/page.tsx:36` (160), `clientes/page.tsx:52` (156); `components/ui/period-picker.tsx:30-36` (`recentPeriods` usa `new Date()` con `getFullYear()/getMonth()` locales; su propio comentario de `:23-25` lo reconoce) llamado desde `facturas/invoice-filters.tsx:29`, `propuestas/proposal-dialog.tsx:199`, `sincronizacion/sync-controls.tsx:193`, `facturas/[id]/internal-panel.tsx:186`.
Evidencia: [sólo estático] `grep "color-warning-border" app/globals.css` → sin definición (otra ocurrencia fuera de esta área: `admin/suplencias/suplencias-client.tsx:154`, sin fallback). El TopBar aplica `lg:line-clamp-2` con ~72 car./línea: las descripciones de más de ~144 caracteres se cortan en «…» (la advertencia «esta lista no reemplaza el control de terreno» de Pendientes es justo la parte cortada). `recentPeriods` se evalúa en el servidor y en el navegador: la última tarde del mes (hora de Chile) el servidor en UTC ya ofrece el mes siguiente y el navegador no, lo que puede producir desajuste de hidratación (React #418, igual que el Kardex corregido en `56c7fde00`).
Impacto: bajo; el borde advertencia sale gris, el texto clave de la cabecera se pierde en escritorio (en móvil sí se lee completo) y el selector de períodos puede ofrecer un mes que todavía no existe.
Corrección: usar `--color-warning-line`; acortar las descripciones a ≤ 90 caracteres y mover la advertencia a un aviso en el cuerpo; `recentPeriods` a partir de `todayInChile()`.
Novedad: Nuevo

### ADQ-20 — Insignias y píldoras armadas a mano en lugar de `Badge`/`MetaBadge` (OC, Aprobaciones, Solicitudes)
Severidad: Low
Regla: components/AGENTS.md («Reuse Before Creating», un solo tratamiento tipográfico de `Badge`) · DESIGN.md Badge · A5 (una dimensión, una representación)
Rutas: `/compras`, `/aprobaciones`, `/solicitudes/[id]` (editor de ítems)
Archivo: `app/(app)/compras/oc-list-rows.tsx:30,33,36,166,172` (cinco `<span className="inline-flex … rounded-full bg-…-tint …">`: «Factura pendiente de conciliar», «Facturación parcial», «Recepción pendiente», contador de facturas, «Sin factura»), `app/(app)/aprobaciones/request-group.tsx:121` («N pendientes»), `app/(app)/solicitudes/item-editor.tsx:194,270` (insignias de producto inactivo).
Evidencia: [sólo estático] Cada una repite colores y tamaños (`px-2 py-0.5 text-xs`, `px-1.5 py-px text-2xs`) en vez de `MetaBadge meta={{ label, variant }}`; en la lista de OC conviven en una misma fila el `StateBadge` de la OC y estas píldoras de factura con tamaños distintos.
Impacto: cualquier ajuste del `Badge` (contraste, punto, tamaño) no las alcanza y las filas de la bandeja de Compras mezclan tres alturas de píldora.
Corrección: reemplazarlas por `MetaBadge` (variantes `warning`, `info`, `neutral`, `signal`) y, en el caso del contador, un `Badge variant="neutral"`.
Novedad: Nuevo

### ADQ-21 — Inicio dibuja el mes en curso como una caída a 0 y lo compara con el mes anterior completo
Severidad: Medium
Regla: DESIGN.md «Gráficos»/Reglas («Un mes en curso o sin datos del proveedor se marca (parcial / hueco), nunca se dibuja como una caída»; «una tasa o un plazo nunca va sin su n») · A5b
Rutas: `/dashboard` (vista Resumen y gráficos de tendencia compartidos)
Archivo: `app/(app)/dashboard/charts/trend-charts.tsx:152-163` (titular «N {noun} en {mes}» + `Delta value={current − previous}` sobre dos totales mensuales, `:158`) y `:167-230` (la serie llega hasta el último punto, sin tramo punteado ni columna tenue; `grep partial|parcial` en el archivo → vacío); contraste: `app/(app)/analitica/` sí marca «dic-26*» y «Mes parcial» (captura `shots/admin-desktop/analitica.jpg`).
Evidencia: [ejecución] El 3 de diciembre, `shots/admin-desktop/dashboard.jpg` muestra «Tendencia operativa»: el titular dice «0 solicitudes en diciembre ↓20 vs. nov», la curva cae a 0 en «Dic» con un punto lleno y la leyenda marca «Solicitudes 0 · OC emitidas 0 · Recepciones 0», sin ninguna indicación de que el mes lleva tres días. El bloque «Flujo del mes» de la misma pantalla repite «0 ↓20 vs. nov».
Impacto: los primeros días de cada mes la gerencia lee una caída del 100 % en solicitudes, OC y recepciones que es sólo calendario; es la primera pantalla de la plataforma para todos los roles.
Corrección: en `OperationalTrendChart` (y en el delta de «Flujo del mes»): marcar el último mes como parcial (columna/tramo tenue, asterisco en el eje, «mes en curso» en el titular) y comparar contra el mismo tramo del mes anterior («vs. 1–3 nov») o suprimir el delta mientras el mes sea parcial; reutilizar el tratamiento de `MonthlyTrendChart`.
Novedad: Nuevo

### ADQ-22 — TB2: tres columnas de Cobranza y la columna «Estado» de la cola de Compras repiten el mismo valor en ≥ 80 % de las filas; Cobranza dibuja las 131 filas sin paginar
Severidad: Medium
Regla: TB2 («lo que se repite en casi todas las filas no es columna; sólo se marca la que se sale») · TB3 · A2 (listas largas con filtros y paginación)
Rutas: `/facturacion/cobranza`, `/compras` (cola «Pendientes de orden de compra»)
Archivo: `app/(app)/facturacion/cobranza/page.tsx:151-158,208-229` (columnas «Situación», «Última gestión», «Responsable»), `app/(app)/compras/pending-purchase-list.tsx:34-45,236` (columna «Estado» con `StateBadge` de la solicitud).
Evidencia: [ejecución] `crawl.ndjson` (admin/escritorio) `tables[].repeated`: Cobranza (131 filas) → «Situación = Pendiente de pago» 97 %, «Última gestión = Sin gestión registrada» 96 %, «Responsable = Sin asignar» 100 %; Compras (cola, 6 filas) → «Estado = Aprobada» 100 %, «Ítems por comprar = 1» 83 %. La captura `shots/admin-desktop/facturacion__cobranza.jpg` muestra la tabla completa en ≈ 5.600 px, sin paginación ni límite (`view.rows` entero, `cobranza/page.tsx:63`).
Impacto: la fila que de verdad requiere gestión (la que tiene compromiso o disputa) queda enterrada entre 120 filas idénticas; tres columnas de ancho completo dicen «sin gestión / sin asignar» en cada línea; en la cola de Compras «Aprobada» está implícito (la cola son aprobadas sin OC) y consume 128 px de una tabla de 10 columnas.
Corrección: quitar las tres columnas de Cobranza y mostrar sólo la excepción junto a la identidad («Comprometido para el 12-12», «Asignada a Ana»), con el estado en el `title`; paginar la lista en servidor (`ServerPagination`) y ordenar por atraso; en la cola de Compras quitar «Estado» y marcar sólo las filas que no sean «Aprobada» (parcial, en revisión).
Novedad: Nuevo

### ADQ-23 — Seguimiento: el botón «Más filtros» no lleva contador, los controles miden 36 px en móvil y la hoja de filtros es una copia del patrón de `FilterToolbar`
Severidad: Medium
Regla: A2 («Más filtros» **con contador de activos») · components/AGENTS.md («Reuse Before Creating») · DESIGN.md Accesibilidad (44 px en móvil)
Rutas: `/seguimiento` (pestaña Solicitudes)
Archivo: `app/(app)/seguimiento/_components/consolidated-filters.tsx:244-254` (`<Button …>Más filtros</Button>` sin `activeCount`), `:208-217,228,249` (`h-9`, `w-56`, `w-48` fijos, sin `h-11 sm:h-8` como el resto), `app/(app)/seguimiento/_components/consolidated-filters-advanced.tsx:55-56` (Sheet propio); el primitivo ya trae el patrón: `components/ui/filter-toolbar.tsx:86-98` (`overflowFilters` + `activeCount` + `aria-label` «Más filtros (N activos)», lo usan `/facturacion/facturas` y otras).
Evidencia: [sólo estático] Con categoría, proveedor, solicitante, fechas y «sólo pendientes» dentro de la hoja, el botón sigue diciendo «Más filtros»; el único aviso son los chips bajo la barra (que también viven en una barra de 4 controles + exportar). Los `Select` de faena y estado tienen ancho fijo (`w-56`, `w-48` = 416 px sumados) y 36 px de alto: en 390 px envuelven y quedan bajo el objetivo táctil del sistema.
Impacto: quien vuelve a la pantalla con 3 filtros ocultos tras «Más filtros» no sabe que está viendo un subconjunto salvo que lea los chips; los controles de la barra son más bajos que los del resto de las listas de Adquisiciones.
Corrección: reemplazar la barra por `FilterToolbar` con `overflowFilters={<ConsolidatedFiltersAdvanced …/>}` y `activeCount` (como `invoice-filters.tsx`), con `h-11 sm:h-8` en los controles.
Novedad: Nuevo

### ADQ-24 — Seguimiento: tabla con blanco de 23 px, `title` que dice otra cosa que el texto, iconos de «enlace externo» en navegación interna y `<a><button>` anidado
Severidad: Low
Regla: WCAG 2.5.8 / 4.1.2 (no anidar interactivos) · A6 (abreviaturas con `title`) · TB1/TB3 · HTML (`<a>` no puede contener `<button>`)
Rutas: `/seguimiento`, `/seguimiento/[itemId]`
Archivo: `app/(app)/seguimiento/_components/consolidated-table.tsx:176-180` (`<Link className="inline-flex p-1 …"><ArrowSquareOut size={15}/></Link>`: 15 + 8 = 23 px, sin texto visible, `title` como único nombre), `:135` (`<div … title={request.requesterName}>{request.worksiteName}</div>`: el tooltip del texto «faena» muestra el solicitante), `:131-133` y `:179` (`ArrowSquareOut` para enlaces internos; «Buscar el expediente documental» y «Ver solicitud original» llevan el mismo icono); `app/(app)/seguimiento/_components/consolidated-requests-summary.tsx:76` («Rec. faena» sin `title`); `app/(app)/seguimiento/[itemId]/page.tsx:74-80` (`<Link href=…><Button variant="secondary" size="sm">…</Button></Link>`: `<a>` con `<button>` dentro, en vez de `Button asChild`).
Evidencia: [sólo estático] El enlace de expediente mide 23×23 px (por debajo del mínimo 24 de WCAG 2.5.8, el mismo defecto que `oc-list-rows.tsx:126-131` corrigió con `size-6` tras `zoom-200.spec.ts`); su nombre accesible depende de `title`. El `title` equivocado de la columna «Solicitud» sale al pasar el puntero sobre el nombre de la faena.
Impacto: bajo; un enlace principal de la fila no se acierta con el dedo y hay un tooltip que induce a error sobre quién solicitó.
Corrección: `Button asChild` con `aria-label` «Ver expediente de REP-…» y 24–44 px; `title={request.worksiteName}`; icono `ArrowRight`/sin icono para enlaces internos; `title` o texto completo en «Rec. faena».
Novedad: Nuevo

### ADQ-25 — Analítica: la barra de filtros rotula con «eyebrows» sobre los controles, las tablas de ranking cortan en 8 sin aviso y vacían sin acción, y «Alertas accionables» no enlaza a nada
Severidad: Low
Regla: DESIGN.md A2 («Los controles de la barra llevan el rótulo adentro o un texto vacío que se explica solo, nunca un eyebrow encima, y miden lo mismo (34 px)») · A4 (vacío con CTA real) · TB3 · AGENTS.md «ALWAYS use Field»
Rutas: `/analitica`
Archivo: `app/(app)/analitica/analytics-filters.tsx:51,61,142` (`<span class="text-xs …">Período</span>` y `<label>` propios sobre cada `Select`; tarjeta con sombra propia para los filtros); `app/(app)/analitica/analytics-ranking-table.tsx:36` (`rows.slice(0, 8)` sin «mostrando 8 de N» ni enlace a la lista completa) y `:49` (`EmptyText` sólo texto: «Sin egresos de bodega para el período.»); `app/(app)/analitica/page.tsx:315-335` («Alertas accionables»: `alert.action` es texto plano y `entityLabel` no enlaza).
Evidencia: [ejecución] `shots/admin-desktop/analitica.jpg`: los cuatro filtros llevan el rótulo encima; «Rotación de bodega» y «EPP entregados» son dos cajas con una frase («Sin egresos de bodega para el período.») y ningún camino a Bodega/Entregas; «Alertas accionables» muestra «Copec S.A. · Concentra 98 % del gasto · Validar dependencia operativa…» sin un enlace a los proveedores ni a Compras.
Impacto: la misma pantalla de filtros se ve distinta a Facturación/Combustible; quien ve 8 filas no sabe si hay más; la alerta dice qué hacer pero no lleva a hacerlo.
Corrección: pasar la barra a `FilterToolbar`/controles con rótulo interno (como `/facturacion/facturas`); `RankingTable` con `total` y `href` «Ver todos» + `ChartEmpty` con `ctaHref` hacia Bodega/Entregas; un `href` por alerta (proveedor → `/analitica?proveedor=…`, vehículo → ficha).
Novedad: Nuevo

### ADQ-26 — Reportes: dos de las tres distribuciones por estado no enlazan a su subconjunto, el menú de exportación usa otros rótulos de estado y omite «Completada», y la bajada habla de «datos persistidos»
Severidad: Low
Regla: A1/DESIGN.md «Drill-down» (cada parte del gráfico lleva a su subconjunto) · A6 (un estado = un rótulo, `OC_STATE_META`) · test de los 5 segundos (lenguaje de usuario)
Rutas: `/reportes`
Archivo: `app/(app)/reportes/page.tsx:205-206` (`itemItems`/`orderItems` = `statusItems(…)` sin tercer argumento `href`, a diferencia de `requestItems` en `:204`), `:217` (`description="Resumen operativo desde datos persistidos."`); `app/(app)/reportes/reports-export-menu.tsx:29-38,48-58` (estados de «Gasto por faena» y «OC por estado»: «Recibida», «Cancelada», «Recibida oficina», sin `closed`, `partially_*`) frente a `components/states/state-badge.tsx:161-170` («Recibido en faena», «Anulada», «Recibido en oficina», «Completada»).
Evidencia: [sólo estático] En la base de auditoría 111 de las 141 OC están `closed` («Completada»): ese estado no existe en el selector del diálogo de exportación, así que no se puede exportar «sólo completadas»; los tres rótulos que sí existen difieren de los de la pantalla. «Solicitudes por estado» enlaza cada fila a `/solicitudes?estado=…`; «Ítems por estado» y «OC por estado» son listas sin enlace.
Impacto: se ve «OC por estado: Completada 111» y no se puede hacer clic para ver cuáles; el archivo exportado «Recibida» corresponde a «Recibido en faena» en la plataforma.
Corrección: pasar `href` a `statusItems` para ítems (`/seguimiento?estado=`) y OC (`/recepcion?estado=` para las recibidas); construir las opciones del diálogo desde `OC_STATE_META` (incluir `closed`, `partially_*`); una bajada como «Cuántas solicitudes, órdenes y recepciones hay y cuánto falta por abastecer».
Novedad: Nuevo

### ADQ-27 — Los formularios de faena (Recepción, Entrega, Solicitud) envían con `useActionState` sin capturar el fallo de red: una excepción tira la pantalla y lo tecleado
Severidad: Medium
Regla: BRIEF punto 8 (interfaces de faena: mala conectividad, que no se pierda lo tecleado al fallar la red) · AGENTS.md «Form Operation Pattern» (`useActionState` para `<form action>`) · `lib/hooks/use-operation.ts` (su propio comentario describe el problema)
Rutas: `/recepcion/nueva`, `/entregas` (hoja «Registrar entrega»), `/solicitudes/nueva`, `/solicitudes/[id]`
Archivo: `app/(app)/recepcion/receipt-form.tsx:103` (`useActionState(registerReceiptAction…)` sin envoltorio), `app/(app)/entregas/delivery-form.tsx:136-153` (el envoltorio `async (prev, formData) => { const result = await registerWorkerDeliveryAction(…)` no tiene `try/catch`), `app/(app)/solicitudes/use-request-form.ts:257-260` (cuatro `useActionState`); frente a `lib/hooks/use-operation.ts:81-97` («el hook no deja que la excepción llegue al error boundary de la página, que descartaba la pantalla entera con todo lo que la persona había escrito»); `app/(app)/error.tsx` y `app/(app)/entregas/error.tsx` como destino de la excepción.
Evidencia: [sólo estático] (no se reprodujo: exige enviar el formulario con la red caída). En React 19 una acción que lanza —el caso típico es `fetch failed` sin conexión— se propaga al `error.tsx` más cercano, que desmonta el formulario; «Intentar de nuevo» (`reset`) lo remonta vacío. `useOperation` ya resuelve esto (devuelve `offline` y deja el formulario montado) y el módulo de Combustible tiene borrador y cola sin conexión (`components/combustibles/field-load/use-field-draft.ts`, `components/pwa/offline-banner.tsx`), pero los tres formularios con más uso en faena no.
Impacto: el bodeguero que digita 12 líneas de recepción o de entrega con una señal intermitente ve «Algo salió mal» y pierde todo; no hay estado «sin conexión, reintenta» ni borrador local, y la recepción registra stock (no se puede «rehacer» sin riesgo de duplicar si el primer envío sí llegó).
Corrección: envolver la acción de `useActionState` en un `try/catch` compartido (`runFormAction` en `lib/hooks/`, el mismo `isOfflineFailure` de `useOperation`) que devuelva `{ ok:false, message:"Sin conexión: tus datos siguen aquí, reintenta" }`; añadir `OfflineBanner` y persistir en `sessionStorage` las cantidades de `ReceiptForm`/`DeliveryForm` (patrón de `use-field-draft.ts`); idempotencia por `clientRequestId` en `registerReceipt` para que el reintento no duplique.
Novedad: Nuevo

### ADQ-28 — Solicitudes: el atajo `n` y el CTA vacío no respetan el permiso, y «Columnas» aparece en móvil sin efecto sobre las tarjetas
Severidad: Low
Regla: TB3 («si la acción no corresponde al usuario, se muestra el estado sin botón») · app/AGENTS.md regla 5 · A6 (consistencia de controles)
Rutas: `/solicitudes` (y `/compras` para «Columnas»)
Archivo: `app/(app)/solicitudes/page.tsx:204` (`newShortcutHref="/solicitudes/nueva"` sólo en la rama «lista vacía»; la rama con filas, `:285-296`, no lo pasa, así que `n` deja de funcionar en cuanto hay una solicitud) y `app/(app)/solicitudes/request-list.tsx:168-185` (el CTA «Nueva solicitud» del estado vacío no mira `requests:create`: `RequestList` no recibe `canCreate`, a diferencia de `SolicitudesActions`); `app/(app)/solicitudes/nueva/page.tsx:47-50` (quien no puede crear termina en `/forbidden`); `components/ui/data-table.tsx:300,340-346` (`enableColumnToggle` pinta «Columnas» también en móvil, donde `renderMobileCard` ignora las columnas visibles) usado en `request-list.tsx:157` y `compras/oc-list.tsx:70`.
Evidencia: [ejecución] `qa/reports/uiux-2026-12-03/ADQ-02-solicitudes-mobile.png` muestra «Columnas» sobre la lista de tarjetas (el menú sólo alterna columnas de una tabla que a 390 px no se dibuja). [sólo estático] el atajo y el CTA según el código citado.
Impacto: quien sólo puede ver solicitudes (Compras, Aprobador) y filtra a cero resultados recibe un botón que lo manda a «acceso denegado»; el atajo `n` funciona en la lista vacía y no en la llena; en teléfono hay un control que no hace nada.
Corrección: `canCreate` a `RequestList` (CTA sólo con permiso y faena) y `newShortcutHref` también en la rama con filas y sólo si `can(session, "requests:create")`; en `DataTable`, ocultar «Columnas» bajo `md` cuando hay `renderMobileCard` (`max-md:hidden`).
Novedad: Nuevo

### ADQ-29 — Impresión: el comprobante de OC y el acta SST mandan a `/login` a quien ya tiene sesión; `PrintTrigger` está copiado cinco veces y comunica el fallo con `role="status"`
Severidad: Low
Regla: Checklist: «mutation success/error feedback» · components/AGENTS.md («Reuse Before Creating», no duplicar la lógica de descarga) · Prioridad: autorización visible (el destino del rechazo debe decirlo)
Rutas: `/compras/[id]/print`, `/sst/[id]/print`, `/entregas/[id]/print`
Archivo: `app/(print)/compras/[id]/print/page.tsx:19-20` (`redirect("/login")` también cuando la sesión existe pero falta `purchasing:view`/`receiving:view`), `app/(print)/sst/[id]/print/page.tsx:14-16` (idem con `sst:view`), frente a `app/(print)/entregas/[id]/print/page.tsx:27-28` (`redirect("/forbidden")`); `print-trigger.tsx` duplicado en `app/(print)/{compras/[id],entregas/[id],sst/[id]}/print/`, `app/(print)/ti/actas/[assignmentId]/print/` y `app/(print)/bodega/guias/[id]/print/` (misma `handleDownload` con `fetch`+`Blob`+`<a download>`; línea de error `<span className="print-error" role="status">`, p. ej. `app/(print)/compras/[id]/print/print-trigger.tsx:66`).
Evidencia: [sólo estático] Tres vistas de impresión resuelven la falta de permiso de tres maneras (`/login`, `/forbidden`, `notFound()`); `/login` con sesión activa reencamina silenciosamente al inicio, sin decir que faltó permiso. Los cinco `PrintTrigger` difieren sólo en el rótulo del enlace de vuelta. El error de generación del PDF sale con `role="status"` (educado) en vez de `role="alert"`.
Impacto: bajo; la persona sin permiso no entiende por qué «Imprimir» la llevó al inicio; un arreglo del botón (p. ej. mensaje de error accesible, estado de carga) hay que repetirlo en cinco archivos.
Corrección: `redirect("/forbidden")` (o `notFound()`) en las dos vistas; un único `PrintTrigger` en `components/print/` con `backHref/backLabel` y `role="alert"` en el error.
Novedad: Nuevo

### ADQ-30 — Ficha de OC eliminada: `<h1>` propio sin `PageHeader`, de modo que la TopBar queda sin título
Severidad: Low
Regla: app/AGENTS.md regla 2 («Do NOT add a visible `<h1>` outside `PageHeader`… Do NOT skip `PageHeader` — the TopBar will appear empty on desktop») · TB3 (sin salida clara)
Rutas: `/compras/[id]` (OC con `deletedAt`)
Archivo: `app/(app)/compras/[id]/page.tsx:93-116` (rama «Orden eliminada»: `<p className="text-eyebrow">`, `<h1 className="mt-1 text-h1 …">{originalCode}</h1>` y un `Button` «Volver a Compras/Recepción»; no renderiza `PageHeader`).
Evidencia: [sólo estático] Con `PageHeader`, el shell publica título y miga en la TopBar (`components/layout/top-bar.tsx:222-250`); en esta rama la cabecera de escritorio queda vacía y el `<h1>` visible va en el cuerpo en un contenedor `form` de 896 px. El resto de la ficha (`:595-611`) sí usa `PageHeader`.
Impacto: bajo; quien abre un enlace antiguo ve una pantalla distinta al resto de la plataforma (sin miga ni título arriba) y sin `breadcrumb` para volver.
Corrección: `PageHeader title={originalCode} description="Orden eliminada"` con `breadcrumb` y dejar sólo el aviso y el botón en el cuerpo.
Novedad: Nuevo

### ADQ-31 — Entradas con clases y alto propios en lugar de `Input`/`Field`: editor de ítems de la OC (28 px) y buscador por código de Seguimiento
Severidad: Low
Regla: AGENTS.md «ALWAYS use `Field`» · DESIGN.md Input/Select (alto `h-11` en móvil, `sm:34px`) · A6 («Desc. %» y similares con nombre completo)
Rutas: `/compras/nueva`, `/seguimiento?tab=documento`
Archivo: `app/(app)/compras/oc-form-items.tsx:255-263,267-271,282-294,305-313` (`<label className="text-2xs …">` + `Input`/`SelectTrigger` con `className="h-7 …"`: cantidad, proveedor, precio unitario y «Desc. %»); `app/(app)/seguimiento/_components/document-chain-search.tsx:37-45` (`<input>` HTML con la cadena de clases de `Input` copiada, `h-11 … sm:h-10`).
Evidencia: [sólo estático] `h-7` anula el `h-11` móvil y el `sm:34px` del `Input`/`SelectTrigger` en los cuatro campos que Compras edita por línea (precio y cantidad son los datos críticos de la OC); las etiquetas son `text-2xs` (11 px) sin `Field`, sin `error` ni `hint` vinculados. El buscador de Seguimiento es un `<input>` suelto: cualquier ajuste del `Input` (foco, `aria-invalid`, altura) no lo alcanza, y su `placeholder` lista cuatro códigos de ejemplo que en 390 px se corta.
Impacto: bajo en escritorio; en tableta o teléfono la edición de precios y cantidades de una OC se hace con campos de 28 px y rótulos de 11 px.
Corrección: `Field` + `Input` del sistema (el grid de línea puede conservar `sm:h-8`, pero no `h-7` en móvil); reemplazar el `<input>` por `Input`.
Novedad: Nuevo

### ADQ-32 — A5 en el tablero: «Pendiente de recepción», «Por aprobar» e «Incidentes abiertos» están en el Resumen y otra vez en la vista de su dominio
Severidad: Low
Regla: A5 + app/(app)/AGENTS.md A1 (excepción del tablero): «**A5 sigue rigiendo**: una cifra no puede estar en dos vistas del tablero, ni dos veces en la misma»
Rutas: `/dashboard` (vistas Resumen, Adquisiciones, Prevención)
Archivo: `app/(app)/dashboard/views/resumen-view.tsx:515-518` («Pendiente de recepción» = `orders_pending_receipt`), `:580` (alerta «N ítems esperan aprobación» = `pending_approvals`), `:524-527` («Incidentes abiertos») frente a `app/(app)/dashboard/sections/acquisitions-section.tsx:82-84` (tile «Pendiente de recepción», misma métrica) y `:88` (tile «Por aprobar», misma cifra: el comentario de `:37-43` dice «la misma cifra que la alerta del Resumen») y `app/(app)/dashboard/sections/prevention-section.tsx:178-180` (tile «Incidentes abiertos», mismo destino `/prevencion/incidentes?status=open`).
Evidencia: [ejecución] `shots/admin-desktop/dashboard.jpg` (Resumen): «Pendiente de recepción 22», «Incidentes abiertos 24» e «Ítems esperan aprobación 19» a la vista; las tres métricas se leen de las mismas consultas (`getDashboardData`) en las vistas Adquisiciones y Prevención. [sólo estático] el código citado.
Impacto: bajo: el Resumen es por definición un resumen de los dominios; pero la regla declarada para el tablero prohíbe repetir la cifra entre vistas, y dos tiles con el mismo número y distinto nombre («Por aprobar» vs «Ítems esperan aprobación») hacen dudar si miden lo mismo.
Corrección: dejar en el Resumen sólo la alerta («Hoy») y quitar el tile del Resumen, o en la vista de dominio sustituir el tile repetido por la cifra que el Resumen no trae (p. ej. antigüedad de las aprobaciones, `ApprovalAgeChart`); unificar el rótulo («Ítems por aprobar»).
Novedad: Nuevo

### ADQ-33 — Posibles duplicados: la acción de página «Buscar posibles duplicados» vive dentro del cuerpo como `<button>` casero
Severidad: Low
Regla: app/AGENTS.md regla 5 («Page-level action buttons… go in `PageHeader`'s `actions` — never as a separate inline toolbar») · components/AGENTS.md (`Button`)
Rutas: `/facturacion/duplicados`
Archivo: `app/(app)/facturacion/duplicados/duplicate-review.tsx:84-100` (`<div className="flex justify-end"><button … className="rounded-[var(--radius-md)] border …">Buscar posibles duplicados</button></div>` encima de la lista) y `app/(app)/facturacion/duplicados/page.tsx:31-44` (`PageHeader` sin `actions`).
Evidencia: [sólo estático] La acción opera sobre toda la lista (`detectDuplicatesAction`), no sobre una fila; se pinta con clases manuales (sin `loading`/`aria-busy` de `Button`; sólo cambia el texto a «Revisando…»), mientras las demás pantallas de Facturación (Propuestas, Pendientes, Clientes) dejan su acción de página en `PageHeader.actions`.
Impacto: bajo; en escritorio la acción no está donde el resto de la plataforma la pone (TopBar) y en teléfono compite con la primera tarjeta.
Corrección: elevar el disparador a `PageHeader.actions` (componente cliente `DetectDuplicatesButton` con `Button loading variant="secondary"`) y dejar `DuplicateReview` sólo con la lista.
Novedad: Nuevo
