# UIUX-117 — Evaluaciones SST (checklist): botones de respuesta propios de 32 px con borde hairline, mientras la captura de Inspecciones ya usa `ChoiceCardGroup` de 44 px

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4674-4695._

---

#### UIUX-117 — Evaluaciones SST (checklist): botones de respuesta propios de 32 px con borde hairline, mientras la captura de Inspecciones ya usa `ChoiceCardGroup` de 44 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md Accessibility («targets táctiles de 44×44 px en móvil»), WCAG 2.2 2.5.8, 1.4.11 (borde de control ≥ 3:1), Método 8 (interfaces de faena), Método 6

**Rutas afectadas:** /prevencion/[id] (evaluación SST), /prevencion/nueva

**Archivo y líneas:**
app/(app)/prevencion/[id]/checklist-section-item.tsx:17-58 (`StatusButton`: `h-8 px-3 text-xs`, `border-(--color-border)`, `shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]`), :133-148 (botón «Agregar nota» `h-8`), :309-324 (opciones multiselect `h-8`); referencia correcta: app/(app)/prevencion/inspecciones/[runId]/_components/item-answer-control.tsx:67-77

**Evidencia:** [ejecución] viewport móvil 390×844 (admin): 21 blancos < 44 px en la primera sección; «Cumple» 66×32, «No cumple» 81×32, **«N/A» 46×32**, «Agregar nota» 110×32 px (medidos con getBoundingClientRect). Escritorio: qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__cQ_GExA4gmIjvxQ-yVQhD.jpg. `const base = "h-8 px-3 text-xs font-semibold rounded-(--radius) border …"`.

**Impacto concreto:** la evaluación de un trabajador se llena en terreno, con guantes y de pie; los botones de 32 px con contorno `--color-border` (hairline decorativa, no de control) fallan el blanco táctil y el contraste de contorno; la misma tarea en Inspecciones ya se resolvió.

**Corrección:** usar `ChoiceCardGroup variant="compact"` (con `stableHeight`/44 px móvil) en `ItemField`; «Agregar nota» como `Button size="sm"` (h-11 móvil); borde `--color-border-control`.

**Novedad:** Nuevo

**Origen:** PV1-18
