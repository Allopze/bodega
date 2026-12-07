# UIUX-115 — Ficha de permiso: botones de fila con el mismo nombre, jerarquía invertida en la cabecera y «Estado» duplicado

Severidad: Medium · Área: Prevención 1 (PDTP, PPA, inspecciones, MIPER, permisos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4627-4649._

---

#### UIUX-115 — Ficha de permiso: botones de fila con el mismo nombre, jerarquía invertida en la cabecera y «Estado» duplicado

**Severidad:** Medium

**Regla incumplida:** TB4 (nombre con identidad), WCAG 2.2 2.4.6/4.1.2, A5 (misma dimensión dos veces), DESIGN.md Button (primary para la acción que crea trabajo)

**Rutas afectadas:** /prevencion/permisos/[permitId]

**Archivo y líneas:**
app/(app)/prevencion/permisos/[permitId]/permit-detail.tsx:684 («Verificar» ×N), :765 («Aplicar» ×N), :787 («Retirar» ×N), :195 (hecho «Estado» en la rejilla) y la insignia de estado bajo la rejilla

**Evidencia:** [ejecución] qa/reports/uiux-2026-12-03/pv1/admin-desktop-prevencion__permisos__mock-prev2-permit-047.jpg: «Verificar» ×4, «Aplicar» ×2, «Enlace de acuse (sin cuenta)» ×2 sin nombre de control/candado/persona; «Pendiente de aprobación» aparece en la rejilla y otra vez como insignia; en la cabecera «Aprobar» es un botón contorno junto a «Rechazar» y «Cancelar» (los dos rojos), de modo que la acción positiva pesa menos que las destructivas.
`<DialogTrigger asChild><Button size="sm" variant="secondary">Verificar</Button></DialogTrigger>` (sin `aria-label`).

**Impacto concreto:** un lector de pantalla no distingue qué control se verifica; el supervisor ve dos botones rojos de igual peso antes que el verde.

**Corrección:** `aria-label={\`Verificar ${control.description}\`}` (y análogos); quitar «Estado» de la rejilla (queda la insignia); «Aprobar» `variant="primary"`, «Rechazar»/«Cancelar» en menú o `secondary` con confirmación.

**Novedad:** Nuevo

**Origen:** PV1-13
