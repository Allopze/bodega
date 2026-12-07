# UIUX-133 — Indicadores de daño material/ambiental: gráficos con colores de estado como categorías (2,5–2,7:1) y sin «Ver datos»

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5043-5064._

---

#### UIUX-133 — Indicadores de daño material/ambiental: gráficos con colores de estado como categorías (2,5–2,7:1) y sin «Ver datos»

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos (estado ≠ categoría; ≥3:1; «cada gráfico tiene nombre accesible y una alternativa en datos»; `ChartSection`); WCAG 2.2 1.4.11; app/AGENTS.md regla 8

**Rutas afectadas:** /prevencion/indicadores-material-ambiental (pestaña «Gráficos»)

**Archivo y líneas:**
app/(app)/prevencion/indicadores-material-ambiental/material-environmental-charts.tsx:9-19 (`ChartCard` local), :54-56, :67-69, :80-82, :93-95 (`fill="var(--color-signal)"`, `var(--color-warning)`, `var(--color-info)`), :60 y :86 (textos «su tabla equivalente está en esa tarjeta»)

**Evidencia:** [cálculo sobre los tokens de globals.css] `--color-signal` = 2,73:1 y `--color-warning` = 2,53:1 sobre blanco (< 3:1 de WCAG 1.4.11); sólo `--color-info` pasa (5,44:1). El naranja `signal` está reservado a «pendientes», aquí codifica «Inc. peligrosos». Cuatro gráficos usan `ChartCard` local, no `ChartSection`/`ChartDataTable`: la tabla equivalente vive en otra pestaña («Desglose mensual») y el texto remite a «esa tarjeta», que no existe en la pantalla de gráficos.

**Impacto concreto:** las series naranja y amarilla son casi indistinguibles entre sí y del fondo para personas con baja visión o daltonismo; quien navega con lector de pantalla y llega a «Gráficos» no tiene alternativa de datos a mano (el texto lo manda a una tarjeta inexistente).

**Corrección:** `CHART_COLORS`/`CHART_SERIES` de `lib/chart-palette.ts` para categorías (tipo de evento); `ChartSection` con `data` («Ver datos»); eliminar las dos frases de remisión.

**Novedad:** Nuevo

**Origen:** PV2-24
