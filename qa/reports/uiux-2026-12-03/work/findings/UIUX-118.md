# UIUX-118 — Evaluaciones SST: «Cumplimiento 100.0 %» junto a «Avance 48 %», decimales con punto y pluralización «ítem(s)»/«brecha(s)»

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4697-4719._

---

#### UIUX-118 — Evaluaciones SST: «Cumplimiento 100.0 %» junto a «Avance 48 %», decimales con punto y pluralización «ítem(s)»/«brecha(s)»

**Severidad:** Medium

**Regla incumplida:** A5/UX-I-15 (el denominador debe decirse), DESIGN.md Tipografía («formateadas en es-CL»), A6 (vocabulario)

**Rutas afectadas:** /prevencion/[id], /prevencion/trabajador/[workerId] (tarjetas), EPP /prevencion/epp-preventivo

**Archivo y líneas:**
app/(app)/prevencion/[id]/evaluation-detail/evaluation-info-section.tsx:116 y :128 (`toFixed(0)`, `toFixed(1)`), :148 («ítem(s) obligatorio(s)»); app/(app)/prevencion/[id]/evaluation-detail/evaluation-acta-section.tsx:53; app/(app)/prevencion/trabajador/[workerId]/worker-evaluations-card.tsx:77; app/(app)/prevencion/epp-preventivo/epp-gap-list.tsx:83,102; epp-requirement-list.tsx:43; coverage-data-health.tsx:30,34

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg: «Avance 48 % · 13/27 ítems respondidos» y «Cumplimiento 100.0 % · 13 cumple, 0 no cumple», con «Cierre bloqueado: faltan 14 ítem(s) obligatorio(s)». El PPA, en cambio, muestra «9,5 %».
`evaluation-info-section.tsx:128: Cumplimiento {compliance.percentage.toFixed(1)}%`

**Impacto concreto:** «100 %» de cumplimiento sobre la mitad de la lista se lee como «aprobado»; el punto decimal y los plurales con paréntesis rompen el lenguaje de la plataforma.

**Corrección:** rotular «Cumplimiento sobre lo respondido (13 de 27)» o no mostrarlo hasta cerrar la sección; `formatQty`/`Intl es-CL` para porcentajes; `countOf` para los plurales.

**Novedad:** Ya reportado en parte (docs/audits/AUDITORIA_UI_UX_INSPECCIONES.md UX-I-15 para Inspecciones; no cubierto en SST) — sigue vigente en SST

**Origen:** PV1-19
