# UIUX-182 — Formateadores reimplementados en lugar de `todayInChile`, `formatDate` y `formatCLP`

Severidad: Low · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 6334-6355._

---

#### UIUX-182 — Formateadores reimplementados en lugar de `todayInChile`, `formatDate` y `formatCLP`

**Severidad:** Low

**Regla incumplida:** `AGENTS.md` «Date Formatting» (usar `formatDate`/`todayInChile`, nunca `toLocaleDateString` en `.tsx`); TB7

**Rutas afectadas:** /pendientes, /admin/backups, /admin/inventario-faena/[id]

**Archivo y líneas:**
app/(app)/pendientes/work-queue-workbench.tsx:44-47 (`chileToday()` con `new Date().toLocaleDateString("en-CA", { timeZone: "America/Santiago" })`); app/(app)/admin/backups/backup-list.tsx:78-80 (`{b.date}` ISO crudo + `formatDateTime(b.startedAt).slice(11,16)`); app/(app)/admin/inventario-faena/[id]/page.tsx:233 (`$${…toLocaleString("es-CL")}`)

**Evidencia:** [ejecución] /admin/backups muestra «2026-11-02 00:00» mientras el resto de la plataforma muestra «28-11-2026 16:55» (capturas `ADM-backups-config-desktop.png` y `ADM-auditoria-enums-desktop.png`); el `slice(11,16)` depende del largo exacto del formato y, con una fecha sin hora, imprime un «00:00» inventado.

**Impacto concreto:** formatos de fecha distintos entre pantallas y un helper local que duplica `todayInChile()`.

**Corrección:** `todayInChile()` en `/pendientes`; `formatDateTime(b.startedAt)` completo en respaldos; `formatCLP` en inventario.

**Novedad:** Nuevo

**Origen:** ADM-30
