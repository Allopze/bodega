# UIUX-157 — `DebtAgingChart` pinta sus tramos con una rampa propia (rojo sobre blanco, en OKLCH) en vez de `agingColor`: los tres tramos más recientes quedan bajo 3:1

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5732-5753._

---

#### UIUX-157 — `DebtAgingChart` pinta sus tramos con una rampa propia (rojo sobre blanco, en OKLCH) en vez de `agingColor`: los tres tramos más recientes quedan bajo 3:1

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («Secuencial (antigüedad…): de `reference` a `danger` interpolado en OKLab (`agingColor` en `components/charts/aging-bar.tsx`)»); WCAG 2.2 1.4.11; components/AGENTS.md (no crear una variante local de un primitivo)

**Rutas afectadas:** `/dashboard?vista=finanzas` y `/facturacion`

**Archivo y líneas:**
components/charts/debt-aging-chart.tsx:78-81 (`bucketColor`), :171 y :196 (uso en barra y en las marcas de la leyenda); components/charts/aging-bar.tsx:116-120 (`agingColor`)

**Evidencia:** [cálculo sobre los tokens, `qa/reports/uiux-2026-12-03/data/grf/debt.mjs`] `bucketColor` mezcla `--color-danger` con `--color-surface` en OKLCH al 15, 36, 58, 79 y 100 %: contraste con blanco 1,25 / 1,74 / 2,56 / 3,84 / 5,96; la barra no tiene pista ni contorno, así que «No vencida» (1,25:1) casi desaparece sobre el fondo. `agingColor` (referencia → danger en OKLab) da 3,36 / 3,85 / 4,44 / 5,13 / 5,96.

**Impacto concreto:** el primer tramo de la deuda —lo que aún no vence— es la zona casi invisible de la barra y su marca de 10 px en la leyenda; sólo la cifra escrita lo identifica.

**Corrección:** `bucketColor` → `agingColor` (importado de `aging-bar.tsx`) y `ring-1 ring-inset ring-[var(--color-border)]` en la barra como `AgingBar`; o, mejor, reemplazar el gráfico por `AgingBar` con `detail` de monto (ya soporta `href` por tramo).

**Novedad:** Nuevo

**Origen:** GRF-10
