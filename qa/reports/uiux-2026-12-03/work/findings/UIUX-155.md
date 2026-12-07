# UIUX-155 — Bajo daltonismo, pares de la paleta quedan casi idénticos (`success`≈`danger` en protanopia, `signal`≈`warning`, `chart-1`≈`chart-6`) y la prueba mide sólo el matiz de OKLCH

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5681-5702._

---

#### UIUX-155 — Bajo daltonismo, pares de la paleta quedan casi idénticos (`success`≈`danger` en protanopia, `signal`≈`warning`, `chart-1`≈`chart-6`) y la prueba mide sólo el matiz de OKLCH

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Paleta («los seis se separan entre sí por matiz o luminancia; lo comprueba `design-tokens-contrast.test.ts`»); WCAG 2.2 1.4.1

**Rutas afectadas:** todo gráfico o barra que oponga éxito/vencido (`PAUTA_COLOR` `al_dia` vs `vencida` en el Panel de mantención, `RISK_BAND_FILL`, `StatusShareBar` «Habilitados/No habilitados», `BAR_FILL` ok/danger del Panel), y las pilas con `chart-1` junto a `chart-6` (`sin_pauta`)

**Archivo y líneas:**
components/__tests__/design-tokens-contrast.test.ts:148-158 (`hueGap >= 25 || lumGap >= 0.05`); lib/chart-palette.ts:22-60; app/(app)/mantencion/panel/indicators-sections/pautas-section.tsx:28-35

**Evidencia:** [simulación Machado 2009 severidad 1,0 → distancia ΔE en OKLab, `qa/reports/uiux-2026-12-03/data/grf/cvd.mjs`] visión normal: `signal`~`warning` 0,052, `chart-2`~`chart-5` 0,079. Deuteranopía: `signal`~`warning` **0,015**, `chart-1`~`chart-6` **0,044**, `chart-2`~`chart-4` 0,047. Protanopía: `success`(= `chart-1`)~`danger` **0,015**, `chart-1`~`chart-6` 0,066. (Referencia: ΔE ≈ 0,02 es el umbral de diferencia apenas perceptible.) La prueba actual compara el ángulo de matiz de OKLCH, que no sobrevive a la simulación.

**Impacto concreto:** para un 8 % de los hombres, «al día» (verde) y «vencida» (rojo) de un mismo gráfico son del mismo tono; el texto de la leyenda y las cifras compensan, pero la comparación a simple vista —el propósito del gráfico— se pierde.

**Corrección:** en `design-tokens-contrast.test.ts` agregar la distancia bajo deuteranopía/protanopía (ΔE ≥ 0,06 entre vecinas de una pila) y, donde falle, diferenciar por luminancia (aclarar `chart-6`, oscurecer `danger` o dar un patrón/trazo a «vencida»); mientras, los gráficos con estado verde/rojo ponen la cifra o un ícono (`Check`/`X`, como `ComplianceCalendar`) en el segmento.

**Novedad:** Nuevo

**Origen:** GRF-08
