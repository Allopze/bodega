# UIUX-252 — 93 campos `required` sin marca de obligatorio en diálogos de Prevención

Severidad: Low · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 8007-8028._

---

#### UIUX-252 — 93 campos `required` sin marca de obligatorio en diálogos de Prevención

**Severidad:** Low

**Regla incumplida:** AGENTS.md «Form standards» (`Field` con `required`); WCAG 2.2 3.3.2

**Rutas afectadas:** /prevencion/requisitos-legales (18), /prevencion/higiene (13+), /prevencion/emergencias/[planId] (11), /prevencion/coordinacion (6), /prevencion/cphs y …/[committeeId] (6+6+5+4+3), /prevencion/capa (4), /prevencion/incidentes (buzón, 3), /reportar-incidente (3)

**Archivo y líneas:**
requisitos-legales/legal-requirements-workbench.tsx (18 `<Field label=…><Input required/>`), higiene/hygiene-dialogs.tsx (13), emergencias/[planId]/plan-detail.tsx (11), coordinacion/engagements-workbench.tsx (6), cphs/cphs-dialogs.tsx (6), cphs/[committeeId]/committee-detail.tsx (6), …/certificacion/certification-panel.tsx (5), capa/manual-capa-dialog.tsx (4), incidentes/public-report-actions.tsx (3); app/(public)/reportar-incidente/report-form.tsx:73-75,93

**Evidencia:** [código, recuento por script] `<Field>` sin prop `required` cuyo hijo lleva el atributo `required` (93 casos). [ejecución] `/reportar-incidente`: `required=["occurredAt","location","narrative"]` y no hay ningún `*` en la pantalla.

**Impacto concreto:** nadie ve qué campos son obligatorios hasta que el navegador lo avisa campo a campo; en el diálogo de «Nuevo requisito» (14 campos) es una carrera de ensayo y error.

**Corrección:** pasar `required` a `Field` (muestra `*` y `aria-required`), y devolver `fieldErrors` del servidor a `Field error` en vez de un `<p role="status">` (ver PV2-08).

**Novedad:** Nuevo

**Origen:** PV2-26
