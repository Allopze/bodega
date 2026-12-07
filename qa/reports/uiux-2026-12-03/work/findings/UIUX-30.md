# UIUX-30 — «Hoy» medido en UTC en variables que esquivan la regla ESLint (ventana de movimientos de Bodega, exportación de rotación, fecha objetivo de incidentes)

Severidad: Medium · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 2317-2366._

---

#### UIUX-30 — «Hoy» medido en UTC en variables que esquivan la regla ESLint (ventana de movimientos de Bodega, exportación de rotación, fecha objetivo de incidentes)

**Severidad:** Medium

**Regla incumplida:** AGENTS.md §Date formatting («El día de HOY sale de `todayInChile()`»; `new Date().toISOString().slice(0,10)` mide en UTC); regla `no-restricted-syntax` de `eslint.config.mjs:286-305`

· AGENTS.md «Date Formatting» (el día de hoy sale de `todayInChile()`)

**Rutas afectadas:** `/bodega` (kardex/series: ventana de movimientos), `/api/reportes/export` tipo rotación de bodega (Reportes), `/prevencion/incidentes/[id]` (fecha objetivo por defecto)

Además (OPE-20): `/bodega`

**Archivo y líneas:**
`app/(app)/bodega/page.tsx:74-78` (usada en `:177` y `:510`); `lib/reports/export-module/bodega-rotacion.ts:19-24` y `:85-87`; `app/(app)/prevencion/incidentes/[id]/page.tsx:166`

Además (OPE-20): `app/(app)/bodega/page.tsx:74-78,177,510`

**Evidencia:** [sólo estático] El selector del lint (`eslint.config.mjs:289`) sólo calza `new Date().toISOString().slice(0,10)` con `new Date()` inline; guardar la fecha en una variable (`const date = new Date(); date.setUTCDate(...)`) lo esquiva.
```
bodega/page.tsx:74   function daysAgoIso(days: number): string {
bodega/page.tsx:75     const date = new Date()
bodega/page.tsx:76     date.setUTCDate(date.getUTCDate() - days)
bodega/page.tsx:77     return date.toISOString().slice(0, 10)
bodega-rotacion.ts:85  const deadCutoff = new Date(); deadCutoff.setUTCDate(deadCutoff.getUTCDate() - DEAD_STOCK_DAYS)
incidentes/[id]/page.tsx:166  new Date(new Date(incident.updatedAt).getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
```
Escaneo AST `node utc-today.mjs`: 6 apariciones, todas en estos 3 archivos; el resto de las 66 `toISOString().slice(0,10)` del repo opera sobre fechas ya normalizadas con `Date.UTC(...)` (correcto).

Evidencia adicional (OPE-20): [estático]
```
function daysAgoIso(days: number): string {
  const date = new Date(); date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}
```
La regla ESLint sólo marca `new Date().toISOString().slice(…)` encadenado; este equivalente sobre una variable no se marca.

**Impacto concreto:** entre las 20:00 y la medianoche de Chile el servidor (UTC) ya está en el día siguiente: la ventana de movimientos de `/bodega` arranca un día más tarde (se pierde el movimiento más antiguo de la ventana), la exportación de rotación calcula «stock muerto» con un corte desplazado y la fecha objetivo por defecto de una medida de incidente sale +1 día. Es el mismo defecto que AGENTS.md documenta, fuera de la guarda.

También (OPE-20): entre las 20:00 y la medianoche chilena la ventana «Movimientos · 30 d» (cifra y enlace `desde=`) empieza un día después del que muestra.

**Corrección:** usar `trailingDaysRange(days)` / `addDaysToPlainDate(todayInChile(), -days)` de `@/lib/utils` en los 3 sitios; endurecer la regla ESLint para que también marque `setUTCDate` sobre una variable inicializada con `new Date()` (selector sobre `VariableDeclarator[init.callee.name=Date][init.arguments.length=0]` + uso de `toISOString().slice`).

Variante (OPE-20): `addDays(todayInChile(), -MOVEMENT_WINDOW_DAYS)` (ya importado en el archivo).

**Novedad:** Nuevo

**Origen:** SCN-03, OPE-20
