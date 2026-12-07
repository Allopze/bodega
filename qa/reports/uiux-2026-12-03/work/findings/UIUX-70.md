# UIUX-70 — Inventario de faena: dos de los cuatro tiles no filtran al subconjunto que cuentan y «Vence» se muestra como fecha ISO cruda

Severidad: Medium · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3548-3569._

---

#### UIUX-70 — Inventario de faena: dos de los cuatro tiles no filtran al subconjunto que cuentan y «Vence» se muestra como fecha ISO cruda

**Severidad:** Medium

**Regla incumplida:** A1 («cada tile enlaza a su subconjunto, no al total»); TB7 (fechas con valor legal en `formatDate`); `app/(app)/AGENTS.md` A6; `AGENTS.md` «Reuse Before Creating» (`KpiCard href`)

**Rutas afectadas:** /admin/inventario-faena

**Archivo y líneas:**
app/(app)/admin/inventario-faena/inventory-list.tsx:146-147 (`onClick={() => setFilters({ vista: null, tipo: null })}` en «En mantención» y «Vencen en 30 días»: sólo limpian el filtro de tipo), 95-100 (`MetricButton` local en vez de `KpiCard`), 183 (`{row.lastMaintenanceAt ?? "—"}` y `{row.expiresAt ?? "—"}` sin `formatDate`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${service.subtotal.toLocaleString("es-CL")}` en vez de `formatCLP`)

**Evidencia:** [ejecución] Tile «Vencen en 30 días» = 3; al pulsarlo la URL sigue en `/admin/inventario-faena` y la tabla pasa de 59 a 59 filas (lo mismo con «En mantención» = 2). Las fechas se leen del DOM como `2027-04-08`, `2026-03-25 / 2027-03-25` y la de «Vence» se parte en dos líneas («2027-04-» / «08») porque la celda no es `nowrap`. Captura: `qa/reports/uiux-2026-12-03/ADM-inventario-faena-tiles-desktop.png`.

**Impacto concreto:** el tile promete «Vencen en 30 días: N» y al pulsarlo lleva a la lista completa; quien busca qué extintores vencen debe revisar fila por fila una columna de fechas `2026-05-12` (formato distinto del resto de la plataforma, `12-05-2026`).

**Corrección:** añadir parámetros `?estado=needs_maintenance` y `?vence=30` a `useUrlFilters`, aplicarlos en `visibleAssets` y marcar el tile activo; reemplazar `MetricButton` por `KpiCard href`/`SummaryBar`; `formatDate` en 183 y `formatCLP` en `[id]/page.tsx:233`.

**Novedad:** Nuevo

**Origen:** ADM-15
