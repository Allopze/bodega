# UIUX-141 — Filtros que no usan `router.replace(url, { scroll: false })`: PPA (replace sin `scroll:false`, doble consulta) y Pendientes (paginación con `push`)

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5281-5314._

---

#### UIUX-141 — Filtros que no usan `router.replace(url, { scroll: false })`: PPA (replace sin `scroll:false`, doble consulta) y Pendientes (paginación con `push`)

**Severidad:** Low

**Regla incumplida:** app/AGENTS.md «Navigation and scroll preservation pattern» §1

· app/AGENTS.md «Navigation and scroll preservation» (checklist: ¿se pasa `{ scroll: false }`?); A3 (la página es la lista)

**Rutas afectadas:** `/prevencion/ppa`, `/pendientes`

Además (PV1-10): /prevencion/ppa

**Archivo y líneas:**
`app/(app)/prevencion/ppa/ppa-list.tsx:121` (`router.replace(buildPpaListHref(filterState, page))` sin opciones; además dispara `listPpaAction` en paralelo, `:122-130`); `app/(app)/pendientes/work-queue-workbench.tsx:99-106` (`router.push(…, { scroll: false })` en «Siguiente página»)

Además (PV1-10): app/(app)/prevencion/ppa/ppa-list.tsx:121 (`router.replace(buildPpaListHref(filterState, page))`); app/(app)/prevencion/ppa/page.tsx:100-134 (orden: tira → gráfico mensual → dos rankings → lista → ranking de tareas)

**Evidencia:** [sólo estático] 108 `router.replace(` en el repo; 8 sin `scroll:false`, de los cuales 6 son navegaciones tras una acción (correctas) y 1 es `useUrlFilters`, que lo pasa desde su parámetro `scroll = false` por defecto (`lib/hooks/use-url-filters.ts:13`). `<Link>` de paginación sin `scroll={false}`: 0; `router.push` con query en filtros: 1 (`pendientes`).

Evidencia adicional (PV1-10): [sólo estático] el scroll no pudo reproducirse en mi prueba (el servidor tardó >25 s en resolver el `replace`; `scrollTop` seguía en 1000 y la URL no había cambiado). Captura qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__ppa.jpg: la barra de pestañas está en y≈1125 (1440×900), el «ranking de tareas» queda debajo de la lista.

**Impacto concreto:** en `/prevencion/ppa` cada cambio de filtro devuelve el scroll al inicio y pide los datos dos veces; en `/pendientes` cada página de la cola agrega una entrada de historial (Atrás recorre la paginación en vez de volver a la pantalla anterior).

También (PV1-10): el filtrado ocurre en la parte baja de una página larga; si Next resetea el scroll, la persona pierde la lista tras cada pestaña o cada tecla (el buscador dispara `replace` con rebote de 250 ms más una segunda llamada a `listPpaAction`).

**Corrección:** `router.replace(url, { scroll: false })` en los dos y, en PPA, que la URL sea la fuente (el `listPpaAction` redundante se elimina).

Variante (PV1-10): `router.replace(url, { scroll: false })` (o `useUrlFilters`); subir la lista sobre los rankings o pasar los gráficos a un colapsable; un solo camino de datos (URL → servidor) en vez de URL + acción de servidor.

**Novedad:** Nuevo

**Origen:** SCN-30, PV1-10
