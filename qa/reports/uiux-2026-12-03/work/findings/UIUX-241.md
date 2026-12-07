# UIUX-241 — Revisión de un PPA: la decisión se pide al final, después de cinco campos que no aplican si se rechaza

Severidad: Low · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 7753-7774._

---

#### UIUX-241 — Revisión de un PPA: la decisión se pide al final, después de cinco campos que no aplican si se rechaza

**Severidad:** Low

**Regla incumplida:** Método 8 / 5-second test; DESIGN.md Field

**Rutas afectadas:** /prevencion/ppa/[id]

**Archivo y líneas:**
app/(app)/prevencion/ppa/[id]/review-panel.tsx:107-156 (Acción correctiva, Responsable, Rol, Plazo, Prioridad, Nota), :158-190 (Decisión al final; «Definir corrección» deshabilitada hasta completar), :149-156

**Evidencia:** [sólo estático]. Para rechazar el inicio el usuario recorre acción/responsable/rol/plazo/prioridad (irrelevantes) hasta llegar a «Decisión» y escribir el motivo; la opción «Definir corrección» queda bloqueada con el texto «Completa los datos de la acción para habilitar».

**Impacto concreto:** más pasos y confusión en una revisión que detiene un trabajo en terreno; el campo «Responsable» es texto libre aunque exista «Rol responsable».

**Corrección:** decisión primero (SegmentedControl/ChoiceCardGroup), campos de CAPA sólo para «Definir corrección», motivo sólo para «Rechazar».

**Novedad:** Nuevo

**Origen:** PV1-22
