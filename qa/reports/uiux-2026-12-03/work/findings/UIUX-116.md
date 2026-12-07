# UIUX-116 — «A demanda y por evento»: el tile «Vencidas 6» contradice la lista vacía, dos tiles muestran «0» pelado y el botón primario está deshabilitado sin explicar por qué

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4651-4672._

---

#### UIUX-116 — «A demanda y por evento»: el tile «Vencidas 6» contradice la lista vacía, dos tiles muestran «0» pelado y el botón primario está deshabilitado sin explicar por qué

**Severidad:** Medium

**Regla incumplida:** A1 («un tile en estado vacío muestra la acción… nunca “0” pelado»), A4, A5 (tiles por estado + Select de estado), Checklist: real CTA

**Rutas afectadas:** /prevencion/pdtp/obligaciones

**Archivo y líneas:**
app/(app)/prevencion/pdtp/obligaciones/pdtp-obligations-workbench.tsx:92 (`disabled={activities.length === 0 || worksites.length === 0}`), :106-108 (tiles Pendientes/Vencidas/Por aprobar), :137 (EmptyState sin acción)

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__pdtp__obligaciones.jpg: «Pendientes 0 · Vencidas 6 · Por aprobar 0» sobre un estado vacío «No hay actividades operables por evento / Activa un programa…»; «Registrar necesidad o evento» aparece en verde apagado (deshabilitado) sin texto ni tooltip; el estado vacío no trae botón (el programa existe en borrador, ver PV1-02). Además hay un Select «Trabajo abierto» que repite la dimensión de los tiles.

**Impacto concreto:** la jefatura ve seis obligaciones vencidas que no puede abrir ni registrar; no sabe si es un error o falta una acción previa.

**Corrección:** calcular tiles y lista sobre el mismo conjunto (o decir «6 vencidas de programas anteriores/no vigentes»); tiles en 0 → texto de estado («Sin pendientes») con `valueKind: "text"`; botón deshabilitado con motivo visible («Activa el programa para registrar eventos») y `EmptyState.action` hacia el programa en borrador; quitar el Select de estado o los tiles (A5).

**Novedad:** Nuevo

**Origen:** PV1-15
