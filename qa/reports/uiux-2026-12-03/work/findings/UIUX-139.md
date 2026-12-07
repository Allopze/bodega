# UIUX-139 — Enlaces de descarga de Excel armados a mano (`<a download>` y Blob) con seis rótulos distintos, fuera de `ExportButton`/`ExportLink`

Severidad: Low · Área: Escaneos transversales del repo

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5211-5244._

---

#### UIUX-139 — Enlaces de descarga de Excel armados a mano (`<a download>` y Blob) con seis rótulos distintos, fuera de `ExportButton`/`ExportLink`

**Severidad:** Low

**Regla incumplida:** DESIGN.md §Exportar («No se arman enlaces de descarga a mano»; rótulo «Exportar Excel», ícono `EXPORT_ICON`, variante `secondary`); AGENTS.md §Export Pattern

· app/(app)/AGENTS.md A6 «Exportar» (`ExportLink`, rótulo «Exportar Excel», `EXPORT_ICON`, variante `secondary`; «no se arman enlaces de descarga a mano»)

**Rutas afectadas:** `/prevencion/epp-preventivo`, `/prevencion/documentacion/regularizacion`, `/prevencion/pdtp/[programId]/cierres` y `/cierres/[closureId]`, `/prevencion/miper/[id]`, `/combustibles/importar` (errores de importación)

Además (PV2-17): /prevencion/documentacion/regularizacion, /prevencion/documentacion/[id]

**Archivo y líneas:**
`app/(app)/prevencion/epp-preventivo/page.tsx:61` («Exportar cobertura Excel», `variant="secondary"`); `app/(app)/prevencion/documentacion/regularizacion/page.tsx:43` («Exportar hallazgos Excel», botón primario); `app/(app)/prevencion/pdtp/[programId]/cierres/[closureId]/page.tsx:76-80` («Descargar el Excel del cierre»); `app/(app)/prevencion/pdtp/[programId]/cierres/page.tsx:162`; `app/(app)/prevencion/miper/[id]/history-panel.tsx:59` («Descargar Excel», enlace subrayado); `app/(app)/prevencion/miper/[id]/workflow-bar.tsx:72`; `lib/combustibles/wizard-helpers.tsx:23-30` (Blob + `createObjectURL` + `link.click()`, sin `catch`)

Además (PV2-17): app/(app)/prevencion/documentacion/regularizacion/page.tsx:42-44 (`<Button asChild size="sm"><a href=… download>Exportar hallazgos Excel</a>`, variante primaria); app/(app)/prevencion/documentacion/[id]/page.tsx:142 (`Exportar expediente Excel`, `variant="secondary"` sin ícono)

**Evidencia:** [sólo estático] Exportación CSV: 0 (`rg -i 'text/csv|\.csv\b|toCsv'` sin coincidencias de exportación). 6 `<a href="/api/…/export" download>` y 1 descarga por Blob frente a 21 usos de `ExportLink`.

Evidencia adicional (PV2-17): [código] el resto de Prevención sí usa `ExportLink` (capa/page.tsx:68, incidentes/page.tsx:84, indicadores, requisitos legales).

**Impacto concreto:** la misma acción lleva 6 rótulos distintos y botón primario vs secundario según módulo; la descarga por Blob no muestra error si `writeBuffer` falla.

También (PV2-17): en Regularización el botón primario de la página es una exportación (el primario debe ser «la acción que crea trabajo»), y ambos pierden el ícono/rótulo estándar.

**Corrección:** `ExportLink href=… label=…` (el componente ya acepta calificativo) en los 6 sitios y `ExportButton` + acción de servidor para el Excel de errores de importación.

Variante (PV2-17): `<ExportLink href=… label="Exportar hallazgos" />` / `label="Exportar expediente"`.

**Novedad:** Ya reportado en parte — SCN-20: Ya reportado en parte (AUDITORIA_CONTROL_OPERACIONAL_2026-11-28.md TRV-12, sólo `wizard-helpers.tsx:22-29`, «sigue vigente»); los 6 enlaces Nuevo. El resto: Nuevo.

**Origen:** SCN-20, PV2-17
