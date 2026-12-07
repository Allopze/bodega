# UIUX-226 — Tras exigir una OT para toda nota de pedido, la bandeja y el formulario siguen ofreciendo pedir repuestos «para la faena»

Severidad: Low · Área: Mantención y PWA del mecánico

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7358-7385._

---

#### UIUX-226 — Tras exigir una OT para toda nota de pedido, la bandeja y el formulario siguen ofreciendo pedir repuestos «para la faena»

**Severidad:** Low

**Regla incumplida:** punto 10 del encargo («textos que no corresponden a la acción») · A4 (vacíos en lenguaje de usuario que dicen qué hacer)

**Rutas afectadas:** `/mantencion/notas-pedido` (cabecera y estado vacío de «Pendientes»), `/mantencion/notas-pedido/nueva`

**Archivo y líneas:**
`app/(app)/mantencion/notas-pedido/page.tsx:39,125`; `app/(app)/mantencion/notas-pedido/nueva/page.tsx:46`; contraste con `components/mantencion/jefatura/notas-pedido/new-note-form.tsx:37,202`

**Evidencia:** [sólo estático] (la base mock no tiene notas; el vacío «No hay notas pendientes» es el estado real de la pantalla)
```
description="Repuestos que se piden para las órdenes de trabajo y para las faenas."                                   // page.tsx:125
description="Pide repuestos para una orden de trabajo o para la faena. Quien resuelve las notas decide ..."          // nueva/page.tsx:46
helper="... : "Una nota de pedido nace de la OT del equipo que la necesita."                                          // new-note-form.tsx:202
```
Desde `776c8df80` (2026-12-02, «toda nota nace de una OT», `CHECK mant_parts_notes_work_order_required`) una nota sin OT sólo existe como legado.

**Impacto concreto:** quien entra a «Nueva nota» por la descripción («o para la faena») ve en el mismo formulario que la OT es obligatoria y, si la faena no tiene OT abiertas, un callejón («abre una OT para pedir repuestos»). El estado vacío de la bandeja repite la promesa vieja.

**Corrección:** reescribir las tres descripciones («Repuestos que se piden para una orden de trabajo» / «Pide repuestos para una orden de trabajo abierta…») y, cuando la faena no tenga OT abiertas, que el `helper` del campo lleve un enlace a «Nueva orden» (el formulario ya conoce `orderOptions.length === 0`).

**Novedad:** Nuevo

**Origen:** MAN-05
