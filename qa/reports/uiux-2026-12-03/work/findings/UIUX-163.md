# UIUX-163 — «Exportar Excel» del tablero: habilitado con un libro incompleto mientras cargan los gráficos y deshabilitado con un motivo que miente

Severidad: Low · Área: Gráficos y tableros compartidos

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5875-5896._

---

#### UIUX-163 — «Exportar Excel» del tablero: habilitado con un libro incompleto mientras cargan los gráficos y deshabilitado con un motivo que miente

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Exportar a Excel («Lo que va a Excel es lo que se lee»); AGENTS.md raíz (exportaciones); Checklist: loading feedback

**Rutas afectadas:** `/mantencion/panel`, `/flota/indicadores`, `/combustibles` (cabecera con `BoardExportButton`)

**Archivo y líneas:**
components/dashboard/board-export-button.tsx:24-28 (`tables.length === 0` → botón `disabled` con `title`) y :36 (`ExportButton` con las tablas registradas); components/charts/board-tables.ts:36 (`registerBoardTable`) y components/charts/chart-data-export.tsx:35-37 (se registra en un `useEffect` al montar); components/charts/chart-data-table.tsx:53 (`rows={chartRowsValues(rows)}`, arreglo nuevo por render); components/charts/lazy-chart.tsx:24-34

**Evidencia:** [sólo estático; verificar en ejecución con red lenta] cada gráfico registra su tabla cuando su chunk `ssr:false` se monta; el botón se habilita con la primera. Un clic temprano exporta «una hoja por gráfico» con sólo los montados y sin avisar cuántos faltan (la hoja «Metadatos» no lista las hojas esperadas). Mientras no hay ninguna, el botón dice `title="Ningún gráfico de la pantalla tiene datos que exportar"`, que es falso durante la carga. Además `ChartDataExport` vuelve a registrar su tabla en cada render del gráfico (la identidad de `rows` cambia: `chartRowsValues(rows)` crea un arreglo nuevo), lo que re-renderiza el botón de la TopBar al moverse entre barras.

**Impacto concreto:** un libro que parece completo y no lo es, con la señal intermitente de la faena; un botón deshabilitado cuya explicación no se puede leer.

**Corrección:** que `lazyChart`/`ChartSlot` registren «gráfico pendiente» y el botón se deshabilite con texto visible hasta que no quede ninguno (o la hoja «Metadatos» liste «Gráficos incluidos: N de M»); `useMemo` sobre `rows` en `ChartDataTable`.

**Novedad:** Nuevo

**Origen:** GRF-16
