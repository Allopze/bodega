# UIUX-07 — Soporte: tickets «Resueltos» aparecen «Vencido» en rojo y entran en el filtro «Fuera de SLA»; los recordatorios sólo cuentan los abiertos

Severidad: High · Área: Administración y shell

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 902-925._

---

#### UIUX-07 — Soporte: tickets «Resueltos» aparecen «Vencido» en rojo y entran en el filtro «Fuera de SLA»; los recordatorios sólo cuentan los abiertos

**Severidad:** High

**Ajuste de severidad:** El agente de Administración lo marcó Medium; sube a High porque presenta como vencido un estado de negocio falso (tickets ya resueltos) y contamina el filtro «Fuera de SLA».

**Regla incumplida:** Prioridad: correcta lógica de negocio; Checklist: terminology consistency (un estado que no corresponde a la fila)

**Rutas afectadas:** /soporte, /soporte/[id]

**Archivo y líneas:**
app/(app)/soporte/report-list.tsx:24-31 (`slaLabel(dueAt)` ignora `estado`), 71,91-93; lib/services/feedback.ts:240-251 (filtro `overdue`/`due_soon` sin excluir `resuelto`/`descartado`); contraste: lib/services/feedback-sla-reminders.ts:23-26 (`inArray(estado, ["abierto","en_progreso"])`); app/(app)/soporte/[id]/page.tsx:188-191 (SLA como fecha sin estado)

**Evidencia:** [ejecución] Filas leídas de la tabla de /soporte (admin): «Error | Reporte de demostración 5 | … | Resuelto | **Vencido · 05-11-2026**», «… 6 | Resuelto | Vencido · 10-11-2026», «Error en /combustibles/importar | … | Resuelto | Vencido · 06-09-2026», «EVALUACIONES SST LISTA DE TRABAJADORES | … | Resuelto | Vencido · 13-07-2026». BD: `select estado, count(*), count(*) filter (where due_at < now()) from feedback_reports group by 1` → `resuelto|4|4`. Captura: `qa/reports/uiux-2026-12-03/ADM-soporte-sla-resueltos-desktop.png`. El encabezado de la página dice «prioriza los que vencen o ya están fuera de SLA».

**Impacto concreto:** la bandeja de atención se llena de tickets ya cerrados marcados en rojo; el gestor no distingue lo que realmente está fuera de plazo y el filtro «Fuera de SLA» devuelve cuatro tickets resueltos junto a los abiertos.

**Corrección:** en `slaLabel` y en el servicio, si `estado` ∈ {resuelto, descartado} mostrar «Resuelto en plazo»/«Resuelto con atraso» (comparando `resolvedAt` con `dueAt`) o «—», y excluir esos estados de los filtros `overdue`/`due_soon`, igual que el job de recordatorios.

**Novedad:** Nuevo

**Origen:** ADM-16
