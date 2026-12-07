# UIUX-162 — Enlaces de leyenda, celdas y filas de ranking de 32–40 px en el teléfono

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5852-5873._

---

#### UIUX-162 — Enlaces de leyenda, celdas y filas de ranking de 32–40 px en el teléfono

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Accesibilidad («Targets táctiles de 44×44px en mobile»); WCAG 2.2 2.5.8 (24 px, cumple) y 2.5.5

**Rutas afectadas:** `/bodega` (cobertura) y `/seguimiento` (estado consolidado) para `ShareBar`; `/combustibles/fuentes` y las pantallas de Prevención que usan `ProgramComplianceSection` para `ComplianceCalendar`; todo `RankedList` con `href` (`/analitica`, `/dashboard`) — rutas por importación

**Archivo y líneas:**
components/charts/share-bar.tsx:97 (`min-h-8` = 32 px en el enlace de leyenda que es el filtro); components/charts/compliance-calendar.tsx:153,158 (`size-8` = 32 px por celda con enlace); components/ui/ranked-list.tsx:201 (`h-10` = 40 px por fila con enlace); components/charts/debt-aging-chart.tsx (enlace «Cobranza» `min-h-8`)

**Evidencia:** [sólo estático; medido con las clases, sin Playwright — verificar en ejecución a 390 px] `ShareBar`: `inline-flex min-h-8`; `ComplianceCalendar`: `flex size-8`; `RankedList`: `relative flex h-10`. Los otros primitivos de este informe sí cumplen (`DashboardSection` links `min-h-11`, `ChartDataTable` summary `min-h-11`, `InteractiveLegend` `min-h-11`, `AgingBar`, `BoardStrip`, `RiskMatrix` celdas 64 px).

**Impacto concreto:** en la faena los toques de la leyenda de estados (que es el filtro de la lista) o de una celda de un calendario de 12 columnas yerran a la vecina.

**Corrección:** `min-h-11 sm:min-h-8` en `ShareBar`; celdas `size-11 sm:size-8` (con el contenedor ya desplazable) en `ComplianceCalendar`; `h-11 sm:h-10` en `RankedList` con `href`.

**Novedad:** Nuevo

**Origen:** GRF-15
