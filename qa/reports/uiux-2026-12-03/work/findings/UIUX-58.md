# UIUX-58 — Los gráficos mensuales del Inicio no marcan el mes en curso (Facturación) y convierten «sin dato» y los meses futuros en 0 (SST)

Severidad: Medium · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 3260-3284._

---

#### UIUX-58 — Los gráficos mensuales del Inicio no marcan el mes en curso (Facturación) y convierten «sin dato» y los meses futuros en 0 (SST)

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Un mes en curso o sin datos del proveedor se marca (parcial / hueco), nunca se dibuja como una caída»; «Una tasa … nunca va sin su `n`»); `MonthlyTrendChart` («la línea se corta donde `rate` es `null`»)

**Rutas afectadas:** `/dashboard?vista=finanzas` (facturado y cobrado) y `/dashboard?vista=prevencion` (tasas de siniestralidad, accidentes y daño material/ambiental); `OperationalTrendChart` de Resumen/Adquisiciones ya está en ADQ-21

**Archivo y líneas:**
app/(app)/dashboard/sections/finance-section.tsx:358-360 (`<BillingFlowChart data=…/>` sin `partialPeriod`) frente a app/(app)/facturacion/page.tsx:83,204 (sí lo pasa) y components/charts/billing-flow-chart.tsx:81,114; app/(app)/dashboard/sst-monthly-points.ts:33-39 (`m.confirmed.frequencyRate ?? 0`, `severityRate ?? 0`); lib/prevention/safety-indicators-calc.ts:235-236 (la tasa es `null` si `workedHours` es 0); lib/services/prevention-indicadores.ts:433 (siempre 12 meses); app/(app)/dashboard/charts/sst-charts.tsx:128-194 (`SstTrendChart` sin `partial`, sin la base de horas)

**Evidencia:** [sólo estático: las vistas Finanzas y Prevención no están en las capturas; el mismo defecto del Resumen se ve en `shots/admin-desktop/dashboard.jpg`] `BillingFlowChart` ya sabe dibujar el mes parcial (columna tenue, tramo punteado) pero el Inicio no le pasa `partialPeriod`; `/facturacion` sí. La tasa de frecuencia/gravedad sin horas hombre se dibuja como 0:
```
tasaFrecuencia: m.confirmed.frequencyRate ?? 0,   // sst-monthly-points.ts:35 — null (sin HH) → 0, y los meses que aún no ocurren también
```

**Impacto concreto:** la línea de TF/TG cae a 0 en los meses futuros del año y en los que no tienen HH cargadas, y se lee como «cero accidentes por millón de horas», que es la cifra más favorable de la vista; el tooltip no dice la base (HH). Facturación del Inicio muestra una barra casi vacía para el mes en curso al lado de meses completos.

**Corrección:** pasar `partialPeriod={todayInChile().slice(0, 7)}` en `finance-section.tsx:358` (mismo cálculo que `facturacion/page.tsx:83`); en `toSstMonthlyPoints` conservar `null` (tipar `number | null`), cortar la línea (`connectNulls={false}`) y ocultar meses posteriores al actual; en el tooltip de `SstTrendChart` agregar «HH: N» o «datos insuficientes» (patrón de `MonthlyTrendChart`).

**Novedad:** Ya reportado (ADQ-21) para `OperationalTrendChart`; Nuevo para Facturación y SST

**Origen:** GRF-05
