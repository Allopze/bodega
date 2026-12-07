# UIUX-135 — Ficha de CAPA: prioridad, conciliación, eficacia y tipo de cambio salen como enum crudo y la fecha en ISO

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 5089-5110._

---

#### UIUX-135 — Ficha de CAPA: prioridad, conciliación, eficacia y tipo de cambio salen como enum crudo y la fecha en ISO

**Severidad:** Medium

**Regla incumplida:** A6 (nunca el valor crudo de enum; mapear a etiqueta + `Badge`), TB7

**Rutas afectadas:** /prevencion/capa/[id]

**Archivo y líneas:**
app/(app)/prevencion/capa/[id]/page.tsx:80 (`${bundle.action.priority} · ${bundle.action.targetDate}`), :81 (`value={bundle.action.reconciliationStatus}`), :82-84 (`effectivenessStatus`), :121-123 (`item.changeType` cuando no es `status`)

**Evidencia:** [ejecución] `/prevencion/capa/mock-prev-a-capa-0088` (admin): «Prioridad / plazo: medium · 2026-11-01», «Conciliación: needs_assignment», «Eficacia: effective · Verificado en recorrido…» y filas del «Historial inmutable» tituladas «evidence» y «created». La lista (`capa-list.tsx`) sí traduce prioridad y estado (`PRIORITY_LABEL`, `CAPA_STATUS_LABELS`).

**Impacto concreto:** la ficha de la acción correctiva —el documento al que llega todo el equipo desde la lista, el PPA o un incidente— mezcla español con identificadores internos y un plazo sin formato; la jefatura no puede leer a primera vista si la CAPA está conciliada o fue eficaz.

**Corrección:** reutilizar `PRIORITY_LABEL` y mapas `CAPA_RECONCILIATION_LABELS`/`CAPA_EFFECTIVENESS_LABELS`/`CAPA_CHANGE_LABELS` (en `lib/prevention/capa.ts`) con `MetaBadge`, y `formatDate(targetDate)`; el hallazgo generado desde PPA (`Carlos Saez Ferreira · conductor_batea`) debería traducir `tipoTrabajo` con `tipoTrabajoLabel` al componerse en el servicio.

**Novedad:** Nuevo

**Origen:** PV2-32
