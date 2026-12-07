# UIUX-125 — Formularios públicos de faena con blancos de 19–24 px en vez de ≥ 44 px

Severidad: Medium · Área: Prevención 2 (resto, formularios públicos)

_Extraído de AUDITORIA_UI_UX_2026-12-03.md, líneas 4859-4880._

---

#### UIUX-125 — Formularios públicos de faena con blancos de 19–24 px en vez de ≥ 44 px

**Severidad:** Medium

**Regla incumplida:** DESIGN.md § Accesibilidad («targets táctiles de 44×44 px en mobile»); WCAG 2.2 2.5.8; interfaces de faena (guantes)

**Rutas afectadas:** /ppa (paso 1 y 2), /ppa/result/[token] (estática: requiere token), /acuse/... (estática)

**Archivo y líneas:**
app/(public)/ppa/ppa-form-steps.tsx:148-154 (botón «No estoy en la lista», sólo texto subrayado) y :247-252 (8 casillas de controles); components/ui/checkbox.tsx:26-35 (`min-h-6`, casilla 16 px); app/(public)/ppa/result/[token]/page.tsx:115-117 (enlace «Realizar otro PPA»)

**Evidencia:** [ejecución] Móvil 390 px: botón «No estoy en la lista…» 228×19 px; las 8 filas de «¿Tengo todos los controles implementados?» miden 324×24 px, separadas por 8 px; casilla 16×16. Captura `PV2-ppa-paso2-mobile.png`.

**Impacto concreto:** tocar la casilla equivocada entre filas de 24 px, con guantes, es lo normal; es la lista que decide si el trabajo parte («controles mínimos»). El atajo manual (única salida cuando el trabajador no está en la lista) es el enlace más difícil de acertar.

**Corrección:** en el primitivo `Checkbox` una variante `touch` (o `min-h-11` bajo `sm`) y usarla en los formularios públicos; el botón manual como `Button variant="ghost"` de ancho completo; el enlace del resultado como `Button asChild variant="secondary"`.

**Novedad:** Nuevo

**Origen:** PV2-04
