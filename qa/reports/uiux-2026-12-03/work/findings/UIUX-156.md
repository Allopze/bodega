# UIUX-156 — `CompositionDonutChart` dibuja una dona de 3 a 8 partes, colorea por orden de tamaño (el mismo estado cambia de color) y recicla los seis colores

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5704-5730._

---

#### UIUX-156 — `CompositionDonutChart` dibuja una dona de 3 a 8 partes, colorea por orden de tamaño (el mismo estado cambia de color) y recicla los seis colores

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Gráficos › Reglas («Torta sólo para 2–3 partes de un todo; en cualquier otro caso, barra») y § Paleta («Más de seis categorías: resalta una y el resto en `reference`… No se recicla el color»; «Estado ≠ categoría»)

**Rutas afectadas:** `/dashboard?vista=gobernanza` («Documentos por estado»: hasta 8 estados) y `/dashboard?vista=finanzas` («Gasto por módulo»)

**Archivo y líneas:**
app/(app)/dashboard/charts/composition-charts.tsx:74 (orden por valor), :78,89,107,113,132 (`CHART_SERIES[index % CHART_SERIES.length]`), :96 (`slices.length <= 2` → barra, si no dona); app/(app)/dashboard/sections/governance-section.tsx:104-111; lib/prevention/privacy-inventory.ts:57-66 (8 estados)

**Evidencia:** [sólo estático; la vista Gobernanza no está en las capturas]
```
return [...merged.values()].sort((left, right) => right.value - left.value)               // :74
color: CHART_SERIES[index % CHART_SERIES.length]                                         // :78 — el color sale de la posición, no del estado
```
`SST_DOCUMENT_STATUS_LABELS` tiene 8 estados (borrador, en revisión, observado, aprobado, vigente, vencido, reemplazado, archivado): el 7.º y el 8.º repiten esmeralda y azul, y «Vencido» cambia de color según cuántos documentos haya en cada estado ese día.

**Impacto concreto:** «Vigente» puede salir esmeralda hoy y azul mañana, y «Vencido» ser del mismo verde que «Vigente» cuando haya más de seis estados; un estado se pinta con la serie categórica.

**Corrección:** reemplazar la dona de >3 partes por `BarRankingChart` (un tono) o `ShareBar` con color de estado por clave (`success`/`danger`/`reference`), y si queda una dona, que el color salga de `slice.key` (mapa estable) y que las partes sobre la sexta se agrupen en «Otros» en `reference`.

**Novedad:** Nuevo

**Origen:** GRF-09
