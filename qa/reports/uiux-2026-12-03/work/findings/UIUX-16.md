# UIUX-16 — La búsqueda de la TopBar y `ROUTES_WITH_OWN_SEARCH` no coinciden con las pantallas: la barra promete filtrar donde no filtra, hay rutas con dos buscadores y listas de 20 a 300 filas sin ninguno

Severidad: Medium · Área: Primitivos compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 1252-1372._

---

#### UIUX-16 — La búsqueda de la TopBar y `ROUTES_WITH_OWN_SEARCH` no coinciden con las pantallas: la barra promete filtrar donde no filtra, hay rutas con dos buscadores y listas de 20 a 300 filas sin ninguno

**Severidad:** Medium

**Regla incumplida:** app/AGENTS.md regla 1 y «Routes that own their search»; app/(app)/AGENTS.md A2; Checklist: duplicated text search

· app/AGENTS.md regla 1 y «Routes that own their search» (la barra sólo debe verse donde alimenta una lista; `OWN_SEARCH_PATTERNS` existe para las pantallas sin lista, como `/ti` o `/facturacion`); TRV-04 (mismo defecto ya corregido en `/dashboard`)

· app/AGENTS.md regla 1 y «Search architecture» (el input de la shell sólo donde alimenta un `DataTable`) · precedentes TRV-04 (Inicio) y TIUX-35 (TI), ya corregidos con `hidesShellSearch`

· app/AGENTS.md regla 1 y «Search architecture» (el TopBar sólo se muestra donde algo lo consume); Checklist: duplicated/ineffective text search

· app/AGENTS.md regla 1 y «Search architecture» (el input sólo existe donde hay una lista que lo consume; `hidesShellSearch` / `OWN_SEARCH_PATTERNS` lo ocultan en los demás casos); mismo defecto que se corrigió en TI (comentario TIUX-35 en top-bar.tsx)

· app/AGENTS.md regla 1 («NEVER add a standalone search input… the TopBar already provides one») y «Routes that own their search»

· app/AGENTS.md regla 1 (búsqueda sólo en el TopBar; si se oculta, la página debe traer la propia); UI Audit Checklist «duplicated/missing text search»

· app/AGENTS.md regla 1 y «Routes that own their search» («Give every table on the page its own labelled input»); prompt de auditoría: «¿cada lista tiene su buscador rotulado?»

· app/AGENTS.md regla 1 / `ROUTES_WITH_OWN_SEARCH` (cada lista del módulo trae su buscador rotulado)

**Rutas afectadas:** `/admin/contenedores` (dos buscadores); `/combustibles/fuentes/archivos` (25 filas, sin buscador), `/combustibles/ajustes/familias` (20), `/combustibles/ajustes/reglas` (22 y 22) — datos de `crawl.ndjson` (admin escritorio, 220 filas cuando se leyó; el rastreo de Flota/Mantención/Prevención quedó sin completar por caídas del servidor)

Además (ADM-13): /admin/almacenamiento, /admin/configuracion, /admin/correo-smtp, /admin/modulos, /admin/plantillas, /admin/parametros-operativos, /admin/flota-catalogos, /admin/backups, /admin/dte, /admin/inventario-faena, /admin/suplencias, /admin/flota-catalogos/tipos-equipo, /admin/flota-catalogos/productos-combustible, /admin/flota-catalogos/estanques-combustible (barra inerte); /admin/contenedores (barra + buscador propio)

Además (ADQ-07): `/analitica`, `/reportes`, `/facturacion/clientes`, `/facturacion/cobranza`, `/facturacion/pendientes`, `/facturacion/propuestas`, `/facturacion/duplicados`, `/facturacion/sincronizacion`; inversa: `/compras/dte`

Además (PV1-01): /prevencion/pdtp, /prevencion/pdtp/actividades, /prevencion/pdtp/aplicabilidad, /prevencion/pdtp/aprobaciones, /prevencion/pdtp/cobertura, /prevencion/pdtp/plantillas, /prevencion/pdtp/programas, /prevencion/pdtp/cierres (y /[programId]/cierres), /prevencion/pdtp/[programId], /prevencion/permisos/[permitId] (todas con `topbarSearch=true` en mi ejecución); además /prevencion/evaluaciones (`EvaluationList` es una `TableRoot` propia, no `DataTable`, sin `searchQuery`), /prevencion/campanas, /prevencion/trabajador/[workerId] y /prevencion/[id] (SST), por lectura de código sin consumidor. Verificado estático que no consumen: reporte y ejecución.

Además (PV2-06): /prevencion/alcotest, /prevencion/cgrd, /prevencion/cgrd/mapa, /prevencion/coordinacion, /prevencion/coordinacion/[id], /prevencion/cphs/[committeeId], …/programa, …/certificacion, /prevencion/documentacion/[id], …/papelera, …/regularizacion, /prevencion/emergencias/[planId], /prevencion/faenas/[worksiteId], /prevencion/higiene/grupos/[groupId], /prevencion/higiene/programas/[programId], /prevencion/incidentes/[id], /prevencion/incidentes/reportar, /prevencion/capa/[id], /prevencion/indicadores, /prevencion/indicadores-material-ambiental, /prevencion/privacidad, …/auditoria, …/solicitudes/[id], /prevencion/requisitos-legales (+ [id])

Además (SCN-28): `/admin/contenedores`

Además (OPE-06): `/flota/traslados` (misma causa en cualquier ruta nueva de un solo segmento bajo `/flota/`)

Además (CMB1-10): `/combustibles/ajustes/familias`, `/combustibles/ajustes/reglas`, `/combustibles/ajustes/puntos-de-carga`, `/combustibles/fuentes/archivos`, `/combustibles/fuentes` (Revisión de Copec), `/combustibles/fuentes/archivos/[tipo]/[id]`

Además (CMB2-02): `/combustibles/revisar` (Por decidir, En seguimiento, Decididas), `/combustibles/pagos/estados`

**Archivo y líneas:**
components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH`, incluye el prefijo `/combustibles` entero), 68-110 (`OWN_SEARCH_PATTERNS`), 119-124 (`hidesShellSearch`); app/(app)/admin/contenedores/container-list.tsx:78-83 (`<Input aria-label="Filtrar contenedores">`)

Además (ADM-13): components/layout/top-bar.tsx:58 (`ROUTES_WITH_OWN_SEARCH` incluye sólo `/admin/taxonomia-sst`), 68-110 (`OWN_SEARCH_PATTERNS` sólo cubre `/admin/faenas/[id]`); app/(app)/admin/contenedores/container-list.tsx:77-84 (`<Input placeholder="Filtrar por código o ubicación…" aria-label="Filtrar contenedores">` local, estado propio) y 110 (`TableRoot` crudo, sin `DataTable`); los consumidores reales del texto de la barra son `DataTable` (20 listas de admin) y `admin-area-index.tsx`/`worker-list.tsx`

Además (ADQ-07): `components/layout/top-bar.tsx:58-124` (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`: `/facturacion` exacto sí está, sus hijas no; `/analitica` y `/reportes` no están) frente a páginas que no usan `DataTable` ni `useSafeShellHeader` (`grep -rl "useSafeShellHeader|searchQuery" app/(app)/{analitica,reportes,facturacion}` → vacío); `app/(app)/compras/dte/page.tsx:53,247-286` (lista de hasta 300 DTE sin buscador propio, pero `/compras` es prefijo de `ROUTES_WITH_OWN_SEARCH` y oculta el de la shell).

Además (PV1-01): components/layout/top-bar.tsx:58-58 (ROUTES_WITH_OWN_SEARCH sin rutas PDTP), components/layout/top-bar.tsx:68-110 (OWN_SEARCH_PATTERNS), components/layout/top-bar.tsx:119-124 (hidesShellSearch); consumidores reales en el área: sólo pdtp/[programId]/habilitacion/activity-readiness-workbench.tsx, pdtp/acciones/acciones-table.tsx (DataTable), miper-home.tsx, epp-gap-list.tsx, constancias-workbench.tsx, permisos/work-permit-list.tsx (DataTable)

Además (PV2-06): components/layout/top-bar.tsx:58-123 (`ROUTES_WITH_OWN_SEARCH`, `OWN_SEARCH_PATTERNS`, `hidesShellSearch`); consumidores reales de `useSafeShellHeader` en esta área: capa/capa-list.tsx:70, cphs/committee-list.tsx, faenas/worksite-organization-list.tsx, higiene/hygiene-dashboard.tsx, privacidad/solicitudes/privacy-requests-workbench.tsx, documentacion/documentacion-view.hooks.ts:65, incidentes/configuracion/catalog-panel.tsx

Además (SCN-28): `app/(app)/admin/contenedores/container-list.tsx:77-83` (input propio «Filtrar por código o ubicación…», sin `useSafeShellHeader`); `components/layout/top-bar.tsx:58` (`ROUTES_WITH_OWN_SEARCH` no incluye `/admin/contenedores`)

Además (OPE-06): `components/layout/top-bar.tsx:99-104` (regex `OWN_SEARCH_PATTERNS`: `/^\/flota\/(?!conductores$|monitoreo$)[^/]+$/` oculta el input de la shell en `/flota/traslados`, `/flota/turnos`, `/flota/indicadores` y en cualquier otra); `app/(app)/flota/traslados/transfers-table.tsx:59-60,94` («La búsqueda es la de la barra superior (DataTable se conecta sola)»; `searchKeys={["search"]}` sin `disableInternalSearch`); `components/layout/top-bar-own-search.test.ts:36-39` (el test sólo prueba `/flota`, `/flota/veh-1`, `/flota/conductores` y `/flota/monitoreo`)

Además (CMB1-10): `components/layout/top-bar.tsx:58` (`"/combustibles"` en `ROUTES_WITH_OWN_SEARCH`), `app/(app)/combustibles/fuentes/archivos/page.tsx:65-87` (lista paginada de 25 sin buscador), `ajustes/reglas/rule-catalog.tsx:60-95`, `ajustes/familias/equipment-families-table.tsx:45-75`, `ajustes/puntos-de-carga/loading-points-panel.tsx:96-141` (`Table` crudo, no `DataTable`)

Además (CMB2-02): `components/layout/top-bar.tsx:31-34` (comentario: «Cargas, Por revisar, Facturas, Archivos, Vehículos, Proveedores» tienen su buscador); `components/combustibles/inbox/inbox-filter-bar.tsx:62-101` (sólo faena, gravedad y estado); `app/(app)/combustibles/pagos/estados/statements-table.tsx:136-138` (`searchKeys` + `disableInternalSearch`, sin `search`)

**Evidencia:** [ejecución, rastreo] `/admin/contenedores`: `topbarSearch:true` y `searchInMain:[{"placeholder":"Filtrar por código o ubicación…","aria":"Filtrar contenedores"}]` → el filtro del shell y el de la página conviven. `/combustibles/fuentes/archivos`: `topbarSearch:false`, `searchInMain:[]`, `tables:[{"rows":25,"headers":7}]`; `/combustibles/ajustes/familias`: 20 filas; `/combustibles/ajustes/reglas`: 22 filas. El comentario de `top-bar.tsx:31-34` ya advierte: «Al ocultar el de la shell en todo el módulo, una DataTable sin `search` propio se quedaba sin filtro; si se agrega una tabla nueva, tiene que traerlo».
```
const ROUTES_WITH_OWN_SEARCH = ["/solicitudes", ..., "/combustibles", ...]   // top-bar.tsx:58 — prefijo que cubre 25+ subrutas
```

Evidencia adicional (ADM-13): [ejecución] `crawl.ndjson` (`topbarSearch: true`) para esas 14 rutas, y ninguna monta un `DataTable` ni lee `searchQuery` (backups, dte, inventario y los tres catálogos de flota usan `Table`/`TableRoot` crudos). En /admin/contenedores el DOM tiene dos campos visibles a la vez: «Filtrar en esta página...» y «Filtrar por código o ubicación…». Captura: `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`; la barra se ve también en `ADM-backups-config-desktop.png`. `/admin/taxonomia-sst` (dos tablas, dos buscadores rotulados) SÍ está justificada y oculta la barra (`tb false`).

Evidencia adicional (ADQ-07): [ejecución] `crawl.ndjson` admin/escritorio: `topbarSearch: true` en `/analitica`, `/facturacion/clientes`, `/facturacion/cobranza` y `/facturacion/duplicados`; la captura `shots/admin-desktop/analitica.jpg` muestra «Filtrar en esta página…» sobre un tablero sin lista filtrable, y `shots/admin-desktop/facturacion__cobranza.jpg` sobre una tabla de 131 filas que no lo consume. `/compras/dte` y `/compras/nueva`: `topbarSearch: false`. Simulación de `hidesShellSearch` con las listas del archivo: las 8 rutas de arriba devuelven «muestra».

Evidencia adicional (PV1-01): [ejecución] `res-admin-desktop.ndjson`: topbarSearch=true en /prevencion/pdtp, /actividades (87 actividades, `PdtpSheetTable` no lee `searchQuery`), /aprobaciones, /cierres, /cobertura, /plantillas, /programas, /[programId]. Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp.jpg: la caja «Filtrar en esta página…» sobre un panel de tiles y gráficos, sin nada que filtrar. `grep useSafeShellHeader|searchQuery pdtp/` → sólo habilitacion.

Evidencia adicional (PV2-06): [código + ejecución] `grep -rln "useSafeShellHeader\|searchQuery"` en los directorios de las 41 rutas lista sólo esos 7 consumidores; `hidesShellSearch` sólo excluye `/prevencion` (portada). La visita autenticada (admin, 1440 px) encontró el input «Filtrar en esta página…» presente en `/prevencion/capa`, `/prevencion/incidentes`, `/prevencion/incidentes/[id]`, `/prevencion/incidentes/reportar`, `/prevencion/higiene/grupos/[groupId]`, `/prevencion/higiene/programas/[programId]`, `/prevencion/documentacion/[id]`, `/prevencion/documentacion/papelera` y `/prevencion/indicadores-material-ambiental` (las demás, sólo por código: el servidor de pruebas se saturó); `hidesShellSearch` no tiene ningún patrón `/prevencion/*` salvo la portada. En `/prevencion/indicadores` (tablas de cálculo mensual) y `/prevencion/requisitos-legales` (registro de requisitos en tarjetas) escribir no filtra nada.

Evidencia adicional (SCN-28): [ejecución] `crawl.ndjson` admin/desktop `/admin/contenedores`: `topbarSearch: true` y `searchInMain: [{placeholder: "Filtrar por código o ubicación…", aria: "Filtrar contenedores"}]` (ver también `qa/reports/uiux-2026-12-03/ADM-contenedores-doble-busqueda-desktop.png`). El resto de rutas con búsqueda propia (`/admin/taxonomia-sst`, `/aprobaciones`, `/bodega/*`, `/combustibles/*`) tienen `topbarSearch: false`.

Evidencia adicional (OPE-06): [ejecución] crawl propio, admin 1440 px, `/flota/traslados`: `topbarSearch: 0`, `mainSearch: []` (ningún input de búsqueda en pantalla). Captura `qa/reports/uiux-2026-12-03/OPE-traslados-desktop.png`: sólo el selector «Todas las faenas». El texto buscable (folio, código, patente, motivo, autorizó) se arma en `searchTextOf` (`transfers-table.tsx:33-38`) y nadie puede escribirlo.

Evidencia adicional (CMB1-10): [ejecución] `crawl.ndjson`, las 13 rutas de ajustes/fuentes: `topbarSearch:false` y `searchInMain:[]` (ni el buscador de la barra ni uno propio). Volúmenes en la base mock: 22 reglas, 20 tipos de equipo, 14 puntos de carga, 92 filas de revisión de Copec, 25 archivos por página. El primitivo que existe para esto, `FilterSearchInput` (`components/ui/filter-search-input.tsx`, URL-sincronizado y pensado para rutas que se registran en `ROUTES_WITH_OWN_SEARCH`), no se usa en ninguna de estas pantallas.

Evidencia adicional (CMB2-02): [ejecución] `search: []` en `/combustibles/revisar`, `?tipo=caso`, `?vista=decididas` y `/pagos/estados` (sondeo propio, 2026-12-03); en cambio `/cargas`, `/cargas/tarjetas`, `/pagos`, `/cuadratura/tarjeta-y-terreno` y `/cuadratura/sellos?vista=historial` sí traen su `input[type=search]` rotulado. `DataTable` con `disableInternalSearch` y sin `search` no pinta ningún campo (`components/ui/data-table.tsx:198-201`). La bandeja tiene hoy 123 cargas por decidir + 330 casos en seguimiento (consulta a `fuel_anomaly_cases`), paginadas de a 50.

**Impacto concreto:** en `/admin/contenedores` la persona ve dos cajas de búsqueda con semánticas distintas (el filtro del shell no hace nada: la lista usa el suyo); en Combustible, una lista de 25 archivos importados o 22 reglas se pagina de a 20 sin forma de buscar un archivo o una regla.

También (ADM-13): el administrador escribe «Cloudreve» en la barra de /admin/backups o «TAE» en /admin/inventario-faena y no pasa nada; en contenedores, dos cajas de búsqueda con comportamiento distinto en la misma pantalla.

También (ADQ-07): quien escribe un folio o un cliente en el cuadro esperando filtrar la lista de cobranza o de propuestas no ve ningún cambio y concluye que no existe el registro; en DTE, el mes con ~680 documentos (la propia nota del archivo) no se puede buscar por proveedor ni folio.

También (PV1-01): la persona escribe en la caja, no pasa nada y concluye que la búsqueda está rota; en /pdtp/actividades (87 filas, 30 por página) es la búsqueda que más hace falta y no existe. Mismo defecto ya corregido para el tablero (TRV-04) y para Inspecciones (UX-I-12) pero no para PDTP.

También (PV2-06): el usuario escribe un folio o una faena y no pasa nada; la caja promete un filtrado que no existe. En las listas con paginación de servidor (CAPA, Privacidad) la caja sí actúa pero sólo sobre las 50 filas cargadas (ver PV2-10), y en Emergencias › Planes (`disableInternalSearch` con `searchKeys={[]}`, emergency-list.tsx) no hace nada.

También (SCN-28): dos cajas «Filtrar…» en pantalla; la de la cabecera promete filtrar la página y no hace nada (la lista no lee `searchQuery`).

También (OPE-06): quien debe encontrar «el traslado de la KA-108» o «TR-0005» tiene que hojear la lista completa del período; la regla del repo dice que el filtro está en la barra y la pantalla lo ofrece sólo en apariencia (código muerto + comentario falso).

También (CMB1-10): quien busca el archivo «dev-operaciones-1.xlsx» entre varias páginas, la regla «Sello repetido» o el punto «Yungay» sólo puede desplazarse y mirar; el atajo `/` del TopBar tampoco enfoca nada.

También (CMB2-02): quien necesita encontrar «CA-14» entre 450 pendientes, o el estado de cuenta de un proveedor, no puede buscar: el campo global fue ocultado precisamente porque «cada lista trae el suyo», y estas dos no. Obliga a paginar a mano.

**Corrección:** en `top-bar.tsx` sacar el prefijo ancho `/combustibles` y listar sólo las superficies que traen su buscador (`/combustibles/cargas`, `/pagos`, `/revisar`, `/fuentes/archivos` tras agregarle uno), o bien volver a mostrar el del shell donde no hay buscador propio; agregar `/admin/contenedores` a la lista o quitar su `Input` local (A2: un solo buscador). Un test unitario (`top-bar-own-search.test.ts` ya existe) debería fallar si una ruta de la lista no contiene `FilterSearchInput`/`search=` o si una ruta con `<Input type=search>` no está en la lista.

Variante (ADM-13): (1) agregar a `OWN_SEARCH_PATTERNS` (o a un patrón `/^\/admin\/(configuracion|correo-smtp|modulos|plantillas|parametros-operativos|almacenamiento|flota-catalogos|backups|dte|suplencias)$/`) las pantallas sin lista; (2) llevar contenedores, inventario y los tres catálogos de flota a `DataTable` con `searchKeys` (ver ADM-14) y quitar el `Input` local; (3) test que recorra […]

Variante (ADQ-07): añadir las 8 rutas a `OWN_SEARCH_PATTERNS` (o a una lista «sin lista filtrable») para ocultar el input; y para `/compras/dte` dar un buscador propio rotulado (`?q=` en el `WHERE`, igual que `/compras`) o excluirla del prefijo.

Variante (PV1-01): en la capa compartida, que `TopBar` muestre el input sólo si hay un consumidor montado (patrón de `useWorksiteFilterPresence`: `DataTable`/`useSafeShellHeader` registran presencia) en vez de mantener listas de rutas; mientras, agregar patrones para `/prevencion/pdtp/*` sin lista. Para /pdtp/actividades, darle a `PdtpSheetTable` un `searchKeys` (N°, actividad, responsables) […]

Variante (PV2-06): añadir a `OWN_SEARCH_PATTERNS` en `components/layout/top-bar.tsx` los patrones de las pantallas sin lista filtrable (`/^\/prevencion\/(indicadores|indicadores-material-ambiental|alcotest|cgrd|privacidad)(\/|$)/`, detalles `.../[id]` y `/papelera|regularizacion|reportar`), o —mejor— invertir el criterio: mostrar el buscador sólo si la página registra un consumidor […]

Variante (SCN-28): o se añade `/admin/contenedores` a `ROUTES_WITH_OWN_SEARCH`, o (mejor, A2) se elimina el input propio y la lista usa `searchQuery` de `useSafeShellHeader()` (`DataTable` ya lo hace solo).

Variante (OPE-06): acotar el patrón de la ficha a identificadores reales (`/^\/flota\/(?!conductores$|monitoreo$|traslados$|turnos$|indicadores$)[^/]+$/`, o mejor listar las rutas de lista en un `Set`) y añadir `/flota/traslados` a los casos del test `top-bar-own-search.test.ts`.

Variante (CMB1-10): añadir `FilterSearchInput` (rotulado, p. ej. «Buscar archivo por nombre o responsable») a `fuentes/archivos` con `textSearchSql` en `listImportedFiles`, y `DataTable` con `searchKeys` (o un `Input` rotulado local de filtro en cliente) a reglas, familias y puntos; en las fichas de archivo, ver CMB1-08.

Variante (CMB2-02): en la capa compartida, `InboxFilterBar` agrega `FilterSearchInput` (`q`) rotulado «Buscar equipo, patente o faena» y `getFuelInbox`/`getFuelInboxCaseGroups` filtran por `q`; en Estados, pasar `search` al `DataTable` (o `FilterSearchInput`) y quitar el `searchKeys` muerto. Mientras no exista, sacar «Por revisar» del comentario de `top-bar.tsx`.

**Novedad:** Nuevo

**Origen:** PRI-16, ADM-13, ADQ-07, PV1-01, PV2-06, SCN-28, OPE-06, CMB1-10, CMB2-02
