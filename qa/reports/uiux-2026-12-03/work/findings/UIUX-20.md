# UIUX-20 — Tablas montadas a mano (`<table>` crudo o `div overflow-x-auto`) en vez de `DataTable`/`TableRoot`: sin tarjeta móvil (TB6), marco, radio y región enfocable propios

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1699-1809._

---

#### UIUX-20 — Tablas montadas a mano (`<table>` crudo o `div overflow-x-auto`) en vez de `DataTable`/`TableRoot`: sin tarjeta móvil (TB6), marco, radio y región enfocable propios

**Severidad:** Medium

**Regla incumplida:** TB6, DESIGN.md §Guía para contribuir 8 («`renderMobileCard` en tablas con `DataTable`»)

· DESIGN.md §Table («`TableRoot` es la superficie, radio `2xl`»); components/AGENTS.md (`framed={false}`); TB6

· DESIGN.md §Table; Reuse Before Creating

· TB6 («En móvil, la fila es una tarjeta con menos datos»; `renderMobileCard`); DESIGN.md «Mobile»; WCAG 2.2 1.3.4/1.4.10 (reflujo); Checklist: responsive overflow and clipping

· app/AGENTS.md regla 5 (acciones de página en `PageHeader.actions`, no toolbar en la lista); TB6; Checklist: mutation feedback / empty state + CTA; `AGENTS.md` «Always use `Field`»; DESIGN.md (`framed`)

· TB6 («en móvil la fila es una tarjeta») · DESIGN.md «Mobile: proveer renderMobileCard» · WCAG 2.5.8 · precedente UX-003 (auditoria/04-uiux/hallazgos.md: «48 de 50 tablas tienen vista móvil»; éstas ni siquiera usan `DataTable`)

· TB6 («en móvil la fila es una tarjeta… en vistas de faena la tarjeta es la unidad principal»)

· components/AGENTS.md («inconsistencias → inspeccionar el primitivo»); TB6; DESIGN.md § Table/DataTable (`TableRoot`: `rounded-2xl`, `role="region"`, `aria-label`, `tabIndex`, `scrollHint`); WCAG 2.2 2.1.1 (región desplazable operable por teclado)

**Rutas afectadas:** por módulo (archivos con `<Table>` sin `DataTable` ni `md:hidden`/`ResponsiveDataList`): `/prevencion/*` 41, `/combustibles/*` 24, `/admin/*` 13, `/facturacion/*` 7, `/flota/*` 4, `components/mantencion/jefatura` 3, `/compras/*` 3, `/seguimiento/*` 2, 1 en `/soporte`, `/recepcion`, `/control-operacional`, `/bodega`, `/analitica`; `DataTable` sin tarjeta: `/ti` (`ti-charts-inner.tsx` ×2), `/prevencion/miper` (importar y factores), `/admin/talana`

Además (SCN-15): 36 en `/prevencion/*` (permisos, emergencias, cphs, higiene, indicadores, capa, privacidad…), 4 en `/admin/*`, 2 en `/combustibles`, 1 en `/bodega/trazabilidad/trabajador/[workerId]`

Además (SCN-16): `/ti/apps/[appId]`, `/ti/integraciones`, `/prevencion/documentacion/[id]`, `/prevencion/incidentes/[id]` (RE-20), `/combustibles/cargas/[origen]/[id]/historial`, `/prevencion/pdtp/[programId]/habilitacion`, `/analitica`, `/ti`

Además (ADM-24): /soporte, /admin/backups, /admin/dte, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible, /admin/inventario-faena, /admin/contenedores, /admin/suplencias

Además (ADM-14): /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible

Además (ADQ-12): `/facturacion/facturas`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/clientes` (contratos), `/facturacion/sincronizacion`, `/compras/dte`

Además (OPE-11): `/flota/turnos` (tabla «Equipos del día»), `/flota/monitoreo` (tabla «Vehículos monitoreados»), `/bodega/guias/[id]` (tablas «Elementos» y «Movimientos de bodega»)

Además (PV2-07): /prevencion/capa, /prevencion/cphs (3 tablas), /prevencion/cphs/[committeeId] (2), …/programa, …/certificacion, /prevencion/documentacion (lista) y …/regularizacion, /prevencion/emergencias/[planId] (5), /prevencion/faenas, /prevencion/higiene (3), /prevencion/higiene/grupos/[groupId] (2), /prevencion/higiene/programas/[programId], /prevencion/indicadores (3), /prevencion/indicadores-material-ambiental (2), /prevencion/privacidad/solicitudes, …/auditoria (2), /prevencion/documentacion/[id] (pestañas Versiones y Distribución)

**Archivo y líneas:**
lista completa en `qa/reports/uiux-2026-12-03/data/scn/table-nomobile.txt` (`node` en esta sesión); `DataTable` sin `renderMobileCard`: `app/(app)/ti/ti-charts-inner.tsx:106`, `:150`; `app/(app)/prevencion/miper/import-dialog.tsx:317`; `app/(app)/admin/talana/talana-view.tsx:360`; `app/(app)/prevencion/miper/factores/risk-factors-admin.tsx:48`

Además (SCN-15): `app/(app)/prevencion/emergencias/[planId]/plan-detail.tsx:169`, `:200`, `:231`, `:276`, `:323`; `app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:292`, `:334`, `:388`, `:426`; `app/(app)/prevencion/cphs/committee-list.tsx:136`, `:187`, `:235`; `app/(app)/prevencion/higiene/hygiene-dashboard.tsx:182`, `:239`, `:286`; `app/(app)/prevencion/indicadores/canonical-indicators-dashboard.tsx:142`, `:155`, `:159`; `app/(app)/prevencion/capa/capa-list.tsx:205`; `app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:33`; `app/(app)/admin/flota-catalogos/productos-combustible/product-catalog.tsx:22`; `app/(app)/admin/inventario-faena/inventory-list.tsx:177`, `:196`; `app/(app)/combustibles/import-fuel-modal-preview.tsx:204`; `app/(app)/bodega/trazabilidad/trabajador/[workerId]/page.tsx:199`; (lista de 43 con `node tablewrap.mjs`)

Además (SCN-16): `app/(app)/ti/apps/[appId]/page.tsx:248`, `:329`, `:383`, `:411`; `app/(app)/ti/integraciones/page.tsx:127`; `app/(app)/prevencion/documentacion/[id]/riohs-rollout-card.tsx:111`; `app/(app)/prevencion/incidentes/[id]/re20/conflict-dialog.tsx:183`; `app/(app)/prevencion/incidentes/[id]/re20/stages/difusion/one-page-preview.tsx:39`; `app/(app)/combustibles/cargas/[origen]/[id]/historial/page.tsx:71`; `app/(app)/prevencion/pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx:260`; `app/(app)/analitica/lead-time-slowest.tsx:42` y `app/(app)/ti/ti-charts-inner.tsx:56` (copias de `components/charts/chart-data-table.tsx:57`)

Además (ADM-24): app/(app)/soporte/report-list.tsx:56-102 (`TableRoot` de 7 columnas, sin tarjeta); app/(app)/soporte/feedback-filters.tsx:72-103 (`OptionSelect className="h-11 w-full text-xs sm:h-8 sm:w-40"`); app/(app)/admin/backups/backup-list.tsx:58-139 (8 columnas); app/(app)/admin/dte/dte-sync-list.tsx:41-76 (8 columnas); equipment-type-catalog.tsx:33, product-catalog.tsx:22, storage-catalog.tsx:41 (`min-w-[880px|820px|760px]`); app/(app)/admin/inventario-faena/inventory-list.tsx:177,196; app/(app)/admin/contenedores/container-list.tsx:110; app/(app)/admin/suplencias/suplencias-client.tsx:180-230

Además (ADM-14): app/(app)/admin/flota-catalogos/tipos-equipo/equipment-type-catalog.tsx:31 (`div.mb-3.flex.justify-end` con «Nuevo tipo»), 32-33 (`div.overflow-x-auto.border` + `Table min-w-[880px]`), 35 (vacío = fila de tabla de texto), 42 (botones de texto Editar/Desactivar por fila); …/productos-combustible/product-catalog.tsx:19-22; …/estanques-combustible/storage-catalog.tsx:39-40 (`TableRoot` dentro de un `div` con borde: doble marco), 55 (estado «Activo» como texto plano), 59 (`onClick={async () => { await setFuelStorageLocationStatusAction(...) }}` descarta el resultado), 67 (vacío como `<p>` bajo una tabla vacía), 103 (`Revisa los campos marcados.` sin ningún campo marcado), 109 (`function Field` local), 38 (breadcrumb «Flota y catálogos», sin «Inicio»)

Además (ADQ-12): `app/(app)/facturacion/facturas/page.tsx:148-236`, `app/(app)/facturacion/cobranza/page.tsx:146-245`, `app/(app)/facturacion/pendientes/page.tsx:138-216`, `app/(app)/facturacion/propuestas/page.tsx:115-180`, `app/(app)/facturacion/clientes/page.tsx:118-158`, `app/(app)/facturacion/sincronizacion/page.tsx:222-302`, `app/(app)/compras/dte/page.tsx:247-286` (todas `TableRoot`/`Table` manual; ocultan columnas con `hidden lg:table-cell` y no declaran `renderMobileCard`).

Además (OPE-11): `app/(app)/flota/turnos/shift-day-view.tsx:78-122` (`<TableRoot><Table className="min-w-[860px]">` sin `renderMobileCard`); `app/(app)/flota/monitoreo/fleet-gps-table.tsx:50-121` (8 columnas en `TableRoot`); `app/(app)/bodega/guias/[id]/page.tsx:259-290,305-347` (`<div className="overflow-x-auto"><Table>` de 7 y 6 columnas)

Además (PV2-07): patrón `<div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>` en capa/capa-list.tsx:204; cphs/committee-list.tsx:135,186,234; cphs/[committeeId]/committee-detail.tsx:177,238; …/programa/program-panel.tsx:189; …/certificacion/certification-panel.tsx:189; documentacion/regularizacion/document-integrity-workbench.tsx:175; emergencias/[planId]/plan-detail.tsx:168,199,230,275,322; faenas/worksite-organization-list.tsx:86; higiene/hygiene-dashboard.tsx:181,238,285; higiene/grupos/[groupId]/group-detail.tsx:121,155; higiene/programas/[programId]/program-detail.tsx:102; indicadores/canonical-indicators-dashboard.tsx:141,155,159; indicadores-material-ambiental/material-environmental-dashboard.tsx:122,159; privacidad/solicitudes/privacy-requests-workbench.tsx:164; privacidad/auditoria/page.tsx:46,70. Variantes peores: documentacion/documentacion-view.tsx:158 (`overflow-hidden`: no desplaza), documentacion/[id]/versions-tab.tsx:104 y documentacion/[id]/distribution-tab.tsx:174 (`<Table>` desnuda dentro de `Card`/`CardContent`, sin ningún contenedor de scroll y con el doble marco que DESIGN.md prohíbe). `coordinacion/engagements-workbench.tsx`, `coordinacion/[id]/page.tsx` e `higiene/protocols-panel.tsx` sí usan `TableRoot` (fuera de este hallazgo).

**Evidencia:** [sólo estático; pendiente de contrastar con las filas móviles de `crawl.ndjson` — ver SCN-3x] Heurística: el archivo importa `<Table`/`<TableRoot` y no contiene `DataTable`, `ResponsiveDataList`, `renderMobileCard`, `md:hidden|sm:hidden|lg:hidden`. `DataTable`: 75 usos, 70 con `renderMobileCard`.

Evidencia adicional (SCN-15): [sólo estático]
```
capa-list.tsx:205  <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]"><Table>…
```

Evidencia adicional (SCN-16): [sólo estático] 22 `<table` totales; 9 son matrices semánticas de gráficos (`compliance-calendar`, `risk-matrix`, `work-matrix`, `schedule-matrix`, `access-matrix`) y quedan fuera.

Evidencia adicional (ADM-24): [ejecución] Móvil 390×844 (sesión admin): `/soporte`, `/admin/flota-catalogos/tipos-equipo` y `/admin/backups` → `tables: 1, cards (article): 0`, `documentElement.scrollWidth = 390` (no desborda la página: la tabla scrollea por dentro; en las capturas de Soporte y Tipos de equipo quedan fuera de pantalla Estado/SLA/Fecha o Medidor/Rendimiento/Acciones). En `/soporte` los cuatro filtros (estado, tipo, prioridad, SLA) se ven como cuatro cajas vacías de ~52 px con sólo la flecha: el texto «Todos los estados…» no cabe. Capturas: `qa/reports/uiux-2026-12-03/ADM-soporte-mobile.png`, `ADM-tipos-equipo-mobile.png`, `ADM-backups-mobile.png`.

Evidencia adicional (ADM-14): [sólo estático + crawl] En `tipos-equipo` el botón «Nuevo tipo» vive dentro del cuerpo de la página (el encabezado ya recibe `PageHeader`); las tres usan `Table` con ancho mínimo 760–880 px sin `renderMobileCard` (medición móvil en ADM-24). En estanques, si `setFuelStorageLocationStatusAction` devuelve `{ok:false}` el usuario no recibe ningún mensaje ni indicador de espera, y los errores de formulario dicen «Revisa los campos marcados» aunque los `Field` locales no reciben `error`.

Evidencia adicional (ADQ-12): [ejecución] A 390 px `/facturacion/facturas` (131 facturas): `cards: 0`, la tabla se desplaza horizontalmente (Total, Saldo y Estado quedan fuera; sólo se ve Documento/Cliente/Vencimiento cortado) y la sonda mide 51 objetivos táctiles <44 px, p. ej. «Factura 13579» 76×13 px; `/facturacion/cobranza`: 136 objetivos pequeños (los chips de grupo miden 33 px de alto). Captura: `qa/reports/uiux-2026-12-03/ADQ-07-facturas-mobile.png`. Las otras cinco: [sólo estático].

Evidencia adicional (OPE-11): [ejecución] jefe de mantención, 390×844, `/flota/turnos`: `qa/reports/uiux-2026-12-03/OPE-turnos-mobile.png` — sólo «Equipo» y «Ralentí del día» caben; «Motor h», «Turnos», «Estado del equipo» y «Marca del día» quedan fuera de pantalla (crawl: 0 `article`, tabla de 7 columnas, enlaces «Ver ficha de CR-51» de 40×19 px). `/flota/monitoreo` (admin, 390 px): 46 filas en una tabla de 8 columnas, 0 `article`, y 40 enlaces «Ver ficha de KA-106» de 85–116×19 px; `/bodega/guias/[id]` (admin, 390 px): tablas de 22 filas × 7 columnas y 44 filas × 6 columnas sin tarjeta (enlaces OC/REC/SOL de 56–91×16 px). [estático] el código de las otras tablas. El resto de la vista Día (la tabla de turnos) sí define `renderMobileCard` (`shift-day-view.tsx:224-241`), pero la primera tabla de la pantalla —la que dice cómo estuvo cada equipo— no.

Evidencia adicional (PV2-07): [ejecución] `/prevencion/capa` desktop: `table.region=false`, `wrapper="overflow-x-auto rounded-lg border …"`, 50 filas, sin `renderMobileCard`; `/prevencion/incidentes` (que sí usa `DataTable`) trae `region=true`. El recorte en móvil de las listas es [sólo estático] (los intentos de abrir `/prevencion/documentacion` y `/prevencion/capa` a 390 px agotaron el tiempo con el servidor saturado). En este árbol sólo `incidentes/incident-list.tsx`, `emergencias/emergency-list.tsx` y `incidentes/configuracion/catalog-panel.tsx` usan `DataTable` con tarjeta móvil.

**Impacto concreto:** en el teléfono esas tablas se leen con scroll horizontal (`TableRoot overflow-x-auto`), no como tarjeta con identidad + señal + dos datos; en Prevención y Combustibles (uso en faena) es la unidad principal.

También (SCN-15): el radio de la tabla es 8 px (`rounded-lg`) en lugar del 20 px de `TableRoot`; sin `scrollHint`, sin `stickyHeader` y, en `admin/flota-catalogos/*`, con bordes cuadrados (sin radio); dentro de una `Card` producen el marco doble que `framed={false}` evita. En Prevención hay tablas con dos radios distintos en la misma pantalla.

También (SCN-16): sin `th-type`, sin hover de fila y sin `caption`/`TableRoot`; `/ti/apps/[appId]` tiene 4 tablas con estilos propios.

También (ADM-24): quien revisa un ticket o un respaldo desde el teléfono no ve el estado ni el plazo sin deslizar una tabla, y no puede saber qué filtra cada caja de Soporte; la columna de acciones de los catálogos de flota queda fuera de pantalla.

También (ADM-14): el administrador desactiva un estanque o un tipo sin saber si funcionó; en el teléfono las tres tablas fuerzan scroll horizontal; el buscador de la barra no filtra (ADM-13); dos copias más de `Field` y de tabla para mantener.

También (ADQ-12): quien revisa una factura o una cobranza desde el teléfono (jefatura en terreno) no ve el monto ni el estado sin desplazar de lado, y el único enlace de la fila (el folio) tiene 13 px de alto: se pulsa mal y a veces se abre la de al lado.

También (OPE-11): en el teléfono la primera sección es una tabla que hay que arrastrar de lado para ver el ralentí y la marca del día; en la guía, el bodeguero que confirma recepción debe desplazar horizontalmente para comparar despachado y recibido.

También (PV2-07): en un teléfono las tablas de 5–7 columnas se desplazan de lado (o, en la lista de Documentación, se recortan: `overflow-hidden`); un usuario de teclado no puede enfocar la región para desplazarla; el radio `lg` no coincide con los `2xl` del resto.

**Corrección:** `DataTable`+`renderMobileCard` o `ResponsiveDataList` en las listas principales de cada módulo (las tablas anidadas en fichas pueden quedarse con scroll, pero con `TableRoot scrollHint`).

Variante (SCN-15): `<TableRoot>` (o `framed={false}` cuando ya hay superficie) en vez del `div` a mano; si la tabla necesita más de 5 columnas añadir `scrollHint`. Con `TableRoot` pasan a heredar la pista de scroll y la cabecera pegajosa.

Variante (SCN-16): `Table`/`TableRoot` (o `ChartDataTable` para las dos alternativas textuales).

Variante (ADM-24): usar `DataTable` con `renderMobileCard` (identidad + estado/SLA + dos datos, TB6) en las listas con acciones; en `feedback-filters.tsx` dar `min-w-[calc(50%-0.25rem)]` a los selects en móvil o agruparlos en «Más filtros (N)» (A2) y mostrar el valor seleccionado.

Variante (ADM-14): migrar las tres a `DataTable` + `CatalogRowActions`/`RowActions` (ADM-11) con `renderMobileCard`, `useCatalogSheet` (que ya da toast de éxito/error) y `Field`/`Input` compartidos con `error={state.fieldErrors?.x?.[0]}`; mover «Nuevo …» a `PageHeader.actions`; `EmptyState` con CTA «Nuevo tipo»; `framed` por defecto y sin `div` envolvente.

Variante (ADQ-12): migrar estas listas a `DataTable` con `renderMobileCard` (identidad = folio + cliente; señal = estado de pago/«Registrar gestión»; dos datos: vencimiento y saldo) o, como mínimo, dar a cada fila una tarjeta `md:hidden` y `min-h-11` al enlace de identidad; las columnas ocultas por `lg` pasan al detalle.

Variante (OPE-11): pasar estas tablas a `DataTable` con `renderMobileCard` (identidad `VehicleIdentity` + ralentí/estado + como mucho dos datos) o, en la guía, tarjetas por línea («Producto · Despachada 10 · Recibida 8 · Dif. 2»).

Variante (PV2-07): migrar a `DataTable` con `renderMobileCard` (identidad + señal + 2 datos, TB6) donde la tabla es la superficie, y a `TableRoot framed={false}` cuando está dentro de otra tarjeta; no replicar el contenedor a mano. Una guarda ESLint/test que rechace `overflow-x-auto rounded-` junto a `<Table>` evita la reincidencia.

**Novedad:** Nuevo

**Verificación del agente principal:** Confirmado por axe en móvil (390 px, administrador) como `scrollable-region-focusable` (serious) en 6 rutas con envoltorio local sin región enfocable: `/prevencion/indicadores-material-ambiental`, `/prevencion/privacidad/auditoria` (2 nodos), `/prevencion/emergencias/[planId]`, `/prevencion/higiene/grupos/[groupId]`, `/bodega/guias/[id]` y `/ti/apps/[appId]`; las dos últimas están fuera de Prevención y cuentan para el mismo defecto.

**Origen:** SCN-17, SCN-15, SCN-16, ADM-24, ADM-14, ADQ-12, OPE-11, PV2-07
