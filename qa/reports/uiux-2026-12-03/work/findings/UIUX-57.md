# UIUX-57 — Las celdas de gráficos del Inicio se reparten con una «presencia» que no coincide con las condiciones de `return null` del propio gráfico: Prevención y Finanzas dejan columnas vacías

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3230-3258._

---

#### UIUX-57 — Las celdas de gráficos del Inicio se reparten con una «presencia» que no coincide con las condiciones de `return null` del propio gráfico: Prevención y Finanzas dejan columnas vacías

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Reglas de tablero («Sin columnas vacías en ningún ancho»); app/(app)/AGENTS.md A1 (excepción del tablero: «ninguna columna vacía ni en `xl` ni en `2xl`»)

**Rutas afectadas:** `/dashboard?vista=prevencion` y `/dashboard?vista=finanzas` (código; la combinación depende de los datos: SST/eventos en cero, p. ej. cada enero o una faena sin siniestros, o sin facturación en la ventana)

**Archivo y líneas:**
app/(app)/dashboard/sections/prevention-section.tsx:147-150 (`present: sstPoints.length > 0`, `materialEnvPoints.length > 0`) y :242-243,259; app/(app)/dashboard/charts/sst-charts.tsx:135,216,302 (`return null` si todas las tasas/conteos son 0); app/(app)/dashboard/sections/finance-section.tsx:326 (`present: Boolean(billing && billing.monthly.length > 0)`); components/charts/billing-flow-chart.tsx:104; lib/indicators/chart-layout.ts:97 (`layoutPresentSlots`)

**Evidencia:** [simulación con `layoutPresentSlots` real; no reproducido en ejecución: las vistas Prevención y Finanzas no están en las capturas — verificar con datos] `sstPoints` y `materialEnvPoints` siempre traen 12 meses (`lib/services/prevention-indicadores.ts:433`, `Array.from({ length: 12 }`), así que `present` es verdadero aunque los tres gráficos devuelvan `null`; `ChartSlot` los oculta con `empty:hidden` pero los anchos ya se calcularon para las cinco celdas:
```
layoutPresentSlots([wide, one, one, wide, one]) → spans [wide, one, one, wide, wide], columns 2
SST (2 gráficos) y material en cero → quedan [matriz one, PDTP wide]   → 1 columna vacía en xl y en 2xl
solo SST en cero                   → quedan [matriz one, material wide, PDTP wide] → 1 columna vacía
Finanzas, facturación toda en cero → quedan [one, one, one, one, full] con 3 columnas → 2 columnas vacías en 2xl
```
(el reparto correcto para esas celdas sería `[one, one]` sin huecos). El comentario de `prevention-section.tsx:197-203` dice que el ancho «sale de `layoutPresentSlots` con los que de verdad se dibujan»: sale de los que *tienen datos de entrada*, no de los que *dibujan*.

**Impacto concreto:** los tableros «sin huecos» dejan de serlo justo en el estado vacío que la regla quería cubrir (enero, faena sin eventos): media tarjeta en blanco al lado de una tarjeta de doble ancho, como en la Planificación del Panel de Mantención (2026-11-30).

**Corrección:** que cada gráfico exporte su predicado de presencia (`hasSstRates(points)`, `hasBillingFlow(rows)`, mismo código que su `return null`) y que las secciones lo usen en `present:`; o, en `dashboard-section.tsx`/`lazyChart`, no calcular anchos en el servidor para gráficos que deciden su vacío en el cliente. Un test sobre `layoutPresentSlots` con los predicados reales evitaría la regresión.

**Novedad:** Nuevo

**Origen:** GRF-04
