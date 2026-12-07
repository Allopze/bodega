# UIUX-154 — `SummaryBar`: un valor en texto como «$116.076.702» o «0,4 %» se atenúa como si fuera cero y su `tone` se pierde

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5654-5679._

---

#### UIUX-154 — `SummaryBar`: un valor en texto como «$116.076.702» o «0,4 %» se atenúa como si fuera cero y su `tone` se pierde

**Severidad:** Low

**Regla incumplida:** DESIGN.md § KpiCard/SummaryBar («cifra como número (es-CL)»; los ceros se atenúan, las señales >0 usan `signal`/`danger`); app/(app)/AGENTS.md A6 (las cifras se pasan como número y las palabras con `valueKind: "text"`)

**Rutas afectadas:** `/combustibles` (Panel de combustible, sección «Consumo», celda «Costo del libro de Copec»); cualquier `SummaryBar`/`board` cuyo `value` sea un string formateado que no empiece por dígito

**Archivo y líneas:**
components/ui/summary-bar-compact-strip.tsx:32 y :44; components/ui/summary-bar-tone.ts:13-14; contraste con components/ui/summary-bar-stat-cell.tsx:10 (la celda grande sólo atenúa si `typeof value === "number"`); app/(app)/combustibles/_indicadores/consumo-section.tsx:205 (`value: formatCLP(cost.amount)`)

**Evidencia:** [ejecución] `qa/reports/uiux-2026-12-03/CMB2-panel-oct-desktop.png` (octubre, con datos): en la tira de «Consumo» «Litros cargados 67.015 L», «Camiones 3 km/L» y «Maquinaria 11,5 L/h» salen en negro; «Costo del libro de Copec $116.076.702» sale en gris. Muestreo de píxeles del color más oscuro de cada cifra: `67.015 L` = rgb(18,17,17) (`--color-text`); `$116.076.702` = rgb(110,109,109) (≈ `--color-text-faint`, el de un cero). Recorte ampliado en `qa/reports/uiux-2026-12-03/GRF-summarybar-costo-atenuado-desktop.png`. Causa:
```
const numeric = typeof stat.value === "number" ? stat.value : Number.parseFloat(String(stat.value)) || 0   // compact-strip.tsx:32 y summary-bar-tone.ts:13
node: Number.parseFloat("$10.600.000") || 0 → 0 ; Number.parseFloat("0,4 %") || 0 → 0 ; Number.parseFloat("12,5 %") → 12
```

**Impacto concreto:** la cifra de dinero —la más importante de la tira— se pinta como «cero» y nunca recibe `tone="danger"`/`"signal"` aunque el llamador lo pida; con coma decimal (es-CL) «0,4 %» también se lee como cero. Mismas cifras, tratamiento visual distinto según cómo se formateó el string.

**Corrección:** en `summary-bar-tone.ts` y `summary-bar-compact-strip.tsx` decidir «cero» sólo cuando `typeof value === "number"` (como ya hace `SummaryBarStatCell`) o agregar `SummaryStat.numeric?: number` para los valores formateados; un test con `value: "$5.000"` + `tone: "danger"` que espere la clase `-ink`.

**Novedad:** Nuevo

**Origen:** GRF-06
