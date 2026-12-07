# UIUX-78 — `/compras/dte`: la emisión sale como texto ISO, el filtro `tipo` no se ve ni se puede quitar y las filas «Sin vínculo»/«Discrepancia» no dicen qué hacer

Severidad: Medium · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3732-3753._

---

#### UIUX-78 — `/compras/dte`: la emisión sale como texto ISO, el filtro `tipo` no se ve ni se puede quitar y las filas «Sin vínculo»/«Discrepancia» no dicen qué hacer

**Severidad:** Medium

**Regla incumplida:** AGENTS.md «Date Formatting» (`formatDate`) · A2 (chips de filtros activos) · TB3 (una alerta dice qué hacer) · TB6/TB1

**Rutas afectadas:** `/compras/dte` (y su origen, el tile «Notas de crédito de combustible sin aplicar» de `/dashboard`)

**Archivo y líneas:**
`app/(app)/compras/dte/page.tsx:267` (`{r.fechaEmision}` crudo en `TableCell`), `:185,217-224` (el aviso «Mostrando sólo…» existe sólo para `vinculo`, no para `tipo`), `:254-255,272-285` (columnas «Vínculo» y «Discrepancia» sólo con `Badge`, sin enlace a la OC ni acción), `:247-286` (tabla cruda: columnas ocultas bajo `md/lg`, sin `renderMobileCard`); `app/(app)/dashboard/sections/fleet-section.tsx:193-202` (tile «Notas de crédito de combustible sin aplicar» → `?tipo=61`, que lista todas las NC del mes, no las «sin aplicar»).

**Evidencia:** [sólo estático] (en la base de auditoría `/compras/dte` muestra «Sincronización DTE sin configurar», `shots/admin-desktop/compras__dte.jpg`, así que la tabla no se pudo ver en ejecución). `fechaEmision` es la cadena `YYYY-MM-DD` guardada: se pinta «2026-11-04» mientras el resto del módulo usa «04-11-2026» (`formatDate`). Con `?tipo=61` la lista queda filtrada sin ningún rótulo y el empty state sólo dice «Prueba quitando el filtro» sin un control para hacerlo.

**Impacto concreto:** el contador del tablero («3 sin aplicar») y la lista que abre («17 notas de crédito») no cuadran; quien concilia ve una fecha en otro formato y no puede salir del filtro; para una fila «Sin vínculo» no hay camino directo a la OC donde se vincula.

**Corrección:** `formatDate(r.fechaEmision)`; chip «Tipo: Nota de crédito ✕» (mismo patrón que `vinculoLabel`) y el tile con `?tipo=61&vinculo=sin_oc`; en cada fila «Sin vínculo» un enlace «Buscar OC» (hacia `/compras?q=<RUT/folio>`) y en las discrepancias «Revisar factura»; mover la tabla a `DataTable` con `renderMobileCard`.

**Novedad:** Nuevo

**Origen:** ADQ-11
