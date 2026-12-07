# UIUX-258 — Código sin usar o copiado en la capa de gráficos: `HeroKpiCard`, `ComplianceRow.labelText` y una copia local de `ChartDataTable`

Severidad: Informational · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8147-8168._

---

#### UIUX-258 — Código sin usar o copiado en la capa de gráficos: `HeroKpiCard`, `ComplianceRow.labelText` y una copia local de `ChartDataTable`

**Severidad:** Informational

**Regla incumplida:** AGENTS.md raíz («Reuse Before Creating»); components/AGENTS.md («Fix Shared UI Problems at the Correct Layer»)

**Rutas afectadas:** no aplica (código); `/combustibles/fuentes` (`labelText`), `/ti` (copia)

**Archivo y líneas:**
components/ui/hero-kpi-card.tsx:18 (sin importadores; sólo un comentario en `operational-metrics-strip.tsx:46`); components/charts/compliance-calendar.tsx:38 (prop `labelText` declarada, pasada por `app/(app)/combustibles/fuentes/coverage-map.tsx:33` y nunca leída; el `<th scope="row">` de :131 es `truncate max-w-56` sin `title`); app/(app)/ti/ti-charts-inner.tsx:49-60 (función local `DataTable` con «Ver datos»: reimplementa `ChartDataTable` sin Excel y con otro foco/estilo)

**Evidencia:** [sólo estático] `grep -rn "HeroKpiCard" app components lib` → sólo su archivo y el comentario; `grep -rn labelText components/charts/compliance-calendar.tsx` → sólo la declaración.

**Impacto concreto:** la fila del calendario trunca nombres largos (faena, equipo) sin forma de leerlos completos, y el «Ver datos» de TI no hereda las correcciones de `ChartDataTable` (nombre, exportación, tablero compacto).

**Corrección:** borrar `HeroKpiCard`; en `ComplianceCalendar` usar `title={row.labelText}` en el `<th>`; reemplazar la `DataTable` local de `ti-charts-inner.tsx` por `ChartDataTable`.

**Novedad:** Nuevo

**Origen:** GRF-18
