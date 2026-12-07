# UIUX-59 — Los naranjos y el ámbar de la paleta de gráficos (`signal`, `warning`) se usan como relleno de series a 2,3–2,7:1, la prueba de contraste no los mide y varias series los usan como categoría

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3286-3312._

---

#### UIUX-59 — Los naranjos y el ámbar de la paleta de gráficos (`signal`, `warning`) se usan como relleno de series a 2,3–2,7:1, la prueba de contraste no los mide y varias series los usan como categoría

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («Todos miden ≥3:1 sobre `surface` y `surface-2` (WCAG 1.4.11)»; «Estado ≠ categoría»; «El naranja `signal` sólo para pendientes»; «Un solo tono por estado … el mismo relleno naranjo en todos los gráficos»); WCAG 2.2 1.4.11

**Rutas afectadas:** `/dashboard` (Prevención: «Daño material» y «Por calificar»), `/mantencion/panel` (línea «En cola», barra «Solicitada» y «Próxima»), `/ti/apps/[appId]` (P90), `/prevencion/indicadores-material-ambiental` (PV2-24), mapas de calor y barras de riesgo (`RiskShareBar`, matriz MIPER), tiles del Resumen con sparkline

**Archivo y líneas:**
lib/chart-palette.ts:26 (`signal: "var(--color-signal)"` dentro de `CHART_COLORS`); components/__tests__/design-tokens-contrast.test.ts:140 (`CHART_TOKENS` = `chart-1…6` y `chart-reference`, sin `signal`/`warning`/`danger`); app/(app)/dashboard/charts/sst-charts.tsx:76,88,225,307; app/(app)/mantencion/panel/indicators-charts.tsx:192,225,274; app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:30; app/(app)/mantencion/panel/indicators-sections/ordenes-trabajo-section.tsx:48; app/(app)/ti/apps/[appId]/latency-chart.tsx:67,75,124; app/(app)/dashboard/charts/fleet-charts.tsx:46,124,174; components/charts/risk-bands.ts:22,25; components/ui/kpi-card.tsx:110; components/mantencion/panel/looker/bar-row.tsx:24

**Evidencia:** [cálculo OKLCH→sRGB sobre los tokens de `globals.css`; ejecución en `MAN-panel-desktop.png` para el «En cola» naranja] contraste sobre `surface` / `surface-2` / `surface-3`: `--color-signal` 2,73 / 2,54 / 2,40; `--color-warning` 2,53 / 2,34 / 2,21; `--color-accent` 1,42 / 1,31 / 1,24 (todos < 3:1); `--color-chart-reference` 3,36 / 3,11 / 2,94. La guarda de contraste mide siete tokens y ninguno es un semántico que sí se usa de relleno. `.mant-looker` resolvió esto con un naranja propio y un borde (`--mant-orange` #f39200 + `--mant-orange-edge`, `bar-row.tsx:24`), pero las barras y líneas de recharts del mismo Panel usan `--color-signal` (#e78400), sin borde: dos naranjos en una pantalla y, en recharts, sin el borde que lo lleva a 3:1. Además:
```
materialDamage: { label: "Daño material", color: CHART_COLORS.signal }     // sst-charts.tsx:86-88 — una categoría con el color de «pendiente»
{hasSparkline && <MiniSparkline data={sparkline!} color={CHART_COLORS.signal} />}   // kpi-card.tsx:110 — toda sparkline de KPI en naranja, sea cual sea el tono
moderate: "var(--color-warning)"                                                     // risk-bands.ts:22 — relleno de banda a 2,5:1
```

**Impacto concreto:** series, segmentos y la línea «En cola» quedan bajo el umbral de objetos gráficos y, en las categorías, el naranja de «pendiente» se lee como alerta aunque no lo sea (daño material, P90 de latencia). Quien tiene baja visión no separa «Inc. peligrosos» (`signal`) de «Daño material» (`warning`) en `/prevencion/indicadores-material-ambiental` (PV2-24): son dos naranjos a ΔE 0,052.

**Corrección:** (1) agregar `signal`, `warning` y `danger` como relleno a `design-tokens-contrast.test.ts` (si fallan, documentar en DESIGN.md que sólo valen con borde `-ink`/`-edge`); (2) en `lib/chart-palette.ts` separar `CHART_STATE` (success/warning/signal/danger, sólo para estados, con su borde) de `CHART_COLORS` (categorías) y quitar `signal` de las categorías; (3) en el Panel de mantención usar `--mant-orange`+`--mant-orange-edge` también en las series de recharts (`stroke`/`Cell stroke`); (4) `KpiCard`: la sparkline toma el color del `tone` (neutro = `--color-chart-1`).

**Novedad:** Ya reportado (PV2-24) sólo para `material-environmental-charts.tsx`; Nuevo el token compartido, el Panel de mantención, `/dashboard`, `/ti/apps` y `KpiCard`

**Origen:** GRF-07
