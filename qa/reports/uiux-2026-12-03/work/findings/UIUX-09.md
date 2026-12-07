# UIUX-09 — Inicio dibuja el mes en curso como una caída a 0 y lo compara con el mes anterior completo

Severidad: High · Área: Adquisiciones, Facturación, tableros y autenticación

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 952-975._

---

#### UIUX-09 — Inicio dibuja el mes en curso como una caída a 0 y lo compara con el mes anterior completo

**Severidad:** High

**Ajuste de severidad:** El agente de Adquisiciones lo marcó Medium; sube a High porque la primera pantalla de la plataforma, para todos los roles, muestra una caída del 100 % que es sólo calendario.

**Regla incumplida:** DESIGN.md «Gráficos»/Reglas («Un mes en curso o sin datos del proveedor se marca (parcial / hueco), nunca se dibuja como una caída»; «una tasa o un plazo nunca va sin su n») · A5b

**Rutas afectadas:** `/dashboard` (vista Resumen y gráficos de tendencia compartidos)

**Archivo y líneas:**
`app/(app)/dashboard/charts/trend-charts.tsx:152-163` (titular «N {noun} en {mes}» + `Delta value={current − previous}` sobre dos totales mensuales, `:158`) y `:167-230` (la serie llega hasta el último punto, sin tramo punteado ni columna tenue; `grep partial|parcial` en el archivo → vacío); contraste: `app/(app)/analitica/` sí marca «dic-26*» y «Mes parcial» (captura `shots/admin-desktop/analitica.jpg`).

**Evidencia:** [ejecución] El 3 de diciembre, `shots/admin-desktop/dashboard.jpg` muestra «Tendencia operativa»: el titular dice «0 solicitudes en diciembre ↓20 vs. nov», la curva cae a 0 en «Dic» con un punto lleno y la leyenda marca «Solicitudes 0 · OC emitidas 0 · Recepciones 0», sin ninguna indicación de que el mes lleva tres días. El bloque «Flujo del mes» de la misma pantalla repite «0 ↓20 vs. nov».

**Impacto concreto:** los primeros días de cada mes la gerencia lee una caída del 100 % en solicitudes, OC y recepciones que es sólo calendario; es la primera pantalla de la plataforma para todos los roles.

**Corrección:** en `OperationalTrendChart` (y en el delta de «Flujo del mes»): marcar el último mes como parcial (columna/tramo tenue, asterisco en el eje, «mes en curso» en el titular) y comparar contra el mismo tramo del mes anterior («vs. 1–3 nov») o suprimir el delta mientras el mes sea parcial; reutilizar el tratamiento de `MonthlyTrendChart`.

**Novedad:** Nuevo

**Origen:** ADQ-21
