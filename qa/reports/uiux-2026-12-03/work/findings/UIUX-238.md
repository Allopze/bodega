# UIUX-238 — Diálogo «AST / JSA»: formulario propio con `max-h-[75vh] overflow-y-auto`; cabecera y botón Guardar se van con el scroll

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7684-7705._

---

#### UIUX-238 — Diálogo «AST / JSA»: formulario propio con `max-h-[75vh] overflow-y-auto`; cabecera y botón Guardar se van con el scroll

**Severidad:** Low

**Regla incumplida:** DESIGN.md «Modales multivista» / Dialog (el cuerpo scrollea, el pie queda), UX-I-34 (pie persistente en móvil), components/AGENTS.md (no resolver con `max-h` local)

**Rutas afectadas:** /prevencion/permisos/[permitId]

**Archivo y líneas:**
app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:612 (`<form … className="max-h-[75vh] space-y-4 overflow-y-auto">` que contiene `DialogHeader`, campos y `DialogFooter` en :658)

**Evidencia:** [sólo estático]. Cada paso agrega Descripción + Peligros + Controles + Riesgo residual; con 4–5 pasos el botón «Guardar AST/JSA» queda bajo el pliegue y el título sube.

**Impacto concreto:** en el teléfono del supervisor de faena (paso previo a habilitar el permiso) el botón de guardar no se ve; sin guardado parcial, cerrar el diálogo pierde lo tecleado.

**Corrección:** dejar el scroll al `DialogContent` (pie fijo) y sacar `max-h` local; confirmar el cierre si hay pasos sin guardar.

**Novedad:** Nuevo

**Origen:** PV1-14
