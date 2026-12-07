# UIUX-256 — CAPA: el código y el plazo se parten en dos líneas y el hallazgo trae el tipo de trabajo como identificador interno

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8099-8120._

---

#### UIUX-256 — CAPA: el código y el plazo se parten en dos líneas y el hallazgo trae el tipo de trabajo como identificador interno

**Severidad:** Low

**Regla incumplida:** DESIGN.md § Tipografía («un código, una cifra con su unidad y una fecha no se parten en dos líneas: `TableCell nowrap`»); A6 (enum crudo)

**Rutas afectadas:** /prevencion/capa

**Archivo y líneas:**
app/(app)/prevencion/capa/capa-list.tsx:221-226 (celda del código sin `nowrap`), :236-239 (celda de plazo sin `nowrap`); el texto del hallazgo («… · conductor_batea») lo compone el servicio al derivar una CAPA desde un PPA (se ve en :230, `item.finding`)

**Evidencia:** [ejecución] 1440×900 (`qa/reports/uiux-2026-12-03/PV2-capa-desktop.png`): «CAPA-2026-» / «0127» en dos líneas, «2026-11-» / «01» en dos líneas; hallazgos «Carlos Saez Ferreira · conductor_batea» y «Jose Ernesto Chavarria Monares · conductor_ampliroll».

**Impacto concreto:** el folio (que se cita por teléfono y correo) y la fecha límite quedan ilegibles de un vistazo, y el texto del hallazgo muestra claves internas de la taxonomía de trabajos.

**Corrección:** `<TableCell nowrap>` en código y plazo (el primitivo ya lo resuelve); en el servicio que genera el hallazgo usar `tipoTrabajoLabel(…)`.

**Novedad:** Nuevo

**Origen:** PV2-35
