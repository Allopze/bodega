# UIUX-123 — Evaluaciones SST (lista): corta en 50 trabajadores sin avisar ni paginar, la búsqueda del TopBar no filtra y no hay tarjeta móvil

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4813-4834._

---

#### UIUX-123 — Evaluaciones SST (lista): corta en 50 trabajadores sin avisar ni paginar, la búsqueda del TopBar no filtra y no hay tarjeta móvil

**Severidad:** Medium

**Regla incumplida:** A2/Search architecture (filtro o búsqueda real en listas largas), TB5, TB6, Método 6 (`DataTable`), Checklist: loading/limits visibles

**Rutas afectadas:** /prevencion/evaluaciones

**Archivo y líneas:**
app/(app)/prevencion/evaluations-page.tsx:25 (`listEvaluationsGroupedByWorker(worksiteIds, 50, 0)`), app/(app)/prevencion/evaluation-list.tsx:48-58 (`TableRoot` con 6 columnas, sin `renderMobileCard`, sin filtros), :69-80 (fila `role="link"` con `onClick` + `<Link>` interno), :52-53 y :114-136 («Pendiente» como texto plano en cada rol sin evaluación), :54 (`ADMIN_CONTRATO_DEFAULT_LABEL` fijo en la cabecera)

**Evidencia:** [sólo estático] el límite 50 y el offset 0 están fijos en la página; no existe «Ver más», paginación ni contador. La lista no usa `DataTable`, así que el input «Filtrar en esta página…» (visible en la ruta) no filtra nada. En la ficha del trabajador la etiqueta del segundo rol sale por faena (`adminContratoLabel(worker.adminContratoLabel)`), mientras la cabecera de la lista usa siempre el rótulo por defecto.

**Impacto concreto:** con más de 50 trabajadores evaluados el prevencionista no encuentra a los restantes ni sabe que existen (la búsqueda no los alcanza porque nunca se cargan); en el teléfono la tabla de 6 columnas obliga a desplazarse; «Pendiente» en las tres columnas de estados no distingue «sin iniciar» de «no aplica a su cargo».

**Corrección:** `DataTable` con `searchKeys` (nombre, RUT, faena), paginación de servidor o «Cargar más» con total visible, `renderMobileCard` (trabajador + RUT, faena, siguiente evaluación pendiente), filtro «Requiere tu atención» (TB5); cabecera con el rótulo de la faena o «Supervisor / Administrador de contrato»; «Pendiente» como `MetaBadge` sólo cuando la evaluación corresponde al cargo.

**Novedad:** Nuevo

**Origen:** PV1-33
